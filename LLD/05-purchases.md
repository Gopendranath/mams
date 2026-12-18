# 05 - Purchases

| | |
|---|---|
| **Document type** | Low-Level Design |
| **Module** | Purchases |
| **Version** | 1.0 |
| **Status** | Draft for implementation |
| **Date** | 18 December 2026 |
| **Owns tables** | `purchases`, `purchase_items` |
| **Depends on** | LLD 01, 02, 03, 04, 09 |

## 1. Purpose and Scope

This LLD defines how a purchase document is recorded, posted to inventory and read back. A purchase is a multi-line document recorded against exactly one base. Recording it increases that base's on-hand (and therefore available) stock for every line, creates serialized assets where the line is serialized, and writes an audit record - all in one `BEGIN IMMEDIATE` transaction.

**In scope:** `purchases` / `purchase_items` tables and constraints; `POST /api/v1/purchases`, `GET /api/v1/purchases`, `GET /api/v1/purchases/{id}`; line validation for quantity-tracked and serialized equipment; the posting algorithm, idempotency and duplicate-retry behaviour; audit event `PURCHASE_CREATED`; permissions `purchase:read` and `purchase:create`.

**Out of scope:** editing, voiding or deleting a purchase (immutable after posting; corrections are Admin adjustments, LLD 04); procurement workflow (HLD 1.5); asset and stock-movement internals (LLD 04); audit storage (LLD 09); idempotency storage (LLD 01); RBAC guards (LLD 02); dashboard aggregation (LLD 08).

## 2. Context and Dependencies

| HLD reference | Decision this LLD implements |
|---|---|
| 4.3, 4.5 | `Purchase` / `PurchaseItem` entities, 1:N relationship, immutable posted documents |
| 4.6, 4.7 | Posting through the ledger + projection; `(base_id, purchase_date)` history index |
| 5.3, 5.4 | `+qty` on-hand and `PURCHASE +qty` movement; recording sequence |
| 5.8, 5.9 | One transaction per command; `sourceType = 'PURCHASE'`, `sourceId = purchase.id` |
| 6.4 | All roles read scoped purchases; Admin, Commander and Logistics record |
| 7.2, 7.3, 7.5 | Endpoint set, payload shape, `Idempotency-Key` and client operation ID |
| 8.2 | Audit action `PURCHASE_CREATED` |

| LLD | Interface consumed here | Purpose |
|---|---|---|
| 01 Platform Foundation | `Tx`, `withTransaction`, `Clock`, `toClientOperationId`, `RequestContext`, idempotency store, error envelope, request IDs | Transaction helper, request context and retry safety |
| 02 Authentication and RBAC | `requireAuth`, `requirePermission`, `requireBaseScope`, `assertEntityScope`, `AuthContext`, `BaseScope` | Authentication, permission, base scope |
| 03 Bases and Equipment Catalog | Base and equipment-type read services | Existence and active checks |
| 04 Inventory Ledger | `InventoryService.postMovement`, `registerAsset`, `getAsset` | Stock posting and asset creation |
| 09 Audit Logging | `AuditService.record`, `buildAuditEvent`, `AuditEvent` | Audit row inside the transaction |

## 3. Module Layout

```text
src/
  app/(app)/purchases/{page.tsx,new/page.tsx,[id]/page.tsx}   # list, create, detail
  app/api/v1/purchases/route.ts                              # POST + GET
  app/api/v1/purchases/[id]/route.ts                         # GET
  components/purchases/{purchase-table,purchase-form,purchase-line-editor}.tsx
  server/modules/purchases/{service,repository,schema,types}.ts
  server/modules/purchases/purchases.test.ts
```

Route handlers do session, guard, Zod parse and HTTP mapping only. The service owns the transaction and never queries `stock_movements` or `assets` directly. The repository touches only this module's tables and never authorizes.

## 4. Detailed Data Model

### 4.1 `purchases`

