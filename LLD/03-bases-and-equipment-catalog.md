# 03 — Bases and Equipment Catalog (Low-Level Design)

| | |
|---|---|
| **Document type** | Low-Level Design · 18 December 2026 |
| **Owns** | `bases`, `equipment_types` |
| **Depends on** | `01-platform-foundation.md`, `02-authentication-and-rbac.md`, `09-audit-logging.md` |
| **Consumed by** | `04-inventory-ledger.md`, `05-purchases.md`, `06-transfers.md`, `07-assignments-and-expenditures.md`, `08-dashboard-and-reporting.md` |

---

## 1. Purpose and Scope

Master-data module for military bases and the equipment-type catalog: the reference entities every transactional module points at.

**In scope**

- `Base`: create, update (rename / activate / deactivate), list filtered by caller base scope.
- `EquipmentType`: create, update (name / category / unit of measure / activate / deactivate), list.
- Shared Zod schemas, permissions `base:read`/`base:manage`/`equipment:read`/`equipment:manage`, audit events, referential rules.
- The read-only `CatalogReader` interface downstream modules use to validate references.

**Out of scope**

- Serialized `Asset` registry and stock tables (`04-inventory-ledger.md`); referenced, not redescribed.
- `UserBaseAccess` grants and user administration (`02-authentication-and-rbac.md`).
- Dashboard queries (`08-dashboard-and-reporting.md`) and React component internals.

---

## 2. Context and Dependencies

| Topic | HLD source | Effect here |
|---|---|---|
| Entity definitions | HLD 4.3 | `Base` = code, name, active flag; `EquipmentType` = name, category, tracking mode, UoM, active flag. |
| Referential actions | HLD 4.5 | Master data is never hard-deleted once referenced; `RESTRICT` at the database. |
| Status over deletion | HLD 4.2 | `is_active` is the only lifecycle column. |
| Permission matrix | HLD 6.4 | All roles read; only Admin manages bases and catalog. |
| Endpoints | HLD 7.2 | Four routes only (Section 7). |
| Audit events | HLD 8.2 | Exactly the four `*_CREATED` / `*_UPDATED` events. |

Dependencies: **LLD 01** (`withTransaction`/`Tx`, `newId()` UUIDv7, `Clock`, `AppError` classes, `Paged<T>`, request IDs), **LLD 02** (`AuthContext`, `requireAuth()`, `requirePermission(ctx, permission)`, `resolveBaseScope`, `baseScopeFilter(ctx)`), **LLD 09** (`buildAuditEvent(ctx, fields)` and `AuditService.record(tx, event)`). This module depends on no transactional module: base and catalog changes must never mutate stock. Downstream modules depend on it, not the reverse.

---

## 3. Module Layout

```text
src/
  app/
    (app)/admin/{bases,equipment-types}/page.tsx # Admin management screens
    api/v1/bases/route.ts                      # GET, POST
    api/v1/bases/[id]/route.ts                 # PATCH
    api/v1/equipment-types/route.ts            # GET, POST
    api/v1/equipment-types/[id]/route.ts       # PATCH
  server/modules/
    bases/{service,repository,schema,types}.ts + bases.test.ts
    equipment-catalog/{service,repository,schema,types}.ts + equipment-catalog.test.ts
```

Only the two `repository.ts` files write `bases` / `equipment_types`. Route handlers do HTTP mapping only.

---

## 4. Detailed Data Model

Contract conventions: `id TEXT PRIMARY KEY` (UUIDv7), snake_case columns, ISO-8601 UTC text timestamps, booleans as `INTEGER` 0/1 (Drizzle `integer({ mode: "boolean" })`).

### 4.1 `bases`

| Column | Type | Constraints |
|---|---|---|
| `id` | TEXT | `PRIMARY KEY` |
| `code` | TEXT | `NOT NULL`, `UNIQUE`, uppercase ASCII, 2–16 chars, `^[A-Z][A-Z0-9-]*$` |
| `name` | TEXT | `NOT NULL`, trimmed, 2–120 chars |
| `is_active` | INTEGER | `NOT NULL DEFAULT 1`, `CHECK (is_active IN (0,1))` |
| `created_at` | TEXT | `NOT NULL` |
| `updated_at` | TEXT | `NOT NULL` |

