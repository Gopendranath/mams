# 08 Dashboard and Reporting LLD

| | |
|---|---|
| **Document type** | Low-Level Design |
| **Module** | Dashboard and Reporting (read-only) |
| **Version** | 1.0 |
| **Date** | 18 December 2026 |
| **Status** | Implementation-ready |
| **Depends on** | HLD.md, `00-architecture-contract.md` |

## 1. Purpose and Scope

This LLD specifies the read-only dashboard module: two HTTP endpoints that project the stock ledger and the assignment ledger into period metrics, plus the query strategy, authorization, error mapping and test plan behind them.

In scope:

- `GET /api/v1/dashboard/summary` — opening/closing balances, purchases, transfers in/out, net movement, expended, adjustments, assigned at period end, available, in-transit memo.
- `GET /api/v1/dashboard/net-movement` — the Purchases / Transfers In / Transfers Out breakdown per equipment type.
- Filters `from`, `to` (half-open `[from, to)`), `baseId`, `equipmentTypeId`.
- Permission `dashboard:read` with base scoping.

Out of scope:

- All writes. This module owns no tables and exposes no mutation.
- React components. The `(app)/dashboard` server component consumes `DashboardService`; its rendering is UI work outside this document.
- Rollup/materialized tables. They are a future optimization (HLD 14, item 3) and an open question (Section 13), not part of this design.
- CSV/PDF export (HLD 14, item 2).

## 2. Context and Dependencies (HLD Traceability)

| Source | What it fixes |
|---|---|
| HLD 5.2 | Metric formulas, including `NetMovement` excluding expenditure and adjustment (A15) |
| HLD 4.6 | Historical figures come from the ledger by business date, never from the current projection |
| HLD 6.4 | All three roles may view dashboard metrics (scope) and net-movement breakdown |
| HLD 7.2, 7.3 | The two routes, and the representative summary response |
| HLD 9.1 | p95 < 800 ms for the dashboard on realistic data; targeted indexes; optional rollups |
| HLD 1.6 A1, A2, A3, A15 | Point-in-time semantics of assigned/available; on-hand meaning; dispatch/receipt; net movement |

Module dependencies (HLD Section 3): Inventory Management owns `stock_movements` and `inventory_balances`; Assignments and Expenditures owns `assignments`, `assignment_items`, `assignment_returns`, `expenditures`, `expenditure_items`; catalog and bases are master data. Dashboard depends on all of them and none depends on Dashboard. It reaches 04 and 07 through their service read models (`InventoryService.getInTransit`, `AssignmentService.getAssignedAt`), never their tables (contract Section 7).

Cross-LLD references: `02-authentication-and-rbac.md` (guards, base scope), `03-bases-and-equipment-catalog.md` (base and equipment lookups), `04-inventory-ledger.md` (movement ledger, in-transit read model), `06-transfers.md` (in-transit operational view), `07-assignments-and-expenditures.md` (assigned-at read model), `01-platform-foundation.md` (errors, request IDs, clock, rate limiter, read transaction).

## 3. Module Layout

```text
src/
  app/
    api/v1/dashboard/
      summary/route.ts        # GET: auth → validate → service → envelope
      net-movement/route.ts   # GET: auth → validate → service → envelope
    (app)/dashboard/page.tsx  # server component; calls DashboardService directly
  server/modules/dashboard/
    service.ts                # DashboardService: orchestrates snapshot reads, derives metrics
    repository.ts             # read-model SQL over stock_movements; snapshot wrapper
    formulas.ts               # pure functions: deriveSummary, reconcile, defaults
    schema.ts                 # Zod query + response schemas (shared with UI)
    types.ts                  # Domain types (no runtime code)
    errors.ts                 # re-exports NOT_FOUND for base/equipment resolution
    formulas.test.ts          # pure unit tests
    dashboard.test.ts         # integration tests against migrated SQLite
```

Layering follows the contract: route handlers parse HTTP and map errors; `service.ts` holds the derivation logic; `repository.ts` holds parameterized SQL. No other module imports `repository.ts`.

## 4. Detailed Data Model (Read Model)

This module owns **no tables** (contract Section 7). It reads, never writes:

| Table | Owner LLD | Columns read | Purpose |
|---|---|---|---|
| `stock_movements` | 04 | `base_id`, `equipment_type_id`, `quantity_delta`, `kind`, `source_type`, `source_id`, `occurred_at` | Opening/closing, period components |
| `equipment_types` | 03 | `id`, `name`, `category`, `unit_of_measure` | Breakdown labels, filter existence |
| `bases` | 03 | `id`, `is_active` | Scope size and metadata only |
| `user_base_access` | 02 | `user_id`, `base_id` | Scope resolution (via LLD 02) |

