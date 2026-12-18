import { type Clock, systemClock } from "@/lib/clock";
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { newId } from "@/lib/ids";
import {
  assertEntityScope,
  requireBaseScope,
} from "@/server/authorization/guards";
import { hasPermission } from "@/server/authorization/permissions";
import { inBaseScope } from "@/server/authorization/scope";
import type { Tx } from "@/server/db/tx";
import {
  type AuditService,
  buildAuditEvent,
} from "@/server/modules/audit/audit.service";
import type {
  AuditContext,
  AuditEvent,
  JsonValue,
} from "@/server/modules/audit/audit.types";
import {
  type InventoryService,
  type MovementResult,
  todayBusinessDate,
} from "@/server/modules/inventory/types";
import {
  type CatalogReader,
  type UserDirectory,
  catalogReader,
  userDirectory,
} from "./ports";
import * as repo from "./repository";
import { allowedActions } from "./state-machine";
import type {
  ActorRef,
  AllowedAction,
  BaseRef,
  CreateTransferInput,
  ListTransfersInput,
  NewTransferItemRow,
  TransferContext,
  TransferDetailDto,
  TransferItemDto,
  TransferItemInput,
  TransferItemRow,
  TransferRow,
  TransferService,
  TransferSummaryDto,
  TransferSummaryPage,
  UpdateDraftInput,
} from "./types";

/**
 * Transfer lifecycle service (LLD 06). Every method runs inside the
 * caller's `Tx`; the route owns the transaction boundary. Stock effects go
 * through `InventoryService` and audit through `AuditService`, never through
 * their tables.
 */

export interface TransferServiceDeps {
  inventory: InventoryService;
  audit: AuditService;
  clock?: Clock;
  catalog?: CatalogReader;
  users?: UserDirectory;
}

interface ValidatedItem {
  id: string;
  equipmentTypeId: string;
  quantity: number;
  assetIds: string[] | null;
}

interface PostedMovement {
  movementId: string;
  equipmentTypeId: string;
  assetId: string | null;
  assetStatus: string | null;
}

interface DtoCaches {
  bases: Map<string, BaseRef>;
}

function emptyCaches(): DtoCaches {
  return { bases: new Map() };
}

function parseAssetIds(row: TransferItemRow): string[] | null {
  if (row.assetIdsJson === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.assetIdsJson);
  } catch {
    parsed = null;
  }
  if (
    Array.isArray(parsed) &&
    parsed.every((value): value is string => typeof value === "string")
  ) {
    return parsed;
  }
  throw new ValidationError("Transfer item asset references are corrupt.", {
    transferItemId: row.id,
  });
}

function itemsAuditSnapshot(items: readonly TransferItemRow[]): JsonValue[] {
  return items.map((item) => ({
    equipmentTypeId: item.equipmentTypeId,
    quantity: item.quantity,
    assetIds: parseAssetIds(item),
  }));
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.startsWith("SQLITE_CONSTRAINT");
}