Indexes: `ux_bases_code UNIQUE (code)` (business key); `ix_bases_active_name (is_active, name)` for lists and dropdowns. Defense in depth: `CHECK (code = upper(code))`.

`code` is normalized by the service and **immutable after creation**.

### 4.2 `equipment_types`

| Column | Type | Constraints |
|---|---|---|
| `id` | TEXT | `PRIMARY KEY` |
| `name` | TEXT | `NOT NULL`, trimmed, 2–80 chars |
| `category` | TEXT | `NOT NULL`, `CHECK (category IN ('VEHICLE','WEAPON','AMMUNITION','OTHER'))` |
| `tracking_mode` | TEXT | `NOT NULL`, `CHECK (tracking_mode IN ('QUANTITY','SERIALIZED'))` |
| `unit_of_measure` | TEXT | `NOT NULL`, `^[A-Z][A-Z0-9_]{0,15}$` |
| `is_active` | INTEGER | `NOT NULL DEFAULT 1`, `CHECK (is_active IN (0,1))` |
| `created_at` | TEXT | `NOT NULL` |
| `updated_at` | TEXT | `NOT NULL` |

Indexes: `ux_equipment_types_name UNIQUE (name COLLATE NOCASE)`; `ix_equipment_types_active_category (is_active, category)`.

**UoM decision.** The HLD requires a unit but does not enumerate one. Store a normalized uppercase token (`UNIT`, `ROUND`, `MAGAZINE`, `KG`, `L`, `SET`, `BOX`, …). The UI suggests those; the API accepts any matching token, so a new equipment family needs no migration, and it can become an enum later without a column change.

### 4.3 DTOs (API JSON, camelCase)

```ts
interface BaseDto { id: string; code: string; name: string; isActive: boolean; createdAt: string; updatedAt: string }
interface EquipmentTypeDto { id: string; name: string; category: EquipmentCategory; trackingMode: TrackingMode; unitOfMeasure: string; isActive: boolean; createdAt: string; updatedAt: string }
```

### 4.4 Referential rules

Foreign keys point **into** these tables from modules 02, 04, 05, 06, 07 and 09, all declared `ON DELETE RESTRICT`.

| Entity | Referencing tables (owner LLD) | Rule |
|---|---|---|
| `bases.id` | `user_base_access` (02); `assets`, `stock_movements`, `inventory_balances`, `adjustments` (04); `purchases` (05); `transfers.source_base_id` / `destination_base_id` (06); `assignments`, `expenditures` (07); `audit_logs` (09) | Never delete. Deactivate. |
| `equipment_types.id` | `assets`, `stock_movements`, `inventory_balances`, `adjustments` (04); `purchase_items` (05); `transfer_items` (06); `assignment_items`, `expenditure_items` (07) | Never delete. Deactivate. |

There is **no DELETE endpoint and no repository delete method**, even for unreferenced rows: removing master data would break audit history. `RESTRICT` is defense in depth, not the primary control.

Deactivation neither cascades nor hides history. Existing stock, documents and assets stay readable and reportable; a deactivated base/type stays valid for completing, receiving, reversing or cancelling documents that already reference it. New documents and line items must reject inactive references, enforced by owning modules via `CatalogReader` (Section 6.2). `user_base_access` rows are untouched (managed by LLD 02), and reactivation restores usability.

---

## 5. Domain Rules and Invariants

**DR-1 Lifecycle.** Two states, `ACTIVE` and `INACTIVE`. Creation always yields `ACTIVE` (`isActive` is not accepted on create). `PATCH` toggles either direction; no transition is guarded.

```text
        create             PATCH isActive=false
    ───────────► ACTIVE ◄─────────────────────► INACTIVE
                   │      PATCH isActive=true       │
                   └───────────────────────────────┘
    No DELETE transition exists.
```

**DR-2 Business-key uniqueness.** Base `code` is stored uppercase (effectively case-insensitive) and immutable; duplicate → `409 CONFLICT`, and sending `code` on update → `400 VALIDATION_ERROR`. Equipment `name` is unique ignoring case; renaming to an existing name → `409 CONFLICT`.

**DR-3 Tracking mode immutable; category and UoM editable.** Changing tracking mode would reinterpret existing quantities/assets; that is a migration, not an update, and the schema rejects it. Category and UoM are descriptive and audited before/after.

**DR-4 No physical delete.** Repository exposes `insert`, `update`, `findById`, `findByCode`, `findByName`, `list`, `count` only.