Assigned and in-transit are not table reads. The service calls `AssignmentService.getAssignedAt(tx, { baseIds, equipmentTypeId?, at })` (07) and `InventoryService.getInTransit(tx, { asOf, baseId?, equipmentTypeId? })` (04) inside the read snapshot. This module imports neither module's schema nor repository, so `assignments`, `assignment_items`, `assignment_returns`, `expenditures` and `expenditure_items` never appear in its SQL.

`inventory_balances` is deliberately **not** read on the request path; see 4.3.

### 4.1 Read-model types

```ts
export interface MovementAggregate {
  opening: number;          // Σ delta, occurred_at < from
  purchases: number;        // Σ delta, PURCHASE in [from, to)
  transfersIn: number;      // Σ delta, TRANSFER_IN in [from, to)
  transfersOut: number;     // Σ |delta|, TRANSFER_OUT in [from, to)
  expended: number;         // Σ |delta|, EXPENDITURE in [from, to)
  adjustments: number;      // Σ delta (signed), ADJUSTMENT in [from, to)
  closingByLedger: number;  // Σ delta, occurred_at < to
}

export interface NetMovementAggregateRow {
  equipmentTypeId: string;
  equipmentTypeName: string;
  category: 'VEHICLE' | 'WEAPON' | 'AMMUNITION' | 'OTHER';
  unitOfMeasure: string;
  purchases: number;
  transfersIn: number;
  transfersOut: number;
}
```

### 4.2 Index usage matrix

| Query | Effective filter | Index used (HLD 4.7) |
|---|---|---|
| Movement aggregate | `baseId` + `equipmentTypeId` | `stock_movements (base_id, equipment_type_id, occurred_at)` |
| Movement aggregate | `baseId` only | same index, `base_id` prefix, `occurred_at` range per equipment |
| Movement aggregate | `equipmentTypeId` only | `stock_movements (equipment_type_id, occurred_at)` |
| Movement aggregate | none (all scope bases) | `stock_movements (occurred_at)` for narrow periods; base-order index scan for wide ones |
| Assigned at `t1` (inside 07) | `baseIds`, optional equipment | Defined by 07 §4: `assignments (base_id, assigned_at)`, `assignment_returns (assignment_item_id, returned_at)`, `expenditure_items (assignment_item_id)` |
| In-transit at `t1` (inside 04) | `baseId`, optional equipment | Defined by 04 §5.5: `stock_movements (base_id, equipment_type_id, occurred_at)` and `(source_type, source_id)` for per-transfer settlement |

ISO `YYYY-MM-DD` dates sort lexicographically, so all range predicates are plain string comparisons on `occurred_at`.

### 4.3 Why `inventory_balances` and transfer tables are not on the hot path

- `inventory_balances` is a **current** projection that is mutated in place; it cannot answer "on-hand at 2027-01-01" after later movements (HLD 4.6). Reading it for a historical metric would silently rewrite the past.
- It is used as a **test oracle** instead: for a fixture in which the projection was built from the same ledger, the summary with `to = tomorrow` must equal `on_hand_qty` and `assigned_qty` per `(base, equipment)`.
- The in-transit memo comes from `InventoryService.getInTransit(tx, { asOf: t1, … })` (04 §5.5), which derives it from `stock_movements` by business date, so it is historically correct; the `transfers`/`transfer_items` status view in `06-transfers.md` remains the operational UI. 08 reads no transfer dates.

## 5. Domain Rules and Invariants

### 5.1 Notation

- `G` = resolved base group; `E` = optional equipment type filter; `[t0, t1) = [from, to)`.
- `D` = rows of `stock_movements` with `base_id ∈ G` and (`E` unset or `equipment_type_id = E`).
- All quantities are integers. Signs follow HLD 5.1: `PURCHASE +`, `TRANSFER_IN +`, `TRANSFER_OUT −`, `EXPENDITURE −`, `ADJUSTMENT ±`.

### 5.2 Metric definitions

```text
Opening      = Σ quantity_delta            over D where occurred_at < t0
Purchases    = Σ quantity_delta            over D where t0 ≤ occurred_at < t1, kind = PURCHASE
TransfersIn  = Σ quantity_delta            over D where t0 ≤ occurred_at < t1, kind = TRANSFER_IN
TransfersOut = Σ |quantity_delta|          over D where t0 ≤ occurred_at < t1, kind = TRANSFER_OUT
Expended     = Σ |quantity_delta|          over D where t0 ≤ occurred_at < t1, kind = EXPENDITURE
Adjustments  = Σ quantity_delta (signed)   over D where t0 ≤ occurred_at < t1, kind = ADJUSTMENT
Closing      = Opening + Purchases + TransfersIn - TransfersOut - Expended + Adjustments
NetMovement  = Purchases + TransfersIn - TransfersOut
```

