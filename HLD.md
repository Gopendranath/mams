# Military Asset Management System

## High-Level Design (HLD)

| | |
|---|---|
| **Version** | 1.1 (condensed; full detail in the LLD set under `LLD/`) |
| **Status** | Final |
| **Date** | 18 December 2026 |
| **Stack** | Next.js (App Router) · TypeScript · React · SQLite · Better Auth · REST |

**Conventions.** `MUST`/`SHOULD`/`MAY` per RFC 2119. Assumptions are tagged **A1–A15** (§1.5); decisions **ADR-1–ADR-8** (§13). Companion LLDs: `LLD/00-architecture-contract.md` plus nine module designs (`LLD/01`-`LLD/09`).

---

## 1. Executive Summary and Project Scope

### 1.1 Purpose

MAMS is a secure, web-based inventory and logistics platform for military assets across multiple bases. It tracks vehicles, weapons, ammunition and other equipment, supports quantity-tracked and serially tracked items, and gives administrators, base commanders and logistics officers an auditable view of stock, purchases, transfers, assignments and expenditures.

**Core principle:** inventory is never an editable number. It is a projection over an append-only stock-movement ledger, so every balance can be explained, audited and rebuilt.

### 1.2 Objectives

| Objective | Support |
|---|---|
| Accurate inventory per base and equipment type | Immutable movement ledger + transactional balance projection |
| Full accountability | Audit record committed in the same transaction as the business change |
| Strict base isolation | Server-side scope checks on every base-bound resource |
| Reliable multi-base logistics | Explicit transfer lifecycle with in-transit visibility |
| Clear stock semantics | Separate on-hand, assigned, available, in-transit and expended |
| Stable history | Reports derived from the ledger by business date, never from mutable totals |

### 1.3 Users

| Role | Responsibility | Scope |
|---|---|---|
| **Admin** | Users, roles, base access, catalog, all transactions, corrections, all audit | All bases |
| **Base Commander** | Base dashboard, purchases, transfers, assignments, expenditures, base audit | Assigned bases |
| **Logistics Officer** | Purchases and transfers (create, edit draft, dispatch, receive); read-only assignments/expenditures | Authorized bases |

### 1.4 Scope

**In:** authentication and user administration; RBAC with base scoping; base and equipment catalog; purchases; inter-base transfers; assignments, returns, expenditures; dashboard; immutable ledger; audit log; REST API; responsive UI; backups and deployment.

**Out:** maintenance and inspections, procurement/budgets, HR directory, multi-tenancy, offline mode, real-time push, external integrations, file attachments, serial-level lifecycle certification.

### 1.5 Assumptions

| # | Assumption |
|---|---|
| A1–A2 | Dashboard figures are quantities. Opening/closing refer to **on-hand stock**; assigned is shown as-of period end; available is separate. |
| A3 | Transferred stock leaves the source at **dispatch** and is **in-transit** until **receipt**. |
| A4, A14 | Only a draft transfer can be cancelled. A dispatched one must be received or Admin-reversed. Destination-authorized personnel confirm receipt; Admin may act globally. |
| A5–A6 | Expenditure is irreversible (corrected by adjustment). Assignment/return change allocation only, never on-hand. |
| A7 | Assignee details are stored inline; no personnel module. |
| A8–A9 | Single organization, English, UTC timestamps, no currency. |
| A10 | Email + password auth; public sign-up disabled in production; Admin provisions users. |
| A11 | Each equipment type is `QUANTITY` or `SERIALIZED` tracked. |
| A12 | SQLite's single-writer model applies: the database file must not be opened by multiple writers. |
| A13 | Only Admin posts manual adjustments. |
| A15 | `Net Movement = Purchases + Transfers In − Transfers Out` (excludes expenditure and adjustments by definition). |

---

## 2. Architecture Overview

### 2.1 Modular Monolith (ADR-2)

- One Next.js deployable serves the React UI and `/api/v1` REST API.
- Modules own their services and data access; cross-module calls go through service interfaces.
- One database and one transaction boundary per command: no distributed stock updates.
- Boundaries allow extracting a module later without paying microservice cost now.

### 2.2 High-Level Architecture