| Column | Type | Constraints / notes |
|---|---|---|
| `id` | TEXT | PK, UUIDv7 |
| `base_id` | TEXT | NOT NULL, FK `bases(id)` ON DELETE RESTRICT |
| `purchase_date` | TEXT | NOT NULL, UTC day `YYYY-MM-DD`; CHECK `GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'` AND `date(purchase_date) IS purchase_date` |
| `reference` | TEXT | NULL; trimmed supplier/reference text; CHECK `reference IS NULL OR length(reference) BETWEEN 1 AND 200` |
| `status` | TEXT | NOT NULL DEFAULT `'RECORDED'`; CHECK `IN ('RECORDED')` |
| `client_operation_id` | TEXT | NOT NULL; `toClientOperationId(recorded_by, Idempotency-Key)` (8.2); single-column UNIQUE |
| `recorded_by` | TEXT | NOT NULL, FK `user(id)` ON DELETE RESTRICT |
| `recorded_at` | TEXT | NOT NULL, ISO-8601 UTC (`2026-12-18T09:14:03Z`) |

No `updated_at`: the row never changes after insert.

### 4.2 `purchase_items`

| Column | Type | Constraints / notes |
|---|---|---|
| `id` | TEXT | PK, UUIDv7 |
| `purchase_id` | TEXT | NOT NULL, FK `purchases(id)` ON DELETE RESTRICT |
| `equipment_type_id` | TEXT | NOT NULL, FK `equipment_types(id)` ON DELETE RESTRICT |
| `line_no` | INTEGER | NOT NULL, CHECK `> 0`; 1-based request order |
| `tracking_mode` | TEXT | NOT NULL, CHECK `IN ('QUANTITY','SERIALIZED')`; snapshot at posting |
| `quantity` | INTEGER | NOT NULL, CHECK `> 0`; for serialized lines equals the asset count |
| `asset_ids_json` | TEXT | NULL for QUANTITY. For SERIALIZED, JSON array of created `assets.id`. CHECK `(tracking_mode = 'QUANTITY' AND asset_ids_json IS NULL) OR (tracking_mode = 'SERIALIZED' AND json_valid(asset_ids_json) AND json_array_length(asset_ids_json) = quantity)` |

`tracking_mode` is a snapshot because an equipment type's mode can be updated later and the document must keep its historical meaning. `asset_ids_json` is the scoped representation of HLD 4.3's "asset IDs for serialized items"; a normalized child table would exceed this LLD's two-table ownership. IDs are written before commit, so the committed row is final.

### 4.3 Indexes

| Index | Table | Columns | Serves |
|---|---|---|---|
| `ux_purchases_operation` | `purchases` | UNIQUE `(client_operation_id)` | Retry-after-expiry dedup |
| `ix_purchases_base_date` | `purchases` | `(base_id, purchase_date)` | List date/base filters (HLD 4.7 `(baseId, occurredAt)`) |
| `ix_purchases_base_recorded` | `purchases` | `(base_id, recorded_at)` | Sort by record time |
| `ux_purchase_items_type` | `purchase_items` | UNIQUE `(purchase_id, equipment_type_id)` | One line per equipment type |
| `ux_purchase_items_line` | `purchase_items` | UNIQUE `(purchase_id, line_no)` | Stable order; parent join |
| `ix_purchase_items_equipment` | `purchase_items` | `(equipment_type_id, purchase_id)` | Equipment-type filter |

Referential actions are RESTRICT everywhere: bases, equipment types and users deactivate, never delete; a posted document is never removed.

## 5. Domain Rules and Invariants