`Closing` is algebraically identical to `Σ quantity_delta where occurred_at < t1`, because rows partition into `< t0` and `[t0, t1)`. The repository computes both; the service returns the decomposition and reports the difference (5.3).

### 5.3 Reconciliation identity

```text
closingBalance - openingBalance = netMovement - expended + adjustments
```

`reconciliationDifference = closingByLedger - closingBalance`. It is 0 whenever every movement respects its kind→sign invariant. A non-zero value means a malformed ledger row (for example a `TRANSFER_OUT` with a positive delta) and is logged as `dashboard.reconciliation_mismatch`; the response still returns the decomposed figures plus the difference, never a silently wrong total. Integration tests assert 0 for every fixture and filter combination.

### 5.4 Point-in-time figures at period end

`Assigned(t1)` is the point-in-time allocation at period end. 08 calls `AssignmentService.getAssignedAt(tx, { baseIds: G, equipmentTypeId: E, at: t1 })` and sums the returned `assignedQty` rows (`07-assignments-and-expenditures.md` §6). 07 owns the computation: it reconstructs outstanding item quantities from assignment, return and expenditure-closure events (`outstanding_qty = quantity - returned_qty - expended_qty`, 07 §4.2) and applies the contract's `Assigned(t)` boundary rule to `at`. 08 restates neither the formula nor the timestamp comparison; `at = t1` is its only input, and the call runs inside the same snapshot as the other figures.

`Available(t1) = Closing(t1) - Assigned(t1)`, **not clamped**: under normal invariants it is non-negative, but a backdated correction can make a historical instant inconsistent, and a negative number is the honest signal. The service logs `dashboard.negative_available` when it occurs.

`InTransit(t1)` is `InventoryService.getInTransit(tx, { asOf: t1, baseId, equipmentTypeId })`, summed over each base in `G` because the filter takes one base (`04-inventory-ledger.md` §6). 04 owns the derivation: outstanding per transfer and equipment type, attributed to the dispatching base, with `asOf` as the exclusive business-date bound (04 §5.5). For the ledger and in-transit figures one boundary rule applies: business date < t1. The figure explains a source-base decrease before the destination increase (HLD 5.2); inbound shipments are visible on the destination's transfers page (06), not in this memo (Section 13).

### 5.5 Period and grouping semantics

- Half-open `[from, to)`: a movement exactly on `t0` is in the period; exactly on `t1` is not.
- Business-date granularity: `occurred_at` is a UTC calendar day. Intra-day ordering is not represented; a same-day dispatch and receipt net to zero for any later `t1`.
- Reports are reconstructed from the ledger **as of now**, not as known at `t1`: a backdated movement posted later changes the historical report. This is intended (ledger truth by business date) and tested (12.2, case 10).
- Defaults: `from` defaults to the first day of the current UTC month and `to` defaults to tomorrow (UTC); each applies when that boundary is omitted, so one date may be supplied alone (`dateRangeSchema`, 01). After defaulting, `from < to` is required, else `400 VALIDATION_ERROR`. Resolved values are echoed in `data.period`.
- `baseId` omitted → aggregate over the caller's whole scope (Admin: all bases, active or not; others: their `user_base_access` bases, possibly empty).
- No maximum range: cost depends on the number of movements scanned, not on the range length, because opening is a prefix sum over the same index.

## 6. Service Interfaces

