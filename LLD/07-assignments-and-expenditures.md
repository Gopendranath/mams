# 07 Assignments and Expenditures

| | |
|---|---|
| **Document type** | Low-Level Design (LLD 07 of 10) |
| **Module** | Assignments · Expenditures |
| **Owned tables** | `assignments`, `assignment_items`, `assignment_returns`, `expenditures`, `expenditure_items` |
| **Depends on** | LLD 01, 02, 03, 04, 09 (see §2) |
| **Status** | Design for implementation |
| **Date** | 18 December 2026 |

## 1. Purpose and Scope
This LLD specifies how equipment is allocated to personnel (assignments), returned in full or in part, and permanently consumed (expenditures): the five owned tables, allocation versus consumption semantics, service interfaces, REST endpoints, transactional guards, authorization, audit and tests.

The central rule:

- An **assignment** or **return** changes allocation only: `assignedQty` up/down, availability down/up, **on-hand unchanged**. No `stock_movements` row is written.
- An **expenditure** reduces on-hand. When it consumes assigned stock it reduces `assignedQty` by the same quantity in the **same SQL statement**, so the `assignedQty <= onHandQty` CHECK never observes an intermediate state.

**In scope:** assignment documents and return events, expenditure documents, inline assignee data, allocation/consumption effects through `InventoryService`, permissions `assignment:*` / `expenditure:*`, audit events, API contracts, tests.

**Out of scope:** `stock_movements` / `inventory_balances` internals and the `assets` registry (LLD 04), audit storage (LLD 09), dashboard metrics (LLD 08), React UI, migration infrastructure (LLD 01/10).

## 2. Context and Dependencies

| Source | What it fixes for this module |
|---|---|
| HLD §5.6 | Assignment/return flow: availability check, no on-hand change, partial returns as append-only events, `returnedQty` projection, over-assignment impossible |
| HLD §5.7 | Expenditure flow: on-hand reduction, optional closure of assignment items, one balance statement |
| HLD §6.4 | Create/return assignment and record expenditure: Admin + Base Commander only; Logistics Officer reads |
| HLD §7.2 | Routes: `GET/POST /assignments`, `POST /assignments/{id}/return`, `GET/POST /expenditures` |
| HLD §4.6, §5.1, §5.3 | Allocation vs physical movement; balance projection; operation-effects table |
| Contract §4–§15 | Naming, enums, table ownership, API/error/transaction/audit rules, required template |

| Dependency | Owner | Interface consumed |
|---|---|---|
| `InventoryService` | LLD 04 | `checkAvailable`, `allocate`, `release`, `expend` (§6) |
| `AuditService.record` | LLD 09 | Audit row in the caller's transaction |
| `requirePermission`, `requireBaseScope`, `assertEntityScope` | LLD 02 | Permission and base-scope enforcement |
| `BaseService` / `EquipmentCatalogService` | LLD 03 | Active base and equipment-type lookup, `trackingMode` |
| `idempotent`, `toClientOperationId`, `RequestContext`, `Tx` | LLD 01 | `Idempotency-Key` handling, request ID, actor, transaction |

Cross-module access is through these interfaces only. This module never writes `inventory_balances`, `stock_movements`, `assets` or `audit_logs` directly.

## 3. Module Layout
```text
src/app/api/v1/
  assignments/route.ts · assignments/[id]/route.ts · assignments/[id]/return/route.ts
  expenditures/route.ts · expenditures/[id]/route.ts
src/server/modules/
  assignments/  service.ts repository.ts schema.ts types.ts status.ts assignments.test.ts
  expenditures/ service.ts repository.ts schema.ts types.ts expenditures.test.ts
```

Only these repositories write the five owned tables. The expenditure module reads assignment data through `AssignmentService` (§6), never through `assignment_items` SQL. UI pages live under `src/app/(app)/assignments/` and `(app)/expenditures/`.

## 4. Detailed Data Model
Common to all five tables unless stated: `id TEXT PRIMARY KEY` (UUIDv7), `created_at TEXT NOT NULL` (ISO-8601 UTC), all foreign keys `ON DELETE RESTRICT`. Timestamps are ISO-8601 UTC text; `assigned_at` and `expended_at` are **business dates** `YYYY-MM-DD` (contract §4); quantities are `INTEGER`; enums are `TEXT` + CHECK.

### 4.1 `assignments` (header)

| Column | Type | Constraints |
|---|---|---|
| `base_id` | TEXT | NOT NULL, FK `bases(id)` |
| `assignee_name` | TEXT | NOT NULL, trimmed length 1–200 |
| `assignee_service_number` | TEXT | NOT NULL, length 1–64 |
| `assignee_rank` | TEXT | NOT NULL, length 1–64 |
| `assignee_unit` | TEXT | NOT NULL, length 1–120 |
| `assigned_at` | TEXT | NOT NULL, `YYYY-MM-DD` |
| `status` | TEXT | NOT NULL DEFAULT `'OPEN'`, CHECK IN (`OPEN`,`PARTIALLY_RETURNED`,`RETURNED`) |
| `notes` | TEXT | NULL, length ≤ 1000 |
| `client_operation_id` | TEXT | NOT NULL, UNIQUE; `toClientOperationId(userId, key)` (LLD 01 §5.1) |
| `created_by_id` | TEXT | NOT NULL, FK `user(id)` |
| `closed_at` | TEXT | NULL; non-null exactly when `status = 'RETURNED'` |
| `updated_at` | TEXT | NOT NULL |

