# 09 Audit Logging

| | |
|---|---|
| **Document type** | Low-Level Design |
| **Module** | Audit Logging (business audit trail) |
| **Version** | 1.0 |
| **Date** | 18 December 2026 |
| **Owns** | `audit_logs` |
| **Depends on** | `00-architecture-contract.md`, `HLD.md` §4, §5.8, §6.4, §7.2, §8, §10; `01-platform-foundation.md` (DB/transaction/request-ID helpers); `02-authentication-and-rbac.md` (actor, permission, base scope) |
| **Called by** | Every mutating business service in 02–07 |

## 1. Purpose and Scope

This LLD defines the append-only **business audit trail**: who did what, to which entity and base, with redacted before/after values, correlated to the request that caused it.

**In scope:** the `audit_logs` table and its immutability controls; `AuditService.record(tx, event)` inside the caller's transaction; the event catalog, base attribution, snapshot capture and redaction; correlation with request IDs and diagnostic logs; `GET /api/v1/audit-logs` with filters and RBAC; retention/export/archive; tests for atomicity, scope and immutability.

**Out of scope:** diagnostic logging (`01-platform-foundation.md`); Better Auth authentication events (`02-authentication-and-rbac.md`); stock ledger internals (`04-inventory-ledger.md`); backups and deployment; hash chaining (HLD §14, future), SIEM streaming and UI.

**Business audit vs diagnostic logs.** The audit table is the durable accountability record: permanent, RBAC-queryable, insert-only. Diagnostic logs are engineering telemetry: request IDs, timings, stack traces, short retention, operator-only. They share `correlation_id` / `requestId` but never substitute for each other (HLD §8.4).

## 2. Context and Dependencies (HLD Traceability)

| HLD source | Requirement carried into this LLD |
|---|---|
| §4.2, §4.8, §5.8 | Append-only ledgers; triggers reject `UPDATE`/`DELETE`; one command = one transaction containing business rows, movements, balance updates and the audit row |
| §6.4, §7.2 | Audit read: Admin all, Commander own bases, Logistics none; `GET /api/v1/audit-logs` is the only audit endpoint |
| §8.1 | Fields: actor, action, entity type/id, base, before/after JSON, correlation ID, IP/user agent, created-at |
| §8.2 | Canonical event catalog |
| §8.3 | Insert-only, transactional, base-scoped reads, indefinite retention with archive/export, restricted credentials |
| §8.4, §10 | Business audit distinct from diagnostic logs; audit protection via append-only table, triggers, credentials, backups |

Dependencies: `01-platform-foundation.md` provides `Tx`/`withTransaction`, `newRequestId()`, `Clock`/`systemClock`, `newId()`, `InternalError`, the error envelope and the Pino logger. `02-authentication-and-rbac.md` provides `AuthContext` (session actor), `requirePermission("audit:read")` and `baseScopeFilter(ctx)`. This module provides `AuditService` to all other modules; they must not insert into `audit_logs` directly.

## 3. Module Layout (Files and Folders)

```text
src/server/modules/audit/
  audit.types.ts / audit.schema.ts   # action/entity unions, event + context types, Zod query schema
  audit.service.ts      # record(), buildAuditEvent(), assertion helpers
  audit.repository.ts   # insertAuditLog(), findAuditLogPage(); no update/delete methods
  audit.redact.ts       # snapshot sanitizer, size bounds, secret deny-list
  audit.mapper.ts       # row -> AuditLogDto (parse JSON, actor display name)
  audit.test.ts / audit.integration.test.ts   # unit; migrated SQLite: atomicity, scope, immutability
src/server/db/schema/audit-logs.ts   # Drizzle table definition
src/app/api/v1/audit-logs/route.ts   # GET only
scripts/audit-export.ts              # operator CLI export (no HTTP mutation)
```

## 4. Detailed Data Model

### 4.1 `audit_logs` (owned by this LLD)

