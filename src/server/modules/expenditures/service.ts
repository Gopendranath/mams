import { type Clock, systemClock } from "@/lib/clock";
import {
  ConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { newId } from "@/lib/ids";
import { pageMeta } from "@/lib/pagination";
import { businessDateSchema } from "@/lib/validation";
import {
  assertEntityScope,
  requireBaseScope,
  requirePermission,
} from "@/server/authorization/guards";
import { baseScopeFilter } from "@/server/authorization/scope";
import type { AuthContext } from "@/server/authorization/types";
import { withReadTransaction, type Tx } from "@/server/db/tx";
import {
  auditService,
  buildAuditEvent,
  type AuditService,
} from "@/server/modules/audit/audit.service";
import type { AuditContext } from "@/server/modules/audit/audit.types";
import { catalogPort } from "@/server/modules/assignments/ports";
import { createAssignmentService } from "@/server/modules/assignments/service";
import type {
  AssignmentService,
  CommandOptions,
} from "@/server/modules/assignments/types";
import { createInventoryService } from "@/server/modules/inventory/service";
import {
  type InventoryService,
  type TrackingMode,
  todayBusinessDate,
} from "@/server/modules/inventory/types";
import { toClientOperationId } from "@/server/modules/platform/idempotency/service";
import * as repo from "./repository";
import type {
  CreateExpenditureInput,
  ExpenditureDto,
  ExpenditureListQuery,
  ExpenditureService,
} from "./types";

export interface ExpenditureServiceDeps {
  clock: Clock;
  inventory: InventoryService;
  assignments: AssignmentService;
  audit: AuditService;
}

interface PlanEntry {
  equipmentTypeId: string;
  quantity: number;
  assetId: string | null;
  assignmentId: string | null;
  assignmentItemId: string | null;
  trackingMode: TrackingMode;
  /** Quantity consumed from assigned stock; 0 for available stock. */
  fromAssignedQty: number;
}

interface InsertedEntry extends PlanEntry {
  expenditureItemId: string;
}

function auditContextOf(ctx: AuthContext): AuditContext {
  return {
    actorId: ctx.user.id,
    correlationId: ctx.requestId,
    ipAddress: ctx.ipAddress ?? null,
    userAgent: ctx.userAgent ?? null,
  };
}

function isUniqueViolationOn(error: unknown, column: string): boolean {
  const { code, message } = error as { code?: unknown; message?: unknown };
  return (
    typeof code === "string" &&
    code.startsWith("SQLITE_CONSTRAINT") &&
    typeof message === "string" &&
    message.includes(column)
  );
}

function loadDto(
  executor: repo.DbExecutor,
  expenditureId: string,
): ExpenditureDto {
  const header = repo.findExpenditureById(executor, expenditureId);
  if (!header) {
    throw new NotFoundError("Expenditure not found.", { expenditureId });
  }
  return {
    id: header.id,
    baseId: header.baseId,
    expendedAt: header.expendedAt,
    reason: header.reason,
    notes: header.notes,
    items: repo.findExpenditureItems(executor, expenditureId).map((item) => ({
      id: item.id,
      equipmentTypeId: item.equipmentTypeId,
      quantity: item.quantity,
      assetId: item.assetId,
      assignmentItemId: item.assignmentItemId,
    })),
    recordedById: header.recordedById,
    createdAt: header.createdAt,
  };
}

/**
 * Expenditures (LLD 07): terminal consumption documents. Balance effects go
 * through `InventoryService.expend` exactly once per line; assignment
 * settlement goes through `AssignmentService.applyExpenditure`.
 */
export function createExpenditureService(
  deps: ExpenditureServiceDeps,
): ExpenditureService {
  const { clock, inventory, assignments, audit } = deps;

  function buildPlan(tx: Tx, input: CreateExpenditureInput): PlanEntry[] {
    const plan: PlanEntry[] = [];
    const seenAssignmentItems = new Set<string>();
    const seenAvailableTypes = new Set<string>();

    for (const line of input.items) {
      const equipmentType = catalogPort.requireEquipmentType(
        tx,
        line.equipmentTypeId,
      );
      const trackingMode = equipmentType.trackingMode;

      if (line.assignmentItemId) {
        if (seenAssignmentItems.has(line.assignmentItemId)) {
          throw new ValidationError(
            "Each assignment item may appear only once.",
            { assignmentItemId: line.assignmentItemId },
          );
        }
        seenAssignmentItems.add(line.assignmentItemId);
        const snapshot = assignments.inspectForExpenditure(
          tx,
          input.baseId,
          line,
        );
        if (trackingMode === "SERIALIZED") {
          if (line.quantity !== 1) {
            throw new ValidationError(
              "Serialized items expend exactly one asset.",
              { quantity: line.quantity },
            );
          }
          if (snapshot.assetId === null) {
            throw new ValidationError(
              "The assignment item has no asset to expend.",
              { assignmentItemId: line.assignmentItemId },
            );
          }
          const asset = inventory.getAsset(tx, snapshot.assetId);
          if (asset?.status !== "ASSIGNED") {
            throw new InvalidTransitionError(
              "The assigned asset is not in the expected state.",
              {
                assetId: snapshot.assetId,
                fromStatus: asset?.status ?? null,
                operation: "EXPENDITURE",
              },
            );
          }
          plan.push({
            equipmentTypeId: snapshot.equipmentTypeId,
            quantity: 1,
            assetId: snapshot.assetId,
            assignmentId: snapshot.assignmentId,
            assignmentItemId: snapshot.assignmentItemId,
            trackingMode,
            fromAssignedQty: 0,
          });
        } else {
          if (line.assetId !== undefined) {
            throw new ValidationError(
              "assetId is only valid for serialized equipment.",
              { equipmentTypeId: line.equipmentTypeId },
            );
          }
          plan.push({
            equipmentTypeId: snapshot.equipmentTypeId,
            quantity: line.quantity,
            assetId: null,
            assignmentId: snapshot.assignmentId,
            assignmentItemId: snapshot.assignmentItemId,
            trackingMode,
            fromAssignedQty: line.quantity,
          });
        }
        continue;
      }

      if (trackingMode === "SERIALIZED") {
        if (!line.assetId) {
          throw new ValidationError(
            "assetId is required for serialized equipment.",
            { equipmentTypeId: line.equipmentTypeId },
          );
        }
        if (line.quantity !== 1) {
          throw new ValidationError(
            "Serialized expenditure quantity must be 1.",
            { quantity: line.quantity },
          );
        }
        const asset = inventory.getAsset(tx, line.assetId);
        if (
          !asset ||
          asset.equipmentTypeId !== line.equipmentTypeId ||
          asset.baseId !== input.baseId
        ) {
          throw new NotFoundError("Asset not found at this base.", {
            assetId: line.assetId,
          });
        }
        if (asset.status !== "IN_STOCK") {
          throw new InvalidTransitionError(
            "Only in-stock assets can be expended without an assignment.",
            {
              assetId: line.assetId,
              fromStatus: asset.status,
              operation: "EXPENDITURE",
            },
          );
        }
        plan.push({
          equipmentTypeId: line.equipmentTypeId,
          quantity: 1,
          assetId: line.assetId,
          assignmentId: null,
          assignmentItemId: null,
          trackingMode,
          fromAssignedQty: 0,
        });
      } else {
        if (line.assetId !== undefined) {
          throw new ValidationError(
            "assetId is only valid for serialized equipment.",
            { equipmentTypeId: line.equipmentTypeId },
          );
        }
        if (seenAvailableTypes.has(line.equipmentTypeId)) {
          throw new ValidationError(
            "Available stock of one equipment type may appear once.",
            { equipmentTypeId: line.equipmentTypeId },
          );
        }
        seenAvailableTypes.add(line.equipmentTypeId);
        plan.push({
          equipmentTypeId: line.equipmentTypeId,
          quantity: line.quantity,
          assetId: null,
          assignmentId: null,
          assignmentItemId: null,
          trackingMode,
          fromAssignedQty: 0,
        });
      }
    }
    return plan;
  }

  function create(
    tx: Tx,
    ctx: AuthContext,
    input: CreateExpenditureInput,
    options: CommandOptions,
  ) {
    requirePermission(ctx, "expenditure:create");
    requireBaseScope(ctx, input.baseId);
    catalogPort.requireActiveBase(tx, input.baseId);
    if (!businessDateSchema.safeParse(input.expendedAt).success) {
      throw new ValidationError("expendedAt must be a real business date.", {
        field: ["expendedAt"],
      });
    }
    if (input.expendedAt > todayBusinessDate(clock)) {
      throw new ValidationError("expendedAt must not be in the future.", {
        field: ["expendedAt"],
      });
    }

    const plan = buildPlan(tx, input);
    const now = clock.now().toISOString();
    const expenditureId = newId();
    const clientOperationId = toClientOperationId(
      ctx.user.id,
      options.idempotencyKey,
    );

    try {
      repo.insertExpenditure(tx, {
        id: expenditureId,
        baseId: input.baseId,
        expendedAt: input.expendedAt,
        reason: input.reason,
        notes: input.notes ?? null,
        clientOperationId,
        recordedById: ctx.user.id,
        createdAt: now,
      });
    } catch (error) {
      if (isUniqueViolationOn(error, "expenditures.client_operation_id")) {
        throw new ConflictError("This operation was already recorded.", {
          clientOperationId,
        });
      }
      throw error;
    }

    const inserted: InsertedEntry[] = [];
    for (const entry of plan) {
      const expenditureItemId = newId();
      repo.insertExpenditureItem(tx, {
        id: expenditureItemId,
        expenditureId,
        equipmentTypeId: entry.equipmentTypeId,
        quantity: entry.quantity,
        assetId: entry.assetId,
        assignmentItemId: entry.assignmentItemId,
        createdAt: now,
      });
      inserted.push({ ...entry, expenditureItemId });
    }

    // Exactly one `expend` per line: it is the only expenditure balance
    // writer. Never postMovement plus a second consume step.
    for (const entry of inserted) {
      inventory.expend(tx, {
        baseId: input.baseId,
        equipmentTypeId: entry.equipmentTypeId,
        quantity: entry.quantity,
        ...(entry.trackingMode === "QUANTITY"
          ? { fromAssignedQty: entry.fromAssignedQty }
          : {}),
        expenditureId,
        sourceLineId: entry.expenditureItemId,
        actorId: ctx.user.id,
        occurredAt: input.expendedAt,
        ...(entry.assetId ? { assetIds: [entry.assetId] } : {}),
      });
    }

    const assignedEntries = inserted.filter(
      (entry) => entry.assignmentItemId !== null && entry.assignmentId !== null,
    );
    if (assignedEntries.length > 0) {
      assignments.applyExpenditure(tx, {
        items: assignedEntries.map((entry) => ({
          assignmentId: entry.assignmentId as string,
          assignmentItemId: entry.assignmentItemId as string,
          equipmentTypeId: entry.equipmentTypeId,
          quantity: entry.quantity,
          assetId: entry.assetId,
        })),
      });
    }

    const dto = loadDto(tx, expenditureId);
    const assignmentIds = new Set(
      inserted
        .map((entry) => entry.assignmentId)
        .filter((value): value is string => value !== null),
    );
    audit.record(
      tx,
      buildAuditEvent(auditContextOf(ctx), {
        action: "EXPENDITURE_RECORDED",
        entityType: "EXPENDITURE",
        entityId: expenditureId,
        baseId: input.baseId,
        before: null,
        after: {
          reason: dto.reason,
          items: dto.items.map((item) => ({
            id: item.id,
            equipmentTypeId: item.equipmentTypeId,
            quantity: item.quantity,
            assetId: item.assetId,
            assignmentItemId: item.assignmentItemId,
          })),
          ...(assignmentIds.size === 1
            ? { assignmentId: [...assignmentIds][0] as string }
            : {}),
        },
      }),
    );

    return { status: 201 as const, body: dto };
  }

  return {
    create,
    async getById(ctx, expenditureId) {
      return withReadTransaction((tx) => {
        const header = repo.findExpenditureById(tx, expenditureId);
        if (!header) {
          throw new NotFoundError("Expenditure not found.", { expenditureId });
        }
        assertEntityScope(ctx, header.baseId);
        return loadDto(tx, expenditureId);
      });
    },
    async list(ctx, query: ExpenditureListQuery) {
      const scope = baseScopeFilter(ctx);
      const baseIds = scope.kind === "all" ? "ALL" : scope.baseIds;
      const page = withReadTransaction((tx) =>
        repo.listExpenditures(tx, query, baseIds),
      );
      return {
        items: page.rows,
        meta: pageMeta(page.total, query),
      };
    },
  };
}

/** Default wiring for route handlers. */
export function getExpenditureService(): ExpenditureService {
  const inventory = createInventoryService({
    clock: systemClock,
    audit: auditService,
  });
  return createExpenditureService({
    clock: systemClock,
    inventory,
    assignments: createAssignmentService({
      clock: systemClock,
      inventory,
      audit: auditService,
    }),
    audit: auditService,
  });
}