```ts
// types.ts
export interface DashboardQuery {
  from?: string;             // YYYY-MM-DD, inclusive; defaults per 5.5
  to?: string;               // YYYY-MM-DD, exclusive; defaults per 5.5
  baseId?: string;
  equipmentTypeId?: string;
}

export interface DashboardPeriod { from: string; to: string; exclusiveEnd: true }

export interface ResolvedBaseScope {
  baseIds: string[];         // empty allowed
  mode: 'ALL' | 'SINGLE' | 'ACCESSIBLE';
}

export interface SummaryMetrics {
  period: DashboardPeriod;
  openingBalance: number;
  closingBalance: number;
  netMovement: number;
  purchases: number;
  transfersIn: number;
  transfersOut: number;
  expended: number;
  adjustments: number;
  assignedAssets: number;
  availableAssets: number;
  inTransit: number;
  reconciliationDifference: number;
}

export interface DashboardMeta {
  generatedAt: string;       // ISO-8601 UTC
  filters: { baseId: string | null; equipmentTypeId: string | null };
  resolvedBaseCount: number;
}

export interface SummaryResponse { data: SummaryMetrics; meta: DashboardMeta }

export interface NetMovementRow {
  equipmentTypeId: string;
  equipmentTypeName: string;
  category: 'VEHICLE' | 'WEAPON' | 'AMMUNITION' | 'OTHER';
  unitOfMeasure: string;
  purchases: number;
  transfersIn: number;
  transfersOut: number;
  netMovement: number;
}

export interface NetMovementResponse {
  data: {
    period: DashboardPeriod;
    totals: { purchases: number; transfersIn: number; transfersOut: number; netMovement: number };
    rows: NetMovementRow[];
  };
  meta: DashboardMeta;
}

// service.ts
export interface DashboardService {
  getSummary(query: DashboardQuery, scope: ResolvedBaseScope): Promise<SummaryResponse>;
  getNetMovement(query: DashboardQuery, scope: ResolvedBaseScope): Promise<NetMovementResponse>;
}

// repository.ts (synchronous: better-sqlite3 is synchronous)
export interface DashboardRepository {
  readSnapshot<T>(work: (tx: Tx) => T): T;                 // delegates to 01's withReadTransaction (BEGIN DEFERRED)
  aggregateMovements(tx: Tx, p: { baseIds: string[]; from: string; to: string; equipmentTypeId?: string }): MovementAggregate;
  netMovementByEquipmentType(tx: Tx, p: { baseIds: string[]; from: string; to: string; equipmentTypeId?: string }): NetMovementAggregateRow[];
}

// formulas.ts (pure, unit-tested)
export function resolvePeriod(input: Partial<Pick<DashboardQuery, 'from' | 'to'>>, todayUtc: string):
  DashboardPeriod;
export function deriveSummary(m: MovementAggregate, assigned: number, inTransit: number,
  period: DashboardPeriod): SummaryMetrics;
export function reconciliationDifference(m: MovementAggregate, derivedClosing: number): number;
```

`Tx` is LLD 01's transaction type. `DashboardService` receives `AssignmentService` and `InventoryService` as dependencies; it imports their interfaces, not their schemas.

Algorithm:

```text
getSummary(query, scope):
  period = resolvePeriod(query, Clock.now().toISOString().slice(0, 10))  # 5.5
  if scope.baseIds is empty:
    return zeros(period, meta)                           # no SQL; IN () never generated
  result = repository.readSnapshot(tx => {               # 01: withReadTransaction, BEGIN DEFERRED
    movements = repository.aggregateMovements(tx, { baseIds, from: period.from, to: period.to, equipmentTypeId })
    assigned  = sum(AssignmentService.getAssignedAt(tx, { baseIds, equipmentTypeId, at: period.to })
                      .map(row => row.assignedQty))      # 07 owns the formula
    inTransit = sum over baseId in baseIds of
                  InventoryService.getInTransit(tx, { asOf: period.to, baseId, equipmentTypeId }).totalQty  # 04 owns it
    return { movements, assigned, inTransit }
  })
  metrics = deriveSummary(result.movements, result.assigned, result.inTransit, period)
  if metrics.reconciliationDifference != 0: log.warn('dashboard.reconciliation_mismatch', …)
  if metrics.availableAssets < 0:            log.warn('dashboard.negative_available', …)
  return { data: metrics, meta: buildMeta(query, scope) }
```

`getNetMovement` resolves the period the same way, runs one `withReadTransaction` snapshot query, derives `netMovement` per row and totals, and drops rows whose three components are all zero.

### 6.1 Aggregate SQL (excerpt, parameterized)

```sql
-- one scan serves all ledger components
SELECT
  COALESCE(SUM(CASE WHEN occurred_at <  :from THEN quantity_delta END), 0) AS opening,
  COALESCE(SUM(CASE WHEN occurred_at >= :from AND kind = 'PURCHASE'     THEN  quantity_delta END), 0) AS purchases,
  COALESCE(SUM(CASE WHEN occurred_at >= :from AND kind = 'TRANSFER_IN'  THEN  quantity_delta END), 0) AS transfers_in,
  COALESCE(SUM(CASE WHEN occurred_at >= :from AND kind = 'TRANSFER_OUT' THEN ABS(quantity_delta) END), 0) AS transfers_out,
  COALESCE(SUM(CASE WHEN occurred_at >= :from AND kind = 'EXPENDITURE'  THEN ABS(quantity_delta) END), 0) AS expended,
  COALESCE(SUM(CASE WHEN occurred_at >= :from AND kind = 'ADJUSTMENT'   THEN  quantity_delta END), 0) AS adjustments,
  COALESCE(SUM(CASE WHEN occurred_at <  :to   THEN quantity_delta END), 0) AS closing_by_ledger
FROM stock_movements
WHERE occurred_at < :to
  AND base_id IN (:baseIds)
  AND (:equipmentTypeId IS NULL OR equipment_type_id = :equipmentTypeId);
```

The `WHERE occurred_at < :to` bound is the index range; the `CASE` predicates classify rows. `:equipmentTypeId IS NULL OR …` is built conditionally with Drizzle `and(...)`, not string-concatenated.