**DR-5 Base scope in SQL.** Non-admin callers see only granted bases; filtering happens in the query, never in memory after fetch (HLD 6.3).

**DR-6 Catalog is global.** Equipment types are not base-scoped; all roles with `equipment:read` see everything, including inactive rows when requested.

**DR-7 Inactive means "no new work".** Consumers must not start new documents on an inactive base or with an inactive type, but must allow completion of existing work. `requireActiveBase(tx, id)` / `requireActiveEquipmentType(tx, id)` are the synchronous guards for that check; an inactive reference is a `400 VALIDATION_ERROR`, never a conflict.

**DR-8 Timestamps and concurrency.** `created_at` never changes; every accepted PATCH sets `updated_at`. Last write wins for mutable fields; there is no version column. Admin-only, low-frequency edits make optimistic locking unnecessary, and uniqueness races are settled by the database constraint.

**DR-9 Deactivation is not blocked by references.** No cascade is needed and history stays valid. Blocking would couple this module to every transactional table; operational consequences are visible in their own modules.

---

## 6. Service Interfaces

Shared types come from LLD 01/02: `Tx` (the `withTransaction` handle), `Paged<T>` (`{ items, meta }`; the route serializes `items` as `data`) and `AuthContext` (`{ user, scope, requestId }`); route handlers receive `RequestContext` from `apiRoute` (LLD 01). Services are **synchronous** because `better-sqlite3` is synchronous; only session resolution and HTTP parsing are async. Read and guard methods take `tx: Tx` first and never open a transaction: the caller (route or sibling service) provides it. Command methods (`create`, `update`) wrap their work in exactly one `withTransaction`.

### 6.1 Services

```ts
interface BaseRow { id: string; code: string; name: string; isActive: boolean; createdAt: string; updatedAt: string }
interface EquipmentTypeRow {
  id: string; name: string; category: EquipmentCategory; trackingMode: TrackingMode;
  unitOfMeasure: string; isActive: boolean; createdAt: string; updatedAt: string;
}
type ActiveBase = Pick<BaseRow, "id" | "code" | "name">;
type ActiveEquipmentType = Pick<EquipmentTypeRow, "id" | "name" | "category" | "trackingMode" | "unitOfMeasure">;

interface BaseService {
  create(ctx: AuthContext, input: unknown): BaseDto;
  update(ctx: AuthContext, id: string, input: unknown): BaseDto;
  list(ctx: AuthContext, query: unknown): Paged<BaseDto>;
  getById(tx: Tx, id: string): BaseRow | null;
  getMany(tx: Tx, ids: readonly string[]): Map<string, BaseRow>;
  requireActiveBase(tx: Tx, id: string): ActiveBase;
}

interface EquipmentTypeService {
  create(ctx: AuthContext, input: unknown): EquipmentTypeDto;
  update(ctx: AuthContext, id: string, input: unknown): EquipmentTypeDto;
  list(query: unknown): Paged<EquipmentTypeDto>;
  getById(tx: Tx, id: string): EquipmentTypeRow | null;
  getMany(tx: Tx, ids: readonly string[]): Map<string, EquipmentTypeRow>;
  requireActiveEquipmentType(tx: Tx, id: string): ActiveEquipmentType;
}
```

`input: unknown` forces each service to parse with its own schema; handlers cannot bypass validation. `getMany` runs one `WHERE id IN (...)` query and returns a map keyed by id; missing ids are absent from the map, so the caller decides the error. `requireActive*` throws `NotFoundError` when the row is missing and `ValidationError` (`details: { entity, id, isActive: false }`) when it is inactive.

### 6.2 Cross-module read interface

`CatalogReader` is the read-only facade over the two services, using equipment-specific names.

```ts
interface CatalogReader {
  /** Historical documents: null when missing; inactive rows are returned. */
  getEquipmentType(tx: Tx, id: string): EquipmentTypeRow | null;
  /** One query for a line set; map keyed by id. */
  getEquipmentTypes(tx: Tx, ids: readonly string[]): Map<string, EquipmentTypeRow>;
  /** Throws NotFoundError or ValidationError (inactive). */
  requireActiveBase(tx: Tx, id: string): ActiveBase;
  /** Throws NotFoundError or ValidationError (inactive). */
  requireActiveEquipmentType(tx: Tx, id: string): ActiveEquipmentType;
  listActiveBases(tx: Tx, scope: BaseScope): BaseRow[];
}
```