| Column | Type | Null | Constraint / default | Notes |
|---|---|---|---|---|
| `id` | TEXT | no | `PRIMARY KEY` | UUIDv7, time-sortable |
| `actor_id` | TEXT | yes | FK `user(id)` `ON DELETE RESTRICT`; CHECK below | Null only for scheduled system events |
| `action` | TEXT | no | CHECK format, `length <= 64` | Exact membership in the TS union |
| `entity_type` | TEXT | no | CHECK format, `length <= 64` | Exact membership in the TS union |
| `entity_id` | TEXT | no | CHECK `length BETWEEN 1 AND 128` | Polymorphic; not an FK |
| `base_id` | TEXT | yes | FK `bases(id)` `ON DELETE RESTRICT` | Null = global action |
| `before_json` | TEXT | yes | CHECK `before_json IS NULL OR json_valid(before_json)` | Redacted, bounded snapshot |
| `after_json` | TEXT | yes | CHECK `after_json IS NULL OR json_valid(after_json)` | Redacted, bounded snapshot |
| `correlation_id` | TEXT | no | CHECK `length BETWEEN 1 AND 128` | `requestId` (`req_…`) or job ID (`job_…`) |
| `ip_address` | TEXT | yes | CHECK `length <= 45` | Normalized IPv4/IPv6; null if unknown |
| `user_agent` | TEXT | yes | CHECK `length <= 512` | Truncated; null if unknown |
| `created_at` | TEXT | no | ISO-8601 UTC; default `strftime('%Y-%m-%dT%H:%M:%fZ','now')` | Supplied by the service for determinism |

Table-level CHECKs:

```text
CHECK (actor_id IS NOT NULL OR action = 'RECONCILIATION_RUN')
CHECK (before_json IS NOT NULL OR after_json IS NOT NULL)
CHECK (action GLOB '[A-Z][A-Z0-9]*_[A-Z][A-Z0-9_]*')
CHECK (entity_type GLOB '[A-Z][A-Z0-9_]*')
```

There is no `updated_at`, no soft-delete column and no cascade from `user` or `bases`: referenced principals and bases deactivate, never disappear (HLD §4.5).

### 4.2 Indexes

| Index | Columns | Serves |
|---|---|---|
| `idx_audit_logs_entity` | `(entity_type, entity_id, created_at)` | Entity history |
| `idx_audit_logs_actor` | `(actor_id, created_at)` | Actor history |
| `idx_audit_logs_base` | `(base_id, created_at)` | Base-scoped read (Commander) |
| `idx_audit_logs_action` | `(action, created_at)` | Action filter |
| `idx_audit_logs_correlation` | `(correlation_id)` | Request-to-audit tracing |

### 4.3 Immutability Triggers

```sql
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
-- audit_logs_no_delete is identical on BEFORE DELETE
```

Enforcement layers: (1) the repository exposes only plain `INSERT` and a read query; (2) triggers abort `UPDATE`/`DELETE` even for a bug or ad-hoc SQL; (3) the SQLite file is accessible only to the application service account (OS ACL), with no production SQL console; (4) backups and exports live in separate encrypted storage. SQLite has no table-level `GRANT`, so a filesystem-level attacker is countered by backups and, later, hash chaining, not by triggers alone. On a future PostgreSQL move, the application role gets `INSERT`/`SELECT` only on `audit_logs`.

## 5. Domain Rules and Invariants

### 5.1 Invariants

- **AUD-1 Single write path, append-only.** Only `AuditService.record()` inserts; no update or delete path exists in code, API or jobs.
- **AUD-2 Same transaction.** Audit rows commit or roll back with the business change. A committed purchase has its audit row; a rolled-back one leaves no false trail.
- **AUD-3 Actor from session.** `actor_id` comes from the authenticated request context, never a request body. Admin actions are attributed to the Admin.
- **AUD-4 Base from the entity.** `base_id` comes from the loaded business entity or the transition's authorized base, never a client field.
- **AUD-5 No secrets.** Snapshots never contain password hashes, session/CSRF tokens, cookies, authorization headers, API keys or encryption keys.
- **AUD-6 Bounded snapshots.** Each snapshot is a small explicit projection (≤ 8 KiB), never a raw ORM row or request object.
- **AUD-7 Correlation.** Every row has a non-empty `correlation_id` equal to the originating request ID (or a job ID).
- **AUD-8 Scoped reads.** Audit reads are filtered by base scope in SQL, not after fetching.
- **AUD-9 One fact per row.** A request changing several facts (role change plus deactivation) emits several rows sharing `correlation_id`.
- **AUD-10 Retry safety.** An idempotent replay returns the stored response and writes no second audit row.