export function createTransferService(
  deps: TransferServiceDeps,
): TransferService {
  const clock = deps.clock ?? systemClock;
  const catalog = deps.catalog ?? catalogReader;
  const users = deps.users ?? userDirectory;

  const nowIso = (): string => clock.now().toISOString();
  const today = (): string => todayBusinessDate(clock);

  function requireTransfer(tx: Tx, id: string): TransferRow {
    const row = repo.findById(tx, id);
    if (!row)
      throw new NotFoundError("Transfer not found.", { transferId: id });
    return row;
  }

  /** Source OR destination visible; otherwise the row does not exist (404). */
  function assertVisible(ctx: TransferContext, row: TransferRow): void {
    if (
      !inBaseScope(ctx.scope, row.sourceBaseId) &&
      !inBaseScope(ctx.scope, row.destinationBaseId)
    ) {
      throw new NotFoundError("Transfer not found.", { transferId: row.id });
    }
  }

  function auditContext(ctx: TransferContext): AuditContext {
    return {
      actorId: ctx.user.id,
      correlationId: ctx.requestId,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    };
  }

  function recordAudit(
    ctx: TransferContext,
    tx: Tx,
    fields: Pick<
      AuditEvent,
      "action" | "entityType" | "entityId" | "baseId" | "before" | "after"
    >,
  ): void {
    deps.audit.record(tx, buildAuditEvent(auditContext(ctx), fields));
  }

  function baseRef(tx: Tx, baseId: string, caches: DtoCaches): BaseRef {
    const cached = caches.bases.get(baseId);
    if (cached) return cached;
    const row = catalog.getBase(tx, baseId);
    const ref: BaseRef = row
      ? { id: row.id, code: row.code, name: row.name }
      : { id: baseId, code: baseId.slice(0, 8).toUpperCase(), name: baseId };
    caches.bases.set(baseId, ref);
    return ref;
  }

  function actorRef(
    userId: string | null,
    names: Map<string, string>,
  ): ActorRef | null {
    if (userId === null) return null;
    return { id: userId, displayName: names.get(userId) ?? userId };
  }

  function toSummary(
    tx: Tx,
    row: TransferRow & { itemCount: number; totalQuantity: number },
    caches: DtoCaches,
  ): TransferSummaryDto {
    return {
      id: row.id,
      status: row.status,
      sourceBase: baseRef(tx, row.sourceBaseId, caches),
      destinationBase: baseRef(tx, row.destinationBaseId, caches),
      itemCount: row.itemCount,
      totalQuantity: row.totalQuantity,
      inTransitQuantity: row.status === "DISPATCHED" ? row.totalQuantity : 0,
      dispatchDate: row.dispatchDate,
      receiveDate: row.receiveDate,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      dispatchedAt: row.dispatchedAt,
      receivedAt: row.receivedAt,
      cancelledAt: row.cancelledAt,
      reversedAt: row.reversedAt,
    };
  }

  function actionHints(
    row: TransferRow,
    ctx: TransferContext,
  ): AllowedAction[] {
    const source = inBaseScope(ctx.scope, row.sourceBaseId);
    const destination = inBaseScope(ctx.scope, row.destinationBaseId);
    const role = ctx.user.role;
    return allowedActions(row.status, {
      edit: source && hasPermission(role, "transfer:update"),
      dispatch: source && hasPermission(role, "transfer:dispatch"),
      cancel: source && hasPermission(role, "transfer:cancel"),
      receive: destination && hasPermission(role, "transfer:receive"),
      reverse: source && hasPermission(role, "transfer:reverse"),
    });
  }

  function toDetail(
    tx: Tx,
    row: TransferRow,
    ctx: TransferContext,
    caches: DtoCaches,
  ): TransferDetailDto {
    const itemRows = repo.findItems(tx, row.id);
    const equipment = catalog.getEquipmentTypes(tx, [
      ...new Set(itemRows.map((item) => item.equipmentTypeId)),
    ]);
    const items: TransferItemDto[] = itemRows.map((item) => {
      const type = equipment.get(item.equipmentTypeId);
      return {
        id: item.id,
        equipmentTypeId: item.equipmentTypeId,
        equipmentTypeName: type?.name ?? item.equipmentTypeId,
        trackingMode: type?.trackingMode ?? "QUANTITY",
        quantity: item.quantity,
        assetIds: parseAssetIds(item),
      };
    });
    const actorIds = [
      row.createdBy,
      row.dispatchedBy,
      row.receivedBy,
      row.cancelledBy,
      row.reversedBy,
    ].filter((id): id is string => id !== null);
    const names = users.getDisplayNames(tx, actorIds);
    const summary = toSummary(
      tx,
      {
        ...row,
        itemCount: items.length,
        totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
      },
      caches,
    );
    const createdBy = actorRef(row.createdBy, names);
    if (!createdBy) {
      throw new NotFoundError("Transfer creator not found.", {
        transferId: row.id,
      });
    }
    return {
      ...summary,
      notes: row.notes,
      items,
      createdBy,
      dispatchedBy: actorRef(row.dispatchedBy, names),
      receivedBy: actorRef(row.receivedBy, names),
      cancelledBy: actorRef(row.cancelledBy, names),
      reversedBy: actorRef(row.reversedBy, names),
      allowedActions: actionHints(row, ctx),
    };
  }

  function readDetail(
    tx: Tx,
    id: string,
    ctx: TransferContext,
  ): TransferDetailDto {
    return toDetail(tx, requireTransfer(tx, id), ctx, emptyCaches());
  }

  /**
   * Validates lines against the catalog and, for serialized lines, the asset
   * registry: the asset must exist, match the line's equipment type and be
   * IN_STOCK at the source (LLD 06 §6, §4.2).
   */
  function validateItems(
    tx: Tx,
    sourceBaseId: string,
    inputs: readonly TransferItemInput[],
  ): ValidatedItem[] {
    if (inputs.length === 0) {
      throw new ValidationError("At least one item is required.", {
        field: ["items"],
      });
    }
    const seen = new Set<string>();
    return inputs.map((input) => {
      if (seen.has(input.equipmentTypeId)) {
        throw new ValidationError("Duplicate equipment type in items.", {
          equipmentTypeId: input.equipmentTypeId,
        });
      }
      seen.add(input.equipmentTypeId);
      const type = catalog.requireActiveEquipmentType(
        tx,
        input.equipmentTypeId,
      );

      if (type.trackingMode === "SERIALIZED") {
        if (!input.assetIds || input.assetIds.length === 0) {
          throw new ValidationError(
            "assetIds are required for serialized equipment.",
            { equipmentTypeId: type.id, field: ["items"] },
          );
        }
        if (input.quantity !== undefined) {
          throw new ValidationError(
            "quantity is not allowed for serialized equipment; it equals the asset count.",
            { equipmentTypeId: type.id },
          );
        }
        if (new Set(input.assetIds).size !== input.assetIds.length) {
          throw new ValidationError("assetIds must be unique.", {
            equipmentTypeId: type.id,
          });
        }
        for (const assetId of input.assetIds) {
          const asset = deps.inventory.getAsset(tx, assetId);
          if (!asset) {
            throw new ValidationError("Asset not found.", { assetId });
          }
          if (asset.equipmentTypeId !== type.id) {
            throw new ValidationError(
              "Asset does not match the line's equipment type.",
              { assetId, equipmentTypeId: type.id },
            );
          }
          if (asset.status !== "IN_STOCK" || asset.baseId !== sourceBaseId) {
            throw new ValidationError(
              "Serialized asset must be in stock at the source base.",
              {
                assetId,
                assetStatus: asset.status,
                baseId: asset.baseId,
              },
            );
          }
        }
        return {
          id: newId(),
          equipmentTypeId: type.id,
          quantity: input.assetIds.length,
          assetIds: [...input.assetIds],
        };
      }

      if (input.quantity === undefined) {
        throw new ValidationError(
          "quantity is required for quantity-tracked equipment.",
          { equipmentTypeId: type.id, field: ["items"] },
        );
      }
      if (input.assetIds !== undefined) {
        throw new ValidationError(
          "assetIds are only valid for serialized equipment.",
          { equipmentTypeId: type.id },
        );
      }
      return {
        id: newId(),
        equipmentTypeId: type.id,
        quantity: input.quantity,
        assetIds: null,
      };
    });
  }

  function toItemRows(
    transferId: string,
    items: readonly ValidatedItem[],
  ): NewTransferItemRow[] {
    return items.map((item) => ({
      id: item.id,
      transferId,
      equipmentTypeId: item.equipmentTypeId,
      quantity: item.quantity,
      assetIdsJson: item.assetIds ? JSON.stringify(item.assetIds) : null,
    }));
  }

  function create(
    tx: Tx,
    input: CreateTransferInput,
    ctx: TransferContext,
  ): TransferDetailDto {
    if (input.sourceBaseId === input.destinationBaseId) {
      throw new ValidationError(
        "sourceBaseId and destinationBaseId must differ.",
        { field: ["destinationBaseId"] },
      );
    }
    requireBaseScope(ctx, input.sourceBaseId);
    const source = catalog.requireActiveBase(tx, input.sourceBaseId);
    catalog.requireActiveBase(tx, input.destinationBaseId);
    const items = validateItems(tx, source.id, input.items);

    const timestamp = nowIso();
    const id = newId();
    try {
      repo.insert(tx, {
        id,
        sourceBaseId: input.sourceBaseId,
        destinationBaseId: input.destinationBaseId,
        status: "DRAFT",
        notes: input.notes ?? null,
        version: 1,
        clientOperationId: input.clientOperationId ?? null,
        createdAt: timestamp,
        updatedAt: timestamp,
        createdBy: ctx.user.id,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError("This operation was already applied.", {
          clientOperationId: input.clientOperationId ?? null,
        });
      }
      throw error;
    }
    repo.insertItems(tx, toItemRows(id, items));

    recordAudit(ctx, tx, {
      action: "TRANSFER_CREATED",
      entityType: "TRANSFER",
      entityId: id,
      baseId: source.id,
      before: null,
      after: {
        status: "DRAFT",
        sourceBaseId: input.sourceBaseId,
        destinationBaseId: input.destinationBaseId,
        items: items.map((item) => ({
          equipmentTypeId: item.equipmentTypeId,
          quantity: item.quantity,
          assetIds: item.assetIds,
        })),
      },
    });

    return readDetail(tx, id, ctx);
  }

  function updateDraft(
    tx: Tx,
    id: string,
    input: UpdateDraftInput,
    ctx: TransferContext,
  ): TransferDetailDto {
    const before = requireTransfer(tx, id);
    assertEntityScope(ctx, before.sourceBaseId);
    if (before.status !== "DRAFT") {
      throw new InvalidTransitionError("Only a draft transfer can be edited.", {
        currentStatus: before.status,
      });
    }
    if (input.destinationBaseId !== undefined) {
      if (input.destinationBaseId === before.sourceBaseId) {
        throw new ValidationError(
          "sourceBaseId and destinationBaseId must differ.",
          { field: ["destinationBaseId"] },
        );
      }
      catalog.requireActiveBase(tx, input.destinationBaseId);
    }
    const items =
      input.items !== undefined
        ? validateItems(tx, before.sourceBaseId, input.items)
        : undefined;
    const beforeItems = repo.findItems(tx, id);

    const timestamp = nowIso();
    const patch: repo.DraftPatch = { updatedAt: timestamp };
    if (input.destinationBaseId !== undefined) {
      patch.destinationBaseId = input.destinationBaseId;
    }
    if (input.notes !== undefined) {
      patch.notes = input.notes;
    }

    const changes = repo.updateDraft(tx, id, input.version, patch);
    if (changes !== 1) {
      const current = requireTransfer(tx, id);
      if (current.status !== "DRAFT") {
        throw new InvalidTransitionError(
          "Only a draft transfer can be edited.",
          { currentStatus: current.status },
        );
      }
      throw new ConflictError("The transfer was modified by another request.", {
        expectedVersion: input.version,
        currentVersion: current.version,
      });
    }

    if (items !== undefined) {
      repo.deleteItems(tx, id);
      repo.insertItems(tx, toItemRows(id, items));
    }

    const after = requireTransfer(tx, id);
    recordAudit(ctx, tx, {
      action: "TRANSFER_UPDATED",
      entityType: "TRANSFER",
      entityId: id,
      baseId: before.sourceBaseId,
      before: {
        status: before.status,
        version: before.version,
        items: itemsAuditSnapshot(beforeItems),
      },
      after: {
        status: after.status,
        version: after.version,
        items: itemsAuditSnapshot(repo.findItems(tx, id)),
      },
    });

    return readDetail(tx, id, ctx);
  }

  function toPostedMovement(
    result: MovementResult,
    equipmentTypeId: string,
    assetId: string | null,
  ): PostedMovement {
    return {
      movementId: result.movementId,
      equipmentTypeId,
      assetId,
      assetStatus: result.assetStatus ?? null,
    };
  }

  function movementsAuditSnapshot(
    posted: readonly PostedMovement[],
  ): JsonValue[] {
    return posted.map((movement) => ({
      movementId: movement.movementId,
      equipmentTypeId: movement.equipmentTypeId,
      assetId: movement.assetId,
      assetStatus: movement.assetStatus,
    }));
  }

  /**
   * Posts one transfer line, once per asset for serialized lines and once
   * with the signed line quantity otherwise. `sourceLineId` is the transfer
   * item ID, so LLD 04's dedupe key is distinct per line and asset.
   */
  function postLine(
    tx: Tx,
    input: {
      transfer: TransferRow;
      line: TransferItemRow;
      baseId: string;
      date: string;
      actorId: string;
      direction: "out" | "in";
    },
  ): PostedMovement[] {
    const { transfer, line } = input;
    const common = {
      baseId: input.baseId,
      equipmentTypeId: line.equipmentTypeId,
      kind:
        input.direction === "out"
          ? ("TRANSFER_OUT" as const)
          : ("TRANSFER_IN" as const),
      sourceType: "TRANSFER" as const,
      sourceId: transfer.id,
      sourceLineId: line.id,
      actorId: input.actorId,
      occurredAt: input.date,
    };
    const assetIds = parseAssetIds(line);

    if (assetIds !== null) {
      if (assetIds.length !== line.quantity) {
        throw new ValidationError(
          "Serialized transfer line quantity does not match its assets.",
          { transferItemId: line.id },
        );
      }
      return assetIds.map((assetId) => {
        const result = deps.inventory.postMovement(tx, {
          ...common,
          quantityDelta: input.direction === "out" ? -1 : 1,
          assetId,
        });
        return toPostedMovement(result, line.equipmentTypeId, assetId);
      });
    }

    const result = deps.inventory.postMovement(tx, {
      ...common,
      quantityDelta: input.direction === "out" ? -line.quantity : line.quantity,
    });
    return [toPostedMovement(result, line.equipmentTypeId, null)];
  }

  function dispatch(
    tx: Tx,
    id: string,
    input: { dispatchDate?: string },
    ctx: TransferContext,
  ): TransferDetailDto {
    const row = requireTransfer(tx, id);
    assertEntityScope(ctx, row.sourceBaseId);
    const items = repo.findItems(tx, id);
    if (items.length === 0) {
      throw new ValidationError("Transfer has no items.", { transferId: id });
    }
    const date = input.dispatchDate ?? today();
    if (date > today() || date < row.createdAt.slice(0, 10)) {
      throw new ValidationError(
        "dispatchDate must be between the transfer date and today.",
        { field: ["dispatchDate"], dispatchDate: date },
      );
    }

    const timestamp = nowIso();
    const changes = repo.transition(tx, id, "DRAFT", "DISPATCHED", {
      dispatchDate: date,
      dispatchedAt: timestamp,
      dispatchedBy: ctx.user.id,
      updatedAt: timestamp,
    });
    if (changes !== 1) {
      throw new InvalidTransitionError(
        "The transfer is not in a state that allows dispatch.",
        { currentStatus: row.status },
      );
    }

    // Check every line before writing any movement.
    for (const line of items) {
      deps.inventory.checkAvailable(tx, {
        baseId: row.sourceBaseId,
        equipmentTypeId: line.equipmentTypeId,
        quantity: line.quantity,
        check: "AVAILABLE",
      });
    }

    const posted = items.flatMap((line) =>
      postLine(tx, {
        transfer: row,
        line,
        baseId: row.sourceBaseId,
        date,
        actorId: ctx.user.id,
        direction: "out",
      }),
    );

    recordAudit(ctx, tx, {
      action: "TRANSFER_DISPATCHED",
      entityType: "TRANSFER",
      entityId: id,
      baseId: row.sourceBaseId,
      before: { status: "DRAFT" },
      after: {
        status: "DISPATCHED",
        dispatchDate: date,
        dispatchedAt: timestamp,
        dispatchedBy: ctx.user.id,
        movements: movementsAuditSnapshot(posted),
      },
    });

    return readDetail(tx, id, ctx);
  }

  function receive(
    tx: Tx,
    id: string,
    input: { receiveDate?: string },
    ctx: TransferContext,
  ): TransferDetailDto {
    const row = requireTransfer(tx, id);
    assertEntityScope(ctx, row.destinationBaseId);
    const date = input.receiveDate ?? today();
    if (row.status === "DISPATCHED") {
      if (row.dispatchDate !== null && date < row.dispatchDate) {
        throw new ValidationError(
          "receiveDate must not be earlier than dispatchDate.",
          {
            field: ["receiveDate"],
            dispatchDate: row.dispatchDate,
            receiveDate: date,
          },
        );
      }
      if (date > today()) {
        throw new ValidationError("receiveDate must not be in the future.", {
          field: ["receiveDate"],
          receiveDate: date,
        });
      }
    }

    const timestamp = nowIso();
    const changes = repo.transition(tx, id, "DISPATCHED", "RECEIVED", {
      receiveDate: date,
      receivedAt: timestamp,
      receivedBy: ctx.user.id,
      updatedAt: timestamp,
    });
    if (changes !== 1) {
      throw new InvalidTransitionError(
        "The transfer is not in a state that allows receipt.",
        { currentStatus: row.status },
      );
    }

    const posted = repo.findItems(tx, id).flatMap((line) =>
      postLine(tx, {
        transfer: row,
        line,
        baseId: row.destinationBaseId,
        date,
        actorId: ctx.user.id,
        direction: "in",
      }),
    );

    recordAudit(ctx, tx, {
      action: "TRANSFER_RECEIVED",
      entityType: "TRANSFER",
      entityId: id,
      baseId: row.destinationBaseId,
      before: { status: "DISPATCHED" },
      after: {
        status: "RECEIVED",
        receiveDate: date,
        receivedAt: timestamp,
        receivedBy: ctx.user.id,
        movements: movementsAuditSnapshot(posted),
      },
    });

    return readDetail(tx, id, ctx);
  }

  function cancel(
    tx: Tx,
    id: string,
    input: { reason?: string },
    ctx: TransferContext,
  ): TransferDetailDto {
    const row = requireTransfer(tx, id);
    assertEntityScope(ctx, row.sourceBaseId);
    const timestamp = nowIso();
    const changes = repo.transition(tx, id, "DRAFT", "CANCELLED", {
      cancelledAt: timestamp,
      cancelledBy: ctx.user.id,
      updatedAt: timestamp,
    });
    if (changes !== 1) {
      throw new InvalidTransitionError(
        "Only a draft transfer can be cancelled.",
        { currentStatus: row.status },
      );
    }

    recordAudit(ctx, tx, {
      action: "TRANSFER_CANCELLED",
      entityType: "TRANSFER",
      entityId: id,
      baseId: row.sourceBaseId,
      before: { status: "DRAFT" },
      after: {
        status: "CANCELLED",
        cancelledAt: timestamp,
        cancelledBy: ctx.user.id,
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
      },
    });

    return readDetail(tx, id, ctx);
  }

  function reverse(
    tx: Tx,
    id: string,
    input: { reason: string },
    ctx: TransferContext,
  ): TransferDetailDto {
    const row = requireTransfer(tx, id);
    if (ctx.user.role !== "ADMIN") {
      throw new ForbiddenError();
    }
    assertEntityScope(ctx, row.sourceBaseId);

    const timestamp = nowIso();
    const changes = repo.transition(tx, id, "DISPATCHED", "REVERSED", {
      reversedAt: timestamp,
      reversedBy: ctx.user.id,
      updatedAt: timestamp,
    });
    if (changes !== 1) {
      throw new InvalidTransitionError(
        "The transfer is not in a state that allows reversal.",
        { currentStatus: row.status },
      );
    }

    const date = today();
    const posted = repo.findItems(tx, id).flatMap((line) =>
      postLine(tx, {
        transfer: row,
        line,
        baseId: row.sourceBaseId,
        date,
        actorId: ctx.user.id,
        direction: "in",
      }),
    );

    recordAudit(ctx, tx, {
      action: "TRANSFER_REVERSED",
      entityType: "TRANSFER",
      entityId: id,
      baseId: row.sourceBaseId,
      before: { status: "DISPATCHED" },
      after: {
        status: "REVERSED",
        reversedAt: timestamp,
        reversedBy: ctx.user.id,
        movements: movementsAuditSnapshot(posted),
        reason: input.reason,
      },
    });

    return readDetail(tx, id, ctx);
  }

  function get(tx: Tx, id: string, ctx: TransferContext): TransferDetailDto {
    const row = requireTransfer(tx, id);
    assertVisible(ctx, row);
    return toDetail(tx, row, ctx, emptyCaches());
  }

  function list(
    tx: Tx,
    filter: ListTransfersInput,
    ctx: TransferContext,
  ): TransferSummaryPage {
    if (filter.baseId !== undefined) {
      requireBaseScope(ctx, filter.baseId);
    }
    const normalized = repo.normalizeListFilter(filter);
    const baseIds = ctx.scope.kind === "all" ? "ALL" : [...ctx.scope.baseIds];
    const page = repo.list(tx, normalized, baseIds);
    const caches = emptyCaches();
    return {
      items: page.rows.map((row) => toSummary(tx, row, caches)),
      meta: {
        page: normalized.page,
        pageSize: normalized.pageSize,
        total: page.total,
        inTransitQuantity: page.inTransitQuantity,
      },
    };
  }

  return {
    create,
    updateDraft,
    dispatch,
    receive,
    cancel,
    reverse,
    get,
    list,
  };
}
