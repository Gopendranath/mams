# 04 Inventory Ledger

| | |
|---|---|
| **Document type** | Low-Level Design |
| **Status** | Draft for implementation |
| **Owner** | Inventory Management module |
| **Owned tables** | `stock_movements`, `inventory_balances`, `adjustments`, `assets` |
| **Depends on** | HLD §4, §5, §6.4, §7.2; `00-architecture-contract.md`; LLD `01`, `02`, `03` |
| **Consumed by** | LLD `05`, `06`, `07`, `08`, `09`, `10` |

## 1. Purpose and Scope

Inventory core of MAMS: the immutable stock-movement ledger, the balance projection over it, the serialized asset registry, and the `InventoryService` interface other modules call inside their own transactions.

In scope: the four owned tables with constraints, indexes and append-only triggers; signed movement and projection rules; asset lifecycle; in-transit derivation and conservation; the service primitives; the Admin adjustment endpoint, reconciliation endpoint and nightly job hook; authorization, errors, audit and tests for these units.

Out of scope: purchase, transfer, assignment and expenditure documents (`05`–`07`); dashboard queries (`08`); `audit_logs` and `AuditService` (`09`); scheduler and deployment wiring (`10`).

## 2. Context and Dependencies

| HLD reference | Realized here |
|---|---|
| §4.3, §4.5 | Entities, FK actions, composite balance key, serial uniqueness |
| §4.6 (ADR-6) | Ledger as source of truth, transactional projection, reconciliation |
| §4.7, §4.8 | Indexes; CHECK/UNIQUE; append-only triggers; `BEGIN IMMEDIATE`; in-transaction checks |
| §5.1, §5.3 | Movement kinds and signs; conservation; operation and asset lifecycle |
| §5.7 | Expenditure updates both balance columns in one statement |
| §6.4, §7.2 | `inventory:read`, `inventory:adjust`, `inventory:reconcile`; four endpoints |
| §8.2 | Audit actions `ADJUSTMENT_POSTED`, `RECONCILIATION_RUN` |

- Reads `bases` and `equipment_types` (including `tracking_mode`) through LLD `03`; never writes them.
- Receives `Tx`, error types, `newId()`, clock and request context from LLD `01`.
- Is called by `05`–`07`; never calls them. In-transit is derived from this module's ledger (§5.5), not from `transfers`.
- Emits audit rows via `AuditService.record(tx, event)` (LLD `09`) only for operations it owns end to end.

## 3. Module Layout

```text
src/server/db/schema/inventory.ts          Drizzle definitions of the owned tables
src/server/db/migrations/00xx_inventory_ledger.sql   generated migration + reviewed triggers
src/server/modules/inventory/
  service.ts | assets.ts | reconciliation.ts | repository.ts | jobs.ts | schema.ts | types.ts
  inventory.test.ts | assets.test.ts | reconciliation.test.ts
src/app/api/v1/inventory/{balances,ledger,adjustments,reconciliation}/route.ts
```

`service.ts` holds `postMovement`, `allocate`, `release`, `expend`; `assets.ts` the registry and transition guards; `reconciliation.ts` `rebuildBalances`/`reconcile`; `jobs.ts` the nightly hook. Only `repository.ts` touches the four tables. Siblings import `InventoryService`; they never import the schema or repository.

## 4. Detailed Data Model

- `stock_movements` N:1 `bases`, `equipment_types`, `user` (actor); N:0..1 `assets`.
- `inventory_balances` is keyed by exactly one `(base_id, equipment_type_id)` pair.
- `adjustments` N:1 `bases`, `equipment_types`, `user`; N:0..1 `assets`.
- `assets` N:1 `equipment_types`; N:0..1 `bases` (null only while `IN_TRANSIT`).

Asset-to-document references live on document lines (see LLDs `05`, `06`, `07`; a single `asset_id` or an `asset_ids_json` list as the owning LLD decides), matching the HLD §4.4 ERD direction. `assets` stores lifecycle state and location only, so no cross-module FK cycle exists.

### 4.1 `stock_movements` (append-only)

| Column | Type | Null | Constraint |
|---|---|---|---|
| `id` | TEXT | no | PK (UUIDv7) |
| `base_id` | TEXT | no | FK `bases(id)` RESTRICT |
| `equipment_type_id` | TEXT | no | FK `equipment_types(id)` RESTRICT |
| `asset_id` | TEXT | yes | FK `assets(id)` RESTRICT; required for `SERIALIZED`, null for `QUANTITY` (service-enforced) |
| `quantity_delta` | INTEGER | no | `CHECK (<> 0)`; sign per kind |
| `kind` | TEXT | no | CHECK in `PURCHASE`, `TRANSFER_OUT`, `TRANSFER_IN`, `EXPENDITURE`, `ADJUSTMENT` |
| `source_type` | TEXT | no | CHECK in `PURCHASE`, `TRANSFER`, `EXPENDITURE`, `ADJUSTMENT` |
| `source_id` | TEXT | no | Polymorphic document ID; service-enforced (HLD §4.5) |
| `source_line_id` | TEXT | no | Document line identity; the adjustment ID for adjustments |
| `dedupe_key` | TEXT | no | UNIQUE; movement identity (§5.1) |
| `occurred_at` | TEXT | no | Business date `YYYY-MM-DD`, GLOB-checked |
| `recorded_at` | TEXT | no | ISO-8601 UTC |
| `actor_id` | TEXT | no | FK `user(id)` RESTRICT |

Table CHECKs: sign per kind (`PURCHASE`/`TRANSFER_IN` > 0, `TRANSFER_OUT`/`EXPENDITURE` < 0, `ADJUSTMENT` ≠ 0); source/kind coherence (`PURCHASE→PURCHASE`, `TRANSFER→TRANSFER_OUT|TRANSFER_IN`, `EXPENDITURE→EXPENDITURE`, `ADJUSTMENT→ADJUSTMENT`); business-date GLOB.