```mermaid
flowchart TB
    subgraph Client["Client"]
        B["Browser / React UI"]
    end
    subgraph NextApp["Next.js application"]
        FE["App Router pages<br/>Server + client components"]
        AUTH["Better Auth<br/>/api/auth/[...all]"]
        subgraph API["REST API /api/v1"]
            RH["Route handlers"]
            AZ["Authorization<br/>role, permission, base scope"]
            SVC["Business services"]
            AUD["Audit logger"]
        end
        DAL["Data access layer<br/>Drizzle ORM"]
    end
    DB[("SQLite<br/>WAL mode")]
    B -->|HTTPS| FE
    B -->|HTTPS| AUTH
    B -->|HTTPS JSON| API
    AUTH --> DAL
    RH --> AZ --> SVC
    SVC --> AUD
    SVC --> DAL
    AUD --> DAL
    DAL --> DB
```

### 2.3 Responsibilities

| Component | Responsibility |
|---|---|
| React UI | Render screens; hide unavailable actions (UX only) |
| Middleware | Redirect unauthenticated users (optimistic, not authoritative) |
| Better Auth | Credentials, sessions, cookies, password hashing, auth rate limits |
| Authorization layer | Resolve user, role, base scope; enforce permission per operation |
| Business services | Domain invariants, transaction orchestration, metrics |
| Audit logger | Append-only audit row inside the caller's transaction |
| Data access (Drizzle) | Typed parameterized queries, migrations |
| SQLite | Durable storage, constraints, indexes, atomic transactions |

### 2.4 Request Flow

1. Cookie-bearing request hits a route handler.
2. Session resolved via Better Auth.
3. Permission and base scope checked (403/404 on failure).
4. Zod validates body/query/params (400 with details).
5. Service runs inside `BEGIN IMMEDIATE`; document, movements, balances and audit commit together.
6. Response uses the canonical envelope; errors carry a request ID.

### 2.5 Technology Decisions

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js App Router, TypeScript | Mandated; one deployable for UI + API |
| UI | React + Tailwind CSS + shadcn/ui (Radix) | Fast, consistent, accessible primitives |
| Database | SQLite (WAL) | Mandated; relational, ACID, single file |
| Auth | Better Auth | Mandated; proven session handling |
| Data access | Drizzle ORM + `better-sqlite3` | Typed SQL-like queries, migrations, easy PostgreSQL path |
| Validation | Zod | Runtime validation with TS inference, shared with forms |
| API | REST/JSON | Mandated; simple, testable |

---

## 3. Application Modules

| Module | Responsibility | Owns |
|---|---|---|
| Authentication & Users | Sessions, login, user administration | Better Auth tables, `user` extension |
| Roles & Permissions | Role mapping, base grants, guards | `user_base_access` |
| Base Management | Base CRUD/deactivation | `bases` |
| Equipment Catalog | Types, categories, tracking mode, assets registry hook | `equipment_types` |
| Inventory | Ledger, balances, adjustments, reconciliation, asset lifecycle | `stock_movements`, `inventory_balances`, `adjustments`, `assets` |
| Dashboard & Reporting | Period metrics, filters, breakdown | read models |
| Purchases | Purchase documents and posting | `purchases`, `purchase_items` |
| Transfers | Lifecycle, dispatch, receipt, reversal | `transfers`, `transfer_items` |
| Assignments | Allocate/return to personnel | `assignments`, `assignment_items`, `assignment_returns` |
| Expenditures | Consume stock | `expenditures`, `expenditure_items` |
| Audit Logging | Append-only business audit | `audit_logs` |

**Dependency rules:** no cycles between business modules; only Inventory writes movements/balances; only Audit writes audit rows; every mutating service calls Audit inside its transaction; authorization is invoked by every route handler.

**UI route groups:** `(auth)/sign-in`; `(app)/dashboard`, `inventory`, `purchases`, `transfers`, `assignments`, `expenditures`, `admin` (users, bases, equipment), `audit`. Server components load data through the same authorization layer; client components handle interaction only.

---

## 4. Database Architecture and Data Model

### 4.1 Why SQLite

Relational data with multi-table transactions, full ACID, foreign keys, CHECK constraints and indexes in a single file. Zero operations, safe backup (`VACUUM INTO`, SQLite backup API), and ample for dozens of bases with low write concurrency (§9). Drizzle keeps the schema portable to PostgreSQL later.

### 4.2 Principles