Table CHECK: `(status = 'RETURNED') = (closed_at IS NOT NULL)`.
Indexes: `UNIQUE (client_operation_id)`; `(base_id, status)` (HLD §4.7); `(base_id, assigned_at)`; `(assignee_service_number)`.

### 4.2 `assignment_items` (line; allocation and settlement projection)

| Column | Type | Constraints |
|---|---|---|
| `assignment_id` | TEXT | NOT NULL, FK `assignments(id)` |
| `equipment_type_id` | TEXT | NOT NULL, FK `equipment_types(id)` |
| `asset_id` | TEXT | NULL, FK `assets(id)`; required for `SERIALIZED`, null for `QUANTITY` |
| `quantity` | INTEGER | NOT NULL, CHECK `> 0`; CHECK `asset_id IS NULL OR quantity = 1` |
| `returned_qty` | INTEGER | NOT NULL DEFAULT 0, CHECK `>= 0`; projection of `assignment_returns` |
| `expended_qty` | INTEGER | NOT NULL DEFAULT 0, CHECK `>= 0`; projection of `expenditure_items` |

Table CHECK: `returned_qty + expended_qty <= quantity`.
Indexes: `(assignment_id)` (HLD §4.7); `(equipment_type_id)`; partial `UNIQUE (assignment_id, asset_id) WHERE asset_id IS NOT NULL`; partial `UNIQUE (assignment_id, equipment_type_id) WHERE asset_id IS NULL`.
`outstanding_qty = quantity - returned_qty - expended_qty` is derived, never stored.

### 4.3 `assignment_returns` (append-only event)

| Column | Type | Constraints |
|---|---|---|
| `assignment_item_id` | TEXT | NOT NULL, FK `assignment_items(id)` |
| `quantity` | INTEGER | NOT NULL, CHECK `> 0` |
| `returned_at` | TEXT | NOT NULL, ISO timestamp |
| `returned_by_id` | TEXT | NOT NULL, FK `user(id)` |
| `notes` | TEXT | NULL, length ≤ 500 |
| `client_operation_id` | TEXT | NOT NULL, UNIQUE; `toClientOperationId(userId, key + ':' + assignment_item_id)` |

Indexes: `(assignment_item_id, returned_at)` (HLD §4.7); `UNIQUE (client_operation_id)`.
A trigger rejects `UPDATE`/`DELETE`. `assignment_items.returned_qty` must equal `SUM(assignment_returns.quantity)` for the item; a replay after key expiry collides on the operation id and yields `CONFLICT`. The per-item suffix keeps each event's id distinct inside one multi-line return command and deterministic on retry.

### 4.4 `expenditures` (header)

| Column | Type | Constraints |
|---|---|---|
| `base_id` | TEXT | NOT NULL, FK `bases(id)` |
| `expended_at` | TEXT | NOT NULL, `YYYY-MM-DD` business date |
| `reason` | TEXT | NOT NULL, trimmed length 1–500 |
| `notes` | TEXT | NULL, length ≤ 1000 |
| `client_operation_id` | TEXT | NOT NULL, UNIQUE; `toClientOperationId(userId, key)` |
| `recorded_by_id` | TEXT | NOT NULL, FK `user(id)` |

Indexes: `UNIQUE (client_operation_id)`; `(base_id, expended_at)` (serves HLD §4.7 `(baseId, occurredAt)`); `(recorded_by_id, created_at)`.
No status column: expenditure is terminal at creation and irreversible (HLD A5).

### 4.5 `expenditure_items` (line)

| Column | Type | Constraints |
|---|---|---|
| `expenditure_id` | TEXT | NOT NULL, FK `expenditures(id)` |
| `equipment_type_id` | TEXT | NOT NULL, FK `equipment_types(id)` |
| `quantity` | INTEGER | NOT NULL, CHECK `> 0`; CHECK `asset_id IS NULL OR quantity = 1` |
| `asset_id` | TEXT | NULL, FK `assets(id)` |
| `assignment_item_id` | TEXT | NULL, FK `assignment_items(id)`; set iff stock came from an assignment |

Indexes: `(expenditure_id)` (HLD §4.7); `(assignment_item_id)`; partial `UNIQUE (expenditure_id, asset_id) WHERE asset_id IS NOT NULL`; partial `UNIQUE (expenditure_id, equipment_type_id) WHERE asset_id IS NULL AND assignment_item_id IS NULL`; partial `UNIQUE (expenditure_id, assignment_item_id) WHERE assignment_item_id IS NOT NULL`.

