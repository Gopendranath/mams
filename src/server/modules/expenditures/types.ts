import type { Paged } from "@/lib/pagination";
import type { AuthContext } from "@/server/authorization/types";
import type { Tx } from "@/server/db/tx";
import type { CommandOptions } from "@/server/modules/assignments/types";
import type { CommandResult } from "@/server/modules/platform/idempotency/types";

export interface ExpenditureItemInput {
  equipmentTypeId: string;
  /** Serialized stock is exactly one asset. */
  quantity: number;
  /** Required for available serialized stock. */
  assetId?: string;
  /** Set when consuming assigned stock. */
  assignmentItemId?: string;
}

export interface CreateExpenditureInput {
  baseId: string;
  /** Business date `YYYY-MM-DD`. */
  expendedAt: string;
  reason: string;
  notes?: string;
  /** At least one line. */
  items: ExpenditureItemInput[];
}

export interface ExpenditureItemDto {
  id: string;
  equipmentTypeId: string;
  quantity: number;
  assetId: string | null;
  assignmentItemId: string | null;
}

export interface ExpenditureDto {
  id: string;
  baseId: string;
  expendedAt: string;
  reason: string;
  notes: string | null;
  items: ExpenditureItemDto[];
  recordedById: string;
  createdAt: string;
}

export interface ExpenditureSummaryDto {
  id: string;
  baseId: string;
  expendedAt: string;
  reason: string;
  itemCount: number;
  totalQuantity: number;
  recordedById: string;
  createdAt: string;
}

export type ExpenditureSort = "expended_at" | "created_at";

export interface ExpenditureListQuery {
  baseId?: string;
  from?: string;
  to?: string;
  equipmentTypeId?: string;
  q?: string;
  page: number;
  pageSize: number;
  sort?: ExpenditureSort;
  order?: "asc" | "desc";
}

export interface ExpenditureService {
  create(
    tx: Tx,
    ctx: AuthContext,
    input: CreateExpenditureInput,
    options: CommandOptions,
  ): CommandResult<ExpenditureDto>;
  getById(ctx: AuthContext, expenditureId: string): Promise<ExpenditureDto>;
  list(
    ctx: AuthContext,
    query: ExpenditureListQuery,
  ): Promise<Paged<ExpenditureSummaryDto>>;
}
