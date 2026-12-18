# Military Asset Management System

## High-Level Design (HLD)

| | |
|---|---|
| **Document type** | High-Level Design |
| **Version** | 1.0 |
| **Status** | Final draft for technical evaluation |
| **Date** | 18 December 2026 |
| **Prepared by** | Senior Software Architect |
| **Technology baseline** | Next.js (App Router) · TypeScript · React · SQLite · Better Auth · REST |

**Document conventions.** `MUST`, `SHOULD` and `MAY` are used in the RFC 2119 sense. Explicit assumptions are tagged **A1, A2, …** and listed in Section 1.6. Architecture decisions are tagged **ADR-1, ADR-2, …** and summarized in Section 13. Quantities in formulas are per `(base, equipment type, period)` unless stated otherwise.

---

## Table of Contents

1. [Executive Summary and Project Scope](#1-executive-summary-and-project-scope)
2. [Architecture Overview](#2-architecture-overview)
3. [Application Module Breakdown](#3-application-module-breakdown)
4. [Database Architecture and Data Model](#4-database-architecture-and-data-model)
5. [Inventory and Transaction Flow Design](#5-inventory-and-transaction-flow-design)
6. [Authentication and RBAC Architecture](#6-authentication-and-rbac-architecture)
7. [REST API Architecture](#7-rest-api-architecture)
8. [Audit Logging and Accountability](#8-audit-logging-and-accountability)
9. [Non-Functional Requirements](#9-non-functional-requirements)
10. [Security Architecture](#10-security-architecture)
11. [Deployment and Infrastructure](#11-deployment-and-infrastructure)
12. [Setup and Operational Considerations](#12-setup-and-operational-considerations)
13. [Architecture Decisions and Trade-offs](#13-architecture-decisions-and-trade-offs)
14. [Assumptions, Limitations and Future Considerations](#14-assumptions-limitations-and-future-considerations)
15. [Glossary](#15-glossary)

---

## 1. Executive Summary and Project Scope

### 1.1 Purpose

The Military Asset Management System (MAMS) is a secure, web-based inventory and logistics platform for managing military assets across multiple bases. It gives administrators, base commanders and logistics officers a single, auditable view of what each base holds, what has been purchased, transferred, assigned to personnel or expended, and it preserves an immutable transaction history behind every number it displays.

The system tracks four broad equipment families — vehicles, weapons, ammunition and other military equipment — and supports two tracking modes:

- **Quantity-tracked equipment** (for example ammunition, spare parts): held and moved as aggregate counts.
- **Serially tracked equipment** (for example vehicles and serialized weapons): held as individually identifiable assets with a serial number and an individual lifecycle status.

The core design principle is that **inventory is never an editable number**. It is a projection over an append-only ledger of stock movements, so any balance can be explained, audited and rebuilt from history.

### 1.2 Business Objectives

| Objective | How the design supports it |
|---|---|
| Accurate, single-source inventory truth per base and equipment type | Immutable stock-movement ledger plus a transactionally updated balance projection |
| Full accountability for every change | Audit log written in the same database transaction as the business operation |
| Strict base-level data isolation | Server-side authorization on every base-bound resource, driven by `UserBaseAccess` |
| Reliable multi-base logistics | Explicit transfer lifecycle (Draft → Dispatched → Received / Cancelled) with in-transit visibility |
| Separation of stock, allocation and consumption | Distinct concepts of on-hand, assigned, available, in-transit and expended stock |
| Historical reporting without drift | All opening/closing figures derived from the ledger by business date, never from mutable totals |
| Safe concurrent operation | SQLite write serialization, `BEGIN IMMEDIATE` transactions and database-level invariants |

### 1.3 Users and Responsibilities

| Role | Who | Responsibilities | Data scope |
|---|---|---|---|
| **Admin** | System administrator / headquarters authority | Manage users, roles and base access; maintain bases and equipment catalog; oversee all transactions; post corrections; read all audit records | All bases, all modules |
| **Base Commander** | Commanding officer of one or more bases | Monitor base dashboard and inventory; record and manage base operations (purchases, transfers, assignments, expenditures); review base audit history | Only assigned bases |
| **Logistics Officer** | Supply/logistics staff | Record purchases and transfers; create, edit, dispatch and receive transfers for authorized bases; read dashboard, inventory, assignments and expenditures | Only authorized bases; no assignment or expenditure write access |

All three roles authenticate through the same mechanism (Better Auth). Their differences are enforced by application-level authorization, never by hiding UI alone (Section 6).

### 1.4 In Scope

- Authentication (email + password), session management, and user administration.
- Role-based and base-scoped authorization with a server-enforced permission matrix.
- Base management and equipment catalog management.
- Purchases into a base, with line items per equipment type.
- Inter-base transfers with lifecycle states and in-transit tracking.
- Assignments of equipment to personnel, partial/full returns, and expenditures.
- Dashboard with opening balance, closing balance, net movement, assigned and expended assets, filters and a net-movement breakdown.
- Immutable stock-movement ledger, inventory balance projection, and append-only audit log.
- REST API, responsive React UI, SQLite persistence, backups and deployment guidance.

### 1.5 Out of Scope

- Maintenance management, inspection schedules, or asset condition tracking.
- Procurement workflows (requisitions, approvals, budgets, vendors, monetary accounting).
- A personnel/HR directory; assignee details are recorded inline on assignments (A7).
- Multi-organization tenancy, deployed/field operations, offline mode.
- Real-time push updates, messaging, notifications, or mobile clients.
- External integrations (ERP, national logistics systems) and file/document attachments.
- Serial-level lifecycle certification (e.g. weapon demilitarization) beyond status bookkeeping.

These are deliberate exclusions to keep the initial system small, correct and reviewable. Section 14 notes where each could be added.

### 1.6 Assumptions and Ambiguities

Where the requirements leave room for interpretation, the following assumptions are made explicitly rather than silently.

| # | Ambiguity | Assumption |
|---|---|---|
| A1 | Meaning of dashboard figures | All figures are **quantities**. Opening/closing are evaluated at period boundaries; purchases, transfers and expenditures are summed over the period; assigned is a point-in-time figure at the end of the period. Serialized equipment counts one per asset. |
| A2 | Whether "balance" means total or available stock | **Opening/Closing Balance refer to on-hand (total physical) stock.** Available and assigned stock are displayed as separate, clearly labelled figures. |
| A3 | When transferred stock leaves the source | Stock leaves source on-hand at **dispatch** and is shown as **in-transit** until **receipt** at the destination. |
| A4 | Cancellation rules | Only a `DRAFT` transfer can be cancelled. A dispatched transfer must be received, or reversed by an Admin (compensating movement back to source, status `REVERSED`, audited). Other mistakes are corrected by a counter-transfer or an adjustment. |
| A5 | Expenditure reversibility | Expenditure is irreversible in normal operation; an erroneous expenditure is corrected by a positive inventory adjustment, preserving history. |
| A6 | Effect of assignments | Assignment and return change **allocation only** (assigned vs available). They never change on-hand stock. |
| A7 | Personnel model | Assignee information (name, service number, rank, unit) is stored inline on the assignment. No standalone personnel module exists. |
| A8 | Tenancy | A single military organization with multiple bases. No multi-tenant support. |
| A9 | Locale and money | English only; timestamps stored in UTC; no currency or cost tracking. |
| A10 | Account provisioning | Email + password authentication. Public self-registration is disabled in production; Admin creates and manages users. |
| A11 | Tracking mode per equipment type | Each `EquipmentType` declares its `trackingMode` as `QUANTITY` or `SERIALIZED`. Ammunition is typically quantity-tracked; vehicles and serialized weapons are serialized. |
| A12 | Deployment topology | One application instance writing to one SQLite database file (Section 11). |
| A13 | Who may adjust inventory | Only Admin may post manual adjustments, with a mandatory reason. |
| A14 | Who confirms receipt | Personnel authorized for the destination base (Commander or Logistics Officer at that base) confirm receipt; Admin may act globally. |
| A15 | Net Movement formula | Given explicitly: `Purchases + Transfers In − Transfers Out`. It excludes expenditures and adjustments, which are shown separately and folded into Closing Balance. |

### 1.7 Terminology

The document uses five distinct stock concepts. They are not interchangeable:

| Term | Definition |
|---|---|
| **On-hand stock** | Total physical quantity held at a base (assigned + available). |
| **Assigned stock** | Quantity allocated to personnel through open assignments; still physically held. |
| **Available stock** | On-hand minus assigned; free for transfer, new assignment or expenditure. |
| **In-transit stock** | Dispatched from a source base but not yet received at a destination; held by neither base. |
| **Expended stock** | Quantity consumed/used up; permanently removed from on-hand. |

A full glossary appears in Section 15.

---

## 2. Architecture Overview

### 2.1 Architectural Style: Modular Monolith

The system is a **modular monolith** deployed as a single Next.js application backed by a single SQLite database (ADR-2). This is appropriate because:

- The domain is small and cohesive: all modules operate on the same inventory ledger and the same authorization model. Distributing them would force distributed transactions over stock updates — the exact problem this design avoids.
- The team is small; one deployable unit keeps operations, migrations and debugging simple.
- Module boundaries are still explicit (Section 3): each business module owns its services, validation schemas and data access, and cross-module access goes through service interfaces. That preserves the option to extract a module later without paying for microservices now.
- Next.js already provides both the React UI and the REST API in one runtime, so a split into separate frontend/backend deployments would add network hops and operational overhead with no benefit at this scale.

### 2.2 High-Level Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Client"]
        B["Browser<br/>React UI"]
    end

    subgraph NextApp["Next.js application (single deployable unit)"]
        FE["App Router pages and layouts<br/>Server Components + client components"]
        MW["Middleware<br/>optimistic route protection"]
        AUTH["Better Auth<br/>/api/auth/[...all]<br/>sessions and credentials"]
        subgraph API["REST API /api/v1"]
            RH["Route handlers<br/>HTTP mapping and validation"]
            AZ["Authorization layer<br/>role, permission, base scope"]
            SVC["Business services<br/>purchases, transfers, assignments,<br/>expenditures, inventory, dashboard"]
            AUD["Audit logger"]
        end
        DAL["Data access layer<br/>Drizzle ORM + repositories"]
    end

    DB[("SQLite database<br/>WAL mode, foreign keys ON")]

    B -->|HTTPS| FE
    B -->|HTTPS| AUTH
    B -->|HTTPS JSON| API
    MW -.->|redirects unauthenticated users| FE
    AUTH --> DAL
    RH --> AZ
    AZ --> SVC
    SVC --> AUD
    SVC --> DAL
    AUD --> DAL
    DAL --> DB
```

No external services are required. Optional operational add-ons (object storage for backups, log drain) are shown in the deployment diagram (Section 11) and are not part of the application runtime.

### 2.3 Component Responsibilities

| Component | Responsibility | Must not |
|---|---|---|
| React UI (App Router) | Render dashboards, forms, tables; optimistic UX; hide unavailable actions | Be the source of truth for permissions |
| Middleware | Redirect unauthenticated users away from protected pages; cheap cookie check | Perform authoritative authorization |
| Better Auth | Credential verification, session issuance/validation, cookie handling, password hashing, auth rate limiting | Decide application roles or base scope |
| Route handlers (`/api/v1`) | Parse HTTP, validate payloads, map service results to status codes | Contain business rules or direct SQL |
| Authorization layer | Resolve session user, role and base scope; check permission per operation | Trust client-supplied role or base ID |
| Business services | Enforce domain invariants, orchestrate transactions, compute metrics | Trust raw request objects |
| Audit logger | Write append-only audit records inside the caller's transaction | Write outside the business transaction |
| Data access layer | Typed queries, transactions, migrations via Drizzle | Make authorization decisions |
| SQLite | Durable storage, constraints, indexes, atomic transactions | Be exposed directly to the network |

### 2.4 Typical API Request Flow

1. Browser sends `GET /api/v1/inventory/balances?baseId=…` with the session cookie.
2. Route handler resolves the session via Better Auth (`auth.api.getSession`).
3. Authorization layer loads the user's role and base access, rejects missing permission or out-of-scope base (403/404).
4. Zod schema validates query parameters; invalid input returns `400` with field details.
5. The inventory service executes a parameterized query through the repository.
6. The handler returns a JSON envelope with pagination metadata.
7. Errors are mapped to a consistent error envelope; the request ID is logged.

Write requests follow the same path, additionally opening a `BEGIN IMMEDIATE` transaction in the service, writing the business rows, the stock movements, the balance projection and the audit record together, then committing once.

### 2.5 Technology Decisions Summary

| Concern | Choice | Rationale (detail in referenced section) |
|---|---|---|
| Framework | Next.js (App Router), TypeScript | Mandated; one deployable for UI and REST API (ADR-1) |
| UI | React with server and client components | Mandated; server components load data securely |
| Database | SQLite (WAL mode) | Mandated; relational, ACID, single file (4.1, ADR-3) |
| Authentication | Better Auth | Mandated; sessions/cookies handled by a proven library (6.1, ADR-4) |
| Data access | Drizzle ORM + `better-sqlite3` | Typed SQL-like queries, migrations, easy PostgreSQL path (ADR-5) |
| Validation | Zod schemas shared by API and forms | Runtime safety with TypeScript inference (7.1) |
| Styling / components | Tailwind CSS + shadcn/ui (Radix primitives) | Fast, consistent, accessible, no heavy design-system lock-in (ADR-8) |
| API style | REST over JSON at `/api/v1` | Mandated; simple, cache-aware, testable (Section 7) |

---

## 3. Application Module Breakdown

Modules are logical boundaries inside one deployable. Each owns its domain rules and data access; other modules call its service interface, never its tables directly.

| Module | Responsibilities | Depends on | Primary entities |
|---|---|---|---|
| **Authentication and User Management** | Login/logout, sessions, user CRUD, activation/deactivation, password lifecycle | Better Auth, RBAC | `User`, `Session`, `Account` |
| **Role and Permission Management** | Role assignment, base-access grants, permission checks, admin-escalation guards | Auth, Base Management | `UserBaseAccess` |
| **Base Management** | Create/rename/deactivate bases; base scope resolution | — | `Base` |
| **Equipment Catalog** | Equipment types, categories, tracking mode, unit of measure, activation | Base Management (for stock views) | `EquipmentType`, `Asset` |
| **Inventory Management** | Balance projection, ledger queries, adjustments, reconciliation, availability checks | Equipment Catalog, Base Management | `StockMovement`, `InventoryBalance`, `Asset` |
| **Dashboard and Reporting** | Period metrics, filters, net-movement breakdown, daily rollups | Inventory, Purchases, Transfers, Assignments, Expenditures | Read models over ledger and documents |
| **Purchases** | Record and list purchases with items and references | Inventory, Equipment Catalog | `Purchase`, `PurchaseItem` |
| **Transfers** | Draft, dispatch, receive, cancel; in-transit tracking | Inventory, Equipment Catalog | `Transfer`, `TransferItem` |
| **Assignments** | Assign to personnel, return (full/partial), list history | Inventory | `Assignment`, `AssignmentItem` |
| **Expenditures** | Record consumption, optionally against assigned stock | Inventory, Assignments | `Expenditure`, `ExpenditureItem` |
| **Audit Logging** | Append-only business audit trail, query API, retention | Auth (actor), all modules (as callers) | `AuditLog` |

### 3.1 Dependency Rules

```text
Auth ──► RBAC ──► Base Management
                         │
        Equipment Catalog ◄┘
                 │
           Inventory Management
            │     │      │      │
      Purchases Transfers Assignments Expenditures
            │     │      │      │
            └────►Dashboard and Reporting◄────┘
                         │
                   Audit Logging (cross-cutting, write-only from modules)
```

- **No cycles between business modules.** Dashboard depends on all transactional modules; none depends on Dashboard.
- **Inventory Management is the only module that writes `StockMovement` and `InventoryBalance` rows.** Purchases, Transfers, Assignments and Expenditures call it inside their own database transaction.
- **Authorization is a cross-cutting concern** invoked by every route handler; it is not a module the business modules bypass.
- **Audit Logging is called by every mutating service**, inside the same transaction.

### 3.2 Frontend Modules

The React UI is organized by route group. Server components load data through the same authorization layer as the API; client components handle interaction only.

| Route group | Screens | Data loading |
|---|---|---|
| `(auth)` | Sign-in | Client form → Better Auth |
| `(app)/dashboard` | Metrics, filters, net-movement breakdown | Server component → dashboard service |
| `(app)/inventory` | Balances, ledger, adjustment (Admin) | Server component + Admin client form |
| `(app)/purchases` | List, detail, create | Server list/detail; client form |
| `(app)/transfers` | List, detail, draft editor, dispatch/receive | Server list/detail; client actions |
| `(app)/assignments` | List, assign, return | Server + client forms |
| `(app)/expenditures` | List, record | Server + client forms |
| `(app)/admin` | Users, base access, bases, equipment catalog | Admin-only server components |
| `(app)/audit` | Audit history (Admin, Commander) | Server table with filters |

---

## 4. Database Architecture and Data Model

### 4.1 Why a Relational SQLite Database

SQLite is mandated, and it fits the initial scope well: a single-file relational database with full ACID transactions, foreign keys, check constraints and indexes. The data is highly relational (documents → line items → movements → audit) and requires transactional consistency across several tables per operation, which SQLite provides. It has zero operational overhead, is backed up safely with SQLite's backup API (`VACUUM INTO`), and is more than sufficient for a few dozen bases and low write concurrency (Section 9.2). Drizzle ORM provides typed access and migrations, and keeps the schema portable if the system later moves to PostgreSQL.

### 4.2 Data Modeling Principles

- **Stable text identifiers** (UUIDv7 or ULID) for all business entities. They are sortable by creation time, safe to expose in URLs, and avoid database-specific autoincrement semantics.
- **UTC timestamps** stored as ISO-8601 text (`createdAt`, `updatedAt`, `recordedAt`, dispatch/receipt datetimes). The **business date** (`occurredAt`, `purchaseDate`, `dispatchDate`) is stored separately as a UTC calendar day `YYYY-MM-DD`; it drives reports, while operational timestamps drive auditability.
- **Append-only ledgers**: `StockMovement` and `AuditLog` are insert-only. No application path updates or deletes them; database triggers reject such attempts.
- **Status over deletion** for master data (`Base.isActive`, `EquipmentType.isActive`, `User.isActive`), so historical records keep valid references.
- **Money is out of scope**, so no currency columns exist.
- **All foreign keys enforced** with `PRAGMA foreign_keys = ON` on every connection.

### 4.3 Entity Catalog

**Identity and access (Better Auth core + application extension)**

| Entity | Purpose |
|---|---|
| `User` | Better Auth user record, extended with application fields: `role`, `isActive`, display name. One row per person. |
| `Session` | Active login sessions (token, expiry, IP, user agent). Managed by Better Auth. |
| `Account` | Credential records (password hash) and any future OAuth/provider links. Managed by Better Auth. |
| `Verification` | Short-lived verification tokens (email verification, password reset). Managed by Better Auth. |
| `UserBaseAccess` | Grants a user access to a base. `(userId, baseId)` is unique. Admin role does not need rows. |

**Master data**

| Entity | Purpose |
|---|---|
| `Base` | A military installation with a code, name and active flag. |
| `EquipmentType` | Catalog entry: name, category (`VEHICLE`, `WEAPON`, `AMMUNITION`, `OTHER`), `trackingMode` (`QUANTITY`/`SERIALIZED`), unit of measure, active flag. |
| `Asset` | One individually tracked serialized item: serial number (unique per equipment type), status (`IN_STOCK`, `IN_TRANSIT`, `ASSIGNED`, `EXPENDED`, `RETIRED`), current base, optional assignment/transfer references. |

**Transaction documents**

| Entity | Purpose |
|---|---|
| `Purchase` | Header: base, supplier/reference text, purchase date, recorded-by, status (`RECORDED`). |
| `PurchaseItem` | Line: equipment type, quantity (or asset IDs for serialized items). |
| `Transfer` | Header: source base, destination base, status (`DRAFT`, `DISPATCHED`, `RECEIVED`, `CANCELLED`), dates (`createdAt`, `dispatchedAt`, `receivedAt`, `cancelledAt`), notes, actors. |
| `TransferItem` | Line: equipment type, quantity, asset references where serialized. |
| `Assignment` | Header: base, assignee name/service number/rank/unit, assigned date, status (`OPEN`, `RETURNED`, `PARTIALLY_RETURNED`), closed date. |
| `AssignmentItem` | Line: equipment type, quantity, optional `Asset` reference; `returnedQty` is a projection over return events. |
| `AssignmentReturn` | Append-only return event: assignment item, quantity, returned at, actor. Historical assigned quantities are reconstructed from these rows. |
| `Expenditure` | Header: base, date, reason, recorded-by. |
| `ExpenditureItem` | Line: equipment type, quantity, optional asset reference, optional source assignment. |
| `Adjustment` | Admin correction line: base, equipment type, signed quantity, mandatory reason, actor, business date; posted to the ledger as one `ADJUSTMENT` movement. |

**Ledger, projection and audit**

| Entity | Purpose |
|---|---|
| `StockMovement` | Immutable physical inventory change: base, equipment type, signed `quantityDelta`, `kind` (`PURCHASE`, `TRANSFER_OUT`, `TRANSFER_IN`, `EXPENDITURE`, `ADJUSTMENT`), business date, source document type/id, actor, `recordedAt`, optional asset reference. |
| `InventoryBalance` | Current projection per `(baseId, equipmentTypeId)`: `onHandQty`, `assignedQty`, `updatedAt`. Constrained non-negative and `assignedQty ≤ onHandQty`. |
| `AuditLog` | Append-only business audit record (Section 8). |
| `IdempotencyKey` | Records `(userId, endpoint, key)` with request hash and stored response to make retried writes safe. |

### 4.4 Entity Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ SESSION : "authenticates via"
    USER ||--o{ ACCOUNT : "has credentials"
    USER ||--o{ USER_BASE_ACCESS : "granted"
    BASE ||--o{ USER_BASE_ACCESS : "scopes"

    BASE ||--o{ INVENTORY_BALANCE : "holds"
    EQUIPMENT_TYPE ||--o{ INVENTORY_BALANCE : "measured by"
    EQUIPMENT_TYPE ||--o{ ASSET : "classifies"
    BASE o|--o{ ASSET : "stores (null while in transit)"

    BASE ||--o{ PURCHASE : "receives"
    PURCHASE ||--|{ PURCHASE_ITEM : contains
    EQUIPMENT_TYPE ||--o{ PURCHASE_ITEM : "ordered as"

    BASE ||--o{ TRANSFER : "source or destination"
    TRANSFER ||--|{ TRANSFER_ITEM : contains
    EQUIPMENT_TYPE ||--o{ TRANSFER_ITEM : "moved as"

    BASE ||--o{ ASSIGNMENT : "occurs at"
    ASSIGNMENT ||--|{ ASSIGNMENT_ITEM : contains
    EQUIPMENT_TYPE ||--o{ ASSIGNMENT_ITEM : "allocated as"
    ASSET o|--o{ ASSIGNMENT_ITEM : "identified by"

    BASE ||--o{ EXPENDITURE : "occurs at"
    EXPENDITURE ||--|{ EXPENDITURE_ITEM : contains
    EQUIPMENT_TYPE ||--o{ EXPENDITURE_ITEM : "consumed as"
    ASSET o|--o{ EXPENDITURE_ITEM : "identified by"

    BASE ||--o{ STOCK_MOVEMENT : "affects"
    EQUIPMENT_TYPE ||--o{ STOCK_MOVEMENT : "affects"
    USER ||--o{ STOCK_MOVEMENT : "records"
    ASSET o|--o{ STOCK_MOVEMENT : "identified by"
    ASSIGNMENT_ITEM ||--o{ ASSIGNMENT_RETURN : "returned by"
    BASE ||--o{ ADJUSTMENT : "corrects"
    EQUIPMENT_TYPE ||--o{ ADJUSTMENT : "corrects"

    USER ||--o{ AUDIT_LOG : "acts as"
    BASE o|--o{ AUDIT_LOG : "concerns"
    USER ||--o{ IDEMPOTENCY_KEY : "requests"

    USER {
        text id PK
        text email UK
        text role "ADMIN | BASE_COMMANDER | LOGISTICS_OFFICER"
        boolean is_active
    }
    BASE {
        text id PK
        text code UK
        text name
        boolean is_active
    }
    EQUIPMENT_TYPE {
        text id PK
        text name
        text category
        text tracking_mode "QUANTITY | SERIALIZED"
    }
    STOCK_MOVEMENT {
        text id PK
        text base_id FK
        text equipment_type_id FK
        int quantity_delta "signed; positive in, negative out"
        text kind
        text source_type "business document"
        text source_id "polymorphic; service-enforced"
        text occurred_at "business date"
        text recorded_at
        text actor_id FK
    }
    INVENTORY_BALANCE {
        text base_id PK
        text equipment_type_id PK
        int on_hand_qty
        int assigned_qty
    }
    AUDIT_LOG {
        text id PK
        text actor_id FK
        text action
        text entity_type
        text entity_id
        text base_id FK
        text before_json
        text after_json
        text correlation_id
        text created_at
    }
```

The ERD is selective: it shows the principal business relationships. Better Auth's `Verification` table, per-line `Asset` references, request-context audit columns (`ipAddress`, `userAgent`) and the internal columns of `IdempotencyKey` are described in Section 4.3 but omitted from the diagram for readability. `ADJUSTMENT` is a single-line correction record; `ASSIGNMENT_RETURN` is the append-only return event from which `AssignmentItem.returnedQty` is projected.

### 4.5 Key Relationships, Cardinalities and Constraints

| Relationship | Cardinality | Constraint and rule |
|---|---|---|
| `User` → `UserBaseAccess` → `Base` | N:M | Unique `(userId, baseId)`; cascade delete on user, restrict on base |
| `Base` → `Purchase` / `Transfer` / `Assignment` / `Expenditure` | 1:N | `RESTRICT` delete: bases deactivate, never delete |
| `Purchase` → `PurchaseItem` | 1:N (min 1 enforced in service) | Line items have no standalone delete path; posted documents are immutable |
| `Transfer` source/destination | 2 FKs to `Base` | `sourceBaseId <> destinationBaseId` (CHECK) |
| `StockMovement` → source document | Polymorphic `(sourceType, sourceId)` | Unique `(sourceType, sourceId, kind, equipmentTypeId)` per document line prevents double posting; line items are unique per document and equipment type, and the service layer guarantees the document exists |
| `StockMovement` → `Asset` | At most one Asset per movement | Required for serialized equipment, null for quantity-tracked; an Asset accumulates many movements over its lifecycle |
| `InventoryBalance` | 1 per `(baseId, equipmentTypeId)` | Composite primary key; CHECKs `onHandQty >= 0`, `assignedQty >= 0`, `assignedQty <= onHandQty` |
| `Asset.serialNumber` | Unique per equipment type | Unique `(equipmentTypeId, serialNumber)` |
| `AuditLog` → actor | N:1 | `RESTRICT` delete; users deactivate, never delete |

Referential actions are deliberate: master data and users are never hard-deleted once referenced; transaction documents are immutable after posting; only draft headers may be edited or cancelled; a dispatched header may only be received or, by Admin, reversed.

### 4.6 Balance Strategy: Immutable Ledger + Transactional Projection (ADR-6)

Three options exist for inventory balances:

| Strategy | Pros | Cons | Verdict |
|---|---|---|---|
| Store only balance columns | Fast reads | No history, no audit, error-prone, cannot answer "why" | Rejected |
| Derive everything from the ledger on each request | Single source of truth, impossible to drift | Recomputes large sums on every page; slower dashboards | Used for historical reporting |
| Ledger + transactionally maintained projection | Auditable source of truth, fast current reads, rebuildable | Projection can in theory drift; needs reconciliation | **Chosen** |

- `StockMovement` is the **source of truth** for physical stock.
- `InventoryBalance` is a **cache/projection** updated in the same transaction as every movement. It answers "current on-hand and assigned" quickly.
- `assignedQty` is a projection of open `AssignmentItem` rows; assignment and return update it transactionally. Assignments do **not** create physical stock movements, because they do not change physical inventory (they are recorded as audit events plus balance updates).
- A reconciliation procedure recomputes balances from the ledger plus open assignments and compares them to the projection. An admin-triggered endpoint and a scheduled job report or repair drift.
- Historical reports (opening/closing balances) are always computed from the ledger by business date, never from the current projection, so a later correction cannot silently rewrite the past.

### 4.7 Recommended Indexes

| Index | Table | Serves |
|---|---|---|
| `(baseId, equipmentTypeId, occurredAt)` | `StockMovement` | Opening/closing sums, dashboard by filter |
| `(sourceType, sourceId, kind, equipmentTypeId)` unique | `StockMovement` | Duplicate-movement prevention per document line |
| `(equipmentTypeId, occurredAt)` | `StockMovement` | Equipment-wide reports |
| `(occurredAt)` | `StockMovement` | Period scans across bases |
| `(sourceBaseId, status, createdAt)` / `(destinationBaseId, status, createdAt)` | `Transfer` | Base history and transfer lists |
| `(status, dispatchedAt)` | `Transfer` | In-transit reporting |
| `(baseId, occurredAt)` | `Purchase` | Purchase history |
| `(baseId, status)` | `Assignment` | Open assignments per base |
| `(baseId, occurredAt)` | `Expenditure` | Expenditure history |
| `(entityType, entityId, createdAt)` | `AuditLog` | Entity history |
| `(actorId, createdAt)` | `AuditLog` | Actor history |
| `(baseId, createdAt)` | `AuditLog` | Base audit view |
| `(userId, endpoint, key)` unique | `IdempotencyKey` | Retry safety |
| `(userId, baseId)` unique | `UserBaseAccess` | Scope resolution |
| `(equipmentTypeId, serialNumber)` unique | `Asset` | Serialized lookup |
| `(purchaseId)` / `(transferId)` / `(assignmentId)` / `(expenditureId)` | `PurchaseItem` / `TransferItem` / `AssignmentItem` / `ExpenditureItem` | Parent-document joins |
| `(assetId)` | `StockMovement` | Serialized asset history |
| `(assignmentItemId, returnedAt)` | `AssignmentReturn` | Historical assigned quantity |
| `(token)` unique | `Session` | Session resolution (Better Auth managed) |

### 4.8 Data Integrity and Transaction Consistency

**Database-level guarantees**

- `PRAGMA foreign_keys = ON`; `PRAGMA journal_mode = WAL`; `PRAGMA busy_timeout`; `PRAGMA synchronous = FULL` (audit-grade durability; write volume is low).
- CHECK constraints: positive quantities on line items, non-negative balances, `assignedQty ≤ onHandQty`, transfer source ≠ destination, valid status/kind enumerations where SQLite permits.
- UNIQUE constraints: idempotency keys, movement deduplication, serial numbers, base access pairs.
- Insert-only enforcement: triggers reject `UPDATE`/`DELETE` on `StockMovement` and `AuditLog`.

**Transaction-level guarantees**

- Every stock-affecting operation runs in one `BEGIN IMMEDIATE` transaction: business document, stock movements, balance projection, audit record. Either all commit or none.
- Conditional state transitions (`UPDATE … WHERE status = 'DRAFT'`) with row-count checks prevent double dispatch/receipt.
- Availability is re-checked inside the transaction, immediately before writing, never from a prior read.

**Failure modes addressed**

| Failure | Prevention |
|---|---|
| Duplicate inventory movement | Unique line-level movement key; idempotency keys; status guards |
| Negative stock from concurrency | Single-writer SQLite + `BEGIN IMMEDIATE` + in-transaction availability check + CHECK constraints |
| Duplicate transfer receipt | Conditional status update; second attempt affects 0 rows → conflict |
| Inconsistent balances between bases | Transfers post out and in as separate linked movements; global conservation check; reconciliation |
| Loss of history | Append-only ledgers, no hard deletes, backups (Section 11) |

---

## 5. Inventory and Transaction Flow Design

### 5.1 Inventory Accounting Model

Physical inventory is represented by a single append-only ledger, `StockMovement`. Each row is a signed delta for one `(base, equipmentType)` pair, linked to the business document that caused it. Current balances are a projection over that ledger; history is the ledger itself.

**Movement kinds and signs**

| Kind | Sign | Caused by | Changes on-hand | Changes assigned |
|---|---|---|---|---|
| `PURCHASE` | + | Purchase recorded | Yes (+ ) | No |
| `TRANSFER_OUT` | − | Transfer dispatched | Yes (− at source) | No |
| `TRANSFER_IN` | + | Transfer received | Yes (+ at destination) | No |
| `EXPENDITURE` | − | Expenditure recorded | Yes (−) | Only if consumed from assigned stock |
| `ADJUSTMENT` | ± | Admin correction | Yes (±) | Only as a constrained correction |

Assignment and return are **allocation events**, not physical movements. They update `InventoryBalance.assignedQty` and are recorded in the audit log and the assignment document, but they never write a `StockMovement`.

**Global conservation invariant.** The conserved quantity is on-hand plus in-transit. Summed across all bases, it changes only through `PURCHASE`, `EXPENDITURE` and `ADJUSTMENT`. A transfer moves quantity from source on-hand into in-transit at dispatch, and from in-transit into destination on-hand at receipt, conserving the total; summed on-hand alone dips while a shipment is in transit. This invariant is asserted by the reconciliation procedure.

### 5.2 Definitions and Metric Formulas

For a base group `G` (one base or all accessible bases), equipment filter `E`, and period `[t0, t1)`:

```text
Opening(G,E,t0)     = Σ signed quantityDelta  where occurredAt < t0
Purchases(G,E,t0,t1)= Σ PURCHASE   in [t0,t1)
TransfersIn         = Σ TRANSFER_IN  in [t0,t1)
TransfersOut        = Σ TRANSFER_OUT in [t0,t1)
Expended            = Σ |EXPENDITURE| in [t0,t1)
Adjustments         = Σ ADJUSTMENT (signed) in [t0,t1)

NetMovement         = Purchases + TransfersIn − TransfersOut
Closing(G,E,t1)     = Opening + Purchases + TransfersIn − TransfersOut
                      − Expended + Adjustments
Assigned(t)         = Σ open assignment item quantities at instant t within (G, E), net of return events with returnedAt <= t
Available(t)        = Closing(t) − Assigned(t)
InTransit(t)        = Σ dispatched-not-received transfer item quantities at t within (G, E)
```

Notes:

- `Closing` is algebraically identical to summing all movements before `t1`; the decomposition exists only to display the business drivers.
- Business dates are UTC calendar days (`YYYY-MM-DD`); all periods are half-open `[t0, t1)`. Operational timestamps (dispatch, receipt, recorded-at) are separate UTC datetimes.
- `Assigned` and `Available` are point-in-time values at the end of the selected period (A1, A2).
- `InTransit` is reported as a memo line so that a source-base decrease before the matching destination increase is explainable, not a mystery.
- Dashboard "Assigned Assets" = `Assigned(t1)`; "Expended Assets" = `Expended` over the period.

### 5.3 Operation Effects Summary

| Operation | On-hand | Assigned | Available | In-transit | Ledger entry | Audit event |
|---|---|---|---|---|---|---|
| Purchase recorded | +qty | — | +qty | — | `PURCHASE +qty` | `PURCHASE_CREATED` |
| Transfer created (Draft) | — | — | — | — | none | `TRANSFER_CREATED` |
| Transfer dispatched | −qty (source) | — | −qty (source) | +qty | `TRANSFER_OUT −qty` | `TRANSFER_DISPATCHED` |
| Transfer received | +qty (destination) | — | +qty (destination) | −qty | `TRANSFER_IN +qty` | `TRANSFER_RECEIVED` |
| Transfer draft cancelled | — | — | — | — | none | `TRANSFER_CANCELLED` |
| Asset assigned | — | +qty | −qty | — | none (allocation) | `ASSIGNMENT_CREATED` |
| Asset returned | — | −qty | +qty | — | none (allocation) | `ASSIGNMENT_RETURNED` |
| Expenditure (from available) | −qty | — | −qty | — | `EXPENDITURE −qty` | `EXPENDITURE_RECORDED` |
| Expenditure (from assigned) | −qty | −qty | 0 | — | `EXPENDITURE −qty` | `EXPENDITURE_RECORDED` + assignment closed |
| Adjustment | ±qty | constrained | ±qty | — | `ADJUSTMENT ±qty` | `ADJUSTMENT_POSTED` |

**Serialized asset lifecycle.** For `SERIALIZED` equipment types, each operation also updates the specific `Asset` rows in the same transaction:

| Operation | Asset status | Asset location |
|---|---|---|
| Purchase (serialized) | created `IN_STOCK` | Receiving base |
| Transfer dispatch | `IN_TRANSIT` | Null (held by neither base) |
| Transfer receipt | `IN_STOCK` | Destination base |
| Transfer reverse | `IN_STOCK` | Source base |
| Assignment | `ASSIGNED` | Base (custody: assignee) |
| Return | `IN_STOCK` | Base |
| Expenditure | `EXPENDED` | Base (historical) |

An asset can never be in a state that contradicts the ledger, because both are written in one transaction.

### 5.4 Flow 1: Recording a Purchase

A purchase is recorded against exactly one base and contains one or more lines. For each line the system posts a `PURCHASE` movement and increases the base's on-hand projection. Available stock rises by the same amount because nothing is assigned by a purchase.

```mermaid
sequenceDiagram
    autonumber
    actor U as Authorized user
    participant R as Route handler
    participant Z as Authorization
    participant S as Purchase service
    participant I as Inventory module
    participant DB as SQLite transaction
    U->>R: POST /api/v1/purchases (Idempotency-Key)
    R->>R: Resolve session via Better Auth
    R->>Z: requirePermission(purchase:create, baseId)
    Z-->>R: allowed
    R->>R: Validate payload with Zod
    R->>S: createPurchase(input, actor, idempotencyKey)
    S->>DB: Look up idempotency key (read)
    alt Key already completed
        DB-->>S: stored response
        S-->>R: stored response
        R-->>U: replay stored response
    else New request
        S->>DB: BEGIN IMMEDIATE
        S->>DB: INSERT purchase + purchase_items
        S->>I: postMovements(PURCHASE, +qty per line)
        I->>DB: INSERT stock_movements
        I->>DB: UPDATE inventory_balances (onHandQty += qty)
        S->>DB: INSERT audit_log (before/after)
        S->>DB: Store idempotency response; COMMIT
        S-->>R: purchase DTO
        R-->>U: 201 Created
    end
```

Invariants enforced: base exists and is in scope; equipment types exist and are active; quantities are positive integers; serialized lines reference specific `Asset` rows (or create them with unique serial numbers); the whole document posts atomically.

### 5.5 Flow 2: Inter-Base Transfer Lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT : create draft
    DRAFT --> DISPATCHED : dispatch (stock leaves source)
    DRAFT --> CANCELLED : cancel (no stock effect)
    DISPATCHED --> RECEIVED : receive (stock enters destination)
    DISPATCHED --> REVERSED : reverse (Admin; stock returns to source)
    RECEIVED --> [*]
    REVERSED --> [*]
    CANCELLED --> [*]
```

- **Draft** is editable and has no inventory effect. Only the source base may edit it.
- **Dispatch** is the stock event at the source: it requires the quantity to be *available* (not assigned) and posts `TRANSFER_OUT`.
- **Receive** is the stock event at the destination: it posts `TRANSFER_IN`. Only personnel authorized for the destination base may confirm it.
- **Cancel** is allowed only from Draft (A4). A dispatched transfer cannot be cancelled. If a shipment is refused or lost, an Admin reverses it: a compensating `TRANSFER_IN` returns the stock to the source base, the status becomes `REVERSED`, and the action is audited. Other mistakes are corrected by a counter-transfer or an adjustment.

```mermaid
sequenceDiagram
    autonumber
    actor L as Source-base user
    actor D as Destination-base user
    participant T as Transfer service
    participant DB as SQLite transaction
    L->>T: POST /transfers (draft with items)
    T->>DB: BEGIN IMMEDIATE
    T->>DB: INSERT transfer (DRAFT) + items
    T->>DB: INSERT audit_log; COMMIT
    L->>T: POST /transfers/{id}/dispatch
    T->>DB: BEGIN IMMEDIATE
    T->>DB: UPDATE transfer SET status=DISPATCHED WHERE id=? AND status=DRAFT
    Note over T,DB: Row count must be 1, otherwise 409 INVALID_TRANSITION
    T->>DB: Check available stock at source inside transaction
    T->>DB: INSERT stock_movements (TRANSFER_OUT, −qty)
    T->>DB: UPDATE source balance (onHandQty −= qty)
    T->>DB: INSERT audit_log; COMMIT
    Note over DB: Stock is in transit. Neither base on-hand includes it.
    D->>T: POST /transfers/{id}/receive
    T->>DB: BEGIN IMMEDIATE
    T->>DB: UPDATE transfer SET status=RECEIVED, receivedAt=? WHERE id=? AND status=DISPATCHED
    Note over T,DB: Row count must be 1, otherwise duplicate receipt is rejected
    T->>DB: INSERT stock_movements (TRANSFER_IN, +qty)
    T->>DB: UPDATE destination balance (onHandQty += qty)
    T->>DB: INSERT audit_log; COMMIT
```

**Duplicate and inconsistency prevention**

1. The status transition is a conditional `UPDATE … WHERE status = 'DISPATCHED'`; a second receipt sees row count 0 and returns `409 INVALID_TRANSITION`.
2. The unique line-level movement key means the database itself rejects a second `TRANSFER_IN` for the same transfer line; the status guard remains the primary protection.
3. The `Idempotency-Key` header makes a client retry return the original response instead of an error.
4. Out and in movements share the transfer ID, so reconciliation can prove `Σ TRANSFER_IN = Σ TRANSFER_OUT` per transfer, and that every dispatched transfer eventually balances.
5. Both balances are updated in the same database, so source and destination can never diverge by a partially applied transfer.

### 5.6 Flow 3: Assignment and Return

```mermaid
sequenceDiagram
    autonumber
    actor C as Base Commander or Admin
    participant A as API and authorization
    participant S as Assignment service
    participant DB as SQLite transaction
    C->>A: POST /assignments (base, assignee, items)
    A->>S: authorized for base, payload valid
    S->>DB: BEGIN IMMEDIATE
    S->>DB: available = onHandQty − assignedQty (must be ≥ requested)
    S->>DB: INSERT assignment + assignment_items
    S->>DB: UPDATE inventory_balances SET assignedQty += qty
    Note over DB: CHECK assignedQty ≤ onHandQty still holds
    S->>DB: INSERT audit_log; COMMIT
    C->>A: POST /assignments/{id}/return (quantities)
    A->>S: authorized for base
    S->>DB: BEGIN IMMEDIATE
    S->>DB: UPDATE assignment_items returned_qty; assignment status
    S->>DB: UPDATE inventory_balances SET assignedQty −= qty
    S->>DB: INSERT audit_log; COMMIT
```

Rules:

- An assignment consumes **availability**, never on-hand. The asset remains physically at the base.
- Partial returns are supported per item and recorded as append-only `AssignmentReturn` events; `AssignmentItem.returnedQty` and the assignment status are projections over them, so historical assigned quantities remain reconstructable.
- Serialized items are assigned by specific `Asset` IDs; quantity-tracked items by count.
- Over-assignment is impossible: the in-transaction check plus `assignedQty ≤ onHandQty` CHECK constraint.

### 5.7 Flow 4: Expenditure

```mermaid
sequenceDiagram
    autonumber
    actor C as Base Commander or Admin
    participant A as API and authorization
    participant S as Expenditure service
    participant DB as SQLite transaction
    C->>A: POST /expenditures (base, reason, items)
    A->>S: authorized for base, payload valid
    S->>DB: BEGIN IMMEDIATE
    S->>DB: Check on-hand (and close assignment if from assigned stock)
    S->>DB: INSERT expenditure + expenditure_items
    S->>DB: INSERT stock_movements (EXPENDITURE, −qty)
    S->>DB: UPDATE inventory_balances SET onHandQty -= qty, assignedQty -= qtyFromAssigned (one statement); close assignment items
    S->>DB: INSERT audit_log; COMMIT
```

- Expenditure is the only normal operation that permanently reduces on-hand stock (besides negative adjustments).
- Consuming assigned stock updates both columns in one statement (allocation released and physical quantity removed together), so the CHECK never sees an intermediate violation and `assignedQty ≤ onHandQty` always holds.
- Expenditure is irreversible; corrections use Admin adjustments (A5).

### 5.8 Transaction Boundaries

| Command | Single database transaction contains |
|---|---|
| Record purchase | Purchase header + items, PURCHASE movements, balance updates, audit row |
| Dispatch transfer | Status transition, TRANSFER_OUT movements, source balance updates, audit row |
| Receive transfer | Status transition (guarded), TRANSFER_IN movements, destination balance updates, audit row |
| Reverse transfer | Status transition (guarded), compensating TRANSFER_IN at source, source balance update, audit row |
| Assign / return | Assignment rows, assigned balance updates, audit row |
| Record expenditure | Expenditure header + items, EXPENDITURE movements, balance updates, optional assignment closure, audit row |
| Adjustment | Adjustment record, ADJUSTMENT movements, balance update, audit row |
| User/base access change | User or access rows, audit row |
| Reconciliation | Projection recomputation from ledger and returns; drift report; audit row (repairs are audited) |

Transactions are short and contain no external I/O. Notifications and log shipping happen after commit. Isolation is SQLite's serialized writer model: only one write transaction exists at a time, so read-check-write sequences cannot interleave.

### 5.9 Linking Movements to Their Origin

Every movement carries `sourceType` and `sourceId`:

| Movement | sourceType | sourceId |
|---|---|---|
| Purchase stock | `PURCHASE` | Purchase ID |
| Transfer out / in | `TRANSFER` | Transfer ID (distinguished by `kind`) |
| Expenditure | `EXPENDITURE` | Expenditure ID |
| Manual correction | `ADJUSTMENT` | Adjustment ID |

This gives forward traceability (document → movements → balance effects) and backward traceability (any balance difference → movements → document and actor → audit trail).

---

## 6. Authentication and RBAC Architecture

### 6.1 Better Auth Integration with Next.js

- **Mount**: Better Auth handles `/api/auth/[...all]` through its Next.js handler in `app/api/auth/[...all]/route.ts`. It owns sign-in, sign-out, session retrieval, password hashing and auth rate limiting.
- **Schema**: Better Auth's core tables (`user`, `session`, `account`, `verification`) are generated/migrated with its CLI, then extended with application fields on `user` (`role`, `isActive`) via its `additionalFields` configuration. Application tables reference `user.id`; the `User` entity in this document is that extended record.
- **Session**: cookie-based, `HttpOnly`, `Secure` in production, `SameSite=Lax`. The cookie is never readable by client JavaScript and never stores role or permissions.
- **Reading the session server-side**: Route handlers and server components call `auth.api.getSession({ headers })`; client components use the Better Auth React client only for UI state, never as a security decision.
- **Revocation**: role or access changes trigger session revocation for the affected user (Better Auth's session management), so a demoted user loses rights immediately rather than at next login.

### 6.2 Authentication vs Authorization

| Concern | Owner | Question answered |
|---|---|---|
| Authentication | Better Auth | Who is this, and is the session valid? |
| RBAC authorization | Application layer | What may this user do, on which base? |

Directories are accessed only through the authorization layer. Every `/api/v1` route handler begins with `requireAuth()` followed by `requirePermission(permission, baseId?)`.

### 6.3 Role and Base-Scope Model

- A user has exactly one application role: `ADMIN`, `BASE_COMMANDER`, `LOGISTICS_OFFICER`.
- A non-admin user's base scope is the set of rows in `UserBaseAccess`. Admin implicitly has all bases.
- Base-bound requests must name a base within scope. Out-of-scope resources return **404** (not 403) to avoid leaking existence.
- Non-base-bound endpoints (e.g. equipment catalog reads) are still permission-checked.
- Data lists are always filtered by scope in the query itself, not after fetching.

### 6.4 Permission Matrix

Legend: **✓** = allowed; **scope** = only for authorized bases; **own** = only records the user created or their base's records; **✗** = denied.

| Module / operation | Admin | Base Commander | Logistics Officer |
|---|---|---|---|
| **Dashboard** | | | |
| View dashboard metrics | ✓ all bases | ✓ scope | ✓ scope |
| View net-movement breakdown | ✓ | ✓ | ✓ |
| **Inventory** | | | |
| View balances / ledger | ✓ | ✓ scope | ✓ scope |
| Post manual adjustment | ✓ | ✗ | ✗ |
| Run reconciliation | ✓ | ✗ | ✗ |
| **Purchases** | | | |
| View purchases | ✓ | ✓ scope | ✓ scope |
| Record purchase | ✓ | ✓ scope | ✓ scope |
| Edit / void posted purchase | ✗ (immutable; adjust instead) | ✗ | ✗ |
| **Transfers** | | | |
| View transfers | ✓ | ✓ scope (source or destination) | ✓ scope |
| Create draft | ✓ | ✓ scope (source) | ✓ scope (source) |
| Edit draft | ✓ | ✓ scope (source) | ✓ scope (source) |
| Dispatch | ✓ | ✓ scope (source) | ✓ scope (source) |
| Receive | ✓ | ✓ scope (destination) | ✓ scope (destination) |
| Cancel draft | ✓ | ✓ scope (source) | ✓ scope (source) |
| Reverse dispatched transfer | ✓ | ✗ | ✗ |
| **Assignments** | | | |
| View assignments | ✓ | ✓ scope | ✓ scope |
| Create assignment | ✓ | ✓ scope | ✗ |
| Return assignment | ✓ | ✓ scope | ✗ |
| **Expenditures** | | | |
| View expenditures | ✓ | ✓ scope | ✓ scope |
| Record expenditure | ✓ | ✓ scope | ✗ |
| **Equipment catalog** | | | |
| View equipment types | ✓ | ✓ | ✓ |
| Manage equipment types | ✓ | ✗ | ✗ |
| **Bases** | | | |
| View bases | ✓ all | ✓ scope | ✓ scope |
| Create / edit / deactivate base | ✓ | ✗ | ✗ |
| **Users and access** | | | |
| View / create / edit users | ✓ | ✗ | ✗ |
| Assign roles | ✓ | ✗ | ✗ |
| Grant / revoke base access | ✓ | ✗ | ✗ |
| **Audit** | | | |
| View audit log | ✓ all | ✓ scope | ✗ |

The Logistics Officer's broader-than-minimum rights are deliberate and limited: they can move stock (purchase, transfer) but cannot allocate to personnel or consume it. This matches the separation between supply and custody.

### 6.5 Where Authorization Is Enforced

| Layer | Enforcement | Purpose |
|---|---|---|
| UI rendering | Hide/disable actions | Usability only |
| Middleware | Redirect if no session cookie | UX only, optimistic |
| Server components / layouts | Session check for page render | UX, not API security |
| Route handlers | Session + permission + base scope | **Authoritative** |
| Business services | Base scope re-assertion for every entity loaded by ID | Defense in depth |

Frontend-only authorization is insufficient because HTTP clients can call the API directly, cookies can be replayed, and hidden UI is not a control. The backend therefore re-derives role and scope from the database on every request.

### 6.6 Protecting Against Privilege Escalation

- `role` and base access are accepted only by Admin-only endpoints; they are never mass-assigned from generic user update payloads (explicit Zod schemas whitelist fields).
- The last active Admin cannot be demoted or deactivated.
- Base Commander and Logistics Officer cannot grant themselves bases or roles; `UserBaseAccess` is Admin-managed.
- Every role or access change writes an audit record and revokes the target's sessions.
- A base-scoped user who manipulates a `baseId` in a request receives 404 from the scope check.
- Password hashes live in `Account`, never in `User`; API responses never include credential fields.

---

## 7. REST API Architecture

### 7.1 Principles

- Base path `/api/v1`; JSON only; resource-oriented nouns; sub-resource verbs only for state transitions (`/dispatch`, `/receive`, `/return`).
- Authentication through the Better Auth session cookie (same-origin Next.js app); Better Auth's own endpoints live under `/api/auth/*` and are not versioned by this API.
- Authorization per endpoint via the permission matrix; base scope applied to every base-bound query.
- Consistent envelope: success returns the resource or `{ data, meta }` for lists; errors return `{ error: { code, message, details? }, requestId }`.
- All mutation payloads validated with shared Zod schemas (`strict()` to reject unknown fields).
- Date filters are half-open `[from, to)`, ISO-8601, interpreted in UTC.
- Pagination `page` (1-based) and `pageSize` (default 25, max 100), with `meta.total`. Ledger queries MAY use cursor pagination.
- Sorting only on whitelisted columns.
- Idempotency-Key header REQUIRED on all stock-affecting POSTs (purchases, dispatch, receive, assignments, returns, expenditures, adjustments).
- No mutation over GET; no HTTP caching of authenticated data (`Cache-Control: private, no-store`).

### 7.2 Endpoint Summary

Legend: **Base-scoped** = the base must be in the caller's scope.

| Method | Route | Purpose | Required role / permission | Base-scoped |
|---|---|---|---|---|
| POST | `/api/auth/sign-in/email` | Sign in (Better Auth) | Public | No |
| POST | `/api/auth/sign-out` | Sign out (Better Auth) | Authenticated | No |
| GET | `/api/auth/get-session` | Current session (Better Auth) | Authenticated | No |
| GET | `/api/v1/users` | List users | Admin | No |
| POST | `/api/v1/users` | Create user | Admin | No |
| PATCH | `/api/v1/users/{id}` | Update user (name, active, role) | Admin | No |
| PUT | `/api/v1/users/{id}/base-access` | Replace base grants | Admin | No |
| GET | `/api/v1/bases` | List accessible bases | Any authenticated | Filtered |
| POST | `/api/v1/bases` | Create base | Admin | No |
| PATCH | `/api/v1/bases/{id}` | Update base | Admin | No |
| GET | `/api/v1/equipment-types` | List catalog | Any authenticated | No |
| POST | `/api/v1/equipment-types` | Create equipment type | Admin | No |
| PATCH | `/api/v1/equipment-types/{id}` | Update equipment type | Admin | No |
| GET | `/api/v1/dashboard/summary` | Opening/closing/net/assigned/expended | Any authenticated | Filtered |
| GET | `/api/v1/dashboard/net-movement` | Purchases / transfers in / out breakdown | Any authenticated | Filtered |
| GET | `/api/v1/inventory/balances` | Current balances | Any authenticated | Filtered |
| GET | `/api/v1/inventory/ledger` | Stock movement history | Any authenticated | Filtered |
| POST | `/api/v1/inventory/adjustments` | Post correction | Admin | Yes |
| POST | `/api/v1/inventory/reconciliation` | Recompute balances from the ledger and report drift | Admin | No |
| GET | `/api/v1/purchases` | List purchases | Any authenticated | Filtered |
| POST | `/api/v1/purchases` | Record purchase | Admin, Commander, Logistics | Yes |
| GET | `/api/v1/purchases/{id}` | Purchase detail | Any authenticated | Yes |
| GET | `/api/v1/transfers` | List transfers (status, dates, base) | Any authenticated | Filtered |
| POST | `/api/v1/transfers` | Create draft | Admin, Commander, Logistics | Yes (source) |
| PATCH | `/api/v1/transfers/{id}` | Edit draft | Admin, Commander, Logistics | Yes (source) |
| GET | `/api/v1/transfers/{id}` | Transfer detail | Any authenticated | Yes |
| POST | `/api/v1/transfers/{id}/dispatch` | Dispatch | Admin, Commander, Logistics | Yes (source) |
| POST | `/api/v1/transfers/{id}/receive` | Receive | Admin, Commander, Logistics | Yes (destination) |
| POST | `/api/v1/transfers/{id}/cancel` | Cancel draft | Admin, Commander, Logistics | Yes (source) |
| POST | `/api/v1/transfers/{id}/reverse` | Reverse dispatched transfer (return to source) | Admin | Yes (source) |
| GET | `/api/v1/assignments` | List assignments | Any authenticated | Filtered |
| POST | `/api/v1/assignments` | Assign to personnel | Admin, Commander | Yes |
| POST | `/api/v1/assignments/{id}/return` | Return quantities | Admin, Commander | Yes |
| GET | `/api/v1/expenditures` | List expenditures | Any authenticated | Filtered |
| POST | `/api/v1/expenditures` | Record expenditure | Admin, Commander | Yes |
| GET | `/api/v1/audit-logs` | Audit history | Admin; Commander (scope) | Filtered |
| GET | `/api/health` | Liveness/readiness | Public (non-sensitive) | No |

### 7.3 Representative Request and Response Examples

**Record a purchase**

```http
POST /api/v1/purchases
Idempotency-Key: 5b0e0d3a-...
Content-Type: application/json
Cookie: better-auth.session_token=...
```

```json
{
  "baseId": "01930f6e-...",
  "purchaseDate": "2026-12-10",
  "reference": "PO-2026-0142 / Defense Supply Agency",
  "items": [
    { "equipmentTypeId": "01930f80-...", "quantity": 500 },
    { "equipmentTypeId": "01930f81-...", "assetSerialNumbers": ["WPN-004821"] }
  ]
}
```

```json
201 Created
{
  "id": "01930fa2-...",
  "baseId": "01930f6e-...",
  "status": "RECORDED",
  "items": [
    { "equipmentTypeId": "01930f80-...", "quantity": 500 },
    { "equipmentTypeId": "01930f81-...", "quantity": 1 }
  ],
  "recordedAt": "2026-12-18T09:14:03Z"
}
```

**Dashboard summary**

```http
GET /api/v1/dashboard/summary?from=2026-12-01&to=2027-01-01&baseId=01930f6e-...
```

```json
{
  "data": {
    "period": { "from": "2026-12-01", "to": "2027-01-01", "exclusiveEnd": true },
    "openingBalance": 12400,
    "closingBalance": 12980,
    "netMovement": 700,
    "purchases": 900,
    "transfersIn": 300,
    "transfersOut": 500,
    "expended": 120,
    "adjustments": 0,
    "assignedAssets": 2100,
    "availableAssets": 10880,
    "inTransit": 150
  }
}
```

Here `closingBalance - openingBalance = 580`, which equals `netMovement (700) - expended (120) + adjustments (0)`. Net Movement intentionally excludes expenditure and adjustment (A15).

**Error envelope**

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Requested 40 units, only 25 available at source.",
    "details": { "baseId": "01930f6e-...", "equipmentTypeId": "01930f80-...", "available": 25 }
  },
  "requestId": "req_01JX..."
}
```

### 7.4 Error Codes

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Payload or query failed schema validation |
| 401 | `UNAUTHENTICATED` | Missing or invalid session |
| 403 | `FORBIDDEN` | Authenticated but lacking permission |
| 404 | `NOT_FOUND` | Missing resource, or out of caller's base scope |
| 409 | `INVALID_TRANSITION` | Transfer already dispatched/received/cancelled |
| 409 | `INSUFFICIENT_STOCK` | On-hand or available quantity too low |
| 409 | `CONFLICT` | Unique constraint or concurrent update conflict |
| 422 | `IDEMPOTENCY_CONFLICT` | Same key reused with a different payload |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Unexpected failure; details are logged, never returned |

### 7.5 Idempotency

- Client sends a unique `Idempotency-Key` per logical operation.
- The server stores `(userId, endpoint, key, requestHash, responseBody, statusCode)`.
- Retry with the same key and same payload → stored response replayed (no second stock movement).
- Same key with a different payload → `422 IDEMPOTENCY_CONFLICT`.
- Keys are retained for 30 days. Stock-affecting documents additionally store the client operation ID under a unique constraint, so a retry after key expiry is rejected as a duplicate instead of creating a second document. Movement deduplication protects against double posting of an existing document, not against a new document created by a retry.

---

## 8. Audit Logging and Accountability

### 8.1 What an Audit Record Contains

| Field | Purpose |
|---|---|
| `id` | Stable identifier |
| `actorId` | User who performed the action |
| `action` | Event type, e.g. `TRANSFER_RECEIVED` |
| `entityType`, `entityId` | Affected business entity |
| `baseId` | Base concerned (null for global actions such as user management) |
| `beforeJson`, `afterJson` | Relevant previous and updated values (never secrets or password hashes) |
| `correlationId` | Request ID tying the audit record to logs and the originating HTTP call |
| `ipAddress`, `userAgent` | Optional request context for security review |
| `createdAt` | Timestamp (UTC) |

### 8.2 Audited Events

| Domain | Events |
|---|---|
| Purchases | `PURCHASE_CREATED` |
| Transfers | `TRANSFER_CREATED`, `TRANSFER_UPDATED`, `TRANSFER_DISPATCHED`, `TRANSFER_RECEIVED`, `TRANSFER_CANCELLED`, `TRANSFER_REVERSED` |
| Assignments | `ASSIGNMENT_CREATED`, `ASSIGNMENT_RETURNED` (partial and full) |
| Expenditures | `EXPENDITURE_RECORDED` |
| Inventory | `ADJUSTMENT_POSTED`, `RECONCILIATION_RUN` |
| User management | `USER_CREATED`, `USER_UPDATED`, `USER_DEACTIVATED`, `USER_ROLE_CHANGED` |
| Access control | `BASE_ACCESS_GRANTED`, `BASE_ACCESS_REVOKED`, `SESSIONS_REVOKED` |
| Catalog / bases | `BASE_CREATED`, `BASE_UPDATED`, `EQUIPMENT_TYPE_CREATED`, `EQUIPMENT_TYPE_UPDATED` |

Authentication events (failed logins, lockouts) are emitted by Better Auth's own logging/rate limiting; business-critical identity changes are additionally audited by the application.

### 8.3 Append-Only and Transactional

- Audit rows are insert-only. There is no update or delete path in the application, and database triggers reject `UPDATE`/`DELETE`, mirroring the stock ledger treatment.
- The audit row is written **inside the same database transaction** as the business change. A committed purchase always has its audit record, and a rolled-back one never leaves a false trail.
- Audit records are read-only through the API, filtered by base scope; only Admin can read all bases.
- Retention: keep business audit records for the life of the system (military accountability), with archive/export rather than deletion. Backups protect them from loss; restricted database credentials protect them from tampering. An optional hash chain (`prevHash` per record) can be added for tamper evidence in a later phase.

### 8.4 Business Audit vs Application Diagnostic Logs

| | Business audit (`AuditLog` table) | Diagnostic logs (stdout/stderr) |
|---|---|---|
| Audience | Commanders, administrators, auditors | Engineers, operators |
| Content | Who did what to which entity, before/after | Requests, timings, errors, stack traces |
| Storage | SQLite, durable, backed up, append-only | Log drain, short retention (e.g. 14–30 days) |
| Mutability | Insert-only, queryable | Not a system of record |
| Access | API with RBAC | Operators only |

They share a `correlationId` so an auditor's question can be traced to the technical request that produced it.

---

## 9. Non-Functional Requirements

### 9.1 Approach by Area

| Area | Approach |
|---|---|
| **Security** | Defense in depth (Section 10): Better Auth sessions, server-side RBAC, base isolation, Zod validation, parameterized queries, security headers, rate limiting, audited admin actions |
| **Performance** | Targeted indexes; pagination everywhere; dashboard aggregates computed from the ledger with targeted supporting indexes; optional daily rollup table for long ranges; short DB transactions. Initial targets: p95 < 300 ms for list endpoints, < 800 ms for dashboard on realistic data (tens of bases, hundreds of thousands of movements) |
| **Scalability** | Vertical first: one instance, single writer; SQLite handles gigabytes and many concurrent readers. Evolution path in 9.4 |
| **Reliability** | ACID transactions, idempotent writes, health checks, graceful shutdown, continuous backup, restore drills |
| **Data consistency** | DB constraints plus in-transaction checks plus reconciliation invariants (4.8, 5.1) |
| **Maintainability** | Strict TypeScript; module boundaries; shared Zod contracts; unit/integration/e2e tests; lint and format in CI; small cohesive services |
| **Responsiveness** | Mobile-first Tailwind breakpoints; tables collapse to cards; dashboard grids reflow; touch targets ≥ 44 px |
| **Accessibility** | WCAG 2.2 AA target: semantic HTML, labeled forms, keyboard navigation, focus management, Radix-based accessible primitives, contrast-checked tokens, `prefers-reduced-motion` respected |
| **Error handling** | Typed domain errors mapped to the error envelope; no stack traces or internals to clients; every error logged with request ID |
| **Observability** | Structured JSON logs (Pino) with request IDs; health endpoint; latency/error metrics; disk-space alerts; optional error tracking (e.g. Sentry) |
| **Backup and recovery** | Continuous WAL shipping plus nightly snapshots to encrypted object storage; documented restore; RPO seconds, RTO under an hour (Section 11) |

### 9.2 SQLite Write Concurrency

SQLite in WAL mode allows many concurrent readers with exactly **one writer** at a time. This design embraces that:

- Write transactions are short (milliseconds) and contain no network I/O.
- `BEGIN IMMEDIATE` acquires the write lock up front, avoiding upgrade deadlocks mid-transaction.
- `busy_timeout` (e.g. 5 s) absorbs brief contention; a single Node process with one synchronous connection (`better-sqlite3`) serializes writes naturally.
- Inventory operations are low-frequency by nature (a few purchases/transfers per base per day), far below SQLite's capacity.

The deployment must therefore run **exactly one application instance** against the database file (or use a single-writer architecture). Horizontal scaling of writes requires a different database (9.4).

### 9.3 Hosting Constraint

Hosting is undecided. Whatever the target, SQLite requires durable storage (never an ephemeral serverless filesystem) and a single writer. This constraint is carried into the deployment decision; it does not make the decision.

### 9.4 When SQLite Would No Longer Suffice

Migration triggers: multiple app instances needed for availability, sustained concurrent write throughput beyond a single writer, multi-region reads/writes, database size in the hundreds of gigabytes, or heavy analytical workloads competing with operational traffic. Because a service/DAL boundary and Drizzle exist, the path is: switch the Drizzle dialect to PostgreSQL, port schema and queries, move the connection string, and keep the business services conceptually unchanged while replacing the SQLite driver, PRAGMAs, transaction helper and triggers. The mandated stack stays SQLite for this initial system (ADR-3).

---

## 10. Security Architecture

Defense in depth, from the network inward:

| Layer | Safeguard |
|---|---|
| **Transport** | HTTPS only (platform TLS), HSTS, secure cookies |
| **Session handling** | Better Auth cookies: `HttpOnly`, `Secure`, `SameSite=Lax`; server-side session validation; rotation and revocation; short-lived sessions with refresh; no role data in the cookie |
| **Authentication** | Email + password with strong hashing (Better Auth), auth-endpoint rate limiting, generic error messages, no user enumeration, deactivated users rejected |
| **Backend access control** | Every `/api/v1` handler requires session + permission + base scope; services re-check scope when loading by ID; 404 for out-of-scope resources |
| **Base-level isolation** | Scope filters in queries themselves; Admin is the only global role; cross-base reads/writes impossible for scoped roles |
| **Input validation** | Zod schemas on body, query and params; strict unknown-field rejection; bounded strings, enums, positive integer quantities, explicit date parsing |
| **SQL injection** | Drizzle parameterized queries only; no string-concatenated SQL; raw SQL only via tagged template with parameters |
| **CSRF** | Cookie `SameSite=Lax`; Origin/Host check on state-changing requests; JSON content type required; no state change on GET. Cross-origin form posts cannot send JSON with a custom header |
| **XSS** | React escaping by default; no `dangerouslySetInnerHTML`; strict Content Security Policy |
| **Clickjacking** | `X-Frame-Options: DENY` / `frame-ancestors 'none'` |
| **Rate limiting** | Better Auth limiter for auth endpoints; per-session/IP limiter for expensive reads and all writes; platform DDoS protection |
| **Secrets** | `BETTER_AUTH_SECRET`, backup credentials and bootstrap credentials only in environment/secret store; validated at startup; never in the client bundle or logs |
| **Privilege escalation** | Admin-only role/access endpoints, explicit field whitelists, last-admin guard, session revocation on change, full audit |
| **Audit protection** | Append-only table, DB triggers, restricted credentials, base-scoped reads, backups |
| **Backup security** | Encrypted, versioned object storage; least-privilege replication key; restore access limited to operators |
| **Dependencies** | Lockfile, automated updates, audit in CI |
| **Headers** | CSP, HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, permissions policy |

Threats explicitly considered: stolen session cookie (revocation, short lifetime, HTTPS-only), IDOR across bases (scope checks), role tampering via request body (field whitelists), replay/duplicate writes (idempotency + unique constraints), stock manipulation without trace (ledger + audit in one transaction), and insider misuse by Admin (audited, last-admin guard, append-only history).

---

## 11. Deployment and Infrastructure

Deployment target, packaging and backup tooling are undecided and intentionally out of scope. No Docker or container platform is assumed. Constraints that survive any target: the Next.js application runs on Node, SQLite needs durable storage with a single writer, HTTPS is required, and backups with restore drills are mandatory.

---

## 12. Setup and Operational Considerations

| Topic | HLD-level approach |
|---|---|
| **Local development** | `pnpm install`, `pnpm dev`; SQLite file at `./data/dev.db`; WAL mode; `.env.local` from a checked-in `.env.example` |
| **Database initialization** | Migrations create all tables (application + Better Auth); seed script inserts reference data (equipment categories/examples) idempotently |
| **Migrations** | Drizzle Kit generates SQL; `pnpm db:migrate` locally and in release; applied before app start; forward-only |
| **Initial administrator** | `pnpm seed:admin` reads `ADMIN_EMAIL`/`ADMIN_PASSWORD`, creates the first Admin idempotently, forces a password change; env values removed afterward |
| **Environment configuration** | Zod-validated env module; secrets never committed; `.env.example` documents each variable |
| **Production deployment** | Build immutable image in CI → run migrations → start single instance with mounted volume → smoke test health endpoint |
| **Backup and recovery** | SQLite-consistent backups (backup API / `VACUUM INTO`); restore drill documented and scheduled; integrity checks on restore |
| **Routine operations** | Log and metric review, disk-space and replication-lag alerts, dependency updates, reconciliation report review, audit export for records retention |

---

## 13. Architecture Decisions and Trade-offs

### ADR-1: Next.js as the full-stack framework

| | |
|---|---|
| **Context** | The stack mandates Next.js with TypeScript and App Router; the system needs React UI and REST APIs. |
| **Decision** | One Next.js application serves both the React UI and the `/api/v1` REST API. |
| **Rationale** | One runtime, one deployment, shared types and Zod schemas, no separate backend to operate. |
| **Benefits** | Simple CI/CD, shared validation contracts, server components for secure data loading. |
| **Limitations** | Node runtime required for SQLite; framework upgrade coupling; not a pure backend. |
| **Future alternative** | Extract the API into a standalone NestJS/Fastify service if independent scaling is ever needed. |

### ADR-2: Modular monolith

| | |
|---|---|
| **Context** | Small domain, one database, one team, heavy transactional coupling around inventory. |
| **Decision** | Deploy one unit; enforce internal module boundaries with service interfaces. |
| **Rationale** | Avoids distributed transactions over stock updates and operational overhead of microservices. |
| **Benefits** | Atomic transactions, simple debugging, fast delivery, easy refactoring. |
| **Limitations** | One scaling unit; module discipline must be maintained by review. |
| **Future alternative** | Extract reporting or notifications first (least transactional coupling). |

### ADR-3: SQLite as the initial database

| | |
|---|---|
| **Context** | SQLite is mandated; deployment target is undecided. |
| **Decision** | SQLite in WAL mode with a single writer. Hosting must provide durable storage; no platform is chosen here. |
| **Rationale** | True ACID, zero DB ops, adequate for expected volume; correctness over premature scale. |
| **Benefits** | Simple file-based backups, low cost, reproducible locally. |
| **Limitations** | One writer; vertical scaling; disk-full outages. |
| **Future alternative** | PostgreSQL if writes must scale horizontally. |

### ADR-4: Better Auth for authentication

| | |
|---|---|
| **Context** | Authentication is mandated to use Better Auth; authorization is application-specific. |
| **Decision** | Better Auth owns credentials, sessions and cookies; the application owns roles, permissions and base scope. |
| **Rationale** | Separation of concerns; avoids building session security; keeps authorization logic in the domain. |
| **Benefits** | Battle-tested session handling, extensible user model, Next.js integration. |
| **Limitations** | Schema coupling to the library; role data must stay application-side; upgrades tracked. |
| **Future alternative** | Add OAuth/SSO providers through the same library without touching the authorization layer. |

### ADR-5: Drizzle ORM as the data access layer

| | |
|---|---|
| **Context** | SQLite needs a typed query layer with migrations. Candidates: Drizzle, Prisma, Kysely, raw driver. |
| **Decision** | Drizzle ORM with `better-sqlite3`. |
| **Rationale** | TypeScript-first schema, SQL-like queries, no separate query engine binary, first-class SQLite support, transactions, Drizzle Kit migrations, easy dialect swap. Prisma adds an engine binary and abstraction weight; Kysely lacks schema/migration ergonomics; raw SQL loses type safety. |
| **Benefits** | Explicit SQL, small runtime, portable to PostgreSQL later. |
| **Limitations** | Less magic than Prisma; relational query API has caveats; team must understand SQL. |
| **Future alternative** | Kysely or raw SQL for hot paths; Prisma only if its ecosystem is needed. |

### ADR-6: Immutable stock-movement ledger with transactional balance projection

| | |
|---|---|
| **Context** | Inventory must be auditable and correct under concurrency. |
| **Decision** | Append-only `StockMovement` ledger as source of truth; `InventoryBalance` as rebuildable projection updated in the same transaction; assignments kept as an allocation ledger. |
| **Rationale** | Mutable balances cannot explain or prove history; pure derivation is slow for current reads. |
| **Benefits** | Full traceability, rebuildability, duplicate prevention via unique keys, consistent fast reads. |
| **Limitations** | More tables and write paths; projection could drift without reconciliation. |
| **Future alternative** | Event sourcing with an outbox if external consumers appear; materialized daily rollups for analytics. |

### ADR-7: Server-side authorization

| | |
|---|---|
| **Context** | Three roles with base-scoped data and sensitive operations. |
| **Decision** | Enforce permissions and base scope in every route handler and re-assert in services; UI hiding is cosmetic only. |
| **Rationale** | Clients are untrusted; APIs are directly reachable; frontend checks are bypassable. |
| **Benefits** | Defense in depth, consistent with audit requirements, testable authorization matrix. |
| **Limitations** | More checks to maintain; permission matrix must stay documented (Section 6.4). |
| **Future alternative** | Policy engine (e.g. Casbin) if permissions grow beyond role-based rules. |

### ADR-8: Trade-offs accepted by this design

| Trade-off | Accepted because | Mitigation |
|---|---|---|
| Single app instance limits availability | Initial scope is modest; backups matter more than uptime in this phase | Health checks, fast restore (RTO < 1 h), Fly machine restart |
| SQLite single writer | Domain writes are infrequent and short | Short transactions, WAL readers, documented migration path |
| Tailwind + Radix UI (shadcn/ui) styling | Dashboard-heavy UI needs speed, consistency and accessibility; utility CSS avoids bespoke CSS sprawl; primitives are accessible and unopinionated | Design tokens, component conventions, a11y checks |
| Zod validation | Runtime validation shared between API and forms; typed inference | Strict schemas, unit tests per schema |
| In-transit stock is at neither base | Matches physical reality; prevents double counting | Dashboard memo line, transfer status visibility |
| Adjustments are Admin-only | Least privilege; rare operation | Audited, reason-mandatory |

---

## 14. Assumptions, Limitations and Future Considerations

**Assumptions** are consolidated in Section 1.6 (A1–A15). They are architectural inputs, not hidden decisions; any change to one (e.g. cancelling a dispatched transfer) is a design change, not a configuration tweak.

**Known limitations**

- Single-instance SQLite deployment: no horizontal write scaling, single region, availability tied to one machine (11, 9.3).
- Serialized-asset support is bookkeeping-level (status and location), not lifecycle certification.
- No real-time updates; dashboards refresh on navigation.
- No personnel directory, procurement/budget workflow, or external integrations.
- Manual adjustments are the only in-place correction of posted history, by design; counter-transfers handle location mistakes.

**Future considerations** (in rough priority order)

1. Password reset and email verification flows (Better Auth supports them; they need a mail provider).
2. Exportable audit and inventory reports (CSV/PDF) for records retention.
3. Daily rollup tables and database-backed dashboard caching if data volume grows.
4. Optional hash-chained audit log for tamper evidence.
5. Personnel directory if assignee management outgrows inline fields.
6. PostgreSQL when scale requires (9.4).
7. Notifications for dispatch/receipt and low-stock thresholds.

---

## 15. Glossary

| Term | Meaning |
|---|---|
| **Adjustment** | Admin-only correction posted to the stock ledger with a mandatory reason. |
| **Assigned stock** | Quantity allocated to personnel, still physically on hand. |
| **Audit log** | Append-only record of who did what, when, to which entity, with before/after values. |
| **Available stock** | On-hand minus assigned; free for transfer, assignment or expenditure. |
| **Base scope** | The set of bases a user may act on, from `UserBaseAccess` (Admin: all). |
| **Closing balance** | On-hand stock at the end of a period, including all movements and adjustments. |
| **Dispatch** | Transfer transition that removes stock from the source and puts it in transit. |
| **Expended stock** | Quantity permanently consumed; removed from on-hand. |
| **Idempotency key** | Client-generated key that makes retried writes return the original result instead of duplicating. |
| **In-transit stock** | Dispatched but not yet received; held by neither base. |
| **Net movement** | Purchases + transfers in − transfers out for a period. |
| **On-hand stock** | Total physical quantity at a base: assigned + available. |
| **Opening balance** | On-hand stock at the start of a period (sum of all prior movements). |
| **Projection** | Cached current balance maintained transactionally from the ledger and rebuildable from it. |
| **RBAC** | Role-Based Access Control: permissions derived from the user's role and base scope. |
| **Receipt** | Transfer transition that adds stock to the destination. |
| **Serialized asset** | Individually tracked item with a unique serial number and lifecycle status. |
| **Stock movement** | One immutable signed ledger entry recording a physical inventory change with its source document. |
| **WAL** | SQLite Write-Ahead Logging mode: concurrent readers with one writer. |

---

*End of document.*