`expenditures` and `expenditure_items` have no update/delete path; triggers reject mutation. The service cross-checks that `asset_id` matches the assignment item's asset when both are present (a CHECK cannot safely express this across rows).

## 5. Domain Rules and Invariants
### 5.1 Stock semantics

| Operation | `on_hand_qty` | `assigned_qty` | available | `stock_movements` |
|---|---|---|---|---|
| Create assignment (+q) | 0 | +q | −q | none (allocation) |
| Return (+q) | 0 | −q | +q | none (allocation) |
| Expenditure from available (−q) | −q | 0 | −q | `EXPENDITURE −q` |
| Expenditure from assigned (−q) | −q | −q | 0 | `EXPENDITURE −q` |

### 5.2 Assignment state machine
```text
(create) ──► OPEN
OPEN ──some item settled (returned or expended), outstanding remains──► PARTIALLY_RETURNED
OPEN | PARTIALLY_RETURNED ──every item settled──► RETURNED   (closed_at set, terminal)
```

No transition out of `RETURNED`; no cancel or reopen. An item is **settled** when `returned_qty + expended_qty = quantity`; `RETURNED` is the canonical closed status, `PARTIALLY_RETURNED` means partially settled. The DTO exposes both projections, so return and expenditure closures are distinguishable. Expenditure has no state machine.

### 5.3 Invariants
1. Documents are immutable except the projections `returned_qty`, `expended_qty`, `status`, `closed_at`, `updated_at`; `assignment_returns` is insert-only; nothing is hard-deleted.
2. Per item: `returned_qty = Σ assignment_returns.quantity` and `expended_qty = Σ expenditure_items.quantity` for its `assignment_item_id`.
3. Per base and equipment type: `inventory_balances.assigned_qty = Σ outstanding_qty` (reconciliation invariant; §6).
4. `assigned_qty <= on_hand_qty`, both non-negative, at every committed point.
5. Assignment and return write **no** `stock_movements`; expenditure writes only `EXPENDITURE` movements with negative deltas summing to the quantity consumed.
6. An assignment consumes availability at its base; it never moves an asset between bases.
7. A serialized item has exactly one `asset_id` and `quantity = 1`; a quantity-tracked item has `asset_id = NULL`.
8. Expenditure from an assignment item requires it not fully settled and `quantity <= outstanding_qty`.

### 5.4 Create assignment
```text
createAssignment(ctx, input):
  requirePermission(ctx, 'assignment:create'); requireBaseScope(ctx, input.baseId); validate schema
  key = requireIdempotencyKey(req)
  idempotent(req, { userId: ctx.userId, requestBody: input }, tx => {
    BaseService.requireActive(tx, input.baseId)                     // inactive → VALIDATION_ERROR
    normalize items: QUANTITY → quantity > 0, no assetIds; SERIALIZED → assetIds, no quantity
    per equipment type: totalQty = Σ item quantities
      InventoryService.checkAvailable(tx, { baseId, equipmentTypeId, quantity: totalQty, check: 'AVAILABLE' })
    INSERT assignments (client_operation_id = toClientOperationId(ctx.userId, key), status OPEN)
    INSERT assignment_items
    per item: InventoryService.allocate(tx, { baseId, equipmentTypeId, quantity: item.quantity,
                                              assignmentItemId: item.id, actorId: ctx.userId,
                                              assetIds: item.assetId ? [item.assetId] : undefined })
    AuditService.record(tx, ASSIGNMENT_CREATED, after = dto)
    return { status: 201, body: dto }
  })
```

Ordering inside the transaction is irrelevant for correctness because it commits or rolls back as a unit; the balance guard runs before commit, so over-assignment never commits.

### 5.5 Return (full or partial)
```text
returnItems(ctx, assignmentId, input):
  assignment = repository.findHeader(assignmentId)           // missing/out of scope → 404
  requirePermission(ctx, 'assignment:return'); requireBaseScope(ctx, assignment.baseId); validate unique item ids
  key = requireIdempotencyKey(req)
  idempotent(req, { userId: ctx.userId, requestBody: input }, tx => {
    re-read header; status RETURNED → INVALID_TRANSITION
    per line:
      item = findItemForUpdate(...); outstanding = quantity - returned_qty - expended_qty
      quantity > outstanding → CONFLICT
      INSERT assignment_returns (client_operation_id = toClientOperationId(ctx.userId, key + ':' + item.id))
      UPDATE assignment_items SET returned_qty = returned_qty + :q
       WHERE id = :id AND returned_qty + expended_qty + :q <= quantity   -- rows != 1 → CONFLICT
      InventoryService.release(tx, { baseId, equipmentTypeId, quantity: :q, assignmentItemId: item.id,
                                     actorId: ctx.userId, assetIds: item.assetId ? [item.assetId] : undefined })
    projectAssignmentStatus(); AuditService.record(tx, ASSIGNMENT_RETURNED, before, after)
    return { status: 200, body: dto }
  })
```
`idempotent` derives the endpoint from the actual request pathname and body hash, so the same key on another assignment's return path is a different idempotency scope and cannot replay this response.