The assigned and in-transit figures are service calls, not SQL in this module:

- `AssignmentService.getAssignedAt(tx, { baseIds, equipmentTypeId?, at })` returns `{ baseId, equipmentTypeId, assignedQty }[]` (07 §6). The service sums `assignedQty`; 07 reconstructs outstanding quantities from its own tables inside the caller's snapshot. 08 never joins `assignment_items`, `assignment_returns`, `expenditure_items` or `expenditures`.
- `InventoryService.getInTransit(tx, { asOf, baseId?, equipmentTypeId? })` returns `InTransitSummary` (04 §6). The service calls it once per base in `G` and sums `totalQty`; `asOf = t1` is the exclusive business-date bound, so in-transit obeys the same `[.., t1)` rule as the ledger components. 04 derives outstanding per transfer from `stock_movements`; 06's transfer-status view is only the operational UI.

Both calls run inside the same `withReadTransaction` callback as `aggregateMovements`, so all three figures come from one WAL snapshot.

`netMovementByEquipmentType` groups by `equipment_type_id`, joins `equipment_types` for labels, and keeps rows with at least one non-zero component. It is the same predicate as the summary, so for identical filters `totals` MUST equal the summary's `purchases`, `transfersIn`, `transfersOut`, `netMovement` (tested).

## 7. API Endpoints

Both routes: `GET`, JSON, cookie session, `Cache-Control: private, no-store`, no state change. Auth: session + `dashboard:read` (+ base scope when `baseId` is present). Success is `200 OK`.

### 7.1 Shared query parameters

```ts
import { dateRangeSchema, idSchema } from '@/lib/validation';

export const dashboardQuerySchema = dateRangeSchema().and(
  z.object({
    baseId: idSchema.optional(),
    equipmentTypeId: idSchema.optional(),
  }).strict(),
);
```

`dateRangeSchema()` (01) reuses `businessDateSchema` for `from`/`to`: either may be omitted, and `from < to` is checked when both are present. `baseId` and `equipmentTypeId` are UUIDs via `idSchema`. Unknown parameters are rejected (`400 VALIDATION_ERROR`) by the strict filter object. Each omitted date takes its default (5.5); the resolved period is echoed in `data.period`, and a resolved `from >= to` is `400`.

### 7.2 `GET /api/v1/dashboard/summary`

Request: `GET /api/v1/dashboard/summary?from=2026-12-01&to=2027-01-01&baseId=01930f6e-...&equipmentTypeId=01930f80-...`

Response `200` (fixture F1 values, Section 12, with no base or equipment filter):

```json
{
  "data": {
    "period": { "from": "2026-12-01", "to": "2027-01-01", "exclusiveEnd": true },
    "openingBalance": 145, "closingBalance": 171, "netMovement": 31,
    "purchases": 37, "transfersIn": 10, "transfersOut": 16,
    "expended": 4, "adjustments": -1,
    "assignedAssets": 9, "availableAssets": 162, "inTransit": 6,
    "reconciliationDifference": 0
  },
  "meta": { "generatedAt": "2026-12-18T09:14:03Z",
            "filters": { "baseId": null, "equipmentTypeId": null },
            "resolvedBaseCount": 2 }
}
```

`meta` is required by the contract for computed-metric endpoints; HLD 7.3 shows the `data` portion only.

### 7.3 `GET /api/v1/dashboard/net-movement`

Response `200` for the same period:

```json
{
  "data": {
    "period": { "from": "2026-12-01", "to": "2027-01-01", "exclusiveEnd": true },
    "totals": { "purchases": 37, "transfersIn": 10, "transfersOut": 16, "netMovement": 31 },
    "rows": [
      { "equipmentTypeId": "eq_ammo", "equipmentTypeName": "5.56 mm Ammunition", "category": "AMMUNITION",
        "unitOfMeasure": "round", "purchases": 30, "transfersIn": 10, "transfersOut": 16, "netMovement": 24 },
      { "equipmentTypeId": "eq_radio", "equipmentTypeName": "Field Radio", "category": "OTHER",
        "unitOfMeasure": "unit", "purchases": 7, "transfersIn": 0, "transfersOut": 0, "netMovement": 7 }
    ]
  },
  "meta": { "generatedAt": "2026-12-18T09:14:03Z",
            "filters": { "baseId": null, "equipmentTypeId": null }, "resolvedBaseCount": 2 }
}
```

Rows are sorted by `equipmentTypeName`, then `equipmentTypeId`. The row set is bounded by the equipment catalog, so no pagination is needed; if the catalog ever becomes large, `pageSize`/`page` from the contract apply without a shape change.

