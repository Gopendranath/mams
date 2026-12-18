# 06 Transfers

| | |
|---|---|
| **Document type** | Low-Level Design |
| **Module** | Transfers |
| **Owns** | `transfers`, `transfer_items` |
| **Depends on** | 01 Platform Foundation, 02 Authentication and RBAC, 03 Bases and Equipment Catalog, 04 Inventory Ledger, 09 Audit Logging |
| **Status** | Final draft |
| **Date** | 18 December 2026 |

## 1. Purpose and Scope

The Transfers module moves equipment between bases through an explicit document lifecycle. Stock leaves the source at **dispatch**, is held by neither base while **in transit**, and enters the destination at **receipt**. A draft has no stock effect and may be edited or cancelled by the source base. A dispatched shipment may only be received by the destination, or reversed by an Admin when it is refused or lost.

**In scope:** `transfers` and `transfer_items`; the lifecycle state machine; create draft, edit draft, dispatch, receive, cancel, reverse; list/detail with status, date, base/direction and equipment filters; source-vs-destination scoping; `TRANSFER_OUT`/`TRANSFER_IN` posting through `InventoryService`; in-transaction availability checks; in-transit consumption from LLD 04; audit events.

**Out of scope:** ledger tables, balances, asset registry internals and availability semantics (LLD `04-inventory-ledger.md`); idempotency storage and error envelope (LLD `01-platform-foundation.md`); permission catalog (LLD `02-authentication-and-rbac.md`); audit storage (LLD `09-audit-logging.md`); dashboard metrics (LLD `08-dashboard-and-reporting.md`); React screens. Partial receipts, automatic expiry of in-transit shipments, approvals and notifications are deliberately excluded: a mistaken dispatch is corrected by receipt or Admin reversal (HLD 1.6 A4).

## 2. Context and Dependencies (HLD Traceability)

| HLD reference | What this LLD adopts |
|---|---|
| HLD 5.3, 5.5, 5.8, 5.9 | Lifecycle `DRAFT → DISPATCHED → RECEIVED`, `DRAFT → CANCELLED`, `DISPATCHED → REVERSED`; conditional status UPDATE with row-count checks; stock effects; transaction boundary contents; `sourceType = TRANSFER`, `sourceId = transfer ID`; movement dedup. |
| HLD 1.6 A3, A4, A14 | Stock leaves source at dispatch; only drafts cancel; destination-authorized users confirm receipt (Admin globally). |
| HLD 6.4, 7.2 | Role matrix and routes for the transfers resource. |
| HLD 4.5–4.8 | Source ≠ destination CHECK, `RESTRICT` base FKs, recommended indexes, `BEGIN IMMEDIATE`, in-transaction checks. |

| Dependency | Contract consumed |
|---|---|
| `01-platform-foundation.md` | `Tx`, `withTransaction`, `withReadTransaction`, `Clock`, `Paged<T>`, `idempotent()`, `toClientOperationId()`, `AppError`, request ID, UUIDv7. |
| `02-authentication-and-rbac.md` | `AuthContext`, `requirePermission`, `requireBaseScope`, `assertEntityScope`. |
| `03-bases-and-equipment-catalog.md` | Base/equipment existence and active state, `trackingMode`. |
| `04-inventory-ledger.md` | `InventoryService.checkAvailable(...)`, `postMovement(...)`, `getInTransit(...)`, `getAsset(...)`; `AvailabilitySnapshot`, `MovementResult`, `InTransitSummary`; asset state transitions. |
| `09-audit-logging.md` | `AuditService.record(tx, event)`, `buildAuditEvent(ctx, fields)`, `AuditContext`. |

## 3. Module Layout

```text
src/server/modules/transfers/   service.ts  repository.ts  state-machine.ts  schema.ts  types.ts  in-transit.ts  transfers.test.ts
src/app/api/v1/transfers/        route.ts  [id]/route.ts  [id]/{dispatch,receive,cancel,reverse}/route.ts
```

The service never imports `stock_movements`, `inventory_balances` or `assets`; it calls `InventoryService`. The repository never imports the audit module. `in-transit.ts` is a thin adapter over `InventoryService.getInTransit` for operational meta; it contains no in-transit formula. Route handlers contain HTTP mapping only.

## 4. Detailed Data Model

### 4.1 `transfers`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | TEXT | no | — | PK, UUIDv7. |
| `source_base_id` | TEXT | no | — | FK `bases(id)` ON DELETE RESTRICT. |
| `destination_base_id` | TEXT | no | — | FK `bases(id)` ON DELETE RESTRICT. |
| `status` | TEXT | no | `'DRAFT'` | CHECK in `DRAFT`, `DISPATCHED`, `RECEIVED`, `CANCELLED`, `REVERSED`. |
| `notes` | TEXT | yes | NULL | Max 2000 chars (Zod). |
| `version` | INTEGER | no | 1 | Incremented on every mutation; optimistic guard for draft edits. |
| `client_operation_id` | TEXT | yes | NULL | Creation only: `toClientOperationId(userId, Idempotency-Key)` when supplied (HLD 7.5, LLD 01 §5.1). Unique; transition commands persist no operation ID. |
| `dispatch_date` | TEXT | yes | NULL | Business date `YYYY-MM-DD`; drives `TRANSFER_OUT.occurred_at`. |
| `receive_date` | TEXT | yes | NULL | Business date; drives `TRANSFER_IN.occurred_at` at destination. |
| `created_at` / `updated_at` | TEXT | no | — | ISO-8601 UTC. |
| `created_by` / `dispatched_by` / `received_by` / `cancelled_by` / `reversed_by` | TEXT | `created_by` no; rest yes | NULL | FK `user(id)` RESTRICT; actor of creation and of each transition. |
| `dispatched_at` / `received_at` / `cancelled_at` / `reversed_at` | TEXT | yes | NULL | ISO-8601 UTC transition timestamps; `reversed_at` represents the `REVERSED` terminal state. |