### 5.6 Expenditure
```text
createExpenditure(ctx, input):
  requirePermission(ctx, 'expenditure:create'); requireBaseScope(ctx, input.baseId); validate schema
  key = requireIdempotencyKey(req)
  idempotent(req, { userId: ctx.userId, requestBody: input }, tx => {
    BaseService.requireActive(tx, input.baseId)                    // inactive → VALIDATION_ERROR
    for each line: type = EquipmentCatalogService.requireActive(tx, line.equipmentTypeId); trackingMode = type.trackingMode
      if line.assignmentItemId:
        snap = AssignmentService.inspectForExpenditure(tx, input.baseId, line)
        plan.push({ assignmentItemId: snap.assignmentItemId, equipmentTypeId, quantity: line.quantity,
                    assetId: snap.assetId, fromAssigned: line.quantity, trackingMode: snap.trackingMode })
      else if SERIALIZED: require line.assetId and line.quantity = 1
           plan.push({ equipmentTypeId, quantity: 1, assetId: line.assetId, fromAssigned: 0, trackingMode })
      else: reject line.assetId
           plan.push({ equipmentTypeId, quantity: line.quantity, assetId: null, fromAssigned: 0, trackingMode })
    expenditureId = INSERT expenditures (client_operation_id = toClientOperationId(ctx.userId, key))
    INSERT expenditure_items (one row per plan entry, storing equipmentTypeId, quantity, assetId, assignmentItemId)
    for each plan entry with its inserted item id:
      InventoryService.expend(tx, { baseId, equipmentTypeId, quantity,
        fromAssignedQty: trackingMode == 'QUANTITY' ? fromAssigned : undefined,
        expenditureId, sourceLineId: item.id, actorId: ctx.userId,
        occurredAt: input.expendedAt, assetIds: assetId ? [assetId] : undefined })
    AssignmentService.applyExpenditure(tx, { items: plan.filter(p => p.assignmentItemId) })
    AuditService.record(tx, buildAuditEvent(ctx, { action: 'EXPENDITURE_RECORDED', before: null,
      after: { reason, items, assignmentId? } }))
    return { status: 201, body: expenditureDto }
  })
```

### 5.7 Status projection
```text
projectAssignmentStatus(assignmentId):
  items = SELECT quantity, returned_qty, expended_qty FROM assignment_items WHERE assignment_id = ?
  settledAll = all(returned + expended == quantity); anySettled = any(returned + expended > 0)
  status = settledAll ? RETURNED : anySettled ? PARTIALLY_RETURNED : OPEN
  UPDATE assignments SET status, closed_at = settledAll ? now : NULL, updated_at WHERE id
```

### 5.8 Serialized versus quantity-tracked
`SERIALIZED`: assignment carries `assetIds`, one item row per asset; `allocate`/`release`/`expend` guard the asset path `IN_STOCK → ASSIGNED → IN_STOCK` (return) or `→ EXPENDED`, and a rejected transition is `INVALID_TRANSITION`. `QUANTITY`: assignment carries `quantity`, `asset_id` is null, no asset transition. Mixing asset IDs with a quantity-tracked type, or omitting them for a serialized type, is `VALIDATION_ERROR`.