| ID | Rule |
|---|---|
| BR-1 | A purchase belongs to exactly one base; every line posts to that base. |
| BR-2 | 1-100 lines, at most one line per equipment type. |
| BR-3 | The base exists, is active and is in the caller's scope; every equipment type exists and is active at posting time. |
| BR-4 | QUANTITY lines carry a positive integer `quantity` and no serial numbers. |
| BR-5 | SERIALIZED lines carry 1-500 unique non-empty serial numbers and no `quantity`; effective quantity is the serial count, and each serial creates one `Asset` in `IN_STOCK` at the base (LLD 04). |
| BR-6 | Serial numbers are unique per equipment type in the asset registry; an existing serial is a `CONFLICT`. |
| BR-7 | `purchaseDate` is a valid UTC day and not in the future. |
| BR-8 | Posting is atomic: header, items, movements, balance projection, audit row and idempotency result commit together or not at all. |
| BR-9 | A posted purchase is immutable (no update, void or delete path) and `status` is always `RECORDED`; there are no lifecycle transitions. |
| BR-10 | `client_operation_id = toClientOperationId(recording actor, Idempotency-Key)` is unique across the table; a retry after idempotency-key expiry is rejected, never posted twice. |
| BR-11 | The movement business date equals `purchase_date`, so reports attribute stock to the purchase date, not the recording time. |
| BR-12 | A purchase changes on-hand and available by `+totalQuantity`; `assignedQty` never changes. |

### 5.1 Line validation matrix

| Check | QUANTITY line | SERIALIZED line |
|---|---|---|
| `quantity` | Required, integer `1..1_000_000` | Forbidden |
| `assetSerialNumbers` | Forbidden | Required, `1..500`, each `1..64` chars, unique in line |
| Effective quantity | `quantity` | `assetSerialNumbers.length` |
| Inventory writes | One `postMovement`, `quantityDelta = quantity` | `registerAsset` per serial, then one `postMovement` per asset (`quantityDelta = 1`, `assetId`) |
| Stored `asset_ids_json` | NULL | Created asset IDs, length = quantity |

Duplicates inside the request (equipment type lines, serials) are rejected by Zod as `VALIDATION_ERROR`; serials already in the registry are rejected by `registerAsset` as `CONFLICT`. Every inventory call passes `sourceType = 'PURCHASE'`, `sourceId = purchase.id` and `sourceLineId = purchase_items.id`.

### 5.2 State model

```text
(no document) --POST, all checks pass, commit--> RECORDED (terminal)
RECORDED: no transitions, no update, no delete; corrections are Admin adjustments (LLD 04)
```

Immutability comes from the absence of any update/delete statement and from RESTRICT foreign keys. HLD 4.8's insert-only triggers cover `stock_movements` and `audit_logs`; purchases have no mutation path at all.

## 6. Service Interfaces

```ts
export interface PurchaseLineInput {
  equipmentTypeId: string;
  quantity?: number;              // QUANTITY lines
  assetSerialNumbers?: string[];  // SERIALIZED lines
}
export interface CreatePurchaseInput {
  baseId: string;
  purchaseDate: string;           // business day YYYY-MM-DD, not in the future
  reference?: string;
  items: PurchaseLineInput[];
}
export interface ListPurchasesQuery {
  page: number; pageSize: number;
  from?: string; to?: string; baseId?: string; equipmentTypeId?: string; q?: string;
  sort: 'purchaseDate' | 'recordedAt'; order: 'asc' | 'desc';
}

export interface PurchaseSummaryDto {
  id: string; baseId: string; baseCode: string; purchaseDate: string;
  reference: string | null; status: 'RECORDED'; recordedAt: string;
  lineCount: number; totalQuantity: number;
}
export interface PurchaseItemDto {
  id: string; lineNo: number; equipmentTypeId: string; equipmentTypeName: string;
  trackingMode: 'QUANTITY' | 'SERIALIZED'; quantity: number;
  assets?: { id: string; serialNumber: string }[];   // SERIALIZED only
}
export interface PurchaseDetailDto {
  id: string; baseId: string; base: { id: string; code: string; name: string };
  purchaseDate: string; reference: string | null; status: 'RECORDED';
  recordedBy: { id: string; displayName: string }; recordedAt: string;
  items: PurchaseItemDto[];
}

export interface ClientMeta { ipAddress: string | null; userAgent: string | null } // request headers; 01's RequestContext has neither

export interface PurchaseService {
  create(input: CreatePurchaseInput, auth: AuthContext, idempotencyKey: string,
         ctx: RequestContext, client: ClientMeta): Promise<{ status: 201; body: PurchaseDetailDto }>;
  list(query: ListPurchasesQuery, auth: AuthContext):
    Promise<{ data: PurchaseSummaryDto[]; meta: { page: number; pageSize: number; total: number } }>;
  getById(id: string, auth: AuthContext): Promise<PurchaseDetailDto>;
}

export interface PurchaseRepository {
  insertHeader(tx: Tx, row: NewPurchaseRow): void;
  insertItem(tx: Tx, row: NewPurchaseItemRow): void;
  findByOperation(tx: Tx, clientOperationId: string): PurchaseRow | null;
  findById(tx: Tx, id: string): PurchaseWithItems | null;
  list(tx: Tx, filter: PurchaseListFilter): { rows: PurchaseListRow[]; total: number };
}

// Call subsets of sibling interfaces; full definitions in LLD 02, 04 and 09.
export type PurchaseInventoryPort = Pick<InventoryService, 'postMovement' | 'registerAsset' | 'getAsset'>;
export type PurchaseAuditPort = Pick<AuditService, 'record'>; // events built with buildAuditEvent (LLD 09)
```