Indexes: `(base_id, equipment_type_id, occurred_at)`, `(equipment_type_id, occurred_at)`, `(occurred_at)`, `(base_id, recorded_at)` (ledger default sort `recorded_at desc`), `(asset_id)`, `(source_type, source_id)` (document traceability, replacing the prefix of the HLD §4.7 composite unique key consolidated into `dedupe_key`).

### 4.2 `inventory_balances` (mutable projection)

| Column | Type | Null | Constraint |
|---|---|---|---|
| `base_id` | TEXT | no | PK part; FK `bases(id)` RESTRICT |
| `equipment_type_id` | TEXT | no | PK part; FK `equipment_types(id)` RESTRICT |
| `on_hand_qty` | INTEGER | no | DEFAULT 0; CHECK `>= 0` |
| `assigned_qty` | INTEGER | no | DEFAULT 0; CHECK `>= 0` |
| `updated_at` | TEXT | no | ISO-8601 UTC |

Table CHECK `assigned_qty <= on_hand_qty`. The composite PK is the UPSERT conflict target. Rows are never deleted, including at zero, so guarded updates keep a stable target.

### 4.3 `assets` (serialized registry)

| Column | Type | Null | Constraint |
|---|---|---|---|
| `id` | TEXT | no | PK |
| `equipment_type_id` | TEXT | no | FK `equipment_types(id)` RESTRICT |
| `serial_number` | TEXT | no | CHECK trimmed length 1..64 |
| `status` | TEXT | no | CHECK in `IN_STOCK`, `IN_TRANSIT`, `ASSIGNED`, `EXPENDED`, `RETIRED` |
| `base_id` | TEXT | yes | FK `bases(id)` RESTRICT |
| `created_at`, `updated_at` | TEXT | no | ISO-8601 UTC |

- UNIQUE `(equipment_type_id, serial_number)`.
- `ck_assets_location`: `(status = 'IN_TRANSIT' AND base_id IS NULL) OR (status <> 'IN_TRANSIT' AND base_id IS NOT NULL)`. `EXPENDED`/`RETIRED` keep the last base as historical location (HLD §5.3).
- Indexes: the unique serial pair, `(base_id, equipment_type_id, status)`, `(status)`.

### 4.4 `adjustments`

| Column | Type | Null | Constraint |
|---|---|---|---|
| `id` | TEXT | no | PK |
| `base_id` | TEXT | no | FK `bases(id)` RESTRICT |
| `equipment_type_id` | TEXT | no | FK `equipment_types(id)` RESTRICT |
| `asset_id` | TEXT | yes | FK `assets(id)` RESTRICT; only for serialized retirement |
| `quantity_delta` | INTEGER | no | CHECK `<> 0` |
| `reason` | TEXT | no | CHECK trimmed length 5..500 |
| `occurred_at` | TEXT | no | Business date |
| `actor_id` | TEXT | no | FK `user(id)` RESTRICT |
| `created_at` | TEXT | no | ISO-8601 UTC |

Indexes: `(base_id, occurred_at)`, `(equipment_type_id, occurred_at)`.

### 4.5 Triggers

```sql
CREATE TRIGGER trg_stock_movements_no_update BEFORE UPDATE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY: stock_movements'); END;
CREATE TRIGGER trg_stock_movements_no_delete BEFORE DELETE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY: stock_movements'); END;
-- the same two triggers on adjustments: posted correction records are immutable
CREATE TRIGGER trg_assets_identity_immutable
BEFORE UPDATE OF serial_number, equipment_type_id, created_at ON assets
BEGIN SELECT RAISE(ABORT, 'IMMUTABLE: asset identity'); END;
```

Triggers are appended to the generated migration and reviewed with the schema. `inventory_balances` is intentionally mutable; `assets` is mutable only for `status`, `base_id`, `updated_at`.

## 5. Domain Rules and Invariants

### 5.1 Signed movement rules and identity

| Kind | Sign | Source | on_hand | assigned | Asset effect |
|---|---|---|---|---|---|
| `PURCHASE` | + | `PURCHASE` | +q | 0 | create / `IN_STOCK` at receiving base |
| `TRANSFER_OUT` | − | `TRANSFER` | −q | 0 | `IN_TRANSIT`, base null |
| `TRANSFER_IN` | + | `TRANSFER` | +q | 0 | `IN_STOCK` at the base named in the call (destination on receipt, source on reversal) |
| `EXPENDITURE` | − | `EXPENDITURE` | −q | −f, `0 <= f <= q` | `EXPENDED`, base unchanged |
| `ADJUSTMENT` | ± | `ADJUSTMENT` | ±q | 0 (DEVIATION, §13: assigned correction requires a return first) | serialized −1: `IN_STOCK` → `RETIRED` |

`dedupe_key = [source_type, source_id, kind, source_line_id, asset_id ?? '-'].join(':')`: the HLD §4.5 unique movement key made explicit per document line and per asset (serialized lines post one movement per asset). A duplicate insert fails UNIQUE and maps to `CONFLICT`.

`postMovement` validates before writing: non-zero safe integer matching the kind's sign; source type matches kind; `SERIALIZED` requires `assetId` and `|delta| = 1` with a valid transition; `QUANTITY` forbids `assetId`; `fromAssignedQty` only on negative `EXPENDITURE` with `0 <= f <= q`, and for `SERIALIZED` exactly `1` when the asset is `ASSIGNED`, otherwise `0`; adjustment date valid and not in the future.

### 5.2 Projection update rules

Every projection change is one conditional statement plus a row-count check. CHECK constraints are a backstop, never the primary error path.

| Operation | Statement | Guard |
|---|---|---|
| Positive movement | `INSERT ... ON CONFLICT(base_id, equipment_type_id) DO UPDATE SET on_hand_qty = on_hand_qty + :q` | none |
| Negative movement | `UPDATE SET on_hand_qty = on_hand_qty - :q, assigned_qty = assigned_qty - :f` | `on_hand_qty >= :q AND assigned_qty >= :f AND on_hand_qty - assigned_qty >= :q - :f` |
| `allocate` | `SET assigned_qty = assigned_qty + :q` | `on_hand_qty - assigned_qty >= :q` |
| `release` | `SET assigned_qty = assigned_qty - :q` | `assigned_qty >= :q` |
| `expend` | same single statement as negative movement | same |