## 6. Service Interfaces
`Tx`, `CommandResult` and `Paged` come from LLD 01; `AuthContext` from LLD 02.
```ts
// src/server/modules/assignments/types.ts
export type AssignmentStatus = 'OPEN' | 'PARTIALLY_RETURNED' | 'RETURNED';
export interface AssigneeInput { name: string; serviceNumber: string; rank: string; unit: string }
export type AssignmentItemInput =
  | { equipmentTypeId: string; quantity: number }
  | { equipmentTypeId: string; assetIds: string[] };
export interface CreateAssignmentInput {
  baseId: string; assignee: AssigneeInput; assignedAt: string; // YYYY-MM-DD
  notes?: string; items: AssignmentItemInput[];                  // min 1
}
export interface ReturnAssignmentInput {
  returnedAt?: string; notes?: string;                           // ISO timestamp, default now
  items: Array<{ assignmentItemId: string; quantity: number }>;  // min 1, unique ids
}
export interface AssignmentItemDto {
  id: string; equipmentTypeId: string; assetId: string | null;
  quantity: number; returnedQty: number; expendedQty: number; outstandingQty: number;
}
export interface AssignmentDto {
  id: string; baseId: string; assignee: AssigneeInput; assignedAt: string;
  status: AssignmentStatus; notes: string | null; items: AssignmentItemDto[];
  returns?: Array<{ id: string; assignmentItemId: string; quantity: number;
                    returnedAt: string; returnedById: string }>;
  createdById: string; createdAt: string; updatedAt: string; closedAt: string | null;
}
export interface AssignmentSummaryDto {
  id: string; baseId: string; assigneeName: string; serviceNumber: string;
  status: AssignmentStatus; assignedAt: string; outstandingQty: number; createdAt: string;
}
export interface AssignmentListQuery {
  baseId?: string; status?: AssignmentStatus; from?: string; to?: string; q?: string;
  page: number; pageSize: number; sort?: 'assigned_at' | 'created_at' | 'status'; order?: 'asc' | 'desc';
}
export interface AssignmentConsumptionSnapshot {
  assignmentId: string; assignmentItemId: string; equipmentTypeId: string;
  trackingMode: 'QUANTITY' | 'SERIALIZED'; assetId: string | null; outstandingQty: number;
}
export interface AssignmentConsumptionPlan {
  items: Array<{ assignmentId: string; assignmentItemId: string; equipmentTypeId: string;
                 quantity: number; assetId: string | null }>;
}
export interface AssignmentClosureResult {
  assignmentId: string; status: AssignmentStatus; closedAt: string | null;
}
// src/server/modules/assignments/service.ts
export interface AssignmentService {
  // Commands run inside the route's idempotent() transaction:
  create(tx: Tx, ctx: AuthContext, input: CreateAssignmentInput): CommandResult<AssignmentDto>;
  returnItems(tx: Tx, ctx: AuthContext, assignmentId: string,
              input: ReturnAssignmentInput): CommandResult<AssignmentDto>;
  getById(ctx: AuthContext, assignmentId: string): Promise<AssignmentDto>;
  list(ctx: AuthContext, query: AssignmentListQuery): Promise<Paged<AssignmentSummaryDto>>;
  // Cross-module, same transaction:
  inspectForExpenditure(tx: Tx, baseId: string, line: ExpenditureItemInput): AssignmentConsumptionSnapshot;
  applyExpenditure(tx: Tx, plan: AssignmentConsumptionPlan): AssignmentClosureResult[];
  // Read models for LLD 04 reconciliation and LLD 08 dashboard:
  getOutstandingTotals(tx: Tx, filter: { baseId?: string; equipmentTypeId?: string }):
    Array<{ baseId: string; equipmentTypeId: string; outstandingQty: number }>;
  getAssignedAt(tx: Tx, filter: { baseIds: string[]; equipmentTypeId?: string; at: string }):
    Array<{ baseId: string; equipmentTypeId: string; assignedQty: number }>;
}
// src/server/modules/expenditures/types.ts
export interface ExpenditureItemInput {
  equipmentTypeId: string;
  quantity: number;          // serialized: exactly 1
  assetId?: string;          // required for available SERIALIZED stock
  assignmentItemId?: string; // set when consuming assigned stock
}
export interface CreateExpenditureInput {
  baseId: string; expendedAt: string; reason: string; notes?: string;
  items: ExpenditureItemInput[]; // min 1
}
export interface ExpenditureItemDto {
  id: string; equipmentTypeId: string; quantity: number;
  assetId: string | null; assignmentItemId: string | null;
}
export interface ExpenditureDto {
  id: string; baseId: string; expendedAt: string; reason: string; notes: string | null;
  items: ExpenditureItemDto[]; recordedById: string; createdAt: string;
}
export interface ExpenditureSummaryDto {
  id: string; baseId: string; expendedAt: string; reason: string;
  itemCount: number; totalQuantity: number; recordedById: string; createdAt: string;
}
export interface ExpenditureListQuery {
  baseId?: string; from?: string; to?: string; equipmentTypeId?: string; q?: string;
  page: number; pageSize: number; sort?: 'expended_at' | 'created_at'; order?: 'asc' | 'desc';
}
// src/server/modules/expenditures/service.ts
export interface ExpenditureService {
  create(tx: Tx, ctx: AuthContext, input: CreateExpenditureInput): CommandResult<ExpenditureDto>;
  getById(ctx: AuthContext, expenditureId: string): Promise<ExpenditureDto>;
  list(ctx: AuthContext, query: ExpenditureListQuery): Promise<Paged<ExpenditureSummaryDto>>;
}
```

### `InventoryService` calls consumed from LLD 04
```ts
// Exact subset of LLD 04 §6, imported from the inventory service module:
checkAvailable(tx, { baseId, equipmentTypeId, quantity, check: 'AVAILABLE' | 'ON_HAND' }): AvailabilitySnapshot
allocate(tx, { baseId, equipmentTypeId, quantity, assignmentItemId, actorId, assetIds? }): AllocationResult
release(tx, { baseId, equipmentTypeId, quantity, assignmentItemId, actorId, assetIds? }): ReleaseResult
expend(tx, { baseId, equipmentTypeId, quantity, fromAssignedQty?, expenditureId, sourceLineId,
             actorId, occurredAt, assetIds? }): ExpendResult   // { movementIds, balance }
```

LLD 04 owns these implementations. This module never calls `postMovement` for an expenditure, never writes `inventory_balances` or `assets`, and never transitions an asset directly: `allocate`/`release`/`expend` do. `checkAvailable` is a pre-check for rich errors only; the guard lives inside each primitive's guarded update (04 §5.2, §8.3).

`inspectForExpenditure` rejects a missing or out-of-base item (`NOT_FOUND`), a settled item or `quantity > outstandingQty` (`INSUFFICIENT_STOCK` with `source: 'ASSIGNMENT'`), and an asset that does not match the item (`VALIDATION_ERROR`). `applyExpenditure` increments `expended_qty` under the guard `expended_qty + :q <= quantity - returned_qty` and re-projects the assignment status.