### 5.2 Event Catalog

`base_id` attribution: transfer create/update/cancel/dispatch/reverse use the **source** base; receive uses the **destination**; purchase, assignment, expenditure and adjustment use their document base; base events use the affected base; user, access, session, equipment-catalog and reconciliation events use `NULL` (global).

| Action | `entity_type` | Snapshot (`before` → `after`) |
|---|---|---|
| `PURCHASE_CREATED` | `PURCHASE` | `null` → `{status, purchaseDate, reference, items[]}` |
| `TRANSFER_CREATED` | `TRANSFER` | `null` → `{status:"DRAFT", sourceBaseId, destinationBaseId, items[]}` |
| `TRANSFER_UPDATED` | `TRANSFER` | changed draft fields only |
| `TRANSFER_DISPATCHED` | `TRANSFER` | `{status:"DRAFT"}` → `{status:"DISPATCHED", dispatchedAt, movements[]}` |
| `TRANSFER_RECEIVED` | `TRANSFER` | `{status:"DISPATCHED"}` → `{status:"RECEIVED", receivedAt, movements[]}` |
| `TRANSFER_CANCELLED` | `TRANSFER` | `{status:"DRAFT"}` → `{status:"CANCELLED", cancelledAt}` |
| `TRANSFER_REVERSED` | `TRANSFER` | `{status:"DISPATCHED"}` → `{status:"REVERSED", reversedAt, compensatingMovements[]}` |
| `ASSIGNMENT_CREATED` | `ASSIGNMENT` | `null` → `{assigneeName, serviceNumber, items[]}` |
| `ASSIGNMENT_RETURNED` | `ASSIGNMENT` | per-item returned quantities → after quantities plus assignment status |
| `EXPENDITURE_RECORDED` | `EXPENDITURE` | `null` → `{reason, items[], assignmentId?}` |
| `ADJUSTMENT_POSTED` | `ADJUSTMENT` | `null` → `{equipmentTypeId, quantityDelta, reason}` |
| `RECONCILIATION_RUN` | `RECONCILIATION` | `null` → `{trigger:"MANUAL"|"SCHEDULED", driftCount, repairedCount}` |
| `USER_CREATED` | `USER` | `null` → `{email, role, isActive}` |
| `USER_UPDATED` | `USER` | changed profile fields only |
| `USER_DEACTIVATED` | `USER` | `{isActive:true}` → `{isActive:false}` |
| `USER_ROLE_CHANGED` | `USER` | `{role}` → `{role}` |
| `BASE_ACCESS_GRANTED` | `USER_BASE_ACCESS` | `null` → `{userId, baseId}` |
| `BASE_ACCESS_REVOKED` | `USER_BASE_ACCESS` | `{userId, baseId}` → `null` |
| `SESSIONS_REVOKED` | `USER` | `null` → `{reason, sessionCount}` |
| `BASE_CREATED` | `BASE` | `null` → `{code, name, isActive}` |
| `BASE_UPDATED` | `BASE` | changed fields only |
| `EQUIPMENT_TYPE_CREATED` | `EQUIPMENT_TYPE` | `null` → `{name, category, trackingMode, unitOfMeasure}` |
| `EQUIPMENT_TYPE_UPDATED` | `EQUIPMENT_TYPE` | changed fields only |