Modules 04–07 call this interface (or the specific service method) inside their own transaction; they never join these tables directly. `listActiveBases` receives the `BaseScope` already resolved by LLD 02.

### 6.3 Create base

```text
create(ctx, input):
  data = BaseCreateSchema.parse(input); code = data.code.toUpperCase()
  return withTransaction(tx =>                 # BEGIN IMMEDIATE
    if repo.findByCode(tx, code): throw ConflictError("A base with this code already exists.", { field: "code" })
    now = Clock.now().toISOString()
    base = { id: newId(), code, name: data.name, isActive: true, createdAt: now, updatedAt: now }
    repo.insert(tx, base)                      # UNIQUE is the final arbiter
    audit.record(tx, buildAuditEvent(ctx, { action: "BASE_CREATED", entityType: "BASE",
      entityId: base.id, baseId: base.id, before: null, after: baseAuditSnapshot(base) }))
    return toDto(base))
```

A `SQLITE_CONSTRAINT_UNIQUE` on insert maps to the same `409 CONFLICT`; the pre-check is an optimization, not a correctness requirement.

### 6.4 Update base

```text
update(ctx, id, input):
  data = BaseUpdateSchema.parse(input)         # at least one of name, isActive
  return withTransaction(tx =>                 # BEGIN IMMEDIATE
    before = repo.findById(tx, id) ?? throw NotFoundError("Base not found.")
    after  = { ...before, ...data, updatedAt: Clock.now().toISOString() }
    if repo.update(tx, after) == 0: throw NotFoundError("Base not found.")
    audit.record(tx, buildAuditEvent(ctx, { action: "BASE_UPDATED", entityType: "BASE",
      entityId: id, baseId: id, before: baseAuditSnapshot(before), after: baseAuditSnapshot(after) }))
    return toDto(after))
```

Equipment-type create/update follow the same shape, except duplicate detection is by name, `entityType` is `EQUIPMENT_TYPE`, `baseId` is `null` in the audit event, and `trackingMode` is absent from the update schema.

### 6.5 List bases with scope

```text
list(ctx, query):
  q = BaseListQuerySchema.parse(query)
  scope = baseScopeFilter(ctx)                # LLD 02: { kind: "all" } | { kind: "in", baseIds }
  scopeWhere = scope.kind == "all" ? sql`1 = 1`
             : scope.baseIds.length == 0 ? sql`1 = 0`   # empty scope never lists everything
             : inArray(bases.id, scope.baseIds)
  where = [ q.isActive defined ? is_active = q.isActive : true,
            q.q ? (code LIKE %q% OR name LIKE %q%) : true, scopeWhere ]
  total = repo.count(where)
  rows  = repo.list(where, ORDER BY whitelist[q.sortBy] q.sortDir, LIMIT q.pageSize OFFSET (q.page-1)*q.pageSize)
  return { items: rows.map(toDto), meta: { page: q.page, pageSize: q.pageSize, total } }
```

Equipment list is identical minus the scope clause, plus `category` and `trackingMode` filters.

---

## 7. API Endpoints

All routes are under `/api/v1`, require a session cookie, return `Cache-Control: private, no-store`, and use the contract error envelope. Writes are not stock-affecting, so `Idempotency-Key` is **not** required; PATCH is naturally idempotent and a repeated create is rejected by the unique constraint.

| Method | Route | Permission | Success | Errors |
|---|---|---|---|---|
| GET | `/bases` | `base:read` | 200 `{data, meta}` | 400, 401, 403 |
| POST | `/bases` | `base:manage` | 201 `BaseDto` | 400, 401, 403, 409 |
| PATCH | `/bases/{id}` | `base:manage` | 200 `BaseDto` | 400, 401, 403, 404 |
| GET | `/equipment-types` | `equipment:read` | 200 `{data, meta}` | 400, 401, 403 |
| POST | `/equipment-types` | `equipment:manage` | 201 `EquipmentTypeDto` | 400, 401, 403, 409 |
| PATCH | `/equipment-types/{id}` | `equipment:manage` | 200 `EquipmentTypeDto` | 400, 401, 403, 404 |

No `GET /{id}` and no `DELETE` route, matching HLD 7.2.