**Constraints**

- `CHECK (source_base_id <> destination_base_id)` (HLD 4.5); `CHECK (status IN (...))`; `CHECK (version >= 1)`.
- Status/timestamp consistency CHECK, one branch per status: `DRAFT` has all transition fields NULL; `DISPATCHED` has dispatch fields NOT NULL and receive/cancel/reverse fields NULL; `RECEIVED` adds receive fields and excludes cancel/reverse; `CANCELLED` has only cancel fields; `REVERSED` has dispatch plus reverse fields and excludes receive/cancel.
- `CHECK (receive_date IS NULL OR dispatch_date IS NULL OR receive_date >= dispatch_date)`; full date rules are service-enforced.

**Indexes**

| Index | Columns | Serves |
|---|---|---|
| `transfers_source_status_created_idx` | `(source_base_id, status, created_at)` | Source history (HLD 4.7). |
| `transfers_destination_status_created_idx` | `(destination_base_id, status, created_at)` | Destination history (HLD 4.7). |
| `transfers_status_dispatched_idx` | `(status, dispatched_at)` | Dispatched operational list and aging (HLD 4.7). |
| `transfers_status_dispatch_date_idx` | `(status, dispatch_date)` | Dispatched aging by business date; not the reporting definition (LLD 04 owns it). |
| `transfers_client_operation_uq` | UNIQUE `(client_operation_id)` | Retry-after-key-expiry protection. |

### 4.2 `transfer_items`

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | TEXT | no | PK, UUIDv7. |
| `transfer_id` | TEXT | no | FK `transfers(id)` ON DELETE CASCADE. |
| `equipment_type_id` | TEXT | no | FK `equipment_types(id)` ON DELETE RESTRICT. |
| `quantity` | INTEGER | no | CHECK `quantity > 0`; for serialized lines equals the asset count. |
| `asset_ids_json` | TEXT | yes | JSON array of asset IDs for `SERIALIZED`; NULL for `QUANTITY`; CHECK `json_valid(...)` when not NULL. |

- `UNIQUE (transfer_id, equipment_type_id)` — one line per equipment type (HLD 4.5); `INDEX (transfer_id)`, `INDEX (equipment_type_id)`.
- Cascade delete applies only to draft item replacement; transfer headers are never hard-deleted (cancel, never delete).

**Why JSON for asset references:** LLD 04 §4 places asset-to-document references on document lines and lets the owning LLD choose a single `asset_id` or an `asset_ids_json` list. A transfer line moves and is replaced as a whole, so one JSON array per line is the representation chosen here; `StockMovement.asset_id` (LLD 04) remains the queryable per-asset history. The array is validated for unique IDs and matching `equipment_type_id` on create/edit; `IN_STOCK` at source is enforced by `postMovement`'s asset transition at dispatch, not by `checkAvailable`, which takes no asset IDs.

## 5. Domain Rules and Invariants

### 5.1 State machine

| From | Command | To | Allowed actor / scope | Stock effect | Audit action |
|---|---|---|---|---|---|
| `DRAFT` | `dispatch` | `DISPATCHED` | `transfer:dispatch`, source | `TRANSFER_OUT −qty` at source | `TRANSFER_DISPATCHED` |
| `DRAFT` | `cancel` | `CANCELLED` | `transfer:cancel`, source | none | `TRANSFER_CANCELLED` |
| `DISPATCHED` | `receive` | `RECEIVED` | `transfer:receive`, destination | `TRANSFER_IN +qty` at destination | `TRANSFER_RECEIVED` |
| `DISPATCHED` | `reverse` | `REVERSED` | Admin, `transfer:reverse`, source | `TRANSFER_IN +qty` at source | `TRANSFER_REVERSED` |
| `RECEIVED`, `CANCELLED`, `REVERSED` | — | terminal | — | none | — |

No other transition is permitted. Every lifecycle command loads the row, then performs a conditional `UPDATE … WHERE id = ? AND status = <expected>`; a row count of 0 raises `INVALID_TRANSITION` (409).

### 5.2 Invariants