For `BASE_ACCESS_*`, `entity_id` is the target user ID and the base is inside the snapshot; `base_id` stays `NULL` because access administration is global. For `USER_*` and `SESSIONS_REVOKED`, `entity_id` is the target user. `RECONCILIATION_RUN.entity_id` is the run ID.

Producers use exactly these `entity_type` values, UPPER_SNAKE_CASE: `BASE`, `EQUIPMENT_TYPE`, `RECONCILIATION`, `ADJUSTMENT`, and the rest of the `AuditEntityType` union. No variants or lowercase forms. `RECONCILIATION_RUN`'s snapshot `trigger` is exactly `MANUAL` or `SCHEDULED`. `SESSIONS_REVOKED`'s snapshot is exactly `{ reason, sessionCount }`.

### 5.3 Before/After Capture

- Callers build snapshots from explicit field maps. Dispatch, for example, captures `{status:"DRAFT"}` before and `{status:"DISPATCHED", dispatchedAt, movements:[{equipmentTypeId, quantity}]}` after.
- Created events use `before = null`; transitions capture the status and changed quantities/dates; updates capture changed fields plus stable identifiers.
- Snapshots are JSON objects at the top level, never arrays or scalars. Wrap lists as `{items:[...]}`.
- `after` is required for creation and transition events; `before` is required when something was replaced or removed.
- Snapshots come from the same in-transaction values as the business write, so they cannot describe an uncommitted state.

### 5.4 Redaction and Bounds

`audit.redact.ts` applies a deny-list on normalized keys (`password`, `passwordHash`, `token`, `sessionToken`, `accessToken`, `refreshToken`, `secret`, `apiKey`, `authorization`, `cookie`, `setCookie`, `credential`, `privateKey`, `idempotencyKey`) and replaces values with `"[REDACTED]"` at any depth. Callers still must not pass secret-bearing objects; redaction is the second line of defense.

Deterministic bounds: depth 6, 100 array items, 2048 characters per string, 8 KiB per serialized snapshot. Strings truncate with `…[TRUNCATED]`, excess array items become `"[OMITTED n ITEMS]"`, and a snapshot still over 8 KiB becomes `{_truncated:true, _bytes:<n>, _keys:[...]}` plus a counter increment. Truncation never drops the audit row; it preserves the fact that the action occurred.

### 5.5 Correlation and Lifecycle

`correlation_id = requestId` for HTTP events, `job_<uuid>` for scheduled/CLI jobs; the same value tags diagnostic logs. Rows are never deleted from the live database: backups protect them from loss, and export/archive serves retention and external review (§11.4). There is no import path into `audit_logs`.

## 6. Service Interfaces

`Tx` is the branded transaction handle from `01-platform-foundation.md` (opened by `withTransaction`), wrapping a `better-sqlite3` transaction opened with `BEGIN IMMEDIATE`.

