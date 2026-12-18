import type { Clock } from "@/lib/clock";
import {
  ConflictError,
  InsufficientStockError,
  ValidationError,
} from "@/lib/errors";
import { newId, newRequestId } from "@/lib/ids";
import { createLogger } from "@/lib/logger";
import { businessDateSchema } from "@/lib/validation";
import type { Tx } from "@/server/db/tx";
import * as assetOps from "./assets";
import { InvalidAdjustmentError, DuplicateMovementError } from "./errors";
import {
  buildAuditEvent,
  catalogReader,
  systemAuditContext,
  type AuditContext,
  type AuditService,
  type EquipmentTypeView,
  type BaseView,
} from "./ports";
import { reconcileInternal } from "./reconciliation";
import * as repo from "./repository";
import {
  addDays,
  todayBusinessDate,
  type AdjustmentInput,
  type AdjustmentResult,
  type AllocationInput,
  type AllocationResult,
  type AvailabilityQuery,
  type AvailabilitySnapshot,
  type BalanceSnapshot,
  type ExpendInput,
  type ExpendResult,
  type InTransitSummary,
  type InventoryService,
  type MovementKind,
  type MovementResult,
  type PostMovementInput,
  type ReconciliationOptions,
  type ReconciliationReport,
  type ReleaseInput,
  type ReleaseResult,
  type StockSourceType,
} from "./types";

const SOURCE_FOR_KIND: Record<MovementKind, StockSourceType> = {
  PURCHASE: "PURCHASE",
  TRANSFER_OUT: "TRANSFER",
  TRANSFER_IN: "TRANSFER",
  EXPENDITURE: "EXPENDITURE",
  ADJUSTMENT: "ADJUSTMENT",
};

function hasValidSign(kind: MovementKind, delta: number): boolean {
  switch (kind) {
    case "PURCHASE":
    case "TRANSFER_IN":
      return delta > 0;
    case "TRANSFER_OUT":
    case "EXPENDITURE":
      return delta < 0;
    case "ADJUSTMENT":
      return delta !== 0;
  }
}

function assertBusinessDate(
  value: string,
  clock: Clock,
  makeError: (message: string, details?: Record<string, unknown>) => Error = (
    message,
    details,
  ) => new ValidationError(message, details),
): void {
  if (!businessDateSchema.safeParse(value).success) {
    throw makeError("occurredAt must be a real business date (YYYY-MM-DD).", {
      field: ["occurredAt"],
    });
  }
  if (value > todayBusinessDate(clock)) {
    throw makeError("occurredAt must not be in the future.", {
      field: ["occurredAt"],
    });
  }
}

function availableOf(onHandQty: number, assignedQty: number): number {
  return onHandQty - assignedQty;
}

export interface InventoryServiceDeps {
  clock: Clock;
  audit: AuditService;
  /**
   * Request audit identity for manual commands. The merged LLD 02/09 modules
   * will supply this from the authenticated request context; scheduled runs
   * always use a system context.
   */
  auditContext?: AuditContext;
}

/**
 * Inventory core (LLD 04). Every method runs inside the caller's `Tx`; the
 * service never opens, commits or rolls back a transaction.
 */
