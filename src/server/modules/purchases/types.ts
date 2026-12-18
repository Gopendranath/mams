import type { Clock } from "@/lib/clock";
import type { Paged } from "@/lib/pagination";
import type { AuthContext } from "@/server/authorization/types";
import type { purchaseItems, purchases } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type { AuditService } from "@/server/modules/audit/audit.service";
import type {
  InventoryService,
  TrackingMode,
} from "@/server/modules/inventory/types";
import type { CatalogReader } from "./catalog";

/**
 * Public vocabulary of the purchases module (LLD 05 §6). Row types are
 * inferred from the schema so a column rename is a compile error here too.
 */

export type PurchaseRow = typeof purchases.$inferSelect;
export type NewPurchaseRow = typeof purchases.$inferInsert;
export type PurchaseItemRow = typeof purchaseItems.$inferSelect;
export type NewPurchaseItemRow = typeof purchaseItems.$inferInsert;

/** A posted purchase is terminal: `RECORDED` is the only status. */
export type PurchaseStatus = PurchaseRow["status"];

export type SortField = "purchaseDate" | "recordedAt";
export type SortOrder = "asc" | "desc";

export interface PurchaseLineInput {
  equipmentTypeId: string;
  /** QUANTITY lines only. */
  quantity?: number;
  /** SERIALIZED lines only. */
  assetSerialNumbers?: string[];
}

export interface CreatePurchaseInput {
  baseId: string;
  /** Business day `YYYY-MM-DD`, not in the future. */
  purchaseDate: string;
  reference?: string;
  items: PurchaseLineInput[];
}

export interface ListPurchasesQuery {
  page: number;
  pageSize: number;
  from?: string;
  to?: string;
  baseId?: string;
  equipmentTypeId?: string;
  q?: string;
  sort: SortField;
  order: SortOrder;
}

export interface PurchaseSummaryDto {
  id: string;
  baseId: string;
  baseCode: string;
  purchaseDate: string;
  reference: string | null;
  status: PurchaseStatus;
  recordedAt: string;
  lineCount: number;
  totalQuantity: number;
}

export interface PurchaseItemDto {
  id: string;
  lineNo: number;
  equipmentTypeId: string;
  equipmentTypeName: string;
  trackingMode: TrackingMode;
  quantity: number;
  /** SERIALIZED lines only, in request order. */
  assets?: { id: string; serialNumber: string }[];
}

export interface PurchaseDetailDto {
  id: string;
  baseId: string;
  base: { id: string; code: string; name: string };
  purchaseDate: string;
  reference: string | null;
  status: PurchaseStatus;
  recordedBy: { id: string; displayName: string };
  recordedAt: string;
  items: PurchaseItemDto[];
}

/**
 * Request facts the audit row needs. The merged `AuthContext` already carries
 * IP and user agent, and `RequestContext` carries the correlation ID, so this
 * is the LLD 05 `ctx` + `ClientMeta` pair in one value.
 */
export interface PurchaseRequestMeta {
  requestId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * Repository filter. `baseIds` is the resolved base scope: `"ALL"` for Admin,
 * otherwise exactly the granted bases (an empty list must match nothing).
 */
export interface PurchaseListFilter extends ListPurchasesQuery {
  baseIds: "ALL" | readonly string[];
}

export interface PurchaseListRow {
  id: string;
  baseId: string;
  baseCode: string;
  purchaseDate: string;
  reference: string | null;
  status: PurchaseStatus;
  recordedAt: string;
  lineCount: number;
  totalQuantity: number;
}

export interface PurchaseWithItems {
  header: PurchaseRow & {
    baseCode: string;
    baseName: string;
    recordedByName: string;
  };
  items: Array<PurchaseItemRow & { equipmentTypeName: string }>;
}

export interface PurchaseRepository {
  insertHeader(tx: Tx, row: NewPurchaseRow): void;
  insertItem(tx: Tx, row: NewPurchaseItemRow): void;
  findByOperation(tx: Tx, clientOperationId: string): PurchaseRow | null;
  findById(tx: Tx, id: string): PurchaseWithItems | null;
  list(
    tx: Tx,
    filter: PurchaseListFilter,
  ): { rows: PurchaseListRow[]; total: number };
}

/** Call subsets of sibling interfaces; full definitions in LLD 02, 04 and 09. */
export type PurchaseInventoryPort = Pick<
  InventoryService,
  "postMovement" | "registerAsset" | "getAsset"
>;
export type PurchaseAuditPort = Pick<AuditService, "record">;

export interface PurchaseService {
  /**
   * Posts one purchase document. Runs inside the caller's transaction (LLD 01
   * `idempotent()` opens it); never commits or rolls back itself.
   */
  create(
    tx: Tx,
    input: CreatePurchaseInput,
    auth: AuthContext,
    idempotencyKey: string,
    meta: PurchaseRequestMeta,
  ): PurchaseDetailDto;
  list(
    tx: Tx,
    query: ListPurchasesQuery,
    auth: AuthContext,
  ): Paged<PurchaseSummaryDto>;
  getById(tx: Tx, id: string, auth: AuthContext): PurchaseDetailDto;
}

export interface PurchaseServiceDeps {
  clock: Clock;
  inventory: PurchaseInventoryPort;
  audit: PurchaseAuditPort;
  catalog: CatalogReader;
}