The guard `available >= q - f` is exactly the condition that the final row satisfies `assigned' <= on_hand'`. Since the row already satisfied `assigned <= on_hand`, the CHECK never observes an intermediate violation. Expending from assigned stock MUST be one statement; separate "release then decrement" can transiently violate the CHECK and is forbidden.

Zero-row updates are interpreted, not retried: negative movement or `allocate` → `INSUFFICIENT_STOCK` with `{ requested, available, onHand, assigned }`; `release` → `CONFLICT` with `{ requested, assigned }`.

### 5.3 Serialized asset state machine

`IN_STOCK → IN_TRANSIT → IN_STOCK` (dispatch, then receipt or reversal); `IN_STOCK → ASSIGNED → IN_STOCK` (assignment, return); `IN_STOCK|ASSIGNED → EXPENDED`; `IN_STOCK → RETIRED` (adjustment −1). `EXPENDED` and `RETIRED` are terminal; `IN_TRANSIT` is the only status with `base_id IS NULL`. Every transition is a guarded `UPDATE ... WHERE id = :id AND status IN (...) AND base_id ...` requiring row count 1, otherwise `INVALID_TRANSITION`.

### 5.4 Asset transitions per operation

| Service call | From | To | Base | Guard |
|---|---|---|---|---|
| `registerAsset` (purchase) | — | `IN_STOCK` | receiving | serial unique |
| `postMovement` `TRANSFER_OUT` −1 | `IN_STOCK` | `IN_TRANSIT` | `NULL` | base = source |
| `postMovement` `TRANSFER_IN` +1 | `IN_TRANSIT` | `IN_STOCK` | call's `baseId` | base is null |
| `allocate` | `IN_STOCK` | `ASSIGNED` | unchanged | base matches |
| `release` | `ASSIGNED` | `IN_STOCK` | unchanged | base matches |
| `expend` (available) | `IN_STOCK` | `EXPENDED` | unchanged | `fromAssignedQty = 0` |
| `expend` (assigned) | `ASSIGNED` | `EXPENDED` | unchanged | `fromAssignedQty = 1` |
| `postAdjustment` −1 retire | `IN_STOCK` | `RETIRED` | unchanged | `assetId` set, type matches, `base_id = :baseId` |

HLD has no retirement flow; this LLD defines retirement as an Admin adjustment on a specific asset (OQ-1).

### 5.5 In-transit derivation and conservation

In-transit is held by neither base, so it is derived from transfer-linked ledger rows grouped per transfer, as of business date `t`:

```text
outstanding(transfer, equipmentType, t) = sum(|TRANSFER_OUT| where occurred_at < t)
                                        - sum(TRANSFER_IN where occurred_at < t)   -- shared source_id
inTransitTotal(equipmentType, t)        = sum(outstanding where > 0)
```