Non-200 responses (400, 401, 403, 404, 429, 500) are enumerated in Section 10.

## 8. Transaction and Concurrency Design

- **Read-only snapshot.** Each request opens one deferred read transaction through 01's `withReadTransaction` (`BEGIN DEFERRED`) around the synchronous repository and read-model calls, so movements, assigned and in-transit come from one WAL snapshot. Without it, a write committing between queries could make `assigned > closing` transiently. Direct `db.transaction` is never used.
- **Never `BEGIN IMMEDIATE`.** Contract Section 10 applies to commands; a dashboard read must not take the write lock.
- **WAL concurrency.** Readers never block the single writer and vice versa (HLD 9.2). `busy_timeout` still applies; on expiry `SQLITE_BUSY` maps to retryable `CONFLICT` through 01's shared DB error mapping.
- **Short-lived.** The transaction contains only the synchronous aggregate and read-model calls, no I/O or computation. A long aggregate can pin an old WAL snapshot and grow the WAL file under heavy writes, so the range is limited in practice by rate limiting and the p95 budget.
- **No idempotency, no audit write, no caching.** GET has no side effects; responses are `no-store`. There is no cross-request cache to invalidate because there is no cache.
- **Consistency with writers.** The snapshot may include or exclude a just-committed transfer as a whole; it can never see a half-applied one (single transaction per command).

## 9. Authorization

1. `requireAuth()` resolves the Better Auth session (LLD 02). No session → `401 UNAUTHENTICATED`.
2. `requirePermission('dashboard:read', query.baseId)` (contract Section 8). The role→permission mapping in LLD 02 grants it to `ADMIN`, `BASE_COMMANDER` and `LOGISTICS_OFFICER` (HLD 6.4). A future role without it gets `403 FORBIDDEN`.
3. Scope resolution:
   - `baseId` present: Admin → allowed; non-admin → allowed only if `user_base_access` contains `(userId, baseId)`. Missing, inactive or out-of-scope base → `404 NOT_FOUND` (never 403).
   - `baseId` absent: scope is all bases for Admin, `user_base_access` bases otherwise. An empty scope returns `200` with zeros, not an error, because no resource was named.
4. The resolved base id list is injected into every SQL predicate (`base_id IN (:baseIds)`) and every read-model filter (`getAssignedAt` `baseIds`; one `getInTransit` call per base), never filtered in application code after fetching (HLD 6.3). Both services trust the caller per the contract, and they receive only the ids resolved here.
5. The equipment catalog is global, so `equipmentTypeId` is not scoped; unknown ids return `404`.
6. Responses expose no base names and only the caller's own `resolvedBaseCount`; nothing outside scope is revealed.

## 10. Error Handling

All errors use the contract envelope `{ error: { code, message, details }, requestId }` and the canonical codes; no SQL, stack trace or path is returned.

| Condition | Code | HTTP | `details` |
|---|---|---|---|
| Zod query failure or invalid resolved period | `VALIDATION_ERROR` | 400 | `{ issues: [{ path, message }] }` |
| No session | `UNAUTHENTICATED` | 401 | — |
| Missing permission | `FORBIDDEN` | 403 | `{ permission: 'dashboard:read' }` |
| Base not found or out of scope | `NOT_FOUND` | 404 | `{ resource: 'base' }` |
| Equipment type unknown | `NOT_FOUND` | 404 | `{ resource: 'equipmentType' }` |
| Limiter exceeded | `RATE_LIMITED` | 429 | `{ retryAfterSeconds }` |
| Unexpected throw | `INTERNAL_ERROR` | 500 | — (logged with `requestId`) |

Domain errors are thrown as typed errors and mapped once by the shared handler (LLD 01); route handlers do not branch on error strings.

## 11. Observability and Audit

- **No business audit event.** These are read-only GETs; HLD 8.2 audits mutations only.
- **Structured logs** (Pino, LLD 01), one line per request: `dashboard.summary` / `dashboard.net_movement` with `requestId`, `userId`, `baseCount`, `equipmentTypeId`, `from`, `to`, `durationMs`, `rowCount`.
- **Warnings**: `dashboard.reconciliation_mismatch` (difference, filters), `dashboard.negative_available` (available, filters).
- **Metrics**: request counter by route/status, latency histogram (p50/p95/p99), query-duration histogram per repository method. Alert if p95 exceeds the HLD 9.1 target of 800 ms.
- **Query-plan checks** in tests (12.3) catch a planner regression that silently drops an index.

## 12. Test Plan

### 12.1 Fixture F1 (fixed IDs, truncated DB per suite)

Bases `base_a`, `base_b`. Equipment `eq_ammo` (E1, AMMUNITION, `QUANTITY`, unit `round`), `eq_radio` (E2, OTHER, `QUANTITY`, unit `unit`). Period `[2026-12-01, 2027-01-01)`.