## 7. API Endpoints

All endpoints are under `/api/v1`, return JSON, require a Better Auth session cookie, and use the contract error envelope `{ error: { code, message, details }, requestId }`.

### 7.1 `POST /api/v1/purchases`

| | |
|---|---|
| Permission | `purchase:create` for `body.baseId` (Admin, Base Commander, Logistics Officer) |
| Required header | `Idempotency-Key: <client operation ID>` |
| Success | `201 Created` with `PurchaseDetailDto`; a retry replays `201` with the stored body |

```ts
const utcToday = () => new Date().toISOString().slice(0, 10); // process runs TZ=UTC (LLD 01)

const lineSchema = z.object({
  equipmentTypeId: z.string().min(1),
  quantity: z.number().int().positive().max(1_000_000).optional(),
  assetSerialNumbers: z.array(z.string().trim().min(1).max(64)).min(1).max(500).optional(),
}).strict().superRefine((line, ctx) => {
  if ((line.quantity === undefined) === (line.assetSerialNumbers === undefined))
    ctx.addIssue({ code: 'custom', message: 'Exactly one of quantity or assetSerialNumbers is required.' });
  if (line.assetSerialNumbers && new Set(line.assetSerialNumbers).size !== line.assetSerialNumbers.length)
    ctx.addIssue({ code: 'custom', message: 'Duplicate serial numbers in line.' });
});

const createPurchaseSchema = z.object({
  baseId: z.string().min(1),
  purchaseDate: businessDateSchema.refine((d) => d <= utcToday(),
    { message: 'purchaseDate must not be in the future.' }),
  reference: z.string().trim().min(1).max(200).optional(),
  items: z.array(lineSchema).min(1).max(100),
}).strict().superRefine((body, ctx) => {
  // reject a repeated equipmentTypeId across items (one line per equipment type)
});
```

`businessDateSchema` (LLD 01) rejects malformed or impossible days such as `2026-02-31`; the refine rejects a future day. Both fail before the transaction opens. The catalog cross-check (tracking mode, active flags) runs in the service because it needs the database. HLD 7.3 shows a representative request/response exchange; the response body is `PurchaseDetailDto` (Section 6) with per-line `assets` resolved for serialized lines.

Status codes: `201`, `400`, `401`, `403`, `404` (base out of scope), `409`, `422`, `429`, `500`.

### 7.2 `GET /api/v1/purchases`

Permission `purchase:read` (all roles, filtered by base scope). `200 OK` returns `{ data: PurchaseSummaryDto[], meta: { page, pageSize, total } }`.