Receipt and reversal both post `TRANSFER_IN`, so both close the outstanding amount. The business-date cutoff keeps a historical memo figure reproducible. The result is attributed to the source base (the base on the `TRANSFER_OUT` rows), avoiding a dependency on `transfers` while keeping the dashboard memo line explainable (HLD §5.2). `getInTransit` takes `asOf` in its filter as the exclusive business-date bound (default: tomorrow, so the current figure includes today's dispatches).

Global conservation, asserted by reconciliation:

```text
sum_bases(on_hand) + inTransitTotal = sum(PURCHASE) + sum(ADJUSTMENT) - sum(|EXPENDITURE|)
```

### 5.6 Invariants

| ID | Invariant | Enforced by |
|---|---|---|
| I1 | `on_hand_qty = sum(quantity_delta)` per `(base, equipmentType)` | projection + reconciliation |
| I2 | `0 <= assigned_qty <= on_hand_qty` | CHECK + guards |
| I3 | `assigned_qty` is the projection owned by `07`: open assignments net of return events and expenditure closures. `04` only stores and updates it (`allocate`/`release`/`expend`) and reconciles it against `07`'s `getOutstandingTotals` | guards + reconciliation with `expectedAssigned` |
| I4 | On-hand + in-transit conservation (§5.5) | reconciliation |
| I5 | Per transfer `sum(TRANSFER_OUT) + sum(TRANSFER_IN) <= 0`, equal to 0 once received or reversed | unique key + reconciliation |
| I6 | `SERIALIZED`: `count(IN_STOCK\|ASSIGNED at base) = on_hand`; `count(IN_TRANSIT) = inTransit` | transitions + reconciliation |
| I7 | `IN_TRANSIT` ⇔ null base; serial unique per type | CHECK + UNIQUE |
| I8 | Movements and adjustments are append-only | triggers |
| I9 | Kind, sign and source type are coherent | CHECK |

The projection is a sum, so a backdated movement updates current balances correctly; historical figures are recomputed from the ledger by business date (HLD §4.6), never from the projection.

## 6. Service Interfaces

`Tx` is the Drizzle `better-sqlite3` transaction type from `01-platform-foundation.md`. Every method runs inside the caller's transaction; the service never opens, commits or rolls back.

```ts
export type MovementKind = 'PURCHASE' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'EXPENDITURE' | 'ADJUSTMENT';
export type StockSourceType = 'PURCHASE' | 'TRANSFER' | 'EXPENDITURE' | 'ADJUSTMENT';
export type AssetStatus = 'IN_STOCK' | 'IN_TRANSIT' | 'ASSIGNED' | 'EXPENDED' | 'RETIRED';

export interface BalanceSnapshot { baseId: string; equipmentTypeId: string; onHandQty: number;
  assignedQty: number; availableQty: number; updatedAt: string | null }
export interface AssetSnapshot { id: string; equipmentTypeId: string; serialNumber: string;
  status: AssetStatus; baseId: string | null; updatedAt: string }
export interface PostMovementInput { baseId: string; equipmentTypeId: string; quantityDelta: number;
  kind: MovementKind; sourceType: StockSourceType; sourceId: string; sourceLineId: string;
  actorId: string; occurredAt: string; assetId?: string | null; fromAssignedQty?: number }
export interface MovementResult { movementId: string; balance: BalanceSnapshot; assetStatus?: AssetStatus }
export interface AvailabilityQuery { baseId: string; equipmentTypeId: string; quantity: number;
  check: 'AVAILABLE' | 'ON_HAND' }
export interface AvailabilitySnapshot { baseId: string; equipmentTypeId: string; onHandQty: number;
  assignedQty: number; availableQty: number; requested: number; check: 'AVAILABLE' | 'ON_HAND' }
export interface AllocationInput { baseId: string; equipmentTypeId: string; quantity: number;
  assignmentItemId: string; actorId: string; assetIds?: string[] }
export interface AllocationResult { assignedQty: number; availableQty: number; assetIds: string[] }
export interface ReleaseInput { baseId: string; equipmentTypeId: string; quantity: number;
  assignmentItemId: string; actorId: string; assetIds?: string[] }
export interface ReleaseResult { assignedQty: number; availableQty: number; assetIds: string[] }
export interface ExpendInput { baseId: string; equipmentTypeId: string; quantity: number;
  fromAssignedQty?: number; expenditureId: string; sourceLineId: string; actorId: string;
  occurredAt: string; assetIds?: string[] }
export interface ExpendResult { movementIds: string[]; balance: BalanceSnapshot }
export interface InTransitRow { transferId: string; sourceBaseId: string;
  equipmentTypeId: string; outstandingQty: number }
export interface InTransitSummary { rows: InTransitRow[]; totalQty: number }
export interface AdjustmentInput { baseId: string; equipmentTypeId: string; quantityDelta: number;
  reason: string; occurredAt?: string; actorId: string; assetId?: string }
export interface AdjustmentResult { adjustmentId: string; movementId: string; balance: BalanceSnapshot }
export interface AssignedTotalInput { baseId: string; equipmentTypeId: string; assignedQty: number }
export interface ReconciliationOptions { repair?: boolean;
  expectedAssigned?: AssignedTotalInput[]; trigger?: 'MANUAL' | 'SCHEDULED' }
export interface DriftRow { baseId: string; equipmentTypeId: string; onHandProjected: number;
  onHandExpected: number; assignedProjected: number; assignedExpected: number | null;
  repaired: boolean; blockedReason?: string }
export interface AssetDriftRow { baseId: string | null; equipmentTypeId: string; status: AssetStatus;
  assetsCount: number; ledgerExpected: number | null }
export interface ReconciliationReport { ok: boolean; repaired: boolean;
  trigger: 'MANUAL' | 'SCHEDULED'; rowsChecked: number; driftRows: DriftRow[];
  assetDriftRows: AssetDriftRow[];
  global: { onHandTotal: number; inTransitTotal: number; conservedTotal: number;
            expectedConservedTotal: number; difference: number };
  startedAt: string; finishedAt: string }
export interface InventoryService {
  postMovement(tx: Tx, input: PostMovementInput): MovementResult;
  checkAvailable(tx: Tx, query: AvailabilityQuery): AvailabilitySnapshot;
  allocate(tx: Tx, input: AllocationInput): AllocationResult;
  release(tx: Tx, input: ReleaseInput): ReleaseResult;
  expend(tx: Tx, input: ExpendInput): ExpendResult;
  getBalance(tx: Tx, baseId: string, equipmentTypeId: string): BalanceSnapshot;
  getInTransit(tx: Tx, filter?: { baseId?: string; equipmentTypeId?: string; asOf?: string }): InTransitSummary;
  postAdjustment(tx: Tx, input: AdjustmentInput): AdjustmentResult;
  rebuildBalances(tx: Tx, options?: ReconciliationOptions): ReconciliationReport;
  reconcile(tx: Tx, options?: ReconciliationOptions): ReconciliationReport;
  registerAsset(tx: Tx, input: { equipmentTypeId: string; serialNumber: string;
    baseId: string; actorId: string }): AssetSnapshot;
  getAsset(tx: Tx, assetId: string): AssetSnapshot | null;
}
export function createInventoryService(deps: { clock: Clock; audit: AuditService }): InventoryService;
```

| Method | Called by | Writes | Notable errors |
|---|---|---|---|
| `postMovement` | `05`, `06`, `07`, adjustment use case | movement, balance, asset state | `INSUFFICIENT_STOCK`, `CONFLICT`, `INVALID_TRANSITION` |
| `checkAvailable` | `06`, `07` | nothing | `INSUFFICIENT_STOCK` |
| `allocate` / `release` | `07` | `assigned_qty`, asset state | `INSUFFICIENT_STOCK`, `CONFLICT`, `INVALID_TRANSITION` |
| `expend` | `07` | movement, both balance columns, asset state | `INSUFFICIENT_STOCK`, `INVALID_TRANSITION`, `VALIDATION_ERROR` |
| `getBalance` / `getInTransit` / `getAsset` | `06`–`08` | nothing | `NOT_FOUND` for asset |
| `postAdjustment` | adjustment route | adjustment, movement, balance, asset, audit | `INSUFFICIENT_STOCK`, `VALIDATION_ERROR` |
| `rebuildBalances` / `reconcile` | reconciliation route, nightly job | balances (repair), audit | `CONFLICT` (blocked repair) |
| `registerAsset` | `05` | asset | `CONFLICT` (serial) |

`expend` is the only expenditure balance writer; `postMovement` is the single physical movement primitive it delegates to. A caller must never combine them for one expenditure (§8.4).

## 7. API Endpoints

All routes require a session and live under `/api/v1`. Base scope is resolved by LLD `02`; out-of-scope base IDs return `404`.

### 7.1 GET `/api/v1/inventory/balances`

- Permission `inventory:read` (all three roles; scoped for non-Admins).
- Query (strict): `baseId?`, `equipmentTypeId?`, `includeZero?` (default false), `page` (default 1), `pageSize` (default 25, max 100).
- `200`:

```json
{ "data": [ { "baseId": "01930f6e-...", "equipmentTypeId": "01930f80-...",
  "onHandQty": 100, "assignedQty": 10, "availableQty": 90,
  "updatedAt": "2026-12-18T09:14:03Z" } ],
  "meta": { "page": 1, "pageSize": 25, "total": 1 } }
```

- Status: `200`, `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`.

### 7.2 GET `/api/v1/inventory/ledger`

- Permission `inventory:read`, same scope.
- Query: `baseId?`, `equipmentTypeId?`, `kind?`, `assetId?`, `from?`, `to?` (half-open on `occurred_at`), `page`, `pageSize`. Sort whitelist `occurredAt`, `recordedAt` (default `recordedAt desc`).
- `200`: `{ data: StockMovementDTO[], meta: { page, pageSize, total } }`, where the DTO adds `sourceType`, `sourceId`, `assetId`, `occurredAt`, `recordedAt`, `actorId`.
- Status: `200`, `400`, `401`, `403`, `404`.

### 7.3 POST `/api/v1/inventory/adjustments`

- Permission `inventory:adjust`, **Admin only**; `Idempotency-Key` required (LLD `01`).
- Route then calls `requireBaseScope(ctx, baseId)` (Admin passes trivially; out-of-scope base → `404`), and the service trusts the caller per the contract.
- Body (strict):

```ts
export const adjustmentCreateSchema = z.object({
  baseId: idSchema,
  equipmentTypeId: idSchema,
  quantityDelta: z.number().int().refine((v) => v !== 0, 'must be non-zero'),
  reason: z.string().trim().min(5).max(500),
  occurredAt: businessDateSchema.optional(),   // defaults to UTC today; future dates rejected
  assetId: idSchema.optional(),                // required for SERIALIZED; asset must be IN_STOCK
}).strict();
```

```json
{ "baseId": "01930f6e-...", "equipmentTypeId": "01930f80-...", "quantityDelta": -5,
  "reason": "Damaged rounds destroyed during inspection", "occurredAt": "2026-12-18" }
```

- `201`: `{ id, baseId, equipmentTypeId, assetId, quantityDelta, reason, occurredAt, actorId, stockMovementId, createdAt, balance: { onHandQty, assignedQty, availableQty } }`.
- Rules: base and equipment type exist and are active; a negative delta must leave `on_hand + delta >= assigned`; for `SERIALIZED` only `-1` with an `IN_STOCK` asset at that base is accepted (retirement); positive serialized adjustments are rejected (OQ-3).
- Status: `201`, `400`, `401`, `403`, `404`, `409 INSUFFICIENT_STOCK`, `409 CONFLICT`, `422 IDEMPOTENCY_CONFLICT`, `429`, `500`.

### 7.4 POST `/api/v1/inventory/reconciliation`

- Permission `inventory:reconcile`, **Admin only**, global (no base scope).
- Body (strict): `{ "repair": boolean }`, default false. `Idempotency-Key` optional; the operation is naturally idempotent and always audited.
- `200` (even when drift is found; `ok` carries the result):

```json
{ "data": { "ok": false, "repaired": false, "trigger": "MANUAL", "rowsChecked": 42,
  "driftRows": [ { "baseId": "01930f6e-...", "equipmentTypeId": "01930f80-...",
    "onHandProjected": 90, "onHandExpected": 95, "assignedProjected": 10,
    "assignedExpected": 10, "repaired": false } ],
  "assetDriftRows": [],
  "global": { "onHandTotal": 12980, "inTransitTotal": 150, "conservedTotal": 13130,
              "expectedConservedTotal": 13130, "difference": 0 },
  "startedAt": "2026-12-18T02:00:00Z", "finishedAt": "2026-12-18T02:00:01Z" } }
```

- Repair policy: on-hand is always repairable from the ledger; assigned only when `expectedAssigned` is supplied (§8.5). A row whose expected assigned exceeds expected on-hand gets `blockedReason` and is never written.
- Status: `200`, `400`, `401`, `403`, `409 CONFLICT` (lock timeout), `500`.

## 8. Transaction and Concurrency Design

### 8.1 Boundary ownership

Every command runs in one `BEGIN IMMEDIATE` transaction opened by the caller (route or sibling service) through the LLD `01` helper. Inventory methods accept `Tx` and never nest transactions. Document rows, movements, projection, asset updates and the audit row commit together or not at all (HLD §5.8).

### 8.2 Canonical write order in `postMovement`

```text
postMovement(tx, input):
  validateSignKindSource(input); equipmentType = catalog.getEquipmentType(tx, input.equipmentTypeId)
  validateTrackingMode(equipmentType, input); if input.assetId: validateAssetExists(tx, ...)
  INSERT stock_movements (..., dedupeKey, recordedAt = now)
      # UNIQUE violation -> DuplicateMovementError (CONFLICT); nothing else written yet
  balance = applyBalanceDelta(tx, input)              # one guarded statement, §8.3
  asset = input.assetId ? applyAssetTransition(tx, input) : null
      # guarded UPDATE, row count 1 required, else InvalidAssetTransitionError (tx rolls back)
  return { movementId, balance, assetStatus: asset?.status }
```

Inserting the movement first makes duplicate posting fail before balance work. Any later failure rolls the movement back, so no partial effect can commit.

### 8.3 Balance projection algorithm

```text
applyBalanceDelta(tx, { baseId, equipmentTypeId, quantityDelta: d, fromAssignedQty: f = 0 }):
  now = clock.now()
  if d > 0:
    assert f == 0
    UPSERT inventory_balances (baseId, etId, on_hand_qty = d, assigned_qty = 0, updated_at = now)
      ON CONFLICT (base_id, equipment_type_id)
      DO UPDATE SET on_hand_qty = on_hand_qty + d, updated_at = now
  else:
    q = -d; assert 0 <= f <= q
    changed = UPDATE inventory_balances
      SET on_hand_qty = on_hand_qty - q, assigned_qty = assigned_qty - f, updated_at = now
      WHERE base_id = :baseId AND equipment_type_id = :etId
        AND on_hand_qty >= q AND assigned_qty >= f AND on_hand_qty - assigned_qty >= q - f
    if changed == 0: throw InsufficientStockError(current balance details)
  return getBalance(tx, baseId, equipmentTypeId)
```

The single statement protects the `assigned_qty <= on_hand_qty` CHECK during expenditure from assigned stock (HLD §5.7).

### 8.4 `expend` ordering

```text
expend(tx, input):
  q = input.quantity
  if SERIALIZED:
    assert (input.assetIds?.length ?? 0) == q
    f = count(asset.status == 'ASSIGNED' for asset in input.assetIds)   # derived, never trusted
    if input.fromAssignedQty != null and input.fromAssignedQty != f:
      throw ValidationError('fromAssignedQty does not match assigned assets')
  else:
    f = input.fromAssignedQty ?? 0
  checkAvailable(tx, { ..., quantity: q - f, check: 'AVAILABLE' })   # rich error only
  for each asset in input.assetIds (SERIALIZED, one movement per asset):
    postMovement(tx, { kind: 'EXPENDITURE', quantityDelta: -1,
                       fromAssignedQty: asset.status == 'ASSIGNED' ? 1 : 0, assetId })
  (QUANTITY): postMovement(tx, { kind: 'EXPENDITURE', quantityDelta: -q, fromAssignedQty: f })
  return balance
```

`expend` is the single balance writer for expenditure: `07` calls it once per expenditure line and MUST NOT also call `postMovement` for the same expenditure. Forbidden: `postMovement(EXPENDITURE)` plus a separate consume/close step (or a separate `release`), which would decrement on-hand twice or assigned twice. For serialized lines the assigned count comes from asset status; a supplied `fromAssignedQty` is only a cross-check and must equal the derived count, else `VALIDATION_ERROR`.

The pre-read only improves the error message; the guarded UPDATE is authoritative. Assignment document closure is the caller's responsibility in `07`, in the same transaction.

### 8.5 Reconciliation algorithm

```text
reconcile(tx, { repair = false, expectedAssigned, trigger = 'MANUAL' }):
  now = clock.now()
  expectedOnHand = SELECT base_id, equipment_type_id, SUM(quantity_delta)
                   FROM stock_movements GROUP BY 1, 2
  actual = SELECT * FROM inventory_balances; assignedMap = index(expectedAssigned by key)
  hasAssignedSnapshot = expectedAssigned != null     # complete snapshot: missing key means 0
  for key in union(expectedOnHand, actual):
    eOn = expectedOnHand[key] ?? 0; aOn = actual[key]?.onHandQty ?? 0
    aAs = actual[key]?.assignedQty ?? 0
    eAs = hasAssignedSnapshot ? (assignedMap[key] ?? 0) : null
    if aOn != eOn or (eAs != null and aAs != eAs) or aAs < 0 or aAs > aOn:
      driftRows.push({ ..., blockedReason: repair and eAs != null and eAs > eOn
                                              ? 'assigned_exceeds_on_hand' : undefined })
  assetDrift = per SERIALIZED type and status (table below)
  inTransit = getInTransit(tx).totalQty; conserved = SUM(inventory_balances.on_hand_qty) + inTransit
  expectedConserved = SUM(PURCHASE) + SUM(ADJUSTMENT) - SUM(-EXPENDITURE)
  if repair:
    for row in driftRows where not blocked:
      targetAs = row.assignedExpected ?? min(row.assignedProjected, row.onHandExpected)
      UPSERT inventory_balances (base_id, equipment_type_id, on_hand_qty = :eOn,
        assigned_qty = :targetAs, updated_at = now)
        ON CONFLICT (base_id, equipment_type_id) DO UPDATE
        SET on_hand_qty = excluded.on_hand_qty, assigned_qty = excluded.assigned_qty,
            updated_at = excluded.updated_at                          # one statement, CHECK-safe
      row.repaired = true
  repaired = any(row.repaired for row in driftRows)
  auditCtx = trigger == 'SCHEDULED' ? systemContext(newRequestId()) : ctx
  audit.record(tx, buildAuditEvent(auditCtx, { action: 'RECONCILIATION_RUN',
    entityType: 'RECONCILIATION', entityId: auditCtx.requestId, baseId: null,
    correlationId: auditCtx.requestId,
    after: { trigger, repaired, driftRows: n, assetDriftRows: n, difference } }))
  return report
```

`systemContext(requestId)` is the scheduled job's `RequestContext` with `actorId: null` and no client address (type owned by LLD `01`). `expectedAssigned`, when supplied, is a complete snapshot: a key absent from it means 0, so stale assigned stock at a settled key is still reported.

Asset drift expectations (`baseId` is null only for `IN_TRANSIT`):

| status | grouped by | `ledgerExpected` |
|---|---|---|
| `IN_STOCK` | (base, type) | `onHandExpected − assignedExpected`; without an assigned snapshot, `onHandExpected − count(ASSIGNED)` (the combined check of I6) |
| `ASSIGNED` | (base, type) | `assignedExpected`; null without a snapshot |
| `IN_TRANSIT` | (type) | in-transit outstanding for the type (§5.5) |
| `EXPENDED` / `RETIRED` | (base, type) | assets at that key whose movement history ends in `EXPENDITURE` / a −1 `ADJUSTMENT`; a mismatch between status and history is drift |

`rebuildBalances` is the repair-only entry point used by tests and maintenance: `reconcile` with `repair: true`, no `expectedAssigned`, and the same upsert, so missing balance rows are inserted at their expected on-hand values (assigned 0) and every written row is marked `repaired`. Zero rows are kept.

### 8.6 Locking, idempotency and the nightly hook

- WAL allows one writer. `BEGIN IMMEDIATE` takes the write lock up front; `busy_timeout` (5 s) absorbs contention. Availability checks run inside the lock after any prior writer committed, so read-check-write cannot interleave (HLD §9.2).
- `SQLITE_BUSY` after timeout maps to `CONFLICT` (retryable); no automatic retry inside the service.
- API retries are absorbed by `Idempotency-Key` (LLD `01`); the movement unique key protects against double posting of an existing document.
- Nightly hook `runNightlyReconciliation({ db, loadExpectedAssigned, clock })`: builds a system `RequestContext` (`actorId: null`, fresh `requestId`, no client address), opens one IMMEDIATE transaction, calls `reconcile(tx, { expectedAssigned: loadExpectedAssigned(tx), repair: false, trigger: 'SCHEDULED' })`, commits, logs the summary and returns exit code `0` when `ok`, `2` on drift. The scheduler entrypoint (hosting undecided) supplies `loadExpectedAssigned` from `AssignmentService.getOutstandingTotals(tx)` (LLD `07`); inventory never imports assignments, preserving HLD §3.1. That snapshot is complete: a key absent from it means 0, so stale assigned stock at a settled key is still drift. Repair stays manual unless operations enable it.

## 9. Authorization

| Surface | Permission | Roles | Scope |
|---|---|---|---|
| Balances, ledger | `inventory:read` | Admin, Base Commander, Logistics Officer | Admin all; others `user_base_access`; out-of-scope base → 404 |
| Adjustment endpoint | `inventory:adjust` | Admin only | `requireBaseScope(ctx, baseId)`; Admin passes trivially; out-of-scope base → 404 |
| Reconciliation endpoint | `inventory:reconcile` | Admin only | Global |
| Service primitives | none | Internal | Caller already authorized; the service trusts the caller per the contract |

List queries receive `baseIds: 'ALL' | string[]` from `resolveBaseScope` (LLD `02`) and filter in SQL, never after fetching. UI hiding is cosmetic (HLD §6.5).

## 10. Error Handling

Domain errors extend the LLD `01` `AppError` and map to the canonical envelope.

| Domain error | Code | HTTP | Raised when |
|---|---|---|---|
| `InsufficientStockError` | `INSUFFICIENT_STOCK` | 409 | Guarded update affects 0 rows; details `{ baseId, equipmentTypeId, requested, available, onHand, assigned }` |
| `DuplicateMovementError` | `CONFLICT` | 409 | `dedupe_key` unique violation; details `{ sourceType, sourceId, sourceLineId }` |
| `InvalidAssetTransitionError` | `INVALID_TRANSITION` | 409 | Asset guard affects 0 rows; details `{ assetId, fromStatus, operation }` |
| `SerialNumberConflictError` | `CONFLICT` | 409 | `(equipment_type_id, serial_number)` exists |
| `AssetNotFoundError` | `NOT_FOUND` | 404 | Asset unknown for the given type/base |
| `InvalidAdjustmentError` | `VALIDATION_ERROR` | 400 | Zero delta, bad reason, future date, serialized positive delta, asset on quantity type |
| `ValidationError` (LLD `01`) | `VALIDATION_ERROR` | 400 | Inactive base or equipment reference; tracking-mode violation; serialized `fromAssignedQty` mismatch (§8.4) |
| `IdempotencyConflictError` | `IDEMPOTENCY_CONFLICT` | 422 | Same key, different payload (LLD `01`) |
| `PermissionError` | `FORBIDDEN` | 403 | Missing permission (`inventory:adjust`, `inventory:reconcile`) |
| `BaseAccessError` | `NOT_FOUND` | 404 | Base missing or outside scope |
| `SQLITE_BUSY` after timeout | `CONFLICT` | 409 | Lock not acquired |
| Other CHECK/UNIQUE failure | `INTERNAL_ERROR` | 500 | A pre-check was bypassed; logged with constraint name and alerted |

Messages are human-readable and never contain SQL, stack traces or file paths. `requestId` is always present.

## 11. Observability and Audit

Audit rows, written in the same transaction via `AuditService.record`:

| Action | Entity | Before/after payload |
|---|---|---|
| `ADJUSTMENT_POSTED` | `ADJUSTMENT` | before `null`; after `{ quantityDelta, reason, assetId, onHandQty, assignedQty }` |
| `RECONCILIATION_RUN` | `RECONCILIATION` | after `{ trigger, repaired, driftRows, assetDriftRows, difference }`; `actorId` null for scheduled runs |

Asset lifecycle changes from purchases, transfers, assignments and expenditures ride the caller's document audit event (`PURCHASE_CREATED`, `TRANSFER_DISPATCHED`, …) with asset IDs in the after JSON; inventory does not duplicate those rows.

Diagnostic logs (Pino, correlated by `requestId`): `inventory.movement.posted` `{ movementId, kind, baseId, equipmentTypeId, quantityDelta, balanceAfter }`; `inventory.movement.rejected` `{ code, kind, sourceType, sourceId }`; `inventory.reconciliation.completed` `{ trigger, ok, repaired, driftRows, assetDriftRows, difference, durationMs }`; `inventory.reconciliation.drift` at `error` level per drifted key when `ok = false`.

Log-field metrics for the drain: counter `inventory_movement_total{kind}`, gauge `inventory_reconcile_drift_rows`, histogram `inventory_reconcile_duration_ms`, counter `inventory_insufficient_stock_total`. No serial numbers are logged; asset IDs only.

## 12. Test Plan

Integration tests run against a real migrated SQLite database with fixed IDs (contract §12).

| # | Case | Setup | Expected |
|---|---|---|---|
| T1 | Purchase movement | post `PURCHASE +10` | movement row; balance 10/0; available 10 |
| T2 | Duplicate posting | post identical movement twice | second `CONFLICT`; one movement; balance unchanged |
| T3 | Duplicate key, different payload | same key, different delta | `CONFLICT`; no balance change |
| T4 | Insufficient on dispatch | on-hand 5, `TRANSFER_OUT -10` | `INSUFFICIENT_STOCK`; no movement; balance 5 |
| T5 | Assigned stock is not available | on-hand 10, assigned 4, `TRANSFER_OUT -7` | `INSUFFICIENT_STOCK` (available 6) |
| T6 | Allocate limits | on-hand 5: allocate 5 then 1 | assigned 5; second `INSUFFICIENT_STOCK` |
| T7 | Release limits | assigned 3, release 4 | `CONFLICT`; assigned unchanged |
| T8 | Expend from available | on-hand 10, assigned 2, expend 8 | on-hand 2, assigned 2, available 0 |
| T9 | Expend from assigned, one statement | on-hand 5, assigned 5, expend 3 with `f=3` | on-hand 2, assigned 2; CHECK never violated |
| T10 | Expend partial assigned | on-hand 5, assigned 5, expend 3 with `f=1` | `INSUFFICIENT_STOCK` (available 0 < 2) |
| T11 | Negative adjustment below assigned | on-hand 10, assigned 8, delta −5 | `INSUFFICIENT_STOCK`; unchanged |
| T12 | Negative adjustment to assigned floor | on-hand 10, assigned 8, delta −2 | on-hand 8, assigned 8 |
| T13 | Conservation through transfer | purchase 10, dispatch 4, receive 4 | on-hand + in-transit = 10 at every step; in-transit 4 then 0 |
| T14 | Transfer reversal | dispatch 4, reverse | in-transit 0; source on-hand restored; asset `IN_STOCK` at source |
| T15 | Projection rebuild equality | random movements, then corrupt balances | `reconcile(repair:false)` reports drift; `rebuildBalances` makes projection equal ledger sums |
| T16 | Serialized lifecycle | asset A: purchase → dispatch → receive → assign → return → expend; asset B: purchase → retire | status/base follows §5.4; `IN_TRANSIT` has null base; `EXPENDED` and `RETIRED` are terminal |
| T17 | Illegal asset transition | dispatch an `ASSIGNED` asset | `INVALID_TRANSITION`; no movement; asset unchanged |
| T18 | Location CHECK | raw SQL sets `IN_TRANSIT` with a base | CHECK violation; rollback |
| T19 | Immutability triggers | UPDATE/DELETE on movements and adjustments | trigger abort; balance row still updatable |
| T20 | Serial uniqueness | register same `(equipmentTypeId, serialNumber)` twice | `CONFLICT` |
| T21 | Tracking-mode validation | quantity type with `assetId`; serialized without | `VALIDATION_ERROR` |
| T22 | Asset drift detection | raw SQL moves an asset's `base_id` | reconciliation reports `assetDriftRows`; no silent repair |
| T23 | Global conservation | dispatch a transfer, reconcile | `difference = 0`; in-transit included |
| T24 | Concurrent writers | two connections both read available 5, dispatch 5 | second waits on `BEGIN IMMEDIATE`, then `INSUFFICIENT_STOCK`; never negative |
| T25 | Repair blocked | expected assigned 10, expected on-hand 5 | `blockedReason: assigned_exceeds_on_hand`; no write; CHECK intact |
| T26 | Serialized expend assigned count | `ASSIGNED` asset, `expend` with `fromAssignedQty: 0` | `VALIDATION_ERROR`; no movement; balance unchanged |
| T27 | Complete assigned snapshot | balance assigned 5 at a key absent from `expectedAssigned` | reconciliation reports drift (missing key means 0) |
| T28 | Repair inserts missing row | ledger has a key with no balance row; `rebuildBalances` | row inserted at expected on-hand; `repaired: true` |

## 13. Open Questions and Deviations

Decisions taken here, recorded for reviewer confirmation:

- **OQ-1 Retirement.** HLD defines `RETIRED` without a path. Decision: Admin adjustment with `assetId` and `quantityDelta = -1` on an `IN_STOCK` asset; ledger movement and asset transition post together. `RETIRED` is terminal.
- **OQ-2 In-transit attribution.** Attributed to the dispatching base and derived from `stock_movements` (§5.5), so inventory keeps no dependency on `transfers`. A destination-side memo view belongs to `08-dashboard-and-reporting.md`.
- **OQ-3 Serialized adjustments.** Positive serialized adjustments are rejected; serialized stock enters only through purchases (`registerAsset`). This avoids inventing serial identities in a correction flow. It is an intentional narrowing of the HLD's `ADJUSTMENT ±` wording, recorded as a deviation below.
- **OQ-4 Zero balance rows.** Rows are kept at zero, never deleted; the balances endpoint hides them unless `includeZero=true`.
- **OQ-5 Assigned reconciliation input.** Because Assignments depends on Inventory (HLD §3.1), `expectedAssigned` is supplied by the caller (route or nightly entrypoint) from LLD `07`; inventory imports neither assignment tables nor services.
- **OQ-6 Repair policy.** On-hand is always provable from the ledger and repairable. Assigned is repaired only with `expectedAssigned` evidence; otherwise violations are reported, not guessed.
- **OQ-7 Backdated adjustments.** Past business dates are allowed; future dates are rejected. Current balances remain correct because the projection is a sum; historical reports come from the ledger.
- **OQ-8 Asset document references.** `assets` stores status and location only; assignment/transfer/expenditure references live on document lines (see LLDs `05`/`06`/`07`), matching the HLD §4.4 ERD direction and avoiding cross-module FK cycles. This narrows the HLD §4.3 `Asset` field list; recorded as a deviation below.

### Deviations

DEVIATION: Adjustment never rewrites `assigned_qty`; an assigned correction requires a return (or assignment closure) first.
HLD reference: HLD §5.1, §5.3 (`ADJUSTMENT` may change assigned "only as a constrained correction").
Rationale: `assigned_qty` is `07`'s projection with document evidence; a manual adjustment would bypass it and could disagree with assignment history.
Impact: `07` must expose the return/closure before an Admin corrects assigned stock; reconciliation reports residual assigned drift.

DEVIATION: Positive serialized adjustments are rejected (OQ-3).
HLD reference: HLD §5.1, §5.3 (`ADJUSTMENT ±`).
Rationale: A positive serialized adjustment would have to invent a serial identity; purchases are the only asset-creation path.
Impact: `05` remains the only creator of assets.

DEVIATION: `assets` stores lifecycle state and location only; document-line references replace the HLD §4.3 `Asset` assignment/transfer fields.
HLD reference: HLD §4.3 (`Asset`: optional assignment/transfer references).
Rationale: Document-line references match the HLD §4.4 ERD direction and avoid cross-module FK cycles.
Impact: `06` and `07` store asset references on their lines; resolving a current holder joins those lines.