```ts
// Exact action members are the §5.2 catalog; a satisfies check keeps union and catalog in sync.
export type AuditAction =
  | "PURCHASE_CREATED"
  | "TRANSFER_CREATED" | "TRANSFER_UPDATED" | "TRANSFER_DISPATCHED" | "TRANSFER_RECEIVED"
  | "TRANSFER_CANCELLED" | "TRANSFER_REVERSED" | "ASSIGNMENT_CREATED" | "ASSIGNMENT_RETURNED"
  | "EXPENDITURE_RECORDED" | "ADJUSTMENT_POSTED" | "RECONCILIATION_RUN"
  | "USER_CREATED" | "USER_UPDATED" | "USER_DEACTIVATED" | "USER_ROLE_CHANGED"
  | "BASE_ACCESS_GRANTED" | "BASE_ACCESS_REVOKED" | "SESSIONS_REVOKED"
  | "BASE_CREATED" | "BASE_UPDATED" | "EQUIPMENT_TYPE_CREATED" | "EQUIPMENT_TYPE_UPDATED";

export type AuditEntityType =
  | "PURCHASE" | "TRANSFER" | "ASSIGNMENT" | "EXPENDITURE" | "ADJUSTMENT"
  | "RECONCILIATION" | "USER" | "USER_BASE_ACCESS" | "BASE" | "EQUIPMENT_TYPE";

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonSnapshot = { [key: string]: JsonValue };

export interface AuditContext {
  actorId: string | null; correlationId: string;   // actor null only for system jobs
  ipAddress: string | null; userAgent: string | null;
}

export interface AuditEvent {
  actorId: string | null; action: AuditAction;
  entityType: AuditEntityType; entityId: string; baseId: string | null;
  before: JsonSnapshot | null; after: JsonSnapshot | null;
  correlationId: string; ipAddress: string | null; userAgent: string | null;
}

export interface AuditService {
  /** Inserts one audit row inside the caller's transaction. Throws if tx is not active. */
  record(tx: Tx, event: AuditEvent): void;
}

export function buildAuditEvent(
  ctx: AuditContext,
  fields: Pick<AuditEvent, "action" | "entityType" | "entityId" | "baseId" | "before" | "after">,
): AuditEvent;

// Read side: findPage(tx, query, scope) -> { rows: AuditLogRow[], total }
// AuditQuery = { page, pageSize, entityType?, entityId?, actorId?, baseId?, action?, from?, to?, order? }
// AuditScope = BaseScope from 02: { kind: "all" } | { kind: "in", baseIds }; AuditLogRow maps to the §7.1 DTO.
```

Callers MUST build events with `buildAuditEvent(ctx, fields)` and pass `before`/`after` by name. Positional arguments and `beforeJson`/`afterJson` keys are not accepted. The API field names are `before`/`after`; the storage columns are `before_json`/`after_json`, serialized only inside `record()`.

## 7. API Endpoints

### 7.1 `GET /api/v1/audit-logs`

Auth: session required; `requirePermission("audit:read")`; base scope applied. Response `Cache-Control: private, no-store`.

Strict Zod query schema (unknown fields rejected):

| Param | Type | Rules |
|---|---|---|
| `page` | integer | ≥ 1, default 1 |
| `pageSize` | integer | 1–100, default 25 |
| `entityType` | enum | one of `AuditEntityType` |
| `entityId` | string | 1–128 chars |
| `actorId` | string | 1–128 chars |
| `baseId` | string | must be in caller scope, else 404 |
| `action` | enum | one of `AuditAction` |
| `from` | date | `YYYY-MM-DD`, inclusive, UTC |
| `to` | date | `YYYY-MM-DD`, exclusive, UTC; must be after `from` |
| `order` | enum | `asc` \| `desc`, default `desc` on `created_at` |

Example: `GET /api/v1/audit-logs?baseId=0193c3…&action=TRANSFER_RECEIVED&from=2026-12-01&to=2027-01-01`

```json
200 OK
{
  "data": [{
    "id": "0193a1d0-7c2e-7b31-9a44-3f0e2b6c1d55", "actorId": "0193aa10-5f6b-7c02-8d11-0a9b7e4c2f10",
    "actorName": "Maj. A. Okoye", "action": "TRANSFER_RECEIVED", "entityType": "TRANSFER",
    "entityId": "0193b2c4-1e8f-7a20-b9d3-7c5e4a1f0b22", "baseId": "0193c3e8-2a4d-7f10-8c6b-1d9e0a3b5c44",
    "before": { "status": "DISPATCHED" },
    "after": { "status": "RECEIVED", "receivedAt": "2026-12-18T09:14:03Z",
               "movements": [{ "equipmentTypeId": "0193d4f2-…", "quantity": 40 }] },
    "correlationId": "req_0193a1d1b2c47d0e8f3a5b6c7d8e9f01", "ipAddress": "203.0.113.7",
    "userAgent": "Mozilla/5.0 …", "createdAt": "2026-12-18T09:14:03Z"
  }],
  "meta": { "page": 1, "pageSize": 25, "total": 132 }
}
```