### 7.1 Validation schemas

```ts
const BaseCode = z.string().trim().min(2).max(16)
  .regex(/^[A-Za-z][A-Za-z0-9-]*$/, "Letters, digits and hyphens; must start with a letter")
  .transform(s => s.toUpperCase());

const BaseCreateSchema = z.object({
  code: BaseCode,
  name: z.string().trim().min(2).max(120),
}).strict();

const BaseUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
}).strict().refine(v => v.name !== undefined || v.isActive !== undefined,
  { message: "At least one field is required" });

const EquipmentTypeCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.enum(["VEHICLE", "WEAPON", "AMMUNITION", "OTHER"]),
  trackingMode: z.enum(["QUANTITY", "SERIALIZED"]),
  unitOfMeasure: z.string().trim().toUpperCase()
    .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{0,15}$/)),
}).strict();

const EquipmentTypeUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  category: z.enum(["VEHICLE", "WEAPON", "AMMUNITION", "OTHER"]).optional(),
  unitOfMeasure: z.string().trim().toUpperCase()
    .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{0,15}$/)).optional(),
  isActive: z.boolean().optional(),
}).strict().refine(v => Object.keys(v).length > 0,
  { message: "At least one field is required" });

// List query (both resources): page ≥1 (default 1), pageSize 1–100 (default 25),
// q ≤100 chars, isActive "true"|"false"; equipment adds category and trackingMode enums.
```

`strict()` makes `code` on PATCH, `trackingMode` on PATCH, and any unknown field fail with `400 VALIDATION_ERROR` instead of being ignored.

### 7.2 Request / response shapes

**Create base** `POST /api/v1/bases` → `201`

```json
{ "code": "alpha-01", "name": "Alpha Base" }
{ "id": "01930f6e-...", "code": "ALPHA-01", "name": "Alpha Base", "isActive": true,
  "createdAt": "2026-12-18T09:14:03Z", "updatedAt": "2026-12-18T09:14:03Z" }
```

**Deactivate base** `PATCH /api/v1/bases/{id}` → `200`

```json
{ "isActive": false }
{ "id": "01930f6e-...", "code": "ALPHA-01", "name": "Alpha Base", "isActive": false,
  "createdAt": "2026-12-18T09:14:03Z", "updatedAt": "2026-12-19T11:02:40Z" }
```

**Create equipment type** `POST /api/v1/equipment-types` → `201`

```json
{ "name": "Ammunition 7.62mm", "category": "AMMUNITION",
  "trackingMode": "QUANTITY", "unitOfMeasure": "round" }
{ "id": "01930f80-...", "name": "Ammunition 7.62mm", "category": "AMMUNITION",
  "trackingMode": "QUANTITY", "unitOfMeasure": "ROUND", "isActive": true,
  "createdAt": "2026-12-18T09:20:00Z", "updatedAt": "2026-12-18T09:20:00Z" }
```

**List** `GET /api/v1/bases?isActive=true&q=alpha&page=1&pageSize=25` → `200`

```json
{ "data": [ /* BaseDto[] */ ], "meta": { "page": 1, "pageSize": 25, "total": 1 } }
```

**Conflict** → `409`

```json
{ "error": { "code": "CONFLICT", "message": "A base with this code already exists.",
             "details": { "field": "code" } }, "requestId": "req_01JX..." }
```

---

## 8. Transaction and Concurrency Design

- One command = one `BEGIN IMMEDIATE` transaction: row read, row write, audit insert; commit once. No I/O inside.
- `GET` runs count + page queries in `withReadTransaction` (`BEGIN DEFERRED`, LLD 01) so both see one snapshot without taking the write lock.
- **Uniqueness**: in-transaction pre-check for a friendly error; `UNIQUE` constraint is the real guarantee. Constraint violations map to `409 CONFLICT`.
- **Update**: `UPDATE ... WHERE id = ?` with row-count check; 0 rows → `404 NOT_FOUND`. No guarded transitions because the lifecycle has none (DR-1).
- **Single writer**: SQLite serializes writers, so read-check-write cannot interleave across requests. No extra locking.
- **Rollback**: an audit failure rolls back the master-data change with it (HLD 8.3). A committed change always has exactly one audit row.
- **Idempotency**: PATCH is idempotent by value; a POST retry after success fails with `409 CONFLICT` on the unique key. That is the documented behavior; no `Idempotency-Key` for master data.

