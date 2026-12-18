# LLD Architecture Contract

| | |
|---|---|
| **Status** | Normative for all LLDs in this folder |
| **Source of truth** | `../HLD.md` (architecture), this contract (cross-cutting conventions), each LLD (module detail) |
| **Audience** | Implementers and reviewers |

This contract fixes the cross-cutting decisions so that independently written Low-Level Design documents fit together. An LLD MUST NOT contradict this contract or the HLD. If it must, it marks the difference explicitly as `DEVIATION:` with rationale.

## 1. Precedence and Change Policy

1. The HLD defines architecture, scope and business rules.
2. This contract defines shared vocabulary, naming, ownership and API conventions.
3. Each module LLD defines its tables, interfaces, algorithms and tests.
4. Any conflict is resolved in that order. An LLD that needs a different decision records `DEVIATION:` plus the HLD section affected.
5. Only the owning LLD describes its module's internals; other LLDs reference it by name.

## 2. Technology Baseline

- Next.js (App Router) + TypeScript, React, Node runtime (SQLite requires Node, never Edge).
- SQLite via `better-sqlite3`; Drizzle ORM (`drizzle-orm/better-sqlite3`) and Drizzle Kit migrations.
- Better Auth for authentication (mounted at `/api/auth/[...all]`).
- Zod for validation; Tailwind CSS + shadcn/ui (Radix) for UI.
- Vitest for unit/integration tests; Playwright optional for e2e.
- REST API under `/api/v1`; Better Auth owns `/api/auth`.

## 3. Repository Layout (Target)

```text
src/
  app/
    (auth)/sign-in/page.tsx
    (app)/dashboard|inventory|purchases|transfers|assignments|expenditures|admin|audit/...
    api/auth/[...all]/route.ts
    api/v1/<resource>/route.ts
    api/health/route.ts
  components/ui/...            # shadcn primitives
  components/<domain>/...      # domain components
  server/
    auth/                      # Better Auth instance, session helpers
    authorization/             # permissions, base scope, guards
    db/                        # connection, schema, migrations, seed
    modules/<module>/
      service.ts               # business logic
      repository.ts            # queries owned by the module
      schema.ts                # Zod request/response schemas
      types.ts
      <module>.test.ts
    audit/
  lib/                         # env, errors, ids, dates, pagination
data/                          # local SQLite files (gitignored)
LLD/                           # these documents
```

## 4. Naming and Data Conventions

- Application tables: plural snake_case (`purchases`, `stock_movements`). Better Auth keeps its own table names (`user`, `session`, `account`, `verification`).
- Columns: snake_case. Foreign keys `<entity>_id`. Booleans `is_<state>`. Timestamps `*_at`.
- Primary keys: `id TEXT PRIMARY KEY` holding a UUIDv7 (time-sortable). Exceptions: composite keys (`inventory_balances`, `user_base_access`) and Better Auth-managed tables.
- Timestamps: ISO-8601 UTC text (`2026-12-18T09:14:03Z`) for operational fields (`created_at`, `updated_at`, `recorded_at`, `dispatched_at`, `received_at`, `returned_at`).
- Business dates: `YYYY-MM-DD` UTC calendar days (`occurred_at`, `purchase_date`, `assigned_at`, `expended_at`).
- Quantities: `INTEGER`; line-item quantities > 0; ledger deltas signed.
- Money: out of scope; no currency columns.
- Enumerations: `TEXT` with a CHECK constraint and a TypeScript union type. Values are UPPER_SNAKE_CASE.
- Soft state: master data uses `is_active`; business documents are never hard-deleted after posting.

## 5. Canonical Domain Vocabulary

| Term | Definition |
|---|---|
| On-hand stock | Total physical quantity at a base: assigned + available |
| Assigned stock | Quantity allocated to personnel through open assignments; still on hand |
| Available stock | On-hand minus assigned |
| In-transit stock | Dispatched from source, not yet received at destination |
| Expended stock | Consumed quantity, permanently removed from on-hand |

Formulas (see HLD 5.2):