`before`/`after` are the parsed `before_json`/`after_json` values. `actorName` is resolved at read time from `user`; accountability rests on the immutable `actorId`, so a rename changes the display, not the identity. No actor email is returned.

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Bad enum, `pageSize > 100`, `to <= from`, malformed date |
| 401 | `UNAUTHENTICATED` | Missing/invalid session |
| 403 | `FORBIDDEN` | Lacks `audit:read` (Logistics Officer) |
| 404 | `NOT_FOUND` | `baseId` unknown or outside caller scope |
| 429 | `RATE_LIMITED` | Read limiter exceeded |
| 500 | `INTERNAL_ERROR` | Query failure or corrupt JSON payload |

There are **no** POST, PATCH or DELETE audit endpoints.

## 8. Transaction and Concurrency Design

`record()` never opens its own transaction. It joins the caller's `BEGIN IMMEDIATE` transaction so the business change and audit row are atomic.

```text
record(tx, event):
  assert tx.isActive                         # better-sqlite3 db.inTransaction === true
  assert event.correlationId.length in 1..128
  assert event.actorId != null OR event.action == "RECONCILIATION_RUN"
  assert event.before != null OR event.after != null
  beforeJson = event.before ? serialize(sanitize(event.before)) : null
  afterJson  = event.after  ? serialize(sanitize(event.after))  : null
  repository.insertAuditLog(tx, {
    id: newId(), actorId, action, entityType, entityId, baseId,
    beforeJson, afterJson, correlationId, ipAddress, userAgent,
    createdAt: systemClock.now().toISOString()   # 01 Clock; tests inject a fixed Clock
  })
```

- **Fail closed, roll back both ways.** Missing transaction, unknown action, invalid snapshot or constraint violation throws (constraint failures wrapped as `InternalError`, §10); a later business failure discards the audit insert, and an audit failure discards the business rows. There is no best-effort audit write; both directions are tested.
- **No nested transaction.** Only the passed handle is used; `BEGIN`/`COMMIT` are never called here. A caller without a transaction gets an error.
- **Concurrency.** The caller already holds SQLite's single write lock, so the insert is a short append. WAL readers never see uncommitted audit rows.
- **Idempotency.** LLD 01 replays stored responses for repeated `Idempotency-Key` requests, so a retry writes no second audit row. The enclosing command is the idempotent unit.
- **Scheduled/CLI work** (nightly reconciliation, export) opens its own transaction and supplies `job_<uuid>` from `newId()`.

## 9. Authorization

### 9.1 Read API

`ADMIN`: `audit:read`, all rows including global (`base_id IS NULL`). `BASE_COMMANDER`: `audit:read`, rows within their resolved base scope (`baseScopeFilter(ctx)`). `LOGISTICS_OFFICER`: no permission → 403 `FORBIDDEN`.

```text
scope = baseScopeFilter(ctx)        # 02: { kind: "all" } | { kind: "in", baseIds }
if role == LOGISTICS_OFFICER: throw Forbidden
if query.baseId is present:
    if base missing or (scope.kind == "in" and query.baseId not in scope.baseIds): throw NotFound
else if scope.kind == "in":
    WHERE base_id IN (:scope.baseIds)    # empty baseIds compiles to WHERE 1 = 0
```

Global rows are invisible to Commanders by construction; only Admin sees them. A Commander's transfer history shows events attributed to their base (source for dispatch/cancel, destination for receipt), while the full cross-base trail is Admin-only. `baseId` outside scope returns 404, never 403.

### 9.2 Write Path

`AuditService` makes no authorization decisions; the calling service has already authorized the operation and checked base scope. The actor comes from the session context and the base from the loaded entity, so a client cannot forge either. Audit reads are read-only; there is no write API.

## 10. Error Handling