`stock_movements`:

| id | base | eq | kind | delta | occurred_at | note |
|---|---|---|---|---|---|---|
| m01 | A | E1 | PURCHASE | +100 | 2026-11-10 | opening |
| m02 | A | E1 | TRANSFER_OUT | −20 | 2026-11-15 | opening |
| m03 | B | E1 | TRANSFER_IN | +20 | 2026-11-16 | opening |
| m04 | A | E2 | PURCHASE | +50 | 2026-11-20 | opening |
| m05 | A | E1 | EXPENDITURE | −5 | 2026-11-30 | opening |
| m06 | A | E1 | PURCHASE | +30 | 2026-12-05 | period |
| m07 | A | E1 | TRANSFER_OUT | −10 | 2026-12-10 | TR1 dispatch |
| m08 | B | E2 | PURCHASE | +7 | 2026-12-12 | period |
| m09 | A | E1 | EXPENDITURE | −4 | 2026-12-15 | period |
| m10 | A | E1 | ADJUSTMENT | +2 | 2026-12-20 | period |
| m11 | B | E1 | TRANSFER_IN | +10 | 2026-12-28 | TR1 receive |
| m12 | A | E1 | TRANSFER_OUT | −6 | 2026-12-29 | TR2 dispatch (in transit at t1) |
| m13 | A | E1 | ADJUSTMENT | −3 | 2026-12-31 | period |
| m14 | A | E1 | PURCHASE | +999 | 2027-01-01 | boundary: excluded |

`assignments` / `assignment_items` / `assignment_returns`:

| item | base | qty | assigned_at | returns (`returned_at`) |
|---|---|---|---|---|
| as1 (E1) | A | 8 | 2026-11-25 | 3 @ 2026-12-05T10:00Z; 5 @ 2027-01-10T09:00Z |
| as2 (E1) | A | 4 | 2026-12-20 | none |
| as3 (E1) | A | 100 | 2027-01-03 | none (after t1) |
| as4 (E2) | A | 2 | 2026-12-28 | 2 @ 2026-12-30T12:00Z |

Every assignment satisfies `assigned_qty <= on_hand_qty` per `(base, equipment)` at its date: as3's 100 fits A/E1 (on-hand 1089 on 2027-01-03), not B/E1 (30).

Expected for the full period, all bases: `opening 145, purchases 37, transfersIn 10, transfersOut 16, netMovement 31, expended 4, adjustments −1, closing 171, assigned 9, available 162, inTransit 6`.

### 12.2 Case table