- **I1** Source ≠ destination (Zod, service, DB CHECK). **I2** At least one line; quantity > 0; equipment types unique per transfer.
- **I3** Items and header are immutable after leaving `DRAFT`.
- **I4** Dispatch requires available stock at source: `on_hand − assigned ≥ requested` per line, re-checked inside the transaction (HLD 5.5). Assigned stock is not transferable.
- **I5** Receipt and reversal are mutually exclusive: a transfer ends `RECEIVED` or `REVERSED`, never both.
- **I6** Movement balance per transfer: while `DISPATCHED`, `Σ sign×qty = −total`; after `RECEIVED` or `REVERSED`, `Σ sign×qty = 0`. Receipt posts `TRANSFER_IN` at destination; reversal posts it at source.
- **I7** In-transit reporting is LLD 04's `getInTransit` (ledger-derived, exclusive business-date bound); this module never computes it from `transfers`. The operational view shows a `DISPATCHED` document's full total, which receipt or reversal closes.
- **I8** Cancel is draft-only (A4); a dispatched transfer cannot be cancelled.
- **I9** Only the source edits, dispatches, cancels or reverses; only the destination receives (A14, HLD 6.4).
- **I10** Draft edits are guarded by both `status = 'DRAFT'` and `version`; a stale version is `CONFLICT`, never a silent overwrite.

## 6. Service Interfaces

```ts
import type { Tx, Paged, PageMeta } from '../platform';        // LLD 01
import type { AuthContext } from '../rbac';                     // LLD 02
import type { AuditContext, AuditEvent } from '../audit';       // LLD 09
import type { TrackingMode } from '../shared/enums';

/** AuthContext plus the HTTP metadata LLD 09's AuditContext needs for audit rows. */
export interface TransferContext extends AuthContext { ipAddress: string | null; userAgent: string | null; }

export type TransferStatus = 'DRAFT' | 'DISPATCHED' | 'RECEIVED' | 'CANCELLED' | 'REVERSED';

export type TransferItemInput =
  | { equipmentTypeId: string; quantity: number; assetIds?: never }
  | { equipmentTypeId: string; assetIds: string[]; quantity?: number };

export interface CreateTransferInput {
  sourceBaseId: string; destinationBaseId: string; notes?: string; items: TransferItemInput[];
}
export interface UpdateDraftInput {
  version: number; destinationBaseId?: string; notes?: string | null; items?: TransferItemInput[];
}
export interface TransferItemDto {
  id: string; equipmentTypeId: string; equipmentTypeName: string;
  trackingMode: TrackingMode; quantity: number; assetIds: string[] | null;
}

export interface TransferSummaryDto {
  id: string; status: TransferStatus; sourceBase: BaseRef; destinationBase: BaseRef;
  itemCount: number; totalQuantity: number; inTransitQuantity: number; // total when DISPATCHED, else 0
  dispatchDate: string | null; receiveDate: string | null; version: number;
  createdAt: string; updatedAt: string; dispatchedAt: string | null; receivedAt: string | null;
  cancelledAt: string | null; reversedAt: string | null;
}

export interface TransferDetailDto extends TransferSummaryDto {
  notes: string | null; items: TransferItemDto[];
  createdBy: ActorRef; dispatchedBy: ActorRef | null; receivedBy: ActorRef | null;
  cancelledBy: ActorRef | null; reversedBy: ActorRef | null;
  allowedActions: Array<'EDIT' | 'DISPATCH' | 'RECEIVE' | 'CANCEL' | 'REVERSE'>;
}

export type TransferSummaryPage = Paged<TransferSummaryDto> & {
  meta: PageMeta & { inTransitQuantity: number };  // operational DISPATCHED total, not the reporting figure
};

export interface TransferService {
  create(tx: Tx, input: CreateTransferInput, ctx: TransferContext): TransferDetailDto;
  updateDraft(tx: Tx, id: string, input: UpdateDraftInput, ctx: TransferContext): TransferDetailDto;
  dispatch(tx: Tx, id: string, input: { dispatchDate?: string }, ctx: TransferContext): TransferDetailDto;
  receive(tx: Tx, id: string, input: { receiveDate?: string }, ctx: TransferContext): TransferDetailDto;
  cancel(tx: Tx, id: string, input: { reason?: string }, ctx: TransferContext): TransferDetailDto;
  reverse(tx: Tx, id: string, input: { reason: string }, ctx: TransferContext): TransferDetailDto;
  get(tx: Tx, id: string, ctx: TransferContext): TransferDetailDto;
  list(tx: Tx, filter: ListTransfersInput, ctx: TransferContext): TransferSummaryPage;
}

export interface ListTransfersInput {
  page?: number; pageSize?: number; status?: TransferStatus; baseId?: string; equipmentTypeId?: string;
  direction?: 'out' | 'in' | 'any'; from?: string; to?: string;  // direction default 'any'
  dateField?: 'created' | 'dispatched' | 'received';              // default 'created'
  sort?: 'createdAt' | 'dispatchedAt' | 'receivedAt' | 'status'; order?: 'asc' | 'desc';
}

// In-transit reporting uses LLD 04's InTransitSummary/InTransitRow through
// InventoryService.getInTransit; LLD 08 consumes them from 04, not from this module.

export interface TransferRepository {
  insert(tx: Tx, row: NewTransferRow): void;
  insertItems(tx: Tx, transferId: string, items: NewTransferItemRow[]): void;
  deleteItems(tx: Tx, transferId: string): void;
  findById(tx: Tx, id: string): TransferRow | undefined;
  findItems(tx: Tx, transferId: string): TransferItemRow[];
  updateDraft(tx: Tx, id: string, expectedVersion: number, patch: DraftPatch): number; // row counts
  transition(tx: Tx, id: string, from: TransferStatus, to: TransferStatus, patch: TransitionPatch): number;
  list(tx: Tx, filter: NormalizedListFilter, baseIds: string[] | 'all'):
    { rows: TransferSummaryRow[]; total: number; inTransitQuantity: number }; // operational DISPATCHED sum
}
```