Read-model semantics:

- `getOutstandingTotals(tx, filter)` returns the current complete snapshot of `Σ (quantity − returned_qty − expended_qty)` grouped by `(base_id, equipment_type_id)`; filters narrow it. It is the `expectedAssigned` input to LLD 04's `reconcile` (04 §8.5/§8.6): a key absent from the result means 0, so stale assigned stock at a settled key is visible as drift.
- `getAssignedAt(tx, filter)` reconstructs historical assigned quantity as of the inclusive business date `at`, per `(base_id, equipment_type_id)` and only for `baseIds`: for each assignment item whose assignment has `assigned_at <= at`, `quantity` minus return events with `date(returned_at) <= at` minus expenditure items whose expenditure has `expended_at <= at`, clamped to `>= 0`. This is the `Assigned(t)` formula of HLD §5.2 and contract §5; LLD 08 consumes it for historical dashboards.

## 7. API Endpoints
All routes are session-authenticated; `POST` routes require `Idempotency-Key`. Error envelope per contract §9.

| Method | Route | Permission | Success | Principal errors |
|---|---|---|---|---|
| GET | `/api/v1/assignments` | `assignment:read` | 200 `{data,meta}` | 400, 401, 403, 404 |
| POST | `/api/v1/assignments` | `assignment:create` | 201 `AssignmentDto` | 400, 401, 403, 404, 409, 422 |
| GET | `/api/v1/assignments/{id}` | `assignment:read` | 200 `AssignmentDto` | 401, 403, 404 |
| POST | `/api/v1/assignments/{id}/return` | `assignment:return` | 200 `AssignmentDto` | 400, 401, 403, 404, 409, 422 |
| GET | `/api/v1/expenditures` | `expenditure:read` | 200 `{data,meta}` | 400, 401, 403, 404 |
| POST | `/api/v1/expenditures` | `expenditure:create` | 201 `ExpenditureDto` | 400, 401, 403, 404, 409, 422 |
| GET | `/api/v1/expenditures/{id}` | `expenditure:read` | 200 `ExpenditureDto` | 401, 403, 404 |

HLD §7.2 is an endpoint summary, not an exhaustive list: the `GET /{id}` routes are additive (the same pattern as `GET /purchases/{id}` and `GET /transfers/{id}`), serve the return/detail screens and add no permission.

Request bodies are the TypeScript inputs in §6 (`CreateAssignmentInput`, `ReturnAssignmentInput`, `CreateExpenditureInput`); responses are `AssignmentDto` / `ExpenditureDto`. Example: `{ "baseId": "…", "assignee": { "name": "Sgt. A. Mensah", "serviceNumber": "SN-44821", "rank": "Sergeant", "unit": "3rd Signal Battalion" }, "assignedAt": "2026-12-18", "items": [{ "equipmentTypeId": "…", "quantity": 4 }] }`.

| Endpoint | Filters | Sort whitelist |
|---|---|---|
| `GET /assignments` | `baseId`, `status`, `from`, `to` (on `assigned_at`), `q` (name, service number, unit), `page`, `pageSize` | `assigned_at`, `created_at`, `status` |
| `GET /expenditures` | `baseId`, `from`, `to` (on `expended_at`), `equipmentTypeId`, `q` (reason), `page`, `pageSize` | `expended_at`, `created_at` |

Pagination: `page` 1-based, `pageSize` default 25 max 100, `meta = { page, pageSize, total }`. Lists filter by base scope in SQL; an out-of-scope `baseId` filter returns `404 NOT_FOUND`. Validation: trimmed non-empty strings; valid non-future `YYYY-MM-DD` dates; positive integer quantities ≤ 1,000,000; arrays 1–100 items; unknown fields rejected.

## 8. Transaction and Concurrency Design
### 8.1 Command → transaction contents

| Command | One `BEGIN IMMEDIATE` transaction contains |
|---|---|
| Create assignment | Idempotency lookup, header + items, `allocate` per item, audit |
| Return | Header/items re-read, return events, item projection updates, `release` per item, header status, audit |
| Record expenditure | Idempotency lookup, header + items, `expend` per item, item/status settlement, audit |

No network or file I/O inside. Availability, status and remaining quantities are re-checked inside the transaction immediately before writes; conditional updates use row counts.

### 8.2 Single-statement balance primitives (owned by LLD 04)
This module never writes `inventory_balances`. Each effect is one call to a guarded LLD 04 primitive:

| Command | Primitive | Guard inside the statement (04 §5.2) |
|---|---|---|
| Create assignment | `allocate` | `available >= q` |
| Return | `release` | `assigned >= q` |
| Expenditure | `expend` | `on_hand >= q`, `assigned >= f`, `available >= q - f` |