| # | Case | Setup | Expected |
|---|---|---|---|
| 1 | Full summary | F1, no filters | Values in 12.1; difference 0 |
| 2 | Base filter | F1, `baseId=A` | opening 125, purchases 30, transfersIn 0, transfersOut 16, net 14, expended 4, adjustments −1, closing 134, assigned 9, inTransit 6, available 125 |
| 3 | Base filter | F1, `baseId=B` | opening 20, purchases 7, transfersIn 10, transfersOut 0, net 17, closing 37, assigned 0, inTransit 0 |
| 4 | Equipment filter | F1, `equipmentTypeId=E1` | opening 95, purchases 30, transfersIn 10, transfersOut 16, net 24, expended 4, adjustments −1, closing 114, assigned 9, inTransit 6 |
| 5 | Empty period | F1, `[2027-02-01, 2027-03-01)` | opening = closing = 1170 (includes m14); all components 0; net 0; assigned 104 (as1 fully returned, as3 now counts); inTransit 6 (TR2 never received); available 1066 |
| 6 | Empty period, empty ledger | no movements, `[2026-12-01, 2027-01-01)` | all zeros; assigned 0 |
| 7 | Boundary exclusion | F1; compare case 1 with `[2026-12-01, 2027-01-02)` | m14 adds purchases +999 and closing +999; opening unchanged |
| 8 | Boundary inclusion | F1, `[2027-01-01, 2027-02-01)` | opening 171; purchases 999; closing 1170 |
| 9 | Mid-period end | F1, `to=2026-12-15` | opening 145; purchases 30; transfersOut 10; expended 0 (m09 on t1 excluded); assigned 5 (as1 only); inTransit 10 (TR1) |
| 10 | Backdated movement | F1 + `A,E1,PURCHASE,+100,2026-12-15` inserted after case 1 | purchases 137, net 131, closing 271, opening unchanged, difference 0 |
| 11 | Partial return | F1 at t1 | as1 contributes 8 − 3 = 5 |
| 12 | Full return | F1 at t1 | as4 contributes 0 |
| 13 | Return after t1 | F1, `[2026-12-01, 2027-02-01)` | as1 contributes 0 (second return on 2027-01-10 counted); assigned total 104 |
| 14 | Assignment after t1 | F1 at 2027-01-01 | as3 excluded; assigned 9 |
| 15 | Assigned at `from` boundary | as5 assigned exactly 2026-12-01, qty 1, no returns | counts at t1 (07's `getAssignedAt` owns the boundary rule) |
| 16 | Net-movement decomposition | F1, no filters | Rows E1 (30/10/16/24) and E2 (7/0/0/7); totals equal summary components |
| 17 | Reconciliation identity | F1 for every base/equipment filter combination | `closing − opening = net − expended + adjustments`; difference 0 |
| 18 | Sign anomaly | unit test with a synthetic `TRANSFER_OUT` of +5 in the aggregate | difference = 10 (5 vs −5); warning logged; no throw |
| 19 | Negative available | fixture with assigned 10 > closing 8 | available = −2, not clamped; warning logged |
| 20 | Defaults | no `from`/`to`, fixed clock 2026-12-18 | period `[2026-12-01, 2026-12-19)` echoed |
| 21 | Only one date | `from=2026-12-01` without `to`, fixed clock 2026-12-18 | 200; period `[2026-12-01, 2026-12-19)` echoed |
| 22 | Invalid dates | `2026-02-30`, `from = to`, `from > to` | 400 `VALIDATION_ERROR` |
| 23 | Unknown parameter | `?baseID=A` | 400 `VALIDATION_ERROR` |
| 24 | Unauthenticated | no cookie | 401 `UNAUTHENTICATED` |
| 25 | Out-of-scope base | non-admin scoped to A requests `baseId=B` | 404 `NOT_FOUND` |
| 26 | Unknown equipment | `equipmentTypeId` = well-formed UUID absent from the catalog | 404 `NOT_FOUND` |
| 27 | Empty scope | user with no `user_base_access`, no `baseId` | 200, all zeros, `resolvedBaseCount 0`, no SQL error |
| 28 | Scope aggregation | non-admin scoped to A, no `baseId` | equals case 2 |
| 29 | Serialized equipment | E3 `SERIALIZED` with ±1 movements per asset | sums count one per asset; no special case in code |
| 30 | Projection oracle | fixture projection built from F1; `to = 2027-03-01` | closing (1170) = `inventory_balances.on_hand_qty`; assigned (104 total, A/E1) = `assigned_qty` per `(base, eq)` |
| 31 | Expenditure from assigned | F1 + `EXPENDITURE −2` at A,E1 on 2026-12-22 linked to as2 | assigned 7 (5 + 2 + 0); closing 169; expended 6; available 162 |

### 12.3 Additional notes

- Uses fixed IDs and a truncated database per suite (contract Section 12); integration tests run against a real migrated SQLite file. Fixture IDs are symbolic: factories use fixed UUIDv7 values, so they satisfy `idSchema`.
- Case 10 proves reports are "as of now by business date", not a stored snapshot.
- Case 9 proves the half-open boundary at `t1` for a date-granular ledger.
- Case 31 covers expenditure-from-assigned: 07's `getAssignedAt` nets both return events and expenditure closures (5.4), matching `inventory_balances.assigned_qty`; 08 only sums its rows.
- `EXPLAIN QUERY PLAN` asserts the expected index per filter combination for the movement queries in 4.2 (integration, not production); 04 and 07 own the plans of their read models.
- Performance test: seed 500k movements across 20 bases; assert p95 < 800 ms for case 1 and case 4 on a warm connection; run nightly rather than per-commit.

## 13. Open Questions and Deviations

No deviation from HLD or the contract.

| # | Question | Current position |
|---|---|---|
| 1 | Daily rollup table for long ranges | Out of scope here. Only if the 500k benchmark misses the p95 target; then it is designed as a new table with its own LLD and rebuild/backfill procedure (HLD 14, item 3). |
| 2 | Assigned read-model boundary | 08 consumes `AssignmentService.getAssignedAt` (5.4) and never reads 07's tables. If 07 changes its filter shape or adds a combined totals call, only the one call site changes; the response shape does not. |
| 3 | In-transit memo direction | Source-based (departures from G). A destination-side "inbound" memo is a possible later addition to the transfers page, not a second number in this field. |
| 4 | Covering index on `stock_movements` | A variant `(base_id, equipment_type_id, occurred_at, kind, quantity_delta)` would avoid table lookups. `stock_movements` is owned by `04-inventory-ledger.md`; proposed there, not created here. |
| 5 | Default period | Current UTC month-to-date (5.5). A "last 30 days" default is equally reasonable; product decision. |
| 6 | Per-base breakdown on net-movement | Currently per equipment type only. A `groupBy=base` variant would be added only if the Admin UI needs it, and would require pagination. |