No method takes an `Idempotency-Key`: the route resolves it with `requireIdempotencyKey` and runs the service inside `idempotent()`'s transaction (LLD 01 §8.3). Methods are synchronous because better-sqlite3 is; the route owns the transaction boundary.

`BaseRef` is `{ id, code, name }`; `ActorRef` is `{ id, displayName }`. `Paged<T>` and `PageMeta` come from LLD 01; the transfer list meta adds `inTransitQuantity`.

**Cross-module dependencies** (exact signatures owned by the sibling LLDs):

```ts
// LLD 04 §6 (exact shapes owned there)
interface InventoryService {
  checkAvailable(tx: Tx, query: AvailabilityQuery): AvailabilitySnapshot; // dispatch uses check: 'AVAILABLE'
  postMovement(tx: Tx, input: PostMovementInput): MovementResult;          // sourceLineId = transfer item ID
  getInTransit(tx: Tx, filter?: { baseId?: string; equipmentTypeId?: string; asOf?: string }): InTransitSummary;
  getAsset(tx: Tx, assetId: string): AssetSnapshot | null;                  // create/edit line validation
}
// AvailabilityQuery = { baseId, equipmentTypeId, quantity, check: 'AVAILABLE' | 'ON_HAND' }
// PostMovementInput = { baseId, equipmentTypeId, quantityDelta, kind, sourceType, sourceId,
//   sourceLineId, actorId, occurredAt, assetId?, fromAssignedQty? }
// MovementResult = { movementId, balance, assetStatus? }
// AssetSnapshot = { id, equipmentTypeId, serialNumber, status, baseId, updatedAt }

// LLD 09 §6
interface AuditService { record(tx: Tx, event: AuditEvent): void; }
function buildAuditEvent(ctx: AuditContext, fields: Pick<AuditEvent,
  'action' | 'entityType' | 'entityId' | 'baseId' | 'before' | 'after'>): AuditEvent;
```

Serialized lines call `postMovement` once per asset with `quantityDelta: ±1` and the `assetId`; quantity lines call it once with the signed line quantity. `sourceLineId` is always the transfer item ID. Create/edit validate each serialized asset ID with `getAsset`: it must exist, match the line's `equipment_type_id`, and be `IN_STOCK` at the source. `checkAvailable` takes no asset IDs: 04's `AvailabilityQuery` has none. Serialized asset state (`IN_STOCK` at source → `IN_TRANSIT` → `IN_STOCK` at destination or on reversal) is enforced by `postMovement`'s asset transitions and returned in `MovementResult.assetStatus`.

## 7. API Endpoints

All routes require a session; `Cache-Control: private, no-store`. Collection responses use `{ data, meta }`; single-resource responses return the DTO directly.

| Method | Route | Permission | Base scope | Idempotency | Success |
|---|---|---|---|---|---|
| GET | `/api/v1/transfers` | `transfer:read` | source or destination | — | 200 |
| POST | `/api/v1/transfers` | `transfer:create` | source | optional; persists `client_operation_id` | 201 |
| GET | `/api/v1/transfers/{id}` | `transfer:read` | source or destination | — | 200 |
| PATCH | `/api/v1/transfers/{id}` | `transfer:update` | source | — | 200 |
| POST | `/api/v1/transfers/{id}/dispatch` | `transfer:dispatch` | source | required | 200 |
| POST | `/api/v1/transfers/{id}/receive` | `transfer:receive` | destination | required | 200 |
| POST | `/api/v1/transfers/{id}/cancel` | `transfer:cancel` | source | — | 200 |
| POST | `/api/v1/transfers/{id}/reverse` | `transfer:reverse` | source (Admin role) | required | 200 |

Every stock-affecting POST (`dispatch`, `receive`, `reverse`) is wrapped in LLD 01's `idempotent(req, { userId, requestBody }, command)` at the route. Only `create` persists `client_operation_id` on the transfer header, valued `toClientOperationId(userId, key)`; `dispatch`, `receive` and `reverse` persist no operation column and rely on the status guard plus the `idempotency_keys` table (LLD 01 §5.1). The service never receives the key. A replay returns the stored response; the same key with a different body returns `422 IDEMPOTENCY_CONFLICT`.

```http
POST /api/v1/transfers                               # 201; Idempotency-Key optional
{ "sourceBaseId": "01930f6e-...", "destinationBaseId": "01930f7a-...", "notes": "Replenishment",
  "items": [ { "equipmentTypeId": "01930f80-...", "quantity": 120 },
             { "equipmentTypeId": "01930f81-...", "assetIds": ["01930f91-...", "01930f92-..."] } ] }

PATCH /api/v1/transfers/{id}                         # 200; items, when present, replace the full set
{ "version": 3, "notes": "Updated", "items": [ { "equipmentTypeId": "01930f80-...", "quantity": 90 } ] }

POST /api/v1/transfers/{id}/dispatch                 # 200; Idempotency-Key required
{ "dispatchDate": "2026-12-18" }                     # optional, defaults to UTC today
POST /api/v1/transfers/{id}/receive                  # 200; Idempotency-Key required; destination scope
{ "receiveDate": "2026-12-20" }                      # optional, defaults to today, >= dispatchDate
POST /api/v1/transfers/{id}/cancel                   # 200
{ "reason": "Wrong destination" }                    # optional
POST /api/v1/transfers/{id}/reverse                  # 200; Admin; Idempotency-Key required
{ "reason": "Shipment refused at destination" }      # required, 3-500 chars
```