LLD 04 §8.3 implements each as one conditional `UPDATE` with a row-count check, so the `assigned_qty <= on_hand_qty` CHECK never observes an intermediate state. Expenditure of assigned stock MUST be one `expend` call: a separate release-then-post or post-then-consume sequence can transiently violate the CHECK and is forbidden. `expend` is the only expenditure balance writer (04 §8.4); `postMovement` is never called for an expenditure, and `allocate`/`release`/`expend` own the asset transitions.

### 8.3 Concurrency
- SQLite WAL has one writer; `BEGIN IMMEDIATE` acquires it up front, so read-check-write sequences cannot interleave.
- Two returns on the same item serialize: the second re-reads `outstanding` after the first commits and is rejected with `CONFLICT` if it exceeds it; the guarded `UPDATE` is the final authority even without the read.
- A return racing an expenditure of the same item uses the same guard: `returned_qty + expended_qty + q <= quantity`.
- Idempotent replay returns the stored response; a retry after key expiry hits the header `client_operation_id` unique (documents) or the per-event operation id (returns) and returns `CONFLICT` instead of double-allocating.
- `SQLITE_BUSY` is absorbed by `busy_timeout`; exhaustion maps to retryable `CONFLICT` and is logged.

## 9. Authorization

| Operation | Permission | Admin | Base Commander | Logistics Officer |
|---|---|---|---|---|
| List/detail assignments | `assignment:read` | ✓ all bases | ✓ scope | ✓ scope |
| Create assignment | `assignment:create` | ✓ all bases | ✓ scope | ✗ |
| Return assignment | `assignment:return` | ✓ all bases | ✓ scope | ✗ |
| List/detail expenditures | `expenditure:read` | ✓ all bases | ✓ scope | ✓ scope |
| Record expenditure | `expenditure:create` | ✓ all bases | ✓ scope | ✗ |

Rules (contract §8, HLD §6.3–6.5):

- Order: session authentication (401) → `requirePermission(ctx, permission)` (403) → `requireBaseScope(ctx, baseId)` / `assertEntityScope(ctx, baseId)` (404 for out-of-scope resources).
- For ID-based routes the service loads the document, then asserts `baseId ∈ scope`; an out-of-scope ID is indistinguishable from a missing one (`404`).
- Lists filter by scope in SQL. Admin needs no `user_base_access` rows. Services re-assert scope on every entity loaded by ID (defense in depth).

## 10. Error Handling

| Condition | HTTP | Code | `details` |
|---|---|---|---|
| Zod failure, unknown field, bad date, quantity ≤ 0, mode/asset mismatch | 400 | `VALIDATION_ERROR` | field issues |
| Inactive base, equipment type or asset reference | 400 | `VALIDATION_ERROR` | `baseId` / `equipmentTypeId` / `assetId` |
| Missing/invalid session | 401 | `UNAUTHENTICATED` | — |
| Logistics Officer attempts a write | 403 | `FORBIDDEN` | permission |
| Document missing/out of scope; base, equipment or asset not found at base | 404 | `NOT_FOUND` | resource id |
| Over-assignment: available < requested | 409 | `INSUFFICIENT_STOCK` | `baseId`, `equipmentTypeId`, `requested`, `available` |
| Expenditure exceeds available or assigned stock | 409 | `INSUFFICIENT_STOCK` | same, plus `source: 'AVAILABLE' \| 'ASSIGNMENT'` |
| Return quantity exceeds outstanding | 409 | `CONFLICT` | `assignmentItemId`, `requested`, `outstanding` |
| Return on a `RETURNED` assignment | 409 | `INVALID_TRANSITION` | `status` |
| Asset not in the expected status for `allocate`/`release`/`expend` | 409 | `INVALID_TRANSITION` | `assetId`, `fromStatus`, operation |
| Guarded balance update affects 0 rows (release drift, busy lock) | 409 | `CONFLICT` | entity id |
| Same idempotency key, different payload | 422 | `IDEMPOTENCY_CONFLICT` | endpoint |
| Replay after key expiry (document operation id) | 409 | `CONFLICT` | `clientOperationId` |
| Rate limit exceeded | 429 | `RATE_LIMITED` | `retryAfter` |
| Unexpected exception | 500 | `INTERNAL_ERROR` | none (logged with requestId) |

Domain errors are typed (`InsufficientStockError`, `ConflictError`, `InvalidTransitionError`, `ValidationError`, `NotFoundError`) and mapped once in the route layer. No SQL, stack traces or internal paths reach the client.

## 11. Observability and Audit

| Audit action | Entity | When | before / after JSON |
|---|---|---|---|
| `ASSIGNMENT_CREATED` | `ASSIGNMENT` | Create commits | `null` / `{ assigneeName, serviceNumber, items[] }` |
| `ASSIGNMENT_RETURNED` | `ASSIGNMENT` | Return commits (partial or full) | per-item returned quantities / new status, `closedAt`, return lines |
| `EXPENDITURE_RECORDED` | `EXPENDITURE` | Expenditure commits | `null` / `{ reason, items[], assignmentId? }` |