- UUIDv7 text IDs (sortable, URL-safe); snake_case columns.
- UTC ISO-8601 timestamps; **business dates** as `YYYY-MM-DD`.
- Append-only `stock_movements` and `audit_logs` (triggers reject update/delete).
- Master data is deactivated, never deleted.
- Foreign keys enforced (`PRAGMA foreign_keys = ON`).

### 4.3 Entities

| Group | Entities |
|---|---|
| Identity | `user` (Better Auth, extended with role/isActive), `session`, `account`, `verification`, `user_base_access` |
| Master data | `bases`, `equipment_types`, `assets` (serialized items, status and location) |
| Documents | `purchases`/`purchase_items`, `transfers`/`transfer_items`, `assignments`/`assignment_items`/`assignment_returns`, `expenditures`/`expenditure_items`, `adjustments` |
| Ledger & audit | `stock_movements` (signed delta, kind, source document/line, business date, actor), `inventory_balances` (on-hand + assigned projection), `audit_logs`, `idempotency_keys` |

### 4.4 ERD (principal relationships)

```mermaid
erDiagram
    USER ||--o{ SESSION : "authenticates via"
    USER ||--o{ USER_BASE_ACCESS : "granted"
    BASE ||--o{ USER_BASE_ACCESS : "scopes"
    BASE o|--o{ ASSET : "stores (null in transit)"
    EQUIPMENT_TYPE ||--o{ ASSET : "classifies"
    BASE ||--o{ INVENTORY_BALANCE : "holds"
    EQUIPMENT_TYPE ||--o{ INVENTORY_BALANCE : "measured by"
    BASE ||--o{ PURCHASE : "receives"
    PURCHASE ||--|{ PURCHASE_ITEM : contains
    BASE ||--o{ TRANSFER : "source or destination"
    TRANSFER ||--|{ TRANSFER_ITEM : contains
    BASE ||--o{ ASSIGNMENT : "occurs at"
    ASSIGNMENT ||--|{ ASSIGNMENT_ITEM : contains
    ASSIGNMENT_ITEM ||--o{ ASSIGNMENT_RETURN : "returned by"
    BASE ||--o{ EXPENDITURE : "occurs at"
    EXPENDITURE ||--|{ EXPENDITURE_ITEM : contains
    BASE ||--o{ ADJUSTMENT : "corrects"
    EQUIPMENT_TYPE ||--o{ ADJUSTMENT : "corrects"
    BASE ||--o{ STOCK_MOVEMENT : "affects"
    EQUIPMENT_TYPE ||--o{ STOCK_MOVEMENT : "affects"
    USER ||--o{ STOCK_MOVEMENT : "records"
    USER ||--o{ AUDIT_LOG : "acts as"
    STOCK_MOVEMENT }o--o| ASSET : "identified by"
```

### 4.5 Key Constraints

- `Transfer.sourceBaseId <> destinationBaseId`.
- `InventoryBalance` PK `(baseId, equipmentTypeId)`; CHECKs `onHand >= 0`, `assigned >= 0`, `assigned <= onHand`.
- Unique movement key per document line `(sourceType, sourceId, kind, equipmentTypeId)` (asset-aware for serialized rows).
- Unique serial `(equipmentTypeId, serialNumber)`; unique `(userId, baseId)` access; unique `client_operation_id` per document.
- Polymorphic movement source is service-enforced (not an FK); all other references are FKs with RESTRICT on referenced master data.

### 4.6 Balance Strategy (ADR-6)

`stock_movements` is the source of truth; `inventory_balances` is a **transactionally updated projection** (rebuildable, reconciled). Historical reports always come from the ledger. Assignments update only `assigned_qty`; expenditures update both columns in one statement. A nightly reconciliation compares projection to ledger sums and to 07's outstanding totals.

### 4.7 Indexes (principal)

`stock_movements(base_id, equipment_type_id, occurred_at)`, `stock_movements(occurred_at)`, `stock_movements(source_type, source_id, kind, equipment_type_id)` unique, `transfers(source_base_id, status, created_at)`, `transfers(destination_base_id, status, created_at)`, `audit_logs(entity_type, entity_id, created_at)`, `audit_logs(actor_id, created_at)`, `assignments(base_id, status)`, `user_base_access(user_id, base_id)` unique, `assets(equipment_type_id, serial_number)` unique.

### 4.8 Integrity Mechanisms

