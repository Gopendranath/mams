import type { Paged } from "@/lib/pagination";
import type { AuthContext } from "@/server/authorization/types";
import type { Tx } from "@/server/db/tx";
import type { TrackingMode } from "@/server/modules/inventory/types";
import type { CommandResult } from "@/server/modules/platform/idempotency/types";

/** Canonical assignment lifecycle (contract §6). */
export type AssignmentStatus = "OPEN" | "PARTIALLY_RETURNED" | "RETURNED";

export interface AssigneeInput {
  name: string;
  serviceNumber: string;
  rank: string;
  unit: string;
}

export type AssignmentItemInput =
  | { equipmentTypeId: string; quantity: number }
  | { equipmentTypeId: string; assetIds: string[] };

export interface CreateAssignmentInput {
  baseId: string;
  assignee: AssigneeInput;
  /** Business date `YYYY-MM-DD`. */
  assignedAt: string;
  notes?: string;
  /** At least one item; serialized types carry asset IDs, quantity types a count. */
  items: AssignmentItemInput[];
}

export interface ReturnAssignmentInput {
  /** ISO timestamp; defaults to the clock's now. */
  returnedAt?: string;
  notes?: string;
  /** At least one line; assignment item IDs are unique within the request. */
  items: Array<{ assignmentItemId: string; quantity: number }>;
}

export interface AssignmentItemDto {
  id: string;
  equipmentTypeId: string;
  assetId: string | null;
  quantity: number;
  returnedQty: number;
  expendedQty: number;
  outstandingQty: number;
}

export interface AssignmentReturnDto {
  id: string;
  assignmentItemId: string;
  quantity: number;
  returnedAt: string;
  returnedById: string;
}

export interface AssignmentDto {
  id: string;
  baseId: string;
  assignee: AssigneeInput;
  assignedAt: string;
  status: AssignmentStatus;
  notes: string | null;
  items: AssignmentItemDto[];
  returns: AssignmentReturnDto[];
  createdById: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface AssignmentSummaryDto {
  id: string;
  baseId: string;
  assigneeName: string;
  serviceNumber: string;
  status: AssignmentStatus;
  assignedAt: string;
  outstandingQty: number;
  createdAt: string;
}

export type AssignmentSort = "assigned_at" | "created_at" | "status";

export interface AssignmentListQuery {
  baseId?: string;
  status?: AssignmentStatus;
  from?: string;
  to?: string;
  q?: string;
  page: number;
  pageSize: number;
  sort?: AssignmentSort;
  order?: "asc" | "desc";
}

/** One assignment line as the expenditure module sees it (read-only). */
export interface AssignmentConsumptionSnapshot {
  assignmentId: string;
  assignmentItemId: string;
  equipmentTypeId: string;
  trackingMode: TrackingMode;
  assetId: string | null;
  outstandingQty: number;
}

export interface AssignmentConsumptionPlan {
  items: Array<{
    assignmentId: string;
    assignmentItemId: string;
    equipmentTypeId: string;
    quantity: number;
    assetId: string | null;
  }>;
}

export interface AssignmentClosureResult {
  assignmentId: string;
  status: AssignmentStatus;
  closedAt: string | null;
}

/** Request-scoped values the idempotent command needs (LLD 01 §5.1). */
export interface CommandOptions {
  /** Raw `Idempotency-Key` header. The operation ID is derived from it. */
  idempotencyKey: string;
}

export interface AssignedAtRow {
  baseId: string;
  equipmentTypeId: string;
  assignedQty: number;
}

export interface OutstandingTotalRow {
  baseId: string;
  equipmentTypeId: string;
  outstandingQty: number;
}

export interface AssignmentService {
  create(
    tx: Tx,
    ctx: AuthContext,
    input: CreateAssignmentInput,
    options: CommandOptions,
  ): CommandResult<AssignmentDto>;
  returnItems(
    tx: Tx,
    ctx: AuthContext,
    assignmentId: string,
    input: ReturnAssignmentInput,
    options: CommandOptions,
  ): CommandResult<AssignmentDto>;
  /**
   * Route pre-check for the return path (LLD 07 §5.5): loads the header and
   * asserts base scope before the idempotent transaction opens. Missing and
   * out-of-scope assignments are both `404 NOT_FOUND`.
   */
  assertInScope(ctx: AuthContext, assignmentId: string): void;
  getById(ctx: AuthContext, assignmentId: string): Promise<AssignmentDto>;
  list(
    ctx: AuthContext,
    query: AssignmentListQuery,
  ): Promise<Paged<AssignmentSummaryDto>>;
  // Cross-module, same transaction (LLD 07 §6):
  inspectForExpenditure(
    tx: Tx,
    baseId: string,
    line: {
      equipmentTypeId: string;
      quantity: number;
      assetId?: string;
      assignmentItemId?: string;
    },
  ): AssignmentConsumptionSnapshot;
  applyExpenditure(
    tx: Tx,
    plan: AssignmentConsumptionPlan,
  ): AssignmentClosureResult[];
  // Read models for LLD 04 reconciliation and LLD 08 dashboard:
  getOutstandingTotals(
    tx: Tx,
    filter?: { baseId?: string; equipmentTypeId?: string },
  ): OutstandingTotalRow[];
  getAssignedAt(
    tx: Tx,
    filter: { baseIds: string[]; equipmentTypeId?: string; at: string },
  ): AssignedAtRow[];
}