| Condition | Behavior | Client sees |
|---|---|---|
| Invalid query parameter | Zod rejects before querying | 400 `VALIDATION_ERROR` with field details |
| No/invalid session | `requireAuth` throws | 401 `UNAUTHENTICATED` |
| Logistics Officer calls the endpoint | `requirePermission` throws | 403 `FORBIDDEN` |
| `baseId` filter out of scope or unknown | Scope check throws | 404 `NOT_FOUND` |
| Audit insert fails (FK, CHECK, trigger, I/O) | `record()` catches the error, wraps it in `InternalError`; business tx rolls back | 500 `INTERNAL_ERROR` with `requestId` |
| Snapshot cannot serialize / is not an object | `AuditSnapshotError`; tx rolls back | 500 `INTERNAL_ERROR` |
| Stored JSON unparsable | Logged with row ID; never guessed | 500 `INTERNAL_ERROR`, alert |
| Rate limit | Middleware rejects | 429 `RATE_LIMITED` |

`record()` wraps every audit insert failure in `InternalError` on purpose. LLD 01 maps SQLite `SQLITE_CONSTRAINT_*` to 409 `CONFLICT`, but a failed audit insert means the audit trail is broken: a server fault, not a client conflict. It must surface as 500 `INTERNAL_ERROR`.

Errors use `{ error: { code, message, details }, requestId }`. SQLite messages, trigger text and stack traces are logged, never returned. There is no `CONFLICT` or `INVALID_TRANSITION` case for this module.

## 11. Observability and Audit

### 11.1 Correlation Flow

```text
HTTP request → LLD 01 apiRoute creates requestId (newRequestId(): req_ + 32 lowercase hex of a UUIDv7)
             → context { actorId, requestId, ip, userAgent } → business service
             → AuditService.record(correlationId = requestId) → Pino lines with same requestId
```

An investigator takes an audit row's `correlation_id`, filters diagnostic logs for the request timeline, and filters `audit_logs` for every row that request produced.

### 11.2 Diagnostic Logging (owned by LLD 01)

- Metadata only: `audit.written { requestId, action, entityType, entityId }` is emitted by the **calling route or service after the transaction commits**, never by `record()` and never inside the transaction (LLD 01 has no post-commit hook). Read API logs method, path, status, duration and `requestId`.
- On failure: `audit.write_failed { requestId, action, error }`; snapshots and secrets are never logged.
- Metrics: `audit_events_total{action}`, `audit_write_errors_total`, `audit_query_duration_ms`, `audit_snapshot_truncated_total`.
- Alerts: any audit write error (the business operation was rolled back), repeated read-API 5xx, reconciliation drift.
- Audit content is not copied into logs. Operators see telemetry; audit payloads are reachable only through the authorized read API or the database file itself.

### 11.3 Retention, Export and Archive

- **Retention:** audit rows are kept for the life of the system (HLD §8.3). No deletion job, TTL or removal API. Diagnostic logs are separate, retained 14–30 days at the log drain.
- **Export:** `scripts/audit-export.ts` is an operator CLI, not an HTTP endpoint. It uses a read-only connection (or restored backup), reuses the query repository with `ALL` scope, filters by date/action/base, and writes JSONL or CSV plus a manifest `{ rowCount, minId, maxId, from, to, sha256 }`. Output is encrypted at rest and stored with the backup class of storage. Export never mutates the database.
- **Archive and restore:** periodic exports (for example annual) satisfy records-retention and external review without pruning; there is no import path into `audit_logs`. If a legal policy ever requires removing online rows, that is a separate approved offline procedure on a verified backup copy, never an application feature. Database backups protect the table; restore drills verify audit rows survive.

## 12. Test Plan

Integration tests use a real migrated SQLite database. Because `audit_logs` cannot be truncated (triggers reject DELETE), each suite uses a **fresh database file** with fixed IDs; other tables may be truncated. Immutability tests run in a dedicated suite against a seeded database.