Audit rows are written with `AuditService.record(tx, buildAuditEvent(ctx, fields))` in the same transaction and carry actor, action, entity, `baseId`, correlation ID (request ID), timestamps and optional IP/user agent. LLD 09 owns the event shape; `EXPENDITURE_RECORDED` is a creation event, so `before` is `null`. Rollback leaves no audit row.

Diagnostics: structured JSON logs with `requestId`, `actorId`, `baseId`, `assignmentId`, `expenditureId`, item counts and duration; counters `assignments_created_total`, `assignment_returns_total`, `expenditures_recorded_total`, `insufficient_stock_total{module}`, `assignment_status_transitions_total{from,to}`; per-endpoint latency. No full assignee payloads in logs (IDs only).

## 12. Test Plan
Integration tests run against a migrated SQLite database; unit tests cover status projection and schema validation.

| # | Case | Setup / action | Expected |
|---|---|---|---|
| T1 | Assignment is allocation-only | on-hand 10; assign 4 | `onHandQty=10`, `assignedQty=4`, available 6; no `stock_movements` row |
| T2 | Over-assignment rejected | on-hand 10, assigned 8; assign 3 | `409 INSUFFICIENT_STOCK`, `available=2`; no assignment row |
| T3 | Concurrent over-assignment | Two serialized `BEGIN IMMEDIATE` assigns of 6 against available 10 | First commits; second fails `INSUFFICIENT_STOCK`; `assignedQty=6` |
| T4 | Partial then full return | assign 10; return 3, then 7 | after 3: event qty 3, `returnedQty=3`, `assignedQty=7`, `PARTIALLY_RETURNED`, on-hand unchanged; after 7: `RETURNED`, `assignedQty=0` |
| T5 | Over-return | assign 10, return 4; return 7 | `409 CONFLICT`, outstanding 6; no new event |
| T6 | Return on closed assignment | fully returned; return 1 | `409 INVALID_TRANSITION` |
| T7 | Expenditure from available | on-hand 10, assigned 2; expend 4 available | on-hand 6, assigned 2, available 4; `EXPENDITURE −4` movement |
| T8 | Expenditure of assigned stock | on-hand 5, assigned 5; expend 5 from assignment item | on-hand 0, assigned 0; CHECK holds; `expendedQty=5`; assignment `RETURNED` |
| T9 | Assigned expenditure over outstanding | item outstanding 3; expend 4 | `409 INSUFFICIENT_STOCK`; no balance change |
| T10 | Insufficient stock for expenditure | on-hand 10, assigned 8; expend 5 available | `409 INSUFFICIENT_STOCK`, `available=2`; no header, no movement |
| T11 | Mixed-source expenditure | one available line and one assigned line, same equipment type | Each `expend` call is one CHECK-safe statement; on-hand −total, assigned −assigned part; movements sum to total |
| T12 | Serialized lifecycle | asset `IN_STOCK`; assign, return, then expend | `ASSIGNED` → `IN_STOCK` → `EXPENDED`; movements carry `assetId` |
| T13 | Idempotency | same key/payload twice; then same key with different payload | first replay returns stored 201 with one row; second returns `422 IDEMPOTENCY_CONFLICT` |
| T14 | Scope and role | Commander of base A requests base B; Logistics Officer writes | `404 NOT_FOUND`; `403 FORBIDDEN` |
| T15 | Audit atomicity | force failure after header insert | transaction rolls back; no assignment and no audit row |

## 13. Open Questions and Deviations
- **Q1 – Movement dedupe for multi-asset serialized expenditures (resolved).** LLD 04 §5.1 defines `dedupe_key` over `[sourceType, sourceId, kind, sourceLineId, assetId ?? '-']`, so two assets of one equipment type in one expenditure produce distinct movements. This LLD passes `assetIds` to `expend`, which posts one movement per asset; no open question remains.
- **Q2 – `RETURNED` after expenditure.** The contract enum has no `CLOSED`/`EXPENDED` status. §5.2 defines `RETURNED` as terminal fully settled and exposes `expendedQty`; a future contract revision may add a distinct closure status.
- **Q3 – Detail routes (resolved).** HLD §7.2 is an endpoint summary, not an exhaustive list (it already shows `GET /purchases/{id}` and `GET /transfers/{id}`); `GET /assignments/{id}` and `GET /expenditures/{id}` are additive, add no permission and need no DEVIATION.
- **Q4 – Partial expenditure from an assignment item (interpretation).** HLD §5.7 says "close assignment items", while §5.3 shows `assigned −qty` and §5.6 establishes partial settlement for returns. This LLD reads "close" as settling the consumed quantity: `expended_qty` increases by the consumed amount and an item closes only when `returned_qty + expended_qty = quantity`. Full-item closure would contradict partial consumption of assigned stock; no DEVIATION is recorded because §5.3 and §5.6 define the partial semantics.
- **Q5 – Serialized input format.** The API accepts `assetIds` on assignment and `assetId` on expenditure; the UI resolves serial numbers to IDs through inventory read endpoints. Whether a supervisor may return on another custodian's behalf is not modelled: the actor is the authenticated user.

Deviations: none. All rules above follow HLD and the architecture contract.
