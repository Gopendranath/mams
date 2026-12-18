import { type Clock, systemClock } from "@/lib/clock";
import {
  ConflictError,
  InsufficientStockError,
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
import { getDb } from "@/server/db";
import { withReadTransaction, type Tx } from "@/server/db/tx";
import {
  auditService,
  buildAuditEvent,
  type AuditService,
} from "@/server/modules/audit/audit.service";
import type { AuditContext } from "@/server/modules/audit/audit.types";
import { createInventoryService } from "@/server/modules/inventory/service";
import {
  type InventoryService,
  todayBusinessDate,
} from "@/server/modules/inventory/types";
import { toClientOperationId } from "@/server/modules/platform/idempotency/service";
import { catalogPort } from "./ports";
import * as repo from "./repository";
import { projectAssignmentStatus } from "./status";
import type {
  AssignedAtRow,
  CommandOptions,
  AssignmentConsumptionPlan,
  AssignmentConsumptionSnapshot,
  AssignmentClosureResult,
  AssignmentDto,
  AssignmentItemDto,
  AssignmentListQuery,
  AssignmentService,
  CreateAssignmentInput,
  OutstandingTotalRow,
  ReturnAssignmentInput,
} from "./types";

export interface AssignmentServiceDeps {
  clock: Clock;
  inventory: InventoryService;
  audit: AuditService;
}

interface NormalizedLine {
  equipmentTypeId: string;
  quantity: number;
  assetId: string | null;
}

function auditContextOf(ctx: AuthContext): AuditContext {
  return {
    actorId: ctx.user.id,
    correlationId: ctx.requestId,
    ipAddress: ctx.ipAddress ?? null,
    userAgent: ctx.userAgent ?? null,
  };
}

function assertBusinessDateNotFuture(
  value: string,
  clock: Clock,
  field: string,
): void {
  if (!businessDateSchema.safeParse(value).success) {
    throw new ValidationError(`${field} must be a real business date.`, {
      field: [field],
    });
  }
  if (value > todayBusinessDate(clock)) {
    throw new ValidationError(`${field} must not be in the future.`, {
      field: [field],
    });
  }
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

function toItemDto(row: repo.AssignmentItemRow): AssignmentItemDto {
  return {
    id: row.id,
    equipmentTypeId: row.equipmentTypeId,
    assetId: row.assetId,
    quantity: row.quantity,
    returnedQty: row.returnedQty,
    expendedQty: row.expendedQty,
    outstandingQty: row.quantity - row.returnedQty - row.expendedQty,
  };
}

function loadDto(
  executor: repo.DbExecutor,
  assignmentId: string,
): AssignmentDto {
  const header = repo.findHeaderById(executor, assignmentId);
  if (!header) {
    throw new NotFoundError("Assignment not found.", { assignmentId });
  }
  const items = repo
    .findItemsByAssignment(executor, assignmentId)
    .map(toItemDto);
  return {
    id: header.id,
    baseId: header.baseId,
    assignee: {
      name: header.assigneeName,
      serviceNumber: header.assigneeServiceNumber,
      rank: header.assigneeRank,
      unit: header.assigneeUnit,
    },
    assignedAt: header.assignedAt,
    status: header.status,
    notes: header.notes,
    items,
    returns: repo.findReturnEvents(executor, assignmentId),
    createdById: header.createdById,
    createdAt: header.createdAt,
    updatedAt: header.updatedAt,
    closedAt: header.closedAt,
  };
}

/**
 * Read model: current outstanding assignment quantity per
 * `(base, equipment type)`. Exported for LLD 04 reconciliation and LLD 08.
 */
export function getOutstandingTotals(
  tx: Tx,
  filter: { baseId?: string; equipmentTypeId?: string } = {},
): OutstandingTotalRow[] {
  return repo.outstandingTotals(tx, filter);
}

/**
 * Read model: outstanding totals in LLD 04's `expectedAssigned` shape
 * (`{ baseId, equipmentTypeId, assignedQty }`). The app layer composes both
 * modules; inventory never imports assignments directly.
 */
export function getExpectedAssignedTotals(
  tx: Tx,
  filter: { baseId?: string; equipmentTypeId?: string } = {},
): Array<{ baseId: string; equipmentTypeId: string; assignedQty: number }> {
  return getOutstandingTotals(tx, filter).map((row) => ({
    baseId: row.baseId,
    equipmentTypeId: row.equipmentTypeId,
    assignedQty: row.outstandingQty,
  }));
}

/**
 * Read model: historical assigned quantity as of an inclusive business date.
 * Exported for LLD 08 historical dashboards.
 */
export function getAssignedAt(
  tx: Tx,
  filter: { baseIds: string[]; equipmentTypeId?: string; at: string },
): AssignedAtRow[] {
  if (!businessDateSchema.safeParse(filter.at).success) {
    throw new ValidationError("at must be a business date (YYYY-MM-DD).", {
      field: ["at"],
    });
  }
  return repo.assignedAt(tx, filter);
}

/**
 * Assignments (LLD 07): allocation-only documents plus the settlement
 * projections consumed by expenditures. Every method runs inside the
 * caller's `Tx`; the service never opens, commits or rolls back.
 */
export function createAssignmentService(
  deps: AssignmentServiceDeps,
): AssignmentService {
  const { clock, inventory, audit } = deps;

  function normalizeItems(
    tx: Tx,
    items: CreateAssignmentInput["items"],
  ): NormalizedLine[] {
    const lines: NormalizedLine[] = [];
    const seenAssetIds = new Set<string>();
    const seenQuantityTypes = new Set<string>();

    for (const item of items) {
      const equipmentType = catalogPort.requireEquipmentType(
        tx,
        item.equipmentTypeId,
      );
      if (equipmentType.trackingMode === "SERIALIZED") {
        if (!("assetIds" in item)) {
          throw new ValidationError("Serialized equipment requires assetIds.", {
            equipmentTypeId: item.equipmentTypeId,
          });
        }
        for (const assetId of item.assetIds) {
          if (seenAssetIds.has(assetId)) {
            throw new ValidationError("Duplicate asset ID in one assignment.", {
              assetId,
            });
          }
          seenAssetIds.add(assetId);
          lines.push({
            equipmentTypeId: item.equipmentTypeId,
            quantity: 1,
            assetId,
          });
        }
      } else {
        if ("assetIds" in item) {
          throw new ValidationError(
            "Quantity-tracked equipment does not accept assetIds.",
            { equipmentTypeId: item.equipmentTypeId },
          );
        }
        if (seenQuantityTypes.has(item.equipmentTypeId)) {
          throw new ValidationError(
            "Each quantity-tracked equipment type may appear once.",
            { equipmentTypeId: item.equipmentTypeId },
          );
        }
        seenQuantityTypes.add(item.equipmentTypeId);
        lines.push({
          equipmentTypeId: item.equipmentTypeId,
          quantity: item.quantity,
          assetId: null,
        });
      }
    }
    return lines;
  }

  function projectStatus(
    tx: Tx,
    assignmentId: string,
    now: string,
  ): ReturnType<typeof projectAssignmentStatus> {
    const projection = projectAssignmentStatus(
      repo.findItemsByAssignment(tx, assignmentId),
    );
    const changes = repo.updateAssignmentProjection(tx, {
      assignmentId,
      status: projection.status,
      closedAt: projection.allSettled ? now : null,
      updatedAt: now,
    });
    if (changes !== 1) {
      throw new NotFoundError("Assignment not found.", { assignmentId });
    }
    return projection;
  }

  function create(
    tx: Tx,
    ctx: AuthContext,
    input: CreateAssignmentInput,
    options: CommandOptions,
  ) {
    requirePermission(ctx, "assignment:create");
    requireBaseScope(ctx, input.baseId);
    catalogPort.requireActiveBase(tx, input.baseId);
    assertBusinessDateNotFuture(input.assignedAt, clock, "assignedAt");

    const lines = normalizeItems(tx, input.items);
    const totals = new Map<string, number>();
    for (const line of lines) {
      totals.set(
        line.equipmentTypeId,
        (totals.get(line.equipmentTypeId) ?? 0) + line.quantity,
      );
    }
    for (const [equipmentTypeId, quantity] of totals) {
      // Rich pre-check only; `allocate` carries the authoritative guard.
      inventory.checkAvailable(tx, {
        baseId: input.baseId,
        equipmentTypeId,
        quantity,
        check: "AVAILABLE",
      });
    }

    const now = clock.now().toISOString();
    const assignmentId = newId();
    const clientOperationId = toClientOperationId(
      ctx.user.id,
      options.idempotencyKey,
    );
    try {
      repo.insertAssignment(tx, {
        id: assignmentId,
        baseId: input.baseId,
        assigneeName: input.assignee.name,
        assigneeServiceNumber: input.assignee.serviceNumber,
        assigneeRank: input.assignee.rank,
        assigneeUnit: input.assignee.unit,
        assignedAt: input.assignedAt,
        status: "OPEN",
        notes: input.notes ?? null,
        clientOperationId,
        createdById: ctx.user.id,
        closedAt: null,
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      if (isUniqueViolationOn(error, "assignments.client_operation_id")) {
        throw new ConflictError("This operation was already recorded.", {
          clientOperationId,
        });
      }
      throw error;
    }

    const inserted: Array<{ id: string; line: NormalizedLine }> = [];
    for (const line of lines) {
      const itemId = newId();
      repo.insertAssignmentItem(tx, {
        id: itemId,
        assignmentId,
        equipmentTypeId: line.equipmentTypeId,
        assetId: line.assetId,
        quantity: line.quantity,
        returnedQty: 0,
        expendedQty: 0,
        createdAt: now,
      });
      inserted.push({ id: itemId, line });
    }

    for (const item of inserted) {
      inventory.allocate(tx, {
        baseId: input.baseId,
        equipmentTypeId: item.line.equipmentTypeId,
        quantity: item.line.quantity,
        assignmentItemId: item.id,
        actorId: ctx.user.id,
        ...(item.line.assetId ? { assetIds: [item.line.assetId] } : {}),
      });
    }

    const dto = loadDto(tx, assignmentId);
    audit.record(
      tx,
      buildAuditEvent(auditContextOf(ctx), {
        action: "ASSIGNMENT_CREATED",
        entityType: "ASSIGNMENT",
        entityId: assignmentId,
        baseId: input.baseId,
        before: null,
        after: {
          assigneeName: dto.assignee.name,
          serviceNumber: dto.assignee.serviceNumber,
          items: dto.items.map((item) => ({
            id: item.id,
            equipmentTypeId: item.equipmentTypeId,
            assetId: item.assetId,
            quantity: item.quantity,
          })),
        },
      }),
    );

    return { status: 201 as const, body: dto };
  }

  function returnItems(
    tx: Tx,
    ctx: AuthContext,
    assignmentId: string,
    input: ReturnAssignmentInput,
    options: CommandOptions,
  ) {
    requirePermission(ctx, "assignment:return");
    const header = repo.findHeaderById(tx, assignmentId);
    if (!header) {
      throw new NotFoundError("Assignment not found.", { assignmentId });
    }
    assertEntityScope(ctx, header.baseId);
    if (header.status === "RETURNED") {
      throw new InvalidTransitionError("Assignment is already returned.", {
        status: header.status,
      });
    }

    const now = clock.now().toISOString();
    const returnedAt = input.returnedAt ?? now;
    if (Number.isNaN(Date.parse(returnedAt))) {
      throw new ValidationError("returnedAt must be an ISO timestamp.", {
        field: ["returnedAt"],
      });
    }
    const normalizedReturnedAt = new Date(returnedAt).toISOString();

    // Pre-read every line so the guard below and the writes see one snapshot.
    const items = new Map<string, repo.AssignmentItemRow>();
    for (const line of input.items) {
      const item = repo.findItemById(tx, line.assignmentItemId);
      if (!item || item.assignmentId !== assignmentId) {
        throw new NotFoundError("Assignment item not found.", {
          assignmentItemId: line.assignmentItemId,
        });
      }
      const outstanding = item.quantity - item.returnedQty - item.expendedQty;
      if (line.quantity > outstanding) {
        throw new ConflictError(
          "Return quantity exceeds the item's outstanding quantity.",
          {
            assignmentItemId: line.assignmentItemId,
            requested: line.quantity,
            outstanding,
          },
        );
      }
      items.set(line.assignmentItemId, item);
    }

    const before = input.items.map((line) => {
      const item = items.get(line.assignmentItemId) as repo.AssignmentItemRow;
      return {
        assignmentItemId: line.assignmentItemId,
        returnedQty: item.returnedQty,
        expendedQty: item.expendedQty,
      };
    });
    const returnedLines: Array<{
      assignmentItemId: string;
      quantity: number;
    }> = [];

    for (const line of input.items) {
      const item = items.get(line.assignmentItemId) as repo.AssignmentItemRow;
      const clientOperationId = toClientOperationId(
        ctx.user.id,
        `${options.idempotencyKey}:${line.assignmentItemId}`,
      );
      try {
        repo.insertReturn(tx, {
          id: newId(),
          assignmentItemId: line.assignmentItemId,
          quantity: line.quantity,
          returnedAt: normalizedReturnedAt,
          returnedById: ctx.user.id,
          notes: input.notes ?? null,
          clientOperationId,
          createdAt: now,
        });
      } catch (error) {
        if (
          isUniqueViolationOn(error, "assignment_returns.client_operation_id")
        ) {
          throw new ConflictError("This return was already recorded.", {
            clientOperationId,
          });
        }
        throw error;
      }

      const changes = repo.addReturnedQty(
        tx,
        line.assignmentItemId,
        line.quantity,
      );
      if (changes !== 1) {
        throw new ConflictError(
          "Return quantity exceeds the item's outstanding quantity.",
          {
            assignmentItemId: line.assignmentItemId,
            requested: line.quantity,
          },
        );
      }

      inventory.release(tx, {
        baseId: header.baseId,
        equipmentTypeId: item.equipmentTypeId,
        quantity: line.quantity,
        assignmentItemId: line.assignmentItemId,
        actorId: ctx.user.id,
        ...(item.assetId ? { assetIds: [item.assetId] } : {}),
      });
      returnedLines.push({
        assignmentItemId: line.assignmentItemId,
        quantity: line.quantity,
      });
    }

    const projection = projectStatus(tx, assignmentId, now);
    const dto = loadDto(tx, assignmentId);
    audit.record(
      tx,
      buildAuditEvent(auditContextOf(ctx), {
        action: "ASSIGNMENT_RETURNED",
        entityType: "ASSIGNMENT",
        entityId: assignmentId,
        baseId: header.baseId,
        before: { items: before },
        after: {
          status: projection.status,
          closedAt: projection.allSettled ? now : null,
          returns: returnedLines,
        },
      }),
    );

    return { status: 200 as const, body: dto };
  }

  function inspectForExpenditure(
    tx: Tx,
    baseId: string,
    line: {
      equipmentTypeId: string;
      quantity: number;
      assetId?: string;
      assignmentItemId?: string;
    },
  ): AssignmentConsumptionSnapshot {
    if (!line.assignmentItemId) {
      throw new ValidationError("assignmentItemId is required.", {
        field: ["assignmentItemId"],
      });
    }
    const row = repo.findItemWithBase(tx, line.assignmentItemId);
    if (!row || row.baseId !== baseId) {
      throw new NotFoundError("Assignment item not found.", {
        assignmentItemId: line.assignmentItemId,
      });
    }
    if (row.equipmentTypeId !== line.equipmentTypeId) {
      throw new ValidationError(
        "Equipment type does not match the assignment item.",
        {
          equipmentTypeId: line.equipmentTypeId,
          assignmentItemEquipmentTypeId: row.equipmentTypeId,
        },
      );
    }
    if (line.assetId !== undefined && line.assetId !== row.assetId) {
      throw new ValidationError("Asset does not match the assignment item.", {
        assetId: line.assetId,
        assignmentItemAssetId: row.assetId,
      });
    }
    const trackingMode = catalogPort.requireEquipmentType(
      tx,
      row.equipmentTypeId,
    ).trackingMode;
    if (trackingMode === "SERIALIZED" && line.quantity !== 1) {
      throw new ValidationError("Serialized items expend exactly one asset.", {
        quantity: line.quantity,
      });
    }
    const outstandingQty = row.quantity - row.returnedQty - row.expendedQty;
    if (outstandingQty <= 0 || line.quantity > outstandingQty) {
      throw new InsufficientStockError(
        "Insufficient assigned stock for this operation.",
        {
          baseId,
          equipmentTypeId: row.equipmentTypeId,
          requested: line.quantity,
          available: outstandingQty,
          outstanding: outstandingQty,
          source: "ASSIGNMENT",
          assignmentItemId: row.id,
        },
      );
    }
    return {
      assignmentId: row.assignmentId,
      assignmentItemId: row.id,
      equipmentTypeId: row.equipmentTypeId,
      trackingMode,
      assetId: row.assetId,
      outstandingQty,
    };
  }

  function applyExpenditure(
    tx: Tx,
    plan: AssignmentConsumptionPlan,
  ): AssignmentClosureResult[] {
    const now = clock.now().toISOString();
    for (const item of plan.items) {
      const changes = repo.addExpendedQty(
        tx,
        item.assignmentItemId,
        item.quantity,
      );
      if (changes !== 1) {
        throw new ConflictError(
          "Expenditure exceeds the assignment item's outstanding quantity.",
          { assignmentItemId: item.assignmentItemId },
        );
      }
    }
    const results: AssignmentClosureResult[] = [];
    for (const assignmentId of new Set(
      plan.items.map((item) => item.assignmentId),
    )) {
      const projection = projectStatus(tx, assignmentId, now);
      results.push({
        assignmentId,
        status: projection.status,
        closedAt: projection.allSettled ? now : null,
      });
    }
    return results;
  }

  return {
    create,
    returnItems,
    assertInScope(ctx, assignmentId) {
      const header = repo.findHeaderById(getDb(), assignmentId);
      if (!header) {
        throw new NotFoundError("Assignment not found.", { assignmentId });
      }
      assertEntityScope(ctx, header.baseId);
    },
    async getById(ctx, assignmentId) {
      return withReadTransaction((tx) => {
        const header = repo.findHeaderById(tx, assignmentId);
        if (!header) {
          throw new NotFoundError("Assignment not found.", { assignmentId });
        }
        assertEntityScope(ctx, header.baseId);
        return loadDto(tx, assignmentId);
      });
    },
    async list(ctx, query: AssignmentListQuery) {
      const scope = baseScopeFilter(ctx);
      const baseIds = scope.kind === "all" ? "ALL" : scope.baseIds;
      const page = withReadTransaction((tx) =>
        repo.listAssignments(tx, query, baseIds),
      );
      return {
        items: page.rows,
        meta: pageMeta(page.total, query),
      };
    },
    inspectForExpenditure,
    applyExpenditure,
    getOutstandingTotals(tx, filter = {}) {
      return getOutstandingTotals(tx, filter);
    },
    getAssignedAt(tx, filter) {
      return getAssignedAt(tx, filter);
    },
  };
}

/** Default wiring for route handlers. */
export function getAssignmentService(): AssignmentService {
  return createAssignmentService({
    clock: systemClock,
    inventory: createInventoryService({
      clock: systemClock,
      audit: auditService,
    }),
    audit: auditService,
  });
}