- CHECK/UNIQUE/FK constraints encode the invariants the database can prove.
- One `BEGIN IMMEDIATE` transaction per command: document + movements + balances + audit.
- Conditional status transitions with row-count checks.
- In-transaction availability checks (never from an earlier read).
- Idempotency keys plus line-level movement uniqueness prevent duplicates.
- Reconciliation detects and repairs projection drift.

---

## 5. Inventory and Transaction Flow Design

### 5.1 Accounting Model

| Term | Meaning |
|---|---|
| On-hand | Physical quantity at a base = assigned + available |
| Assigned | Allocated to personnel, still on hand |
| Available | On-hand − assigned |
| In-transit | Dispatched, not received; at neither base |
| Expended | Consumed, permanently removed |

**Conserved quantity = on-hand + in-transit.** It changes only by purchases, expenditures and adjustments. Transfers move stock between buckets; assignments and returns move stock between assigned and available only.

### 5.2 Metric Formulas

For base group `G`, equipment `E`, period `[t0, t1)` (half-open, UTC days):

```text
Opening   = Σ signed movement before t0
Purchases = Σ PURCHASE       TransfersIn = Σ TRANSFER_IN
TransfersOut = Σ TRANSFER_OUT    Expended = Σ |EXPENDITURE|
Adjustments  = Σ ADJUSTMENT (signed)

NetMovement = Purchases + TransfersIn − TransfersOut
Closing     = Opening + Purchases + TransfersIn − TransfersOut − Expended + Adjustments
Assigned(t) = 07's open allocation net of returns at t
Available(t)= Closing(t) − Assigned(t)
InTransit(t)= 04's dispatched-not-received quantity at t
```

`Closing − Opening = NetMovement − Expended + Adjustments` is the dashboard's reconciliation identity.

### 5.3 Operation Effects

| Operation | On-hand | Assigned | Available | In-transit | Ledger |
|---|---|---|---|---|---|
| Purchase | +qty | — | +qty | — | `PURCHASE +qty` |
| Transfer draft | — | — | — | — | none |
| Dispatch | −qty source | — | −qty source | +qty | `TRANSFER_OUT −qty` |
| Receive | +qty destination | — | +qty destination | −qty | `TRANSFER_IN +qty` |
| Reverse (Admin) | +qty source | — | +qty source | −qty | `TRANSFER_IN +qty` |
| Assign | — | +qty | −qty | — | none (allocation) |
| Return | — | −qty | +qty | — | none (allocation) |
| Expenditure | −qty | −qty if from assigned | −qty | — | `EXPENDITURE −qty` |
| Adjustment | ±qty | constrained | ±qty | — | `ADJUSTMENT ±qty` |

### 5.4 Purchase

```mermaid
sequenceDiagram
    autonumber
    actor U as Authorized user
    participant R as Route handler
    participant S as Purchase service
    participant DB as SQLite (one transaction)
    U->>R: POST /api/v1/purchases + Idempotency-Key
    R->>R: Session, permission, base scope, Zod
    R->>S: createPurchase(input, actor)
    S->>DB: idempotency lookup (read)
    alt Key already completed
        S-->>U: replay stored response
    else New request
        S->>DB: BEGIN IMMEDIATE
        S->>DB: INSERT purchase + items
        S->>DB: InventoryService.postMovement per line (+qty)
        S->>DB: INSERT audit_log
        S->>DB: COMMIT
        S-->>U: 201 Created
    end
```

A posted purchase increases on-hand and available at the receiving base. Lines are unique per equipment type; serialized lines create `Asset` rows (`registerAsset`) and post with `assetId`.

### 5.5 Transfer Lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT : create
    DRAFT --> DISPATCHED : dispatch
    DRAFT --> CANCELLED : cancel
    DISPATCHED --> RECEIVED : receive
    DISPATCHED --> REVERSED : reverse (Admin)
    RECEIVED --> [*]
    REVERSED --> [*]
    CANCELLED --> [*]