---

## 9. Authorization

| Permission | Admin | Base Commander | Logistics Officer | Routes |
|---|---|---|---|---|
| `base:read` | ✓ all bases | ✓ assigned bases | ✓ assigned bases | `GET /bases` |
| `base:manage` | ✓ | ✗ | ✗ | `POST /bases`, `PATCH /bases/{id}` |
| `equipment:read` | ✓ | ✓ | ✓ | `GET /equipment-types` |
| `equipment:manage` | ✓ | ✗ | ✗ | `POST/PATCH /equipment-types` |

Enforcement order: (1) `requireAuth(request)` → 401; (2) `requirePermission(ctx, permission)` → 403; (3) Zod → 400; (4) service → 404/400/409.

Base management is global, so no `baseId` is passed to `requireBaseScope`. `GET /bases` applies scope as a SQL filter via `baseScopeFilter(ctx)` (Section 6.5). A non-admin PATCH is rejected at step 2 before lookup, so no resource existence leaks. UI hiding is usability only; route handlers are authoritative (HLD 6.5).

---

## 10. Error Handling

| Domain error | HTTP | Code | Message / details |
|---|---|---|---|
| `ZodError` | 400 | `VALIDATION_ERROR` | Field issues in `details.issues` |
| No session | 401 | `UNAUTHENTICATED` | "Authentication required." |
| Missing permission | 403 | `FORBIDDEN` | "You do not have permission to perform this action." |
| `BaseNotFoundError`, `EquipmentTypeNotFoundError` | 404 | `NOT_FOUND` | "Base not found." / "Equipment type not found." |
| `BaseCodeConflictError` | 409 | `CONFLICT` | `details: { field: "code" }` |
| `EquipmentTypeNameConflictError` | 409 | `CONFLICT` | `details: { field: "name" }` |
| `BaseInactiveError`, `EquipmentTypeInactiveError` | 400 | `VALIDATION_ERROR` | "Base is inactive." / "Equipment type is inactive."; `details: { entity: "BASE" \| "EQUIPMENT_TYPE", id, isActive: false }` |
| Unexpected exception | 500 | `INTERNAL_ERROR` | Generic message; details logged with `requestId` |

Inactive base/equipment references are validation failures (400), the same mapping LLDs 05–07 use. No stack traces, SQL or paths in responses; every error is logged with the request ID; one envelope shape on all routes.

---

## 11. Observability and Audit

| Action | Trigger | `entityType` | `baseId` | before / after |
|---|---|---|---|---|
| `BASE_CREATED` | `POST /bases` | `BASE` | new base id | `null` / `{ id, code, name, isActive }` |
| `BASE_UPDATED` | `PATCH /bases/{id}` | `BASE` | base id | `{ id, code, name, isActive }` / updated snapshot |
| `EQUIPMENT_TYPE_CREATED` | `POST /equipment-types` | `EQUIPMENT_TYPE` | `null` | `null` / `{ id, name, category, trackingMode, unitOfMeasure, isActive }` |
| `EQUIPMENT_TYPE_UPDATED` | `PATCH /equipment-types/{id}` | `EQUIPMENT_TYPE` | `null` | snapshot / updated snapshot |

Every event is built with `buildAuditEvent(ctx, fields)` (LLD 09): `actorId` is `ctx.user.id` from `AuthContext`, `correlationId` is `ctx.requestId`, and `ipAddress`/`userAgent` are supplied in the fields when available. `before`/`after` are bounded snapshots, never full ORM rows:

```ts
const baseAuditSnapshot = (b: BaseRow) => ({ id: b.id, code: b.code, name: b.name, isActive: b.isActive });
const equipmentTypeAuditSnapshot = (t: EquipmentTypeRow) => ({ id: t.id, name: t.name, category: t.category,
  trackingMode: t.trackingMode, unitOfMeasure: t.unitOfMeasure, isActive: t.isActive });
```

Deactivation/reactivation are `*_UPDATED` events differing in `isActive`; the HLD defines no separate event and this LLD invents none.

One structured log line per mutation, after commit:

```json
{ "level": "info", "event": "master_data.updated", "requestId": "req_...", "actorId": "user_...",
  "entity": "equipment_type", "entityId": "...", "changedFields": ["unitOfMeasure"], "durationMs": 4 }
```