- Create: `sourceBaseId` must be in scope; `destinationBaseId` need not be visible to the sender, but must exist and be active. `201` returns `TransferDetailDto` with `status: "DRAFT"`, `version: 1`, and `allowedActions` for a source-scoped user (`["EDIT","DISPATCH","CANCEL"]`).
- Dispatch returns `status: "DISPATCHED"`, `dispatchDate`, `dispatchedAt`, `inTransitQuantity`; errors `409 INVALID_TRANSITION` or `409 INSUFFICIENT_STOCK`.
- Receive returns `status: "RECEIVED"`, `receivedAt`, `receiveDate`; only destination-scoped callers (or Admin) may call it.
- Cancel/reverse return the updated DTO; reverse is valid only from `DISPATCHED`.

```http
GET /api/v1/transfers?status=DISPATCHED&baseId=01930f6e-...&direction=out&page=1&pageSize=25
```

Filters: `status`, `baseId`, `direction` (`out` = source, `in` = destination, `any` default), `equipmentTypeId` (transfers having such a line), `from`/`to` half-open `YYYY-MM-DD` on `dateField` (`created` default, `dispatched`, `received`), whitelisted `sort`/`order`. A `baseId` outside scope returns `404`.

List response is `TransferSummaryPage` (LLD 01's `Paged<TransferSummaryDto>` with an added meta field; `collection()` serializes `items` as `data`): `{ data: TransferSummaryDto[], meta: { page, pageSize, total, inTransitQuantity } }`. `meta.inTransitQuantity` is the operational sum of `DISPATCHED` item quantities in the filtered set (a UI badge); the ledger-derived reporting figure is `InventoryService.getInTransit` (LLD 04 §5.5). `GET /transfers/{id}` returns the detail DTO; both bases outside scope returns `404`.

## 8. Transaction and Concurrency Design

Every command runs in one `BEGIN IMMEDIATE` transaction (contract §10), opened by the route: `idempotent()` for keyed stock-affecting commands, otherwise `withTransaction()`. Service methods receive the active `Tx` and never open, commit or roll back a transaction. SQLite's single writer plus the up-front write lock serializes read-check-write sequences; no `SELECT … FOR UPDATE` exists or is needed.

| Command | Single transaction contains |
|---|---|
| Create | `transfers` row (with `client_operation_id` when keyed), `transfer_items` rows, audit row |
| Edit draft / Cancel | header UPDATE (status+version guard), optional item delete+insert, audit row |
| Dispatch | status guard UPDATE, availability checks, `TRANSFER_OUT` movements, source balance updates, asset transitions, audit row |
| Receive | status guard UPDATE, `TRANSFER_IN` movements, destination balance updates, asset transitions, audit row |
| Reverse | status guard UPDATE, compensating `TRANSFER_IN` at source, source balance updates, asset transitions, audit row |

### 8.1 Dispatch algorithm

```text
// Route: idempotent(req, { userId, requestBody }, tx =>
//   ({ status: 200, body: transfers.dispatch(tx, id, input, ctx) }))
dispatch(tx, id, input, ctx):
  t = repo.findById(tx, id); if null: raise NOT_FOUND
  assertEntityScope(ctx, t.source_base_id)                 // 404 if out of scope
  items = repo.findItems(tx, id)
  date = input.dispatchDate ?? utcToday()
  if date > utcToday() or date < date(t.created_at): raise VALIDATION_ERROR

  n = repo.transition(tx, id, 'DRAFT', 'DISPATCHED', {      // guard first
        dispatch_date: date, dispatched_at: now(), dispatched_by: ctx.user.id,
        updated_at: now(), version: t.version + 1 })
  if n != 1: raise INVALID_TRANSITION                       // double dispatch lands here

  for line in items:                                       // check all before writing any
    inventory.checkAvailable(tx, { baseId: t.source_base_id,
      equipmentTypeId: line.equipment_type_id, quantity: line.quantity,
      check: 'AVAILABLE' })                                // AvailabilitySnapshot; no assetIds

  posted = []
  for line in items:
    posted.push(...postOut(tx, t, line, date, ctx.user.id))
    // postMovement: kind TRANSFER_OUT, sourceType TRANSFER, sourceId t.id,
    // sourceLineId line.id, occurredAt date, −line.quantity or −1 per asset + assetId
    // → Array<{ ...MovementResult, equipmentTypeId, assetId }>

  audit.record(tx, buildAuditEvent(auditCtx(ctx), {
    action: 'TRANSFER_DISPATCHED', entityType: 'TRANSFER', entityId: id, baseId: t.source_base_id,
    before: { status: 'DRAFT' },
    after: { status: 'DISPATCHED', dispatchDate: date, dispatchedAt: now(),
      movements: posted.map(p => ({ movementId: p.movementId,
        equipmentTypeId: p.equipmentTypeId, assetId: p.assetId ?? null,
        assetStatus: p.assetStatus ?? null })) } }))
  return detail(tx, id)
```

`auditCtx(ctx)` is `{ actorId: ctx.user.id, correlationId: ctx.requestId, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent }` (LLD 09 `AuditContext`).

The status guard runs **before** the availability check: retrying a dispatch after stock changed must report `INVALID_TRANSITION`, not a misleading `INSUFFICIENT_STOCK`. A failed availability check rolls back the guard update, so the transfer remains `DRAFT`. A serialized asset not `IN_STOCK` at source fails inside `postMovement` (`INVALID_TRANSITION`), which also rolls back the guard; `checkAvailable` checks quantity only.

### 8.2 Receive, reverse and edit

```text
receive(tx, id, input, ctx):
  t = repo.findById(tx, id); if null: NOT_FOUND
  assertEntityScope(ctx, t.destination_base_id)             // 404
  date = input.receiveDate ?? utcToday()
  if date < t.dispatch_date or date > utcToday(): VALIDATION_ERROR
  n = repo.transition(tx, id, 'DISPATCHED', 'RECEIVED',
        { receive_date: date, received_at: now(), received_by: ctx.user.id, ... })
  if n != 1: raise INVALID_TRANSITION                        // double receipt lands here
  posted = postIn(tx, t, repo.findItems(tx, id), date, ctx.user.id) // +qty, or +1 per asset
  audit.record(tx, buildAuditEvent(auditCtx(ctx), {
    action: 'TRANSFER_RECEIVED', entityType: 'TRANSFER', entityId: id, baseId: t.destination_base_id,
    before: { status: 'DISPATCHED' },
    after: { status: 'RECEIVED', receiveDate: date, receivedAt: now(), movements: posted } }))

reverse(tx, id, input, ctx):
  t = repo.findById(tx, id); if null: NOT_FOUND
  if ctx.user.role != 'ADMIN': raise FORBIDDEN
  assertEntityScope(ctx, t.source_base_id)                  // 404
  n = repo.transition(tx, id, 'DISPATCHED', 'REVERSED',
        { reversed_at: now(), reversed_by: ctx.user.id, ... })
  if n != 1: raise INVALID_TRANSITION
  posted = postIn(tx, t, repo.findItems(tx, id), utcToday(), ctx.user.id) // return, no user date
  audit.record(tx, buildAuditEvent(auditCtx(ctx), {
    action: 'TRANSFER_REVERSED', entityType: 'TRANSFER', entityId: id, baseId: t.source_base_id,
    before: { status: 'DISPATCHED' },
    after: { status: 'REVERSED', reversedAt: now(), movements: posted, reason: input.reason } }))
```

Draft edits follow the same pattern: load, source-scope check, `DRAFT` check, version-guarded `UPDATE` (row count 0 → `CONFLICT`), item delete+insert, audit, return; the route owns the transaction.

Reversal is whole-document only. If only some lines are wrong, the correct tools are receipt plus a counter-transfer or an Admin adjustment (A4); this LLD does not invent partial reversal.

### 8.3 In-transit computation

In-transit is owned by LLD 04 §5.5 and derived from the movement ledger, never from transfer documents. At business date `t` the ledger definition uses the exclusive bound `occurred_at < t`:

```text
outstanding(transfer, equipmentType, t) = Σ|TRANSFER_OUT where occurred_at < t|
                                        - Σ(TRANSFER_IN where occurred_at < t)   // shared source_id
```

`InventoryService.getInTransit(tx, { asOf: t, baseId?, equipmentTypeId? })` returns `InTransitSummary`, with rows attributed to the dispatching base. This module consumes it for every reported figure and does not reimplement the formula; for a multi-base scope call once per base and sum, Admin omits `baseId`.

- **Reporting:** LLD 08 and LLD 04 consume the ledger definition; this module is not the reporting source.
- **Operational UI:** the transfers list/detail shows `status = 'DISPATCHED'` and each document's full item quantities. It answers "what is out" for operators, not "how much is in transit at `t`". Inbound readiness is the destination's document list, not a reporting figure.
- **Boundary:** adopt `date < t` (exclusive). A dispatch counts from `t = dispatch_date + 1`; receipt or reversal closes it from `t = its business date + 1`. This matches LLD 08's `occurred_at < to` and the contract's half-open `[from, to)`; `dispatch_date <= t` is wrong.
- `getInTransit` defaults `asOf` to tomorrow, so today's dispatches appear in the current figure.

Because there are no partial receipts, a `DISPATCHED` document contributes exactly its total to the outstanding figure, and `RECEIVED`/`REVERSED` contributes zero.

## 9. Authorization

| Operation | Permission | Scope check | Roles allowed (HLD 6.4) |
|---|---|---|---|
| List / detail | `transfer:read` | source OR destination | Admin all; Commander/Logistics scoped |
| Create | `transfer:create` | source | Admin, Commander, Logistics |
| Edit draft | `transfer:update` | source | Admin, Commander, Logistics |
| Dispatch | `transfer:dispatch` | source | Admin, Commander, Logistics |
| Receive | `transfer:receive` | destination | Admin, Commander, Logistics |
| Cancel | `transfer:cancel` | source | Admin, Commander, Logistics |
| Reverse | `transfer:reverse` | source | Admin only |

- Route handlers call `requireAuth(request)` then `requirePermission(ctx, permission)`; the service re-asserts base scope with `assertEntityScope(ctx, baseId)` after loading the entity (HLD 6.5, defense in depth).
- Missing permission for the role → `403 FORBIDDEN` (for example Logistics or Commander calling reverse).
- Permission present but base outside scope → `404 NOT_FOUND`, never `403`, so existence is not leaked.
- On create only `sourceBaseId` must be in scope; the destination must exist and be active but need not be visible to the sender. `allowedActions` is a UI convenience, not enforcement. Admin bypasses base scope but not the state guard.

## 10. Error Handling

| Condition | HTTP | Code | Details |
|---|---|---|---|
| Zod failure, unknown field, empty items, duplicate equipment line, source = destination, inactive base/equipment, both/neither `quantity`/`assetIds`, asset/type mismatch, future or inconsistent date | 400 | `VALIDATION_ERROR` | `{ fields: [...] }` |
| No valid session | 401 | `UNAUTHENTICATED` | — |
| Role lacks the permission (e.g. non-Admin reverse) | 403 | `FORBIDDEN` | — |
| Transfer ID unknown, or base outside caller scope (list `baseId` included) | 404 | `NOT_FOUND` | — |
| Dispatch from not-`DRAFT` (double dispatch), receive/reverse from not-`DISPATCHED` (double receipt/reversal), cancel from not-`DRAFT`, edit non-draft | 409 | `INVALID_TRANSITION` | `{ currentStatus }` |
| Available stock at source too low at dispatch | 409 | `INSUFFICIENT_STOCK` | `{ baseId, equipmentTypeId, requested, available }` |
| Stale `version` on draft edit | 409 | `CONFLICT` | `{ expectedVersion, currentVersion }` |
| Serialized asset not `IN_STOCK` at source on dispatch (LLD 04 transition) | 409 | `INVALID_TRANSITION` | `{ assetId, currentAssetStatus }` |
| Same idempotency key, different payload | 422 | `IDEMPOTENCY_CONFLICT` | — |
| Rate limit exceeded | 429 | `RATE_LIMITED` | `Retry-After`; per-session limiter (LLD 01) |
| Unexpected | 500 | `INTERNAL_ERROR` | Logged with request ID; never returned |

Precedence: authentication → validation → permission (403) → entity existence/scope (404) → state guard (409 `INVALID_TRANSITION`) → stock check (`INSUFFICIENT_STOCK`). All errors use the canonical envelope `{ error: { code, message, details }, requestId }`; no SQL, stack trace or internal path is returned.

## 11. Observability and Audit

**Audit events** (written in the business transaction; `baseId` = base affected by the action). Every event is built with `buildAuditEvent(ctx, fields)`; `AuditContext` supplies `actorId`, `correlationId = requestId`, `ipAddress` and `userAgent`. `before`/`after` are the API names; LLD 09 serializes them into `before_json`/`after_json`.

| Action | `baseId` | `before` | `after` (minimum) |
|---|---|---|---|
| `TRANSFER_CREATED` | source | `null` | `{ status, sourceBaseId, destinationBaseId, items }` |
| `TRANSFER_UPDATED` | source | `{ status, version, items }` | `{ status, version, items }` |
| `TRANSFER_DISPATCHED` | source | `{ status: 'DRAFT' }` | `{ status, dispatchDate, dispatchedAt, dispatchedBy, movements }` |
| `TRANSFER_RECEIVED` | destination | `{ status: 'DISPATCHED' }` | `{ status, receiveDate, receivedAt, receivedBy, movements }` |
| `TRANSFER_CANCELLED` | source | `{ status: 'DRAFT' }` | `{ status, cancelledAt, cancelledBy, reason? }` |
| `TRANSFER_REVERSED` | source | `{ status: 'DISPATCHED' }` | `{ status, reversedAt, reversedBy, movements, reason }` |

`movements` is `[{ movementId, equipmentTypeId, assetId | null, assetStatus | null }]` taken from each `MovementResult`; it is required on dispatch, receive and reverse, so the audit trail ties every transfer post to its ledger movement and asset IDs.

Receipt is attributed to the destination because that is the base whose stock changed and whose audit view must show it; dispatch, cancel and reversal are attributed to the source.

**Structured logs:** one `info` line per successful command and one `warn` line per rejected transition, with `requestId`, `transferId`, `actorId`, `sourceBaseId`, `destinationBaseId`, `fromStatus`, `toStatus`, `durationMs`, `errorCode?`. Never log session tokens, full item payloads, or personal data beyond user ID.

**Metrics:** counters `transfer_created_total`, `transfer_dispatched_total`, `transfer_received_total`, `transfer_reversed_total`, `transfer_cancelled_total`, `transfer_transition_rejected_total{command,status}`, `transfer_insufficient_stock_total`; gauge `transfer_in_transit_qty` from `InventoryService.getInTransit(asOf = tomorrow).totalQty` (LLD 04 definition; never recomputed from `transfers`).

## 12. Test Plan

Integration tests use a real migrated SQLite database with fixed UUIDs and a truncated database per suite (contract §12); unit tests cover the state machine.

| # | Case | Setup | Expected |
|---|---|---|---|
| T01 | Create draft (quantity and serialized) | Source in scope; serialized asset IDs `IN_STOCK` at source | 201, `DRAFT`, version 1, audit `TRANSFER_CREATED`; serialized quantity = asset count, `asset_ids_json` persisted; `client_operation_id` set only when a key is supplied |
| T02 | Create serialized asset mismatch | Asset of another equipment type or not at source | 400 `VALIDATION_ERROR` |
| T03 | Create validation failures | Same base; inactive base/equipment; unknown asset; duplicate equipment line | 400 `VALIDATION_ERROR` with field details |
| T04 | Create source out of scope | Destination in scope, source not | 404 `NOT_FOUND` |
| T05 | Edit draft replaces items | DRAFT version 2, send version 2 + new items | 200, version 3, old items gone, audit `TRANSFER_UPDATED` |
| T06 | Edit stale version / non-draft | Version 1 after a v2 edit; edit a `DISPATCHED` transfer | 409 `CONFLICT`; 409 `INVALID_TRANSITION` |
| T07 | Dispatch happy | Available at source ≥ requested | 200, `DISPATCHED`, `TRANSFER_OUT` movements, source on-hand reduced |
| T08 | Double dispatch | Dispatch twice; second with fresh idempotency key | 409 `INVALID_TRANSITION`; exactly one movement set; balance unchanged by the second call |
| T09 | Dispatch insufficient stock | Available < requested, including assigned stock | 409 `INSUFFICIENT_STOCK`; status stays `DRAFT`; no movement |
| T10 | Dispatch idempotent retry | Same `Idempotency-Key` and body twice | Stored 200 replayed; one movement set; dispatch persisted no `client_operation_id` |
| T11 | Dispatch key reuse, different body | Same key, different `dispatchDate` | 422 `IDEMPOTENCY_CONFLICT` |
| T12 | Concurrent dispatch | Two parallel dispatch calls | Exactly one 200 and one 409; source balance reduced once |
| T13 | Receive happy at destination | Destination-scoped user, `DISPATCHED` | 200, `RECEIVED`, `TRANSFER_IN` at destination, destination on-hand increased |
| T14 | Wrong-base scope | Receive by source-only user; dispatch by destination-only user; detail with neither base | Each 404 `NOT_FOUND` |
| T15 | Double receipt | Receive twice | Second 409 `INVALID_TRANSITION`; one `TRANSFER_IN` |
| T16 | Receive before dispatch | `DRAFT` | 409 `INVALID_TRANSITION` |
| T17 | Receipt date before dispatch date | `receiveDate < dispatchDate` | 400 `VALIDATION_ERROR` |
| T18 | Cancel draft | `DRAFT`, source scope | 200, `CANCELLED`, no movements, audit `TRANSFER_CANCELLED` |
| T19 | Cancel dispatched | `DISPATCHED` | 409 `INVALID_TRANSITION` |
| T20 | Reverse dispatched | Admin, `DISPATCHED` | 200, `REVERSED`, `TRANSFER_IN` at source, source on-hand restored, audit `TRANSFER_REVERSED` |
| T21 | Reverse denied / invalid | Commander with source scope; second reverse; receive then reverse | 403 `FORBIDDEN`; then 409 `INVALID_TRANSITION` |
| T22 | List scoping | Transfers out from, into and unrelated to the user's bases | Only source-or-destination ones returned; unrelated `baseId` filter → 404 |
| T23 | In-transit from LLD 04 | One `DISPATCHED`, one `RECEIVED`, one `REVERSED` | `getInTransit` includes only the dispatched one; `asOf = dispatchDate` excludes it, `asOf = dispatchDate + 1` includes it; receipt/reversal close it from the next date; transfer list shows only `DISPATCHED` as operational UI |
| T24 | Serialized lifecycle | Dispatch then receive; dispatch then reverse | Assets `IN_TRANSIT` then `IN_STOCK` at destination; on reverse `IN_STOCK` at source |
| T25 | Audit attribution | Dispatch then receive | Dispatch row `baseId = source`; receipt row `baseId = destination` |

## 13. Open Questions and Deviations

1. **Serialized movement dedup key.** Resolved by LLD 04 §5.1: `dedupe_key = [source_type, source_id, kind, source_line_id, asset_id ?? '-'].join(':')`, so per-asset postings from one transfer line are distinct. This LLD passes the transfer item ID as `sourceLineId` and the asset ID on each serialized `postMovement`.
2. **In-transit direction.** Resolved: LLD 04 §5.5 owns the ledger-derived figure and attributes it to the dispatching base; LLD 08 derives its memo from the ledger. This module's document list is operational UI only, and inbound shipments remain visible on the destination's transfers page.
3. **Backdated business dates.** Dispatch and receipt accept optional business dates (default today), constrained to `created_at`/dispatch date and not future. If policy forbids backdating, make the fields server-only in `schema.ts`; nothing else changes.
4. **Aged in-transit shipments.** No automatic expiry, reminder or forced reversal exists. An aging report can read `DISPATCHED` transfers by `dispatch_date`; whether it is needed is a product question.
5. **Destination visibility at create.** The destination need not be in the creator's scope, matching HLD 6.4's "scope (source)". If a deployment requires both, add a destination scope assertion in the service.

**Deviations:** none. `reversed_at`, `reversed_by` and the `version` optimistic guard extend HLD 4.3 without contradicting it; `REVERSED` is already a canonical status.