| # | Case | Setup | Expected |
|---|---|---|---|
| 1 | Audit commits with the business change | Record a purchase successfully | Purchase, movement, balance and exactly one `PURCHASE_CREATED` row exist |
| 2 | Rollback leaves no audit row | Force failure after `record()` (e.g. balance CHECK violation) | No purchase, no movement, no audit row |
| 3 | Audit failure rolls back business rows | Make the audit insert fail (invalid actor FK or forced abort) | No purchase or movement; response 500 with `requestId` |
| 4 | Update and delete rejected | `UPDATE audit_logs …`; `DELETE FROM audit_logs` | Both abort with `audit_logs is append-only` |
| 5 | No mutation path in code | Repository surface / type check | Only `insertAuditLog` and `findAuditLogPage` exist |
| 6 | Redaction | Snapshot with nested `passwordHash`, `token`, `authorization`, `cookie` | All `[REDACTED]`; stored JSON has no secret values |
| 7 | Snapshot bounds | 500-item array, 10 KiB string, deep object | Truncation markers; valid JSON; row still written |
| 8 | Commander scope | Rows for base A, base B, and a global row; Commander has A | Only base A rows; total counts only A |
| 9 | Admin scope | Same fixture | All rows, including global |
| 10 | Logistics denied | Logistics Officer calls endpoint | 403 `FORBIDDEN` |
| 11 | Out-of-scope base filter | Commander asks `baseId=B` | 404 `NOT_FOUND`; no leakage |
| 12 | Filters | Fixed rows across actions, actors, dates | Each filter and combination returns the exact subset |
| 13 | Half-open dates | Rows at `2026-12-31T23:59:59Z` and `2027-01-01T00:00:00Z`, range `to=2027-01-01` | First included, second excluded |
| 14 | Correlation | Purchase with known `requestId` | Audit `correlation_id` equals it |
| 15 | Idempotent retry | Same `Idempotency-Key` and payload twice | One purchase and one audit row; second response replayed |
| 16 | Actor and FK constraints | `actor_id = NULL` with a non-reconciliation action; unknown actor/base | CHECK and FK reject |
| 17 | Concurrent reader | Reader during an uncommitted business transaction | Neither business rows nor audit rows visible |

## 13. Open Questions and Deviations

**Open questions**

1. **System actor representation.** Scheduled reconciliation uses `actor_id = NULL`. If more system actions appear, introduce an explicit `SYSTEM` principal rather than widening the null rule.
2. **Hash chaining.** HLD §14 lists an optional `prevHash` chain. It strengthens tamper evidence but changes the insert path and tooling; not in this phase.
3. **Archive cadence and export surface.** "Life of system" retention is fixed; the export interval (annual?) and storage tier are operational policy. Export is CLI-only today; a future Admin-only `GET /api/v1/audit-logs/export` needs streaming, rate limits and an HLD endpoint update.
4. **`INSERT OR REPLACE` hardening.** With `PRAGMA recursive_triggers = OFF`, REPLACE conflict resolution can delete a row without firing the delete trigger. The repository uses plain `INSERT`, but `01-platform-foundation.md` should enable `recursive_triggers` or a lint rule should forbid REPLACE/UPSERT on `audit_logs`.

**Deviations**

```text
DEVIATION: audit_logs.actor_id is nullable, but only for action RECONCILIATION_RUN.
HLD reference: §4.4 (AuditLog actor FK), §8.1 (actorId = user who performed the action), §11.6 (nightly scheduled reconciliation).
Rationale: The nightly scheduler has no authenticated user. Inventing a system user with an Admin role would pollute RBAC, user lists and the last-admin guard. Manual reconciliation runs still record the triggering Admin.
Impact: The read API renders a null actor as "System"; LLD 02 does not need a system role.
```

```text
DEVIATION: audit_logs.action and entity_type use format CHECK constraints (UPPER_SNAKE_CASE pattern) rather than a membership CHECK listing every enum value.
HLD reference: §8.2 (event catalog); contract §4 (enumerations as TEXT with CHECK plus a TypeScript union).
Rationale: The event catalog is expected to grow. A membership CHECK would force a full rebuild of the append-only audit table for every new action, exactly the operation this table must never need. Exact membership is enforced by the TypeScript union and Zod at the single write path.
Impact: None for other LLDs; this module owns the table and the write path.
```