```

```mermaid
sequenceDiagram
    autonumber
    actor L as Source-base user
    actor D as Destination-base user
    participant T as Transfer service
    participant DB as SQLite
    L->>T: create draft (no stock effect)
    L->>T: dispatch /transfers/{id}/dispatch
    T->>DB: BEGIN IMMEDIATE
    T->>DB: UPDATE status=DISPATCHED WHERE status=DRAFT (rowcount must be 1)
    T->>DB: check available; TRANSFER_OUT; source balance −qty
    T->>DB: audit; COMMIT
    Note over DB: stock is in transit, held by neither base
    D->>T: receive /transfers/{id}/receive
    T->>DB: BEGIN IMMEDIATE
    T->>DB: UPDATE status=RECEIVED WHERE status=DISPATCHED (rowcount must be 1)
    T->>DB: TRANSFER_IN; destination balance +qty; audit; COMMIT
```

**Prevention:** conditional status updates reject double dispatch/receipt; unique line-level movements reject a second ledger row; idempotency keys make retries replay; out/in share the transfer ID so reconciliation proves they balance; both balances live in one database, so no partial transfer is visible.

### 5.6 Assignment, Return and Expenditure

```mermaid
sequenceDiagram
    autonumber
    actor C as Commander or Admin
    participant S as Assignment/Expenditure service
    participant DB as SQLite
    C->>S: POST /assignments
    S->>DB: BEGIN IMMEDIATE
    S->>DB: available >= qty; INSERT assignment + items
    S->>DB: UPDATE balances SET assigned_qty += qty
    S->>DB: audit; COMMIT
    C->>S: POST /assignments/{id}/return
    S->>DB: append assignment_returns; assigned_qty −= qty; audit
    C->>S: POST /expenditures
    S->>DB: BEGIN IMMEDIATE
    S->>DB: InventoryService.expend: movement + one UPDATE of on_hand and assigned
    S->>DB: audit; COMMIT