| Query | Type | Default | Rule |
|---|---|---|---|
| `page` | integer | 1 | `>= 1` |
| `pageSize` | integer | 25 | `1..100` |
| `from` | `YYYY-MM-DD` | - | Inclusive lower bound on `purchase_date` |
| `to` | `YYYY-MM-DD` | - | Exclusive upper bound; must be `> from` when both given |
| `baseId` | string | - | Must be in caller scope, else `404` |
| `equipmentTypeId` | string | - | Documents containing that type |
| `q` | string | - | Case-insensitive substring of `reference`, max 100 chars |
| `sort` | enum | `purchaseDate` | `purchaseDate` or `recordedAt` |
| `order` | enum | `desc` | `asc` or `desc` |

Filters are applied in SQL, never post-filtered: `ORDER BY <whitelisted column> <order>, id DESC`, `LIMIT/OFFSET`, and a matching `COUNT(*)` for `meta.total`. `equipmentTypeId` uses `EXISTS (SELECT 1 FROM purchase_items pi WHERE pi.purchase_id = p.id AND pi.equipment_type_id = ?)`. Base scope becomes `p.base_id IN (...)` from the resolved `BaseScope` (no clause for Admin). `lineCount` and `totalQuantity` are correlated aggregates over `purchase_items`.

Status codes: `200`, `400`, `401`, `403`, `404` (explicit out-of-scope `baseId`), `500`.

### 7.3 `GET /api/v1/purchases/{id}`

Permission `purchase:read`. `200 OK` returns `PurchaseDetailDto`. `404 NOT_FOUND` when the purchase does not exist or its base is outside the caller's scope. The service loads the header, re-checks scope with `assertEntityScope`, loads items, and resolves serial numbers for serialized lines with `getAsset(tx, assetId)` per stored ID (LLD 04); it never queries `assets` itself.

Status codes: `200`, `401`, `403`, `404`, `500`.

## 8. Transaction and Concurrency Design

### 8.1 Posting algorithm

`withTransaction` is the LLD 01 helper (`BEGIN IMMEDIATE`). Every step runs inside it; any thrown error rolls everything back.