```text
Opening(G,E,t0) = sum of signed movements with occurred_at < t0
NetMovement     = Purchases + TransfersIn - TransfersOut
Closing         = Opening + Purchases + TransfersIn - TransfersOut - Expended + Adjustments
Assigned(t)     = open assignment quantities within (G,E) at t, net of returns with returned_at <= t
Available(t)    = Closing(t) - Assigned(t)
InTransit(t)    = dispatched-not-received transfer quantities within (G,E) at t
```

Conserved quantity is on-hand + in-transit. Periods are half-open `[from, to)`.

## 6. Canonical Enumerations

```text
Role:              ADMIN | BASE_COMMANDER | LOGISTICS_OFFICER
EquipmentCategory: VEHICLE | WEAPON | AMMUNITION | OTHER
TrackingMode:      QUANTITY | SERIALIZED
MovementKind:      PURCHASE | TRANSFER_OUT | TRANSFER_IN | EXPENDITURE | ADJUSTMENT
TransferStatus:    DRAFT | DISPATCHED | RECEIVED | CANCELLED | REVERSED
AssignmentStatus:  OPEN | PARTIALLY_RETURNED | RETURNED
AssetStatus:       IN_STOCK | IN_TRANSIT | ASSIGNED | EXPENDED | RETIRED
```

Movement signs: `PURCHASE +`, `TRANSFER_OUT -`, `TRANSFER_IN +`, `EXPENDITURE -`, `ADJUSTMENT +/-`.

## 7. Table Ownership Map

Exactly one LLD owns each table; only the owning module's repository writes it.

| Table | Owning LLD |
|---|---|
| `idempotency_keys` | 01 Platform Foundation |
| `user` (extension), `user_base_access`, Better Auth tables (`session`, `account`, `verification`) | 02 Authentication and RBAC |
| `bases`, `equipment_types` | 03 Bases and Equipment Catalog |
| `stock_movements`, `inventory_balances`, `adjustments`, `assets` | 04 Inventory Ledger |
| `purchases`, `purchase_items` | 05 Purchases |
| `transfers`, `transfer_items` | 06 Transfers |
| `assignments`, `assignment_items`, `assignment_returns`, `expenditures`, `expenditure_items` | 07 Assignments and Expenditures |
| (read models only) | 08 Dashboard and Reporting |
| `audit_logs` | 09 Audit Logging |

Cross-module writes are not allowed. A module that needs stock or audit effects calls the owning module's service inside its own transaction:

- `InventoryService.postMovement(...)` / `InventoryService.checkAvailable(...)` (LLD 04).
- `AuditService.record(...)` (LLD 09).

`04` owns the in-transit definition (ledger-derived, attributed to the dispatching base). `07` owns the assigned-at-`t` computation (`getAssignedAt`) and the outstanding totals used for reconciliation. `08` consumes both; it does not query their tables directly.

## 8. Authorization Conventions

- Authentication answers *who*; authorization answers *what, where*.
- Every base-bound request resolves a base scope. Admin: all bases. Others: `user_base_access`.
- Out-of-scope resources return `404`, not `403`.
- Permission codes are `<module>:<action>`:

```text
dashboard:read
inventory:read        inventory:adjust      inventory:reconcile
purchase:read         purchase:create
transfer:read         transfer:create       transfer:update
transfer:dispatch     transfer:receive      transfer:cancel     transfer:reverse
assignment:read       assignment:create     assignment:return
expenditure:read      expenditure:create
equipment:read        equipment:manage
base:read             base:manage
user:manage           audit:read
```

The role-to-permission mapping is defined in HLD 6.4 and encoded in LLD 02. Guards: `requireAuth()`, `requirePermission(ctx, permission)`, `requireBaseScope(ctx, baseId)`, `assertEntityScope(ctx, baseId | null)` (AuthContext from LLD 02).

## 9. API Conventions

- JSON only; cookie session; no state change on GET.
- Resource endpoints (create/read/update a document) return the resource object directly. Collection and computed-metric endpoints return `{ "data": ..., "meta": ... }`.
- Lists: `page` (1-based), `pageSize` (default 25, max 100), `meta.total`. Sorting only on whitelisted fields.
- Filters: `from`, `to` (half-open, `YYYY-MM-DD`), `baseId`, `equipmentTypeId`, `status`, `q` where applicable.
- Validation with strict Zod schemas; unknown fields rejected.
- `Idempotency-Key` header REQUIRED on stock-affecting POSTs; stock-affecting documents persist a client operation ID under a unique constraint.
- Error envelope:

```json
{ "error": { "code": "INSUFFICIENT_STOCK", "message": "Human readable.", "details": {} }, "requestId": "req_..." }
```

- Canonical error codes: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `INVALID_TRANSITION` (409), `INSUFFICIENT_STOCK` (409), `CONFLICT` (409), `IDEMPOTENCY_CONFLICT` (422), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).
- No stack traces, SQL or internal paths in responses.

## 10. Transaction Conventions

- One command = one database transaction, opened as `BEGIN IMMEDIATE` (write lock acquired up front).
- Inside a transaction: business document rows, stock movements, balance projection updates and audit rows. No network I/O, no file I/O, no long computation.
- Availability and status checks happen inside the transaction, immediately before writes.
- Conditional state transitions use row-count checks.
- State-transition commands (dispatch, receive, reverse) are protected by status guards plus the idempotency table; only document-creating commands persist a `client_operation_id`.
- `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `synchronous = FULL`, `busy_timeout`.
- Single application instance against the database file (HLD 9.2, 9.3).

## 11. Audit Conventions

- `AuditService.record(tx, event)` writes `audit_logs` in the caller's transaction.
- Actions: `DOMAIN_VERB` (e.g. `TRANSFER_RECEIVED`). Include actor, action, entity type/id, base, before/after JSON, correlation ID, timestamps.
- Audit rows are append-only: no update/delete path, triggers reject mutation.
- Business audit is distinct from diagnostic logs (structured JSON to stdout with request IDs).

## 12. Testing Conventions

- Unit tests for formulas, state machines and permission checks.
- Integration tests against a real migrated SQLite test database (no mocking of SQLite), covering each invariant: duplicate posting, insufficient stock, concurrent receipt, scope violations.
- Every LLD defines its test plan as a table: case, setup, expected result.
- Tests use fixed IDs and a truncated database per suite.

## 13. LLD Template (Required Sections)

Each LLD file uses these sections, in order:

1. Purpose and Scope
2. Context and Dependencies (HLD traceability)
3. Module Layout (files and folders)
4. Detailed Data Model (tables, columns, constraints, indexes)
5. Domain Rules and Invariants
6. Service Interfaces (TypeScript signatures, no full implementations)
7. API Endpoints (method, route, auth, request/response schemas, status codes)
8. Transaction and Concurrency Design
9. Authorization
10. Error Handling
11. Observability and Audit
12. Test Plan
13. Open Questions and Deviations

LLDs are design documents: precise enough to implement, but they contain no full application source code, no React components and no exhaustive DDL dumps. Interface signatures, pseudocode for non-obvious algorithms, state machines and table definitions are expected.

## 14. LLD File Map

| File | Scope |
|---|---|
| `01-platform-foundation.md` | App bootstrap, env, DB connection, migrations, errors, request IDs, logging, idempotency, API conventions, testing/CI |
| `02-authentication-and-rbac.md` | Better Auth config, sessions, middleware, permission catalog, guards, user/admin endpoints, escalation guards |
| `03-bases-and-equipment-catalog.md` | Base CRUD, equipment types, catalog lifecycle |
| `04-inventory-ledger.md` | Movements, balances, adjustments, reconciliation, serialized asset registry, inventory service |
| `05-purchases.md` | Purchase documents, posting, history |
| `06-transfers.md` | Transfer lifecycle, dispatch, receipt, cancel, reverse, in-transit |
| `07-assignments-and-expenditures.md` | Assignment/return events, expenditures, allocation rules |
| `08-dashboard-and-reporting.md` | Metric queries, filters, breakdown, rollups |
| `09-audit-logging.md` | Audit table, service, query API, retention |
| *(none)* | Deployment and hosting are undecided and intentionally out of scope. |

## 15. Deviations

An LLD records deviations as:

```text
DEVIATION: <decision>.
HLD reference: <section>.
Rationale: <why>.
Impact: <other LLDs affected>.
```

Reviewers reconcile deviations before implementation starts.