Metrics: request count/latency per route, 409 conflict rate, 403 count (probing signal), audit-insert failures (expected zero; any occurrence alerts).

---

## 12. Test Plan

Vitest; integration tests against a real migrated SQLite test DB seeded with two admins, a commander scoped to Base A, a logistics officer scoped to Base B, and an empty catalog per suite.

| # | Case | Setup / action | Expected |
|---|---|---|---|
| T1 | Create base normalizes code | POST `{code:"alpha-01", name:"Alpha Base"}` as Admin | 201, `code="ALPHA-01"`, one `BASE_CREATED` audit row |
| T2 | Duplicate base code | Existing `ALPHA-01`; POST `alpha-01` | 409 `CONFLICT`, `details.field="code"`, one row only |
| T3 | Invalid payloads | POST `{code:"-ALPHA"}`; POST with `isActive:false`; PATCH `{}` | 400 `VALIDATION_ERROR` each; create always active |
| T4 | Rename base | PATCH `{name:"Alpha HQ"}` | 200, `updatedAt` increased, audit before/after correct |
| T5 | Code immutable | PATCH `{code:"BETA-01"}` | 400 `VALIDATION_ERROR`, row unchanged |
| T6 | Deactivate / reactivate | PATCH `{isActive:false}` then `{isActive:true}` | 200 each, two `BASE_UPDATED` rows |
| T7 | Base scope | Admin sees all; Commander (Base A) and Logistics (Base B) see only grants; a user with no grants | Scope applied before pagination; empty scope returns an empty page with predicate `1 = 0` |
| T8 | Filters and pagination | 3 bases, `?isActive=false&q=alpha&pageSize=2` | Matching rows only; `meta.total` correct, page size respected |
| T9 | Create equipment type | POST QUANTITY type with `unitOfMeasure:"round"` | 201, stored `ROUND`, `EQUIPMENT_TYPE_CREATED` audit |
| T10 | Duplicate type name ignoring case | Existing `Rifle 5.56mm`; POST `rifle 5.56mm` | 409 `CONFLICT`, `details.field="name"` |
| T11 | Invalid enums | POST category `PLANE`, trackingMode `BATCH` | 400 `VALIDATION_ERROR` |
| T12 | Tracking mode immutable | PATCH `{trackingMode:"SERIALIZED"}` | 400 `VALIDATION_ERROR`, row unchanged |
| T13 | Category / UoM editable | PATCH `{category:"OTHER", unitOfMeasure:"set"}` | 200, stored `SET`, audit before/after |
| T14 | Deactivate type | PATCH `{isActive:false}` | 200; included when `isActive=false`; still returned to history readers |
| T15 | Non-admin manage denied | Commander POST/PATCH base and type | 403 `FORBIDDEN`, no rows written |
| T16 | Unauthenticated | No cookie on any route | 401 `UNAUTHENTICATED` |
| T17 | Not found | PATCH random UUID | 404 `NOT_FOUND` |
| T18 | Audit atomicity | Force `AuditService.record` to throw | Master-data change rolled back; no row, no audit |
| T19 | No delete path | Inspect repository exports; call DELETE route | No delete method; 405 |
| T20 | Inactive guard | `requireActiveEquipmentType(tx, inactiveId)`; `getById(tx, inactiveId)` | Guard throws `ValidationError` (400, `details.isActive=false`); `getById` still returns the inactive row for history |
| T21 | Referential restrict | Raw SQL delete of referenced base/type | SQLite `FOREIGN KEY constraint failed` |

---

## 13. Open Questions and Deviations

**No deviations from the HLD or the architecture contract.**

Open questions, resolved here unless a stakeholder objects (none block implementation):

1. **UoM vocabulary** — normalized token, not a fixed enum, because the HLD does not enumerate units. Promote to a CHECK-constrained enum later if the catalog stabilizes. *(Decision: token now.)*
2. **Base name uniqueness** — not enforced; `code` is the business key and installations could legitimately share a display name. Revisit if duplicates confuse operators. *(Decision: no constraint.)*
3. **Deactivation blockers and detail reads** — none at this layer (DR-9); if command policy later requires draining stock first, that check belongs in a cross-module service. No detail `GET /{id}` endpoints exist because HLD 7.2 defines collection reads only; add one only if a screen needs it, as an HLD-level API change.