```ts
async function create(input, auth: AuthContext, idemKey, ctx: RequestContext, client: ClientMeta) {
  const endpoint = 'POST /api/v1/purchases';
  const operationId = toClientOperationId(auth.user.id, idemKey);
  const requestHash = hashRequest({ method: 'POST', pathname: endpoint, body: input }); // LLD 01
  const now = clock.now();
  const scope = { userId: auth.user.id, endpoint, key: idemKey };

  const cached = idempotencyStore.find(getDb(), scope, now);
  if (cached && cached.expiresAt > now) return replay(cached, requestHash); // expired = absent

  return withTransaction((tx) => {
    // 1. Re-check after taking the write lock: a concurrent retry may have committed.
    const raced = idempotencyStore.find(tx, scope, now);
    if (raced && raced.expiresAt > now) return replay(raced, requestHash);

    // 2. Base: 404 when missing or out of scope; 400 when inactive.
    const base = baseService.getById(tx, input.baseId);
    if (!base) throw new NotFoundError();
    assertEntityScope(auth, base.id);
    if (!base.isActive) throw new ValidationError({ baseId: 'inactive' });

    // 3. Catalog: each type must exist, be active, and match the line shape.
    const types = equipmentTypeService.getMany(tx, input.items.map(i => i.equipmentTypeId));
    input.items.forEach((line, i) => assertLineAgainstCatalog(line, types, i));

    // 4. Client operation ID backstop (idempotency row may have expired).
    if (purchaseRepo.findByOperation(tx, operationId))
      throw new ConflictError('Client operation ID already used.', { clientOperationId: operationId });

    // 5. Header.
    const purchaseId = newId(), recordedAt = clock.now();
    purchaseRepo.insertHeader(tx, { id: purchaseId, baseId: input.baseId,
      purchaseDate: input.purchaseDate, reference: input.reference ?? null,
      status: 'RECORDED', clientOperationId: operationId,
      recordedBy: auth.user.id, recordedAt });

    // 6. Pre-generate the item ID so every inventory call names its source line.
    for (const [i, line] of input.items.entries()) {
      const type = types.get(line.equipmentTypeId)!;
      const itemId = newId();
      const assetIds: string[] = [];
      if (line.assetSerialNumbers) {
        for (const serialNumber of line.assetSerialNumbers) {
          const asset = inventoryService.registerAsset(tx, { equipmentTypeId: line.equipmentTypeId,
            serialNumber, baseId: input.baseId, actorId: auth.user.id });
          assetIds.push(asset.id);
          inventoryService.postMovement(tx, { baseId: input.baseId, equipmentTypeId: line.equipmentTypeId,
            quantityDelta: 1, kind: 'PURCHASE', sourceType: 'PURCHASE', sourceId: purchaseId,
            sourceLineId: itemId, actorId: auth.user.id, occurredAt: input.purchaseDate,
            assetId: asset.id });
        }
      } else {
        inventoryService.postMovement(tx, { baseId: input.baseId, equipmentTypeId: line.equipmentTypeId,
          quantityDelta: line.quantity!, kind: 'PURCHASE', sourceType: 'PURCHASE', sourceId: purchaseId,
          sourceLineId: itemId, actorId: auth.user.id, occurredAt: input.purchaseDate });
      }
      purchaseRepo.insertItem(tx, { id: itemId, purchaseId, lineNo: i + 1,
        equipmentTypeId: line.equipmentTypeId, trackingMode: type.trackingMode,
        quantity: line.quantity ?? assetIds.length,
        assetIdsJson: assetIds.length ? JSON.stringify(assetIds) : null });
    }

    // 7. Audit in the same transaction (LLD 09).
    const body = toDetailDto(purchaseId, base, input, recordedAt);
    auditService.record(tx, buildAuditEvent(
      { actorId: auth.user.id, correlationId: ctx.requestId,
        ipAddress: client.ipAddress, userAgent: client.userAgent },
      { action: 'PURCHASE_CREATED', entityType: 'PURCHASE', entityId: purchaseId,
        baseId: input.baseId, before: null, after: auditSnapshot(body) }));

    // 8. Store the idempotency result, then commit once.
    idempotencyStore.store(tx, { userId: auth.user.id, endpoint, key: idemKey,
      requestHash, statusCode: 201, responseBody: body });
    return { status: 201, body };
  });
}
```

Serial uniqueness is enforced inside `registerAsset` (LLD 04), which raises `CONFLICT` with the offending serial; the transaction rolls back every earlier asset and movement of the document.

### 8.2 Idempotency and client operation ID

The `Idempotency-Key` header is the client operation ID. `toClientOperationId(userId, key)` (LLD 01) derives the persisted value, stored as `purchases.client_operation_id` under a single-column `UNIQUE`. This satisfies HLD 7.5: the idempotency row expires after 30 days, but the document keeps the identifier, so a late retry is rejected as a duplicate.

| Scenario | Idempotency row | Purchase row | Outcome |
|---|---|---|---|
| First request | absent | absent | Posts; purchase and stored `201` commit together |
| Retry within 30 days, same payload | present, hash equal | present | Stored `201` replayed; no second posting |
| Retry within 30 days, different payload | present, hash differs | present | `422 IDEMPOTENCY_CONFLICT` |
| Retry after key expiry | purged | present | `409 CONFLICT` via the operation-ID check |
| Concurrent requests, same key | absent at first read | absent | Both queue for the write lock; the second re-checks inside the transaction and replays |

Only successful responses are stored, so a failed attempt never blocks a corrected retry. The unique constraint is the final backstop.

### 8.3 Concurrency and rollback

