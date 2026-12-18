import type { PageMeta, Paged } from "@/lib/pagination";
import type { AuthContext } from "@/server/authorization/types";
import type { Tx } from "@/server/db/tx";
import type { transferItems, transfers } from "@/server/db/schema";
import type { AuditContext } from "@/server/modules/audit/audit.types";
import type { TrackingMode } from "@/server/modules/inventory/types";

/**
 * Public vocabulary of the Transfers module (LLD 06 §6). Rows are the
 * Drizzle-inferred shapes of the two tables this module owns; DTOs are the
 * API shapes built by the service.
 */

/** Canonical lifecycle states (contract §6, LLD 06 §5.1). */
export type TransferStatus =
  "DRAFT" | "DISPATCHED" | "RECEIVED" | "CANCELLED" | "REVERSED";

/** Commands a caller may see offered for a transfer (UI convenience only). */
export type AllowedAction =
  "EDIT" | "DISPATCH" | "RECEIVE" | "CANCEL" | "REVERSE";

/** AuthContext plus the HTTP metadata LLD 09's AuditContext needs. */
export interface TransferContext extends AuthContext {
  ipAddress: string | null;
  userAgent: string | null;
}

export type TransferRow = typeof transfers.$inferSelect;
export type NewTransferRow = typeof transfers.$inferInsert;
export type TransferItemRow = typeof transferItems.$inferSelect;
export type NewTransferItemRow = typeof transferItems.$inferInsert;

/** `{ id, code, name }` of a base referenced by a transfer. */
export interface BaseRef {
  id: string;
  code: string;
  name: string;
}

/** `{ id, displayName }` of an actor referenced by a transfer. */
export interface ActorRef {
  id: string;
  displayName: string;
}

/**
 * One transfer line. Exactly one of `quantity` (QUANTITY-tracked) or
 * `assetIds` (SERIALIZED-tracked) is supplied; the service derives the stored
 * quantity for serialized lines from the asset count.
 */
export type TransferItemInput =
  | { equipmentTypeId: string; quantity: number; assetIds?: never }
  | { equipmentTypeId: string; assetIds: string[]; quantity?: never };

export interface CreateTransferInput {
  sourceBaseId: string;
  destinationBaseId: string;
  notes?: string;
  items: TransferItemInput[];
  /**
   * Resolved by the route from an `Idempotency-Key`:
   * `toClientOperationId(userId, key)`. The raw key never reaches the service
   * (LLD 06 §6, HLD 7.5).
   */
  clientOperationId?: string | null;
}

export interface UpdateDraftInput {
  version: number;
  destinationBaseId?: string;
  notes?: string | null;
  items?: TransferItemInput[];
}

export interface TransferItemDto {
  id: string;
  equipmentTypeId: string;
  equipmentTypeName: string;
  trackingMode: TrackingMode;
  quantity: number;
  assetIds: string[] | null;
}

export interface TransferSummaryDto {
  id: string;
  status: TransferStatus;
  sourceBase: BaseRef;
  destinationBase: BaseRef;
  itemCount: number;
  totalQuantity: number;
  /** Operational badge: the document total while DISPATCHED, else 0. */
  inTransitQuantity: number;
  dispatchDate: string | null;
  receiveDate: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  dispatchedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  reversedAt: string | null;
}

export interface TransferDetailDto extends TransferSummaryDto {
  notes: string | null;
  items: TransferItemDto[];
  createdBy: ActorRef;
  dispatchedBy: ActorRef | null;
  receivedBy: ActorRef | null;
  cancelledBy: ActorRef | null;
  reversedBy: ActorRef | null;
  allowedActions: AllowedAction[];
}

export type TransferSummaryPage = Paged<TransferSummaryDto> & {
  /** `inTransitQuantity` is the operational DISPATCHED total, not the
   * ledger-derived reporting figure (LLD 06 §7, LLD 04 §5.5). */
  meta: PageMeta & { inTransitQuantity: number };
};

export interface ListTransfersInput {
  page?: number;
  pageSize?: number;
  status?: TransferStatus;
  baseId?: string;
  equipmentTypeId?: string;
  /** Default `any`. */
  direction?: "out" | "in" | "any";
  from?: string;
  to?: string;
  /** Default `created`. */
  dateField?: "created" | "dispatched" | "received";
  sort?: "createdAt" | "dispatchedAt" | "receivedAt" | "status";
  order?: "asc" | "desc";
}

/** Every method runs inside the caller's transaction (LLD 06 §6). */
export interface TransferService {
  create(
    tx: Tx,
    input: CreateTransferInput,
    ctx: TransferContext,
  ): TransferDetailDto;
  updateDraft(
    tx: Tx,
    id: string,
    input: UpdateDraftInput,
    ctx: TransferContext,
  ): TransferDetailDto;
  dispatch(
    tx: Tx,
    id: string,
    input: { dispatchDate?: string },
    ctx: TransferContext,
  ): TransferDetailDto;
  receive(
    tx: Tx,
    id: string,
    input: { receiveDate?: string },
    ctx: TransferContext,
  ): TransferDetailDto;
  cancel(
    tx: Tx,
    id: string,
    input: { reason?: string },
    ctx: TransferContext,
  ): TransferDetailDto;
  reverse(
    tx: Tx,
    id: string,
    input: { reason: string },
    ctx: TransferContext,
  ): TransferDetailDto;
  get(tx: Tx, id: string, ctx: TransferContext): TransferDetailDto;
  list(
    tx: Tx,
    filter: ListTransfersInput,
    ctx: TransferContext,
  ): TransferSummaryPage;
}

/** Audit identity derived from the request context (LLD 09 §6). */
export type TransferAuditContext = AuditContext;