export function createInventoryService(
  deps: InventoryServiceDeps,
): InventoryService {
  const { clock } = deps;

  function requireActiveEquipment(
    tx: Tx,
    equipmentTypeId: string,
  ): EquipmentTypeView {
    const row = catalogReader.getEquipmentType(tx, equipmentTypeId);
    if (!row.isActive) {
      throw new ValidationError("Equipment type is inactive.", {
        equipmentTypeId,
      });
    }
    return row;
  }

  function requireActiveBase(tx: Tx, baseId: string): BaseView {
    const row = catalogReader.getBase(tx, baseId);
    if (!row.isActive) {
      throw new ValidationError("Base is inactive.", { baseId });
    }
    return row;
  }

  function getBalance(
    tx: Tx,
    baseId: string,
    equipmentTypeId: string,
  ): BalanceSnapshot {
    const row = repo.getBalanceRow(tx, baseId, equipmentTypeId);
    if (!row) {
      return {
        baseId,
        equipmentTypeId,
        onHandQty: 0,
        assignedQty: 0,
        availableQty: 0,
        updatedAt: null,
      };
    }
    return {
      baseId: row.baseId,
      equipmentTypeId: row.equipmentTypeId,
      onHandQty: row.onHandQty,
      assignedQty: row.assignedQty,
      availableQty: availableOf(row.onHandQty, row.assignedQty),
      updatedAt: row.updatedAt,
    };
  }

  function checkAvailable(
    tx: Tx,
    query: AvailabilityQuery,
  ): AvailabilitySnapshot {
    if (!Number.isSafeInteger(query.quantity) || query.quantity < 0) {
      throw new ValidationError("quantity must be a non-negative integer.", {
        field: ["quantity"],
      });
    }
    const balance = getBalance(tx, query.baseId, query.equipmentTypeId);
    const sufficient =
      query.check === "AVAILABLE"
        ? balance.availableQty >= query.quantity
        : balance.onHandQty >= query.quantity;
    if (!sufficient) {
      throw new InsufficientStockError(
        "Insufficient stock for this operation.",
        {
          baseId: query.baseId,
          equipmentTypeId: query.equipmentTypeId,
          requested: query.quantity,
          available: balance.availableQty,
          onHand: balance.onHandQty,
          assigned: balance.assignedQty,
        },
      );
    }
    return {
      baseId: query.baseId,
      equipmentTypeId: query.equipmentTypeId,
      onHandQty: balance.onHandQty,
      assignedQty: balance.assignedQty,
      availableQty: balance.availableQty,
      requested: query.quantity,
      check: query.check,
    };
  }

  function applyBalanceDelta(
    tx: Tx,
    key: repo.BalanceKey,
    delta: number,
    fromAssignedQty: number,
  ): BalanceSnapshot {
    const now = clock.now().toISOString();
    if (delta > 0) {
      if (fromAssignedQty !== 0) {
        throw new ValidationError(
          "fromAssignedQty is only valid for negative expenditures.",
        );
      }
      repo.addToBalance(tx, key, delta, now);
    } else {
      const quantity = -delta;
      if (
        !Number.isSafeInteger(fromAssignedQty) ||
        fromAssignedQty < 0 ||
        fromAssignedQty > quantity
      ) {
        throw new ValidationError(
          "fromAssignedQty must be between 0 and the expended quantity.",
          { fromAssignedQty, quantity },
        );
      }
      const changes = repo.decrementGuarded(
        tx,
        key,
        quantity,
        fromAssignedQty,
        now,
      );
      if (changes === 0) {
        const current = getBalance(tx, key.baseId, key.equipmentTypeId);
        throw new InsufficientStockError(
          "Insufficient stock for this operation.",
          {
            baseId: key.baseId,
            equipmentTypeId: key.equipmentTypeId,
            requested: quantity,
            available: current.availableQty,
            onHand: current.onHandQty,
            assigned: current.assignedQty,
          },
        );
      }
    }
    return getBalance(tx, key.baseId, key.equipmentTypeId);
  }

  function postMovement(tx: Tx, input: PostMovementInput): MovementResult {
    const logger = createLogger();
    const { quantityDelta: delta } = input;
    if (!Number.isSafeInteger(delta) || delta === 0) {
      throw new ValidationError(
        "quantityDelta must be a non-zero safe integer.",
        { field: ["quantityDelta"] },
      );
    }
    if (!hasValidSign(input.kind, delta)) {
      throw new ValidationError(
        `quantityDelta has the wrong sign for ${input.kind}.`,
        { kind: input.kind, quantityDelta: delta },
      );
    }
    if (SOURCE_FOR_KIND[input.kind] !== input.sourceType) {
      throw new ValidationError(
        `sourceType ${input.sourceType} does not match kind ${input.kind}.`,
        { kind: input.kind, sourceType: input.sourceType },
      );
    }
    assertBusinessDate(input.occurredAt, clock);

    const equipmentType = requireActiveEquipment(tx, input.equipmentTypeId);
    requireActiveBase(tx, input.baseId);
    const serialized = equipmentType.trackingMode === "SERIALIZED";

    if (serialized) {
      if (!input.assetId) {
        throw new ValidationError(
          "assetId is required for serialized equipment.",
          { equipmentTypeId: input.equipmentTypeId },
        );
      }
      if (Math.abs(delta) !== 1) {
        throw new ValidationError(
          "Serialized movements must change exactly one unit.",
          { quantityDelta: delta },
        );
      }
    } else if (input.assetId) {
      throw new ValidationError(
        "assetId is only valid for serialized equipment.",
        { equipmentTypeId: input.equipmentTypeId },
      );
    }

    const fromAssignedQty = input.fromAssignedQty ?? 0;
    if (!Number.isSafeInteger(fromAssignedQty) || fromAssignedQty < 0) {
      throw new ValidationError(
        "fromAssignedQty must be a non-negative integer.",
        { field: ["fromAssignedQty"] },
      );
    }
    if (input.kind === "EXPENDITURE" && delta < 0) {
      if (fromAssignedQty > Math.abs(delta)) {
        throw new ValidationError(
          "fromAssignedQty cannot exceed the expended quantity.",
          { fromAssignedQty, quantity: Math.abs(delta) },
        );
      }
    } else if (fromAssignedQty !== 0) {
      throw new ValidationError(
        "fromAssignedQty is only valid for negative expenditures.",
        { kind: input.kind },
      );
    }

    if (serialized && input.assetId) {
      const asset = assetOps.requireAsset(
        tx,
        input.assetId,
        input.equipmentTypeId,
      );
      if (input.kind === "EXPENDITURE") {
        const expected = asset.status === "ASSIGNED" ? 1 : 0;
        if (fromAssignedQty !== expected) {
          throw new ValidationError(
            "fromAssignedQty does not match the asset status.",
            { fromAssignedQty, expected, assetStatus: asset.status },
          );
        }
      }
    }

    const dedupeKey = [
      input.sourceType,
      input.sourceId,
      input.kind,
      input.sourceLineId,
      input.assetId ?? "-",
    ].join(":");
    const movementId = newId();
    const recordedAt = clock.now().toISOString();
    try {
      repo.insertMovement(tx, {
        id: movementId,
        baseId: input.baseId,
        equipmentTypeId: input.equipmentTypeId,
        assetId: input.assetId ?? null,
        quantityDelta: delta,
        kind: input.kind,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceLineId: input.sourceLineId,
        dedupeKey,
        occurredAt: input.occurredAt,
        recordedAt,
        actorId: input.actorId,
      });
    } catch (error) {
      const { code, message } = error as {
        code?: unknown;
        message?: unknown;
      };
      if (
        typeof code === "string" &&
        code.startsWith("SQLITE_CONSTRAINT") &&
        typeof message === "string" &&
        message.includes("dedupe_key")
      ) {
        throw new DuplicateMovementError({
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          sourceLineId: input.sourceLineId,
        });
      }
      throw error;
    }

    const balance = applyBalanceDelta(
      tx,
      { baseId: input.baseId, equipmentTypeId: input.equipmentTypeId },
      delta,
      fromAssignedQty,
    );
    const assetStatus = input.assetId
      ? assetOps.applyMovementAssetTransition(tx, {
          assetId: input.assetId,
          equipmentTypeId: input.equipmentTypeId,
          baseId: input.baseId,
          kind: input.kind,
          quantityDelta: delta,
          fromAssignedQty,
          now: recordedAt,
        })
      : undefined;

    logger(
      "info",
      {
        movementId,
        kind: input.kind,
        baseId: input.baseId,
        equipmentTypeId: input.equipmentTypeId,
        quantityDelta: delta,
        balanceAfter: {
          onHandQty: balance.onHandQty,
          assignedQty: balance.assignedQty,
        },
      },
      "inventory.movement.posted",
    );

    return {
      movementId,
      balance,
      ...(assetStatus ? { assetStatus } : {}),
    };
  }

  function allocate(tx: Tx, input: AllocationInput): AllocationResult {
    const logger = createLogger();
    if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
      throw new ValidationError("quantity must be a positive integer.", {
        field: ["quantity"],
      });
    }
    const equipmentType = requireActiveEquipment(tx, input.equipmentTypeId);
    requireActiveBase(tx, input.baseId);
    const assetIds = input.assetIds ?? [];
    if (equipmentType.trackingMode === "SERIALIZED") {
      if (assetIds.length !== input.quantity) {
        throw new ValidationError(
          "assetIds must match quantity for serialized equipment.",
          { assetIds: assetIds.length, quantity: input.quantity },
        );
      }
    } else if (assetIds.length > 0) {
      throw new ValidationError(
        "assetIds are only valid for serialized equipment.",
        { equipmentTypeId: input.equipmentTypeId },
      );
    }

    const key = {
      baseId: input.baseId,
      equipmentTypeId: input.equipmentTypeId,
    };
    const now = clock.now().toISOString();
    const changes = repo.allocateGuarded(tx, key, input.quantity, now);
    if (changes === 0) {
      const balance = getBalance(tx, input.baseId, input.equipmentTypeId);
      throw new InsufficientStockError(
        "Insufficient stock for this operation.",
        {
          baseId: input.baseId,
          equipmentTypeId: input.equipmentTypeId,
          requested: input.quantity,
          available: balance.availableQty,
          onHand: balance.onHandQty,
          assigned: balance.assignedQty,
        },
      );
    }
    if (equipmentType.trackingMode === "SERIALIZED") {
      assetOps.allocateAssets(tx, {
        assetIds,
        baseId: input.baseId,
        equipmentTypeId: input.equipmentTypeId,
        now,
      });
    }
    const balance = getBalance(tx, input.baseId, input.equipmentTypeId);
    logger(
      "info",
      {
        assignmentItemId: input.assignmentItemId,
        baseId: input.baseId,
        equipmentTypeId: input.equipmentTypeId,
        quantity: input.quantity,
        assetIds,
      },
      "inventory.allocation.created",
    );
    return {
      assignedQty: balance.assignedQty,
      availableQty: balance.availableQty,
      assetIds,
    };
  }

  function release(tx: Tx, input: ReleaseInput): ReleaseResult {
    if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
      throw new ValidationError("quantity must be a positive integer.", {
        field: ["quantity"],
      });
    }
    const equipmentType = requireActiveEquipment(tx, input.equipmentTypeId);
    requireActiveBase(tx, input.baseId);
    const assetIds = input.assetIds ?? [];
    if (equipmentType.trackingMode === "SERIALIZED") {
      if (assetIds.length !== input.quantity) {
        throw new ValidationError(
          "assetIds must match quantity for serialized equipment.",
          { assetIds: assetIds.length, quantity: input.quantity },
        );
      }
    } else if (assetIds.length > 0) {
      throw new ValidationError(
        "assetIds are only valid for serialized equipment.",
        { equipmentTypeId: input.equipmentTypeId },
      );
    }

    const key = {
      baseId: input.baseId,
      equipmentTypeId: input.equipmentTypeId,
    };
    const now = clock.now().toISOString();
    const changes = repo.releaseGuarded(tx, key, input.quantity, now);
    if (changes === 0) {
      const balance = getBalance(tx, input.baseId, input.equipmentTypeId);
      throw new ConflictError("Cannot release more stock than is assigned.", {
        requested: input.quantity,
        assigned: balance.assignedQty,
      });
    }
    if (equipmentType.trackingMode === "SERIALIZED") {
      assetOps.releaseAssets(tx, {
        assetIds,
        baseId: input.baseId,
        equipmentTypeId: input.equipmentTypeId,
        now,
      });
    }
    const balance = getBalance(tx, input.baseId, input.equipmentTypeId);
    return {
      assignedQty: balance.assignedQty,
      availableQty: balance.availableQty,
      assetIds,
    };
  }

  function expend(tx: Tx, input: ExpendInput): ExpendResult {
    const quantity = input.quantity;
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new ValidationError("quantity must be a positive integer.", {
        field: ["quantity"],
      });
    }
    assertBusinessDate(input.occurredAt, clock);
    const equipmentType = requireActiveEquipment(tx, input.equipmentTypeId);
    requireActiveBase(tx, input.baseId);
    const assetIds = input.assetIds ?? [];
    let fromAssignedQty: number;
    let perAsset: Array<{ assetId: string; fromAssignedQty: number }> = [];

    if (equipmentType.trackingMode === "SERIALIZED") {
      if (assetIds.length !== quantity) {
        throw new ValidationError(
          "assetIds must match quantity for serialized equipment.",
          { assetIds: assetIds.length, quantity },
        );
      }
      const seen = new Set<string>();
      perAsset = assetIds.map((assetId) => {
        if (seen.has(assetId)) {
          throw new ValidationError("assetIds must be unique.", { assetId });
        }
        seen.add(assetId);
        const asset = assetOps.requireAsset(tx, assetId, input.equipmentTypeId);
        if (asset.status !== "IN_STOCK" && asset.status !== "ASSIGNED") {
          throw new ValidationError(
            "Only in-stock or assigned assets can be expended.",
            { assetId, assetStatus: asset.status },
          );
        }
        return {
          assetId,
          fromAssignedQty: asset.status === "ASSIGNED" ? 1 : 0,
        };
      });
      fromAssignedQty = perAsset.reduce(
        (sum, item) => sum + item.fromAssignedQty,
        0,
      );
      if (
        input.fromAssignedQty !== undefined &&
        input.fromAssignedQty !== fromAssignedQty
      ) {
        throw new ValidationError(
          "fromAssignedQty does not match assigned assets.",
          { fromAssignedQty: input.fromAssignedQty, derived: fromAssignedQty },
        );
      }
    } else {
      if (assetIds.length > 0) {
        throw new ValidationError(
          "assetIds are only valid for serialized equipment.",
          { equipmentTypeId: input.equipmentTypeId },
        );
      }
      fromAssignedQty = input.fromAssignedQty ?? 0;
      if (
        !Number.isSafeInteger(fromAssignedQty) ||
        fromAssignedQty < 0 ||
        fromAssignedQty > quantity
      ) {
        throw new ValidationError(
          "fromAssignedQty must be between 0 and the expended quantity.",
          { fromAssignedQty, quantity },
        );
      }
    }

    checkAvailable(tx, {
      baseId: input.baseId,
      equipmentTypeId: input.equipmentTypeId,
      quantity: quantity - fromAssignedQty,
      check: "AVAILABLE",
    });

    const movementIds: string[] = [];
    let balance = getBalance(tx, input.baseId, input.equipmentTypeId);
    const base = {
      baseId: input.baseId,
      equipmentTypeId: input.equipmentTypeId,
      kind: "EXPENDITURE" as const,
      sourceType: "EXPENDITURE" as const,
      sourceId: input.expenditureId,
      sourceLineId: input.sourceLineId,
      actorId: input.actorId,
      occurredAt: input.occurredAt,
    };

    if (equipmentType.trackingMode === "SERIALIZED") {
      for (const item of perAsset) {
        const result = postMovement(tx, {
          ...base,
          quantityDelta: -1,
          fromAssignedQty: item.fromAssignedQty,
          assetId: item.assetId,
        });
        movementIds.push(result.movementId);
        balance = result.balance;
      }
    } else {
      const result = postMovement(tx, {
        ...base,
        quantityDelta: -quantity,
        fromAssignedQty,
      });
      movementIds.push(result.movementId);
      balance = result.balance;
    }

    return { movementIds, balance };
  }

  function getInTransit(
    tx: Tx,
    filter: { baseId?: string; equipmentTypeId?: string; asOf?: string } = {},
  ): InTransitSummary {
    const asOf = filter.asOf ?? addDays(todayBusinessDate(clock), 1);
    if (!businessDateSchema.safeParse(asOf).success) {
      throw new ValidationError("asOf must be a business date (YYYY-MM-DD).", {
        field: ["asOf"],
      });
    }
    const rows = repo.inTransitRows(tx, asOf, {
      baseId: filter.baseId,
      equipmentTypeId: filter.equipmentTypeId,
    });
    return {
      rows,
      totalQty: rows.reduce((sum, row) => sum + row.outstandingQty, 0),
    };
  }

  function postAdjustment(tx: Tx, input: AdjustmentInput): AdjustmentResult {
    if (
      !Number.isSafeInteger(input.quantityDelta) ||
      input.quantityDelta === 0
    ) {
      throw new InvalidAdjustmentError(
        "quantityDelta must be a non-zero integer.",
        { field: ["quantityDelta"] },
      );
    }
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 500) {
      throw new InvalidAdjustmentError("reason must be 5 to 500 characters.", {
        field: ["reason"],
      });
    }
    const occurredAt = input.occurredAt ?? todayBusinessDate(clock);
    assertBusinessDate(
      occurredAt,
      clock,
      (message, details) => new InvalidAdjustmentError(message, details),
    );
    const equipmentType = requireActiveEquipment(tx, input.equipmentTypeId);
    requireActiveBase(tx, input.baseId);

    if (equipmentType.trackingMode === "SERIALIZED") {
      if (input.quantityDelta > 0) {
        throw new InvalidAdjustmentError(
          "Positive serialized adjustments are not allowed.",
          { equipmentTypeId: input.equipmentTypeId },
        );
      }
      if (input.quantityDelta !== -1) {
        throw new InvalidAdjustmentError(
          "Serialized adjustments must retire exactly one asset.",
          { quantityDelta: input.quantityDelta },
        );
      }
      if (!input.assetId) {
        throw new InvalidAdjustmentError(
          "assetId is required for serialized adjustments.",
          { equipmentTypeId: input.equipmentTypeId },
        );
      }
      const asset = assetOps.requireAsset(
        tx,
        input.assetId,
        input.equipmentTypeId,
      );
      if (asset.status !== "IN_STOCK") {
        throw new InvalidAdjustmentError(
          "Only in-stock assets can be retired.",
          { assetId: asset.id, assetStatus: asset.status },
        );
      }
      if (asset.baseId !== input.baseId) {
        throw new InvalidAdjustmentError(
          "The asset is not at the adjustment base.",
          { assetId: asset.id, baseId: input.baseId },
        );
      }
    } else if (input.assetId) {
      throw new InvalidAdjustmentError(
        "assetId is only valid for serialized equipment.",
        { equipmentTypeId: input.equipmentTypeId },
      );
    }

    const adjustmentId = newId();
    const createdAt = clock.now().toISOString();
    repo.insertAdjustment(tx, {
      id: adjustmentId,
      baseId: input.baseId,
      equipmentTypeId: input.equipmentTypeId,
      assetId: input.assetId ?? null,
      quantityDelta: input.quantityDelta,
      reason,
      occurredAt,
      actorId: input.actorId,
      createdAt,
    });

    const movement = postMovement(tx, {
      baseId: input.baseId,
      equipmentTypeId: input.equipmentTypeId,
      quantityDelta: input.quantityDelta,
      kind: "ADJUSTMENT",
      sourceType: "ADJUSTMENT",
      sourceId: adjustmentId,
      sourceLineId: adjustmentId,
      actorId: input.actorId,
      occurredAt,
      assetId: input.assetId ?? null,
    });

    const auditContext: AuditContext = {
      ...(deps.auditContext ?? systemAuditContext(newRequestId())),
      actorId: input.actorId,
    };
    deps.audit.record(
      tx,
      buildAuditEvent(auditContext, {
        action: "ADJUSTMENT_POSTED",
        entityType: "ADJUSTMENT",
        entityId: adjustmentId,
        baseId: input.baseId,
        before: null,
        after: {
          quantityDelta: input.quantityDelta,
          reason,
          assetId: input.assetId ?? null,
          onHandQty: movement.balance.onHandQty,
          assignedQty: movement.balance.assignedQty,
        },
      }),
    );

    return {
      adjustmentId,
      movementId: movement.movementId,
      balance: movement.balance,
    };
  }

  function reconcile(
    tx: Tx,
    options?: ReconciliationOptions,
  ): ReconciliationReport {
    return reconcileInternal(tx, deps, options);
  }

  function rebuildBalances(
    tx: Tx,
    options?: ReconciliationOptions,
  ): ReconciliationReport {
    return reconcileInternal(tx, deps, { ...options, repair: true });
  }

  return {
    postMovement,
    checkAvailable,
    allocate,
    release,
    expend,
    getBalance,
    getInTransit,
    postAdjustment,
    rebuildBalances,
    reconcile,
    registerAsset(tx, input) {
      return assetOps.registerAsset(tx, input, clock);
    },
    getAsset(tx, assetId) {
      return assetOps.getAsset(tx, assetId);
    },
  };
}