SQLite in WAL mode has a single writer, and `BEGIN IMMEDIATE` takes the write lock up front, so read-check-write sequences cannot interleave. Transactions are milliseconds long with no I/O. `busy_timeout` (5 s) absorbs contention; an exhausted timeout maps to `409 CONFLICT` with a retryable message, since the canonical code set has no `503`.

Because `registerAsset`/`postMovement` (assets, movements, balance updates), the purchase rows, the audit row and the idempotency row share one transaction, any failure - inactive catalog entry, duplicate serial, constraint violation - leaves zero trace: no purchase, item, asset, movement, balance change, audit row or idempotency entry.

## 9. Authorization

| Endpoint | Guard | Permission | Base scope |
|---|---|---|---|
| `POST /purchases` | `requireAuth()` → `requirePermission(ctx, 'purchase:create')` → `requireBaseScope(ctx, body.baseId)` | `purchase:create` | `baseId` in scope, else `404` |
| `GET /purchases` | `requireAuth()` → `requirePermission(ctx, 'purchase:read')` | `purchase:read` | Query filtered to scope; explicit out-of-scope `baseId` returns `404` |
| `GET /purchases/{id}` | `requireAuth()` → `requirePermission(ctx, 'purchase:read')` → `assertEntityScope(ctx, baseId)` | `purchase:read` | `404` when the document's base is out of scope |

All three roles may read and create purchases; Admin globally, Commander and Logistics Officer only for assigned bases (HLD 6.4). The service re-asserts scope with `assertEntityScope` for every base it loads by ID, so a route-level mistake cannot become a cross-base write. Out-of-scope resources return `404`, never `403`; missing permission on an in-scope resource returns `403`.

## 10. Error Handling

| Condition | HTTP | Code | Details |
|---|---|---|---|
| Malformed JSON or Zod failure | 400 | `VALIDATION_ERROR` | Field-level issues |
| Duplicate type lines, both/neither mode field, duplicate serials in request | 400 | `VALIDATION_ERROR` | `items[i]` |
| Invalid or future `purchaseDate` | 400 | `VALIDATION_ERROR` | `purchaseDate` |
| Base inactive | 400 | `VALIDATION_ERROR` | `baseId: "inactive"` |
| Equipment type unknown/inactive | 400 | `VALIDATION_ERROR` | `items[i].equipmentTypeId: "unknown" \| "inactive"` |
| Tracking mode mismatch | 400 | `VALIDATION_ERROR` | `items[i]: "quantity_required" \| "serial_numbers_required"` |
| Base or purchase missing or out of scope | 404 | `NOT_FOUND` | `{}` |
| Serial already in asset registry | 409 | `CONFLICT` | `{ equipmentTypeId, serialNumber }` |
| Client operation ID already used | 409 | `CONFLICT` | `{ clientOperationId }` |
| Same idempotency key, different payload | 422 | `IDEMPOTENCY_CONFLICT` | `{}` |
| Missing/invalid session | 401 | `UNAUTHENTICATED` | `{}` |
| Lacks permission | 403 | `FORBIDDEN` | `{}` |
| Rate limited | 429 | `RATE_LIMITED` | `{}` |
| Unexpected failure | 500 | `INTERNAL_ERROR` | `{}` (details logged only) |

Base references are the scope anchor (`404`), while catalog references inside the payload are validation errors (`400`). This hides base existence from scoped users while giving form-level feedback for the shared catalog.

## 11. Observability and Audit

`AuditService.record` writes one `buildAuditEvent(...)` row inside the transaction:

| Field | Value |
|---|---|
| `action`, `entityType`, `entityId` | `PURCHASE_CREATED`; `PURCHASE`; purchase ID |
| `baseId`, `actorId` | Purchase base; recording user |
| `before`, `after` | `null`; `{ purchaseDate, reference, items: [{ equipmentTypeId, trackingMode, quantity, assetIds }] }` |
| `correlationId`, `ipAddress`, `userAgent` | `ctx.requestId`; client address and User-Agent header (`ClientMeta`, not `RequestContext`) |

Diagnostics: one structured log line per command (`requestId`, `actorId`, `baseId`, `purchaseId`, `lineCount`, `serializedLineCount`, `totalQuantity`, `outcome`, `durationMs`); serial numbers are not logged. Metrics: `purchases_created_total` and the `purchase_posting_duration_ms` histogram. Audit querying and retention are owned by LLD 09.

## 12. Test Plan

Vitest against a real migrated SQLite test database with fixed IDs (contract 12).

| ID | Case | Setup | Expected |
|---|---|---|---|
| T-01 | Quantity purchase | Active base in scope, quantity type | `201`; header, item, one `PURCHASE` movement, `onHand += q`; audit `PURCHASE_CREATED` |
| T-02 | Serialized purchase | Serialized type, 2 serials | `201`; 2 assets `IN_STOCK` at base; 2 movements with asset IDs; item JSON length 2 |
| T-03 | Duplicate retry | Repeat T-01 with same key and payload | Identical `201`; still one purchase, one movement set, one audit row |
| T-04 | Key reuse, different payload | Same key, changed quantity | `422`; no new rows |
| T-05 | Retry after key expiry | Delete idempotency row, repeat request | `409`; no second purchase or movement |
| T-06 | Base out of scope / inactive | Unauthorized base; deactivated base | `404`; `400`; no rows in both cases |
| T-07 | Catalog rollback | Second line references inactive or unknown type | `400`; no purchase, no movement for line 1, balance unchanged, no audit |
| T-08 | Mode mismatch | Quantity on serialized type; serials on quantity type | `400`; no rows |
| T-09 | Payload validation | Zero/negative quantity, duplicate type lines, unknown field, impossible day (`2026-02-31`), future `purchaseDate` | `400 VALIDATION_ERROR`; no rows |
| T-10 | Duplicate serials in request | Repeated serial in one line | `400`; no rows |
| T-11 | Serial already exists | Registry asset with the same serial | `409`; full rollback, no partial posting |
| T-12 | Concurrent same-key POST | Two connections, same key | Exactly one purchase; second gets the stored `201` |
| T-13 | Concurrent distinct purchases | Two posts to one base | Both succeed; balance equals the sum |
| T-14 | List filters and scope | Documents across dates, bases, types | Half-open `from`/`to`, `baseId`, `equipmentTypeId`, `meta.total`; scoped users see only their bases |
| T-15 | Detail scoping and permissions | Other-base purchase; no session; Logistics user | `404`; `401`; `201` for Logistics create |
| T-16 | Audit and movement linkage | Any successful post | One audit row with the request's correlation ID; `occurred_at = purchaseDate`, `source_id = purchase.id`, `assignedQty` unchanged |

## 13. Open Questions and Deviations

| # | Question | Current decision |
|---|---|---|
| Q1 | May a purchase be recorded with a future `purchaseDate` (pre-recording an expected delivery)? | No - rejected as `VALIDATION_ERROR`. Revisit if procurement needs it. |
| Q2 | If a previously retired serial is re-procured, should the retired asset be reactivated instead of rejected? | No - serials always create new assets; an existing serial is `CONFLICT`. Revisit with LLD 04. |
| Q3 | Should the client operation ID be a separate header from `Idempotency-Key`? | No - they are the same value. A separate `X-Operation-Id` can be added without schema change. |
| Q4 | Does the UI need a human-readable purchase number? | No - `reference` is free text and the UUID is the identifier. |
| Q5 | Is `400` for an inactive base acceptable, versus `404`? | Yes - the base exists and is in scope; the payload references an unusable resource. |
| Q6 | Should detail reads batch asset lookups instead of one `getAsset` per ID? | Current: loop `getAsset(tx, id)`; a batch method belongs to LLD 04 and can be added in a follow-up. |

**Deviations:** none. This LLD follows the HLD and the architecture contract as written.