```

- Assignment consumes availability only; the asset stays at the base.
- Returns are append-only events; `returned_qty` is a projection; partial returns supported.
- Expenditure is the only normal permanent reduction; consuming assigned stock releases the allocation and removes the quantity in one statement, so `assigned <= on-hand` never sees an intermediate violation.

### 5.7 Consistency and Traceability

Every command is one short transaction with no external I/O. State changes are guarded, not read-then-write. Every ledger row carries `(sourceType, sourceId)` pointing at its purchase/transfer/expenditure/adjustment, so any balance is traceable forward to documents and backward to actor and audit record.

---

## 6. Authentication and RBAC

### 6.1 Better Auth Integration

- Mounted at `/api/auth/[...all]`; owns credentials, sessions, cookies, hashing and auth rate limits.
- `user` extended with `role`, `isActive`; app tables reference `user.id`.
- Session cookie `HttpOnly`, `Secure`, `SameSite=Lax`; no role or permissions in the cookie.
- Session read server-side (`auth.api.getSession`); client state is never a security decision.
- Role/access changes revoke the target's sessions immediately.

### 6.2 Authentication vs Authorization

Better Auth answers *who is this with a valid session*. The application answers *what may they do, on which base*. Every `/api/v1` handler runs `requireAuth` then `requirePermission(ctx, permission)` and, for base resources, `requireBaseScope(ctx, baseId)`.

### 6.3 Scope

- One role per user; non-admins see only bases in `user_base_access`; Admin has all.
- Out-of-scope resources return **404**, not 403.
- Lists filter by scope in SQL; empty scope yields `WHERE 1 = 0`.

### 6.4 Permission Matrix

Legend: ✓ all operations for the module unless narrowed; scope = authorized bases only.

| Module | Admin | Base Commander | Logistics Officer |
|---|---|---|---|
| Dashboard (read) | ✓ | ✓ scope | ✓ scope |
| Inventory (read / adjust / reconcile) | ✓ / ✓ / ✓ | ✓ / ✗ / ✗ | ✓ / ✗ / ✗ |
| Purchases (read / create) | ✓ / ✓ | ✓ / ✓ scope | ✓ / ✓ scope |
| Transfers | all, incl. reverse | create/edit/dispatch/cancel (source), receive (destination) | same as Commander except reverse |
| Assignments (read / create / return) | ✓ / ✓ / ✓ | ✓ / ✓ / ✓ scope | ✓ / ✗ / ✗ |
| Expenditures (read / create) | ✓ / ✓ | ✓ / ✓ scope | ✓ / ✗ |
| Equipment (read / manage) | ✓ / ✓ | ✓ / ✗ | ✓ / ✗ |
| Bases (read / manage) | ✓ / ✓ | ✓ scope / ✗ | ✓ scope / ✗ |
| Users & access | ✓ | ✗ | ✗ |
| Audit (read) | ✓ all | ✓ scope | ✗ |

### 6.5 Enforcement

| Layer | Role |
|---|---|
| UI hiding | Usability only |
| Middleware | UX redirect only |
| Route handler | **Authoritative**: session, permission, base scope |
| Service | Defense in depth when loading by ID |

### 6.6 Escalation Protection

Role/access fields only on Admin endpoints with explicit whitelists; last active Admin cannot be demoted/deactivated; scoped users cannot grant themselves anything; every change is audited and revokes sessions; manipulated `baseId` yields 404.

---

## 7. REST API Architecture

### 7.1 Principles

- `/api/v1`, JSON only, cookie session.
- Resource endpoints return the resource; lists/aggregates return `{ data, meta }`.
- Lists: `page`, `pageSize` (max 100), `meta.total`; whitelisted sorting.
- Filters: `from`/`to` half-open, `baseId`, `equipmentTypeId`, `status`, `q`.
- Strict Zod schemas reject unknown fields.
- `Idempotency-Key` required on stock-affecting POSTs.
- Errors: `{ error: { code, message, details? }, requestId }`, no internals.
- No state change on GET; authenticated responses `no-store`.

### 7.2 Representative Endpoints

| Method | Route | Purpose | Permission | Base-scoped |
|---|---|---|---|---|
| POST/GET | `/api/auth/*` | Sign-in, sign-out, session | Public / session | No |
| GET/POST | `/api/v1/users` | List/create users | `user:manage` | No |
| PATCH | `/api/v1/users/{id}` | Update user/role | `user:manage` | No |
| PUT | `/api/v1/users/{id}/base-access` | Replace grants | `user:manage` | No |
| GET/POST | `/api/v1/bases` | List/create bases | `base:read` / `base:manage` | Filtered |
| GET/POST | `/api/v1/equipment-types` | Catalog | `equipment:read` / `equipment:manage` | No |
| GET | `/api/v1/dashboard/summary` | Metrics | `dashboard:read` | Filtered |
| GET | `/api/v1/dashboard/net-movement` | Breakdown | `dashboard:read` | Filtered |
| GET | `/api/v1/inventory/balances` | Current balances | `inventory:read` | Filtered |
| GET | `/api/v1/inventory/ledger` | Movement history | `inventory:read` | Filtered |
| POST | `/api/v1/inventory/adjustments` | Correction | `inventory:adjust` | Yes |
| POST | `/api/v1/inventory/reconciliation` | Rebuild/report drift | `inventory:reconcile` | No |
| GET/POST | `/api/v1/purchases` | List/record | `purchase:read` / `purchase:create` | Yes |
| GET | `/api/v1/purchases/{id}` | Detail | `purchase:read` | Yes |
| GET/POST | `/api/v1/transfers` | List/create draft | `transfer:read` / `transfer:create` | Yes (source) |
| PATCH | `/api/v1/transfers/{id}` | Edit draft | `transfer:update` | Yes (source) |
| POST | `/api/v1/transfers/{id}/dispatch` | Dispatch | `transfer:dispatch` | Yes (source) |
| POST | `/api/v1/transfers/{id}/receive` | Receive | `transfer:receive` | Yes (destination) |
| POST | `/api/v1/transfers/{id}/cancel` | Cancel draft | `transfer:cancel` | Yes (source) |
| POST | `/api/v1/transfers/{id}/reverse` | Reverse dispatched | `transfer:reverse` | Yes (source) |
| GET/POST | `/api/v1/assignments` | List/assign | `assignment:read` / `assignment:create` | Yes |
| POST | `/api/v1/assignments/{id}/return` | Return | `assignment:return` | Yes |
| GET/POST | `/api/v1/expenditures` | List/record | `expenditure:read` / `expenditure:create` | Yes |
| GET | `/api/v1/audit-logs` | Audit history | `audit:read` | Filtered |
| GET | `/api/health` | Liveness | Public | No |

### 7.3 Examples

```http
POST /api/v1/purchases
Idempotency-Key: 5b0e0d3a-...
Content-Type: application/json
```

```json
{ "baseId": "01930f6e-...", "purchaseDate": "2026-12-10",
  "reference": "PO-2026-0142",
  "items": [{ "equipmentTypeId": "01930f80-...", "quantity": 500 }] }
```

```json
200/201 { "id": "01930fa2-...", "baseId": "01930f6e-...", "status": "RECORDED",
  "items": [{ "equipmentTypeId": "01930f80-...", "quantity": 500 }],
  "recordedAt": "2026-12-18T09:14:03Z" }
```

```json
{ "error": { "code": "INSUFFICIENT_STOCK",
    "message": "Requested 40 units, only 25 available.",
    "details": { "available": 25 } }, "requestId": "req_01930f6e8a7b7c3d9e4f5a6b7c8d9e0f" }
```

### 7.4 Error Codes

`VALIDATION_ERROR` 400 · `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `INVALID_TRANSITION` / `INSUFFICIENT_STOCK` / `CONFLICT` 409 · `IDEMPOTENCY_CONFLICT` 422 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500.

### 7.5 Idempotency

Unique key per logical operation; stored `(userId, endpoint, key, request hash, response)`; same key + same payload replays; different payload → 422. Keys retained 30 days; document-creating commands also persist `client_operation_id` under a unique constraint, so a retry after key expiry is rejected as duplicated rather than creating a second document. Status guards protect dispatch/receive/reverse.

---

## 8. Audit Logging and Accountability

Every audit record stores: actor, action, entity type/id, base, before/after values, correlation (request) ID, IP/user agent and timestamp. Events cover purchases, transfers (create/update/dispatch/receive/cancel/reverse), assignments and returns, expenditures, adjustments, reconciliation runs, user management, base access changes, and catalog/base updates.

- Audit rows are **append-only**: no API or application path updates or deletes them; triggers reject mutation; reads are base-scoped for Commanders and global for Admin.
- The audit row commits **in the same transaction** as the business change: no committed operation without its record, no record for a rolled-back one.
- Audit is a durable business record (SQLite, backed up), distinct from diagnostic logs (stdout JSON: requests, timings, errors, short retention). A shared correlation ID links them.
- Retention is long-term; archive/export instead of deletion. A hash chain can be added later for tamper evidence.

---

## 9. Non-Functional Requirements

| Area | Approach |
|---|---|
| Security | Defense in depth (§10) |
| Performance | Targeted indexes, pagination, ledger-based aggregates, short transactions. Targets: p95 < 300 ms lists, < 800 ms dashboard on realistic data |
| Scalability | Vertical first; single writer; documented migration path (§9.3) |
| Reliability | ACID transactions, idempotent writes, health checks, graceful shutdown, continuous backups, restore drills |
| Consistency | DB constraints + in-transaction checks + reconciliation invariants |
| Maintainability | Strict TypeScript, module boundaries, shared contracts, tests, CI |
| Responsiveness | Mobile-first Tailwind; tables collapse to cards |
| Accessibility | WCAG 2.2 AA target; Radix primitives; keyboard, labels, contrast, reduced motion |
| Error handling | Typed domain errors, canonical envelope, request IDs, no internals leaked |
| Observability | JSON logs, metrics, health endpoint, disk/replication/backup alerts |
| Backup/recovery | SQLite-consistent backups (backup API / `VACUUM INTO`) with documented restore and periodic drills |

### 9.1 SQLite Write Concurrency

WAL gives many readers and **one writer**. Writes are short, use `BEGIN IMMEDIATE` (lock acquired up front, no mid-transaction deadlock), and run in one Node process with a synchronous driver. Military inventory writes are infrequent (a few per base per day), far below capacity. Deployment must run exactly one instance against the file.

### 9.2 Hosting Constraint

Hosting is undecided. Whatever the target, SQLite requires durable storage (never an ephemeral serverless filesystem) and a single writer. This constraint is carried into the deployment decision; it does not make the decision.

### 9.3 When SQLite Would No Longer Suffice

Triggers: multi-instance availability requirements, sustained concurrent writes, multi-region, hundreds of GB, or heavy analytics competing with writes. Path: switch Drizzle's dialect to PostgreSQL, port schema/queries, keep the business services conceptually unchanged while replacing the SQLite driver, PRAGMAs, transaction helper and triggers.

---

## 10. Security Architecture

| Area | Safeguard |
|---|---|
| Transport / session | HTTPS only, HSTS; HttpOnly/Secure/SameSite cookies; server-side validation; rotation/revocation; no roles in cookies |
| Authentication | Password hashing via Better Auth, rate limiting, generic errors, deactivated users rejected |
| Authorization | Every handler checks session + permission + scope; services re-check by ID; 404 for out-of-scope |
| Isolation | Scope predicates in SQL; Admin is the only global role |
| Input | Strict Zod on body/query/params, bounded strings, enums, positive integers |
| SQL injection | Drizzle parameterized queries only; no concatenated SQL |
| CSRF / XSS / clickjacking | SameSite + Origin check + JSON-only mutations; React escaping, CSP; frame-ancestors none |
| Rate limiting | Auth endpoints + per-session/IP limits on writes and expensive reads |
| Secrets | Env/secret store only; validated at boot; never in client bundle or logs |
| Escalation / audit | Admin-only role endpoints, field whitelists, last-admin guard, session revocation, append-only audit |
| Backups | Encrypted, access-controlled backups; least-privilege keys; restore access restricted |

---

## 11. Deployment and Infrastructure

Deployment target, packaging and backup tooling are undecided and intentionally out of scope. No Docker or container platform is assumed. Constraints that survive any target: the Next.js application runs on Node, SQLite needs durable storage with a single writer, HTTPS is required, and backups with restore drills are mandatory.

---

## 12. Setup and Operational Considerations

| Topic | Approach |
|---|---|
| Local development | `pnpm install`, `.env.local` from `.env.example`, `pnpm dev`, SQLite at `./data/dev.db` |
| Initialization | Migrations create all tables (app + Better Auth); idempotent seed of reference data |
| Migrations | Drizzle Kit-generated, version-controlled SQL; `pnpm db:migrate` locally and before starting the app in any environment |
| First Admin | `pnpm seed:admin` from one-time env credentials, forced password change; env values removed afterward |
| Backup/recovery | SQLite-consistent snapshots; documented and drilled restore |

---

## 13. Architecture Decisions and Trade-offs

| ADR | Decision | Rationale | Limitation | Future alternative |
|---|---|---|---|---|
| 1 | Next.js full-stack | Mandated; one runtime, shared types | Framework coupling | Extract API service |
| 2 | Modular monolith | Atomic stock transactions, simple ops | One scaling unit | Extract reporting first |
| 3 | SQLite | Mandated; true ACID, simple file backups | Single writer | PostgreSQL if scale requires |
| 4 | Better Auth for authN, app for authZ | Separation of concerns, proven sessions | Schema coupling | Add SSO/OAuth |
| 5 | Drizzle ORM | Typed SQL, migrations, portable dialect | Less magic than Prisma | Kysely/raw SQL for hot paths |
| 6 | Ledger + projection | Auditable source of truth, fast current reads | Projection may drift | Event sourcing/rollups |
| 7 | Server-side authorization | Clients are untrusted; defense in depth | Matrix maintenance | Policy engine if rules grow |
| 8 | Styling: Tailwind + shadcn/ui; validation: Zod; idempotent writes | Speed, consistency, accessibility, runtime safety | Utility CSS, schema discipline | Design system; generated API client |

Accepted trade-offs: single-instance availability, SQLite write ceiling, in-transit stock at neither base (matches reality; shown as memo), Admin-only adjustments with mandatory reason.

---

## 14. Assumptions, Limitations and Future Considerations

Assumptions A1–A15 are in §1.5 and are architectural inputs, not hidden decisions.

**Limitations:** single-instance SQLite; serialized assets are bookkeeping-level; no real-time updates; no personnel directory, procurement or integrations; corrections happen only by adjustment/counter-transfer.

**Future:** password reset and email verification; exportable audit/inventory reports; rollup tables for scale; hash-chained audit; personnel directory; PostgreSQL when scale requires; notifications for dispatch/receipt and low stock.

---

## 15. Glossary

| Term | Meaning |
|---|---|
| On-hand | Total physical quantity at a base |
| Assigned | Allocated to personnel; still on hand |
| Available | On-hand minus assigned |
| In-transit | Dispatched, not received |
| Expended | Permanently consumed |
| Opening / Closing | On-hand at period start / end |
| Net movement | Purchases + transfers in − transfers out |
| Stock movement | Immutable signed ledger entry linked to its source document |
| Projection | Rebuildable cached balance derived from the ledger |
| Idempotency key | Client key making retried writes return the original result |
| Base scope | Bases a user may act on |
| Serialized asset | Individually tracked item with a serial number |