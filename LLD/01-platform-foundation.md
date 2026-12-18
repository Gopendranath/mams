# LLD 01: Platform Foundation

| | |
|---|---|
| **Scope** | Bootstrap, runtime, environment, SQLite/Drizzle, migrations, transactions, errors, request IDs, logging, idempotency, API helpers, health, shutdown, testing, CI |
| **Owns** | `idempotency_keys` |
| **Depends on** | `../HLD.md`, `00-architecture-contract.md` |
| **Referenced by** | Every other LLD |

## 1. Purpose and Scope

This LLD defines the foundation every module builds on. It is normative for cross-cutting conventions: application boot, database connection and transactions, error-to-HTTP mapping, request identity and logging, idempotent writes, shared API helpers, health, shutdown, testing and CI.

In scope: Next.js App Router bootstrap and `(auth)`/`(app)` route groups; Node runtime configuration; environment schema and fail-fast startup validation; SQLite connection singleton with PRAGMAs; Drizzle ORM and the migration workflow (Drizzle Kit plus Better Auth CLI-defined schema); the `BEGIN IMMEDIATE` write and `BEGIN DEFERRED` read transaction helpers; domain error taxonomy; request IDs and structured logging; the `idempotency_keys` table, repository and service; validation, envelopes, pagination and filter helpers; `GET /api/health`; graceful shutdown; Vitest against a real test database; CI.

Out of scope, owned elsewhere: Better Auth configuration, sessions, middleware logic, permissions and guards (`02-authentication-and-rbac.md`); business tables and services (`03`–`09`); deployment, hosting and release procedure (undecided, out of scope); React UI beyond route-group shells.

## 2. Context and Dependencies (HLD traceability)

Traceability: bootstrap and route groups → HLD 3.2, ADR-1, contract 3; Node runtime → HLD 9.3, contract 2; environment and secrets → HLD 11.3, 10, 12; SQLite, PRAGMAs, Drizzle and migrations → HLD 4, 4.8, 9.2, 11.4, ADR-5, contract 10; `BEGIN IMMEDIATE` → HLD 4.8, 5.8, contract 10; errors and API conventions → HLD 7.1, 7.4, 9.1, contract 9; request IDs, logs and health → HLD 8.4, 9.1, 11.6; idempotency → HLD 7.5, 5.5, 4.3; shutdown → HLD 9.1, 11.6; testing and CI → HLD 9.1, contract 12.

Downstream: `02-authentication-and-rbac.md` consumes `apiRoute`, `RequestContext`, the `AppError` subclasses, env and the DB singleton; `04-inventory-ledger.md` consumes `withTransaction`/`Tx`; `05`–`07` consume `idempotent()`; `09-audit-logging.md` consumes the request ID as `correlationId`. Deployment consumes `db:migrate` and shutdown behavior when a hosting target is chosen.

## 3. Module Layout

### 3.1 Files and folders

```text
next.config.ts  drizzle.config.ts  vitest.config.ts  .env.example  .nvmrc
package.json  tsconfig.json  biome.json  .github/workflows/ci.yml
drizzle/migrations/            # generated + custom SQL; meta/_journal.json committed
data/                          # gitignored SQLite files (dev, test)
src/
  instrumentation.ts           # Node-only startup: env validation, shutdown handlers
  middleware.ts                # route protection hook; cookie check only (LLD 02)
  app/
    layout.tsx  globals.css
    (auth)/layout.tsx  (auth)/sign-in/page.tsx
    (app)/layout.tsx  (app)/dashboard|inventory|purchases|transfers|assignments|expenditures|admin|audit/...
    api/auth/[...all]/route.ts  # Better Auth mount (LLD 02)
    api/health/route.ts        # this LLD
    api/v1/<resource>/route.ts # business modules
  lib/  env.ts  errors.ts  api.ts  http.ts  validation.ts
        pagination.ts  filters.ts  ids.ts  clock.ts  logger.ts  shutdown.ts
  server/
    db/  client.ts  tx.ts  migrate.ts  seed.ts
         schema/index.ts  schema/platform.ts  schema/auth.generated.ts  # auth: LLD 02
    modules/platform/idempotency/  repository.ts  service.ts  types.ts  idempotency.test.ts
    auth/  authorization/      # LLD 02
  components/ui/  components/<domain>/
tests/  setup/env.ts  setup/db.ts  helpers/db.ts  helpers/factories.ts
```

### 3.2 Node runtime configuration

- Node major is **26** (current LTS): `.nvmrc` contains `26`, `package.json` declares `"engines": { "node": ">=26 <27" }`, and CI and local development both run Node 26.
- Every route handler touching the database or Better Auth declares `export const runtime = 'nodejs'` (explicit, even though Node is the route-handler default) and `export const dynamic = 'force-dynamic'`. `next build` must not open the database: `getDb()` is lazy and no module connects at import time; CI builds with placeholder env values.
- No Edge runtime in the application. Middleware stays edge-safe (cookies only); it and client bundles never import `better-sqlite3`, `drizzle-orm/better-sqlite3`, `env.ts` or filesystem modules. `src/lib/env.ts` and `src/server/db/client.ts` import `server-only`.
- `next.config.ts`: `serverExternalPackages: ['better-sqlite3']` (native addon must not be bundled), `poweredByHeader: false`, `reactStrictMode: true`.
- Process runs with `TZ=UTC`; code uses UTC accessors only. Business dates are UTC calendar days (contract 4).

### 3.3 Route groups

| Group | Layout | Contents | Data loading |
|---|---|---|---|
| `(auth)` | Centered card shell | `sign-in` | Client form to Better Auth |
| `(app)` | Authenticated shell (navigation, header) | All business pages, `admin`, `audit` | Server components through the authorization layer (LLD 02) |

Layouts may check the session for rendering UX, but they are never an authorization boundary (HLD 6.5); `/api/v1` handlers are authoritative. `middleware.ts` (or its framework successor) only redirects unauthenticated page requests; its logic belongs to `02-authentication-and-rbac.md`.

## 4. Detailed Data Model

### 4.1 `idempotency_keys` (owned by this LLD)

One row per completed idempotent command; immutable after commit except expiry deletion.

| Column | Type | Null | Constraints / notes |
|---|---|---|---|
| `id` | TEXT | no | `PRIMARY KEY`; UUIDv7 |
| `user_id` | TEXT | no | `REFERENCES "user"("id") ON DELETE CASCADE`; actor from the session |
| `endpoint` | TEXT | no | `CHECK (length(endpoint) BETWEEN 1 AND 512)`; `"<METHOD> <pathname>"`, no query string |
| `key` | TEXT | no | `CHECK (length(key) BETWEEN 1 AND 255)`; raw `Idempotency-Key` value |
| `request_hash` | TEXT | no | `CHECK (length(request_hash) = 64)`; lowercase SHA-256 hex |
| `status_code` | INTEGER | no | `CHECK (status_code BETWEEN 200 AND 299)`; only successful results are stored |
| `response_body` | TEXT | no | Exact JSON text returned; empty string for `204` |
| `request_id` | TEXT | no | Request ID of the original request, for correlation |
| `created_at` | TEXT | no | ISO-8601 UTC, fixed width (`toISOString()`) |
| `expires_at` | TEXT | no | `created_at + IDEMPOTENCY_TTL_DAYS`; fixed width so string order is time order |

Indexes: `idempotency_keys_user_endpoint_key_uq` `UNIQUE (user_id, endpoint, key)` for retry lookup and the concurrency guard; `idempotency_keys_expires_at_idx` `(expires_at)` for retention pruning.

Invariants: a row exists only for a committed 2xx command (no visible in-progress state); the scope is `(user_id, endpoint, key)`, never global; expired rows are logically absent and deleted lazily or by the retention job; the table is operational data, not audit data (accountability lives in `audit_logs`, LLD 09).

### 4.2 Environment schema

| Variable | Required | Default | Validation | Consumer |
|---|---|---|---|---|
| `NODE_ENV` | no | `development` | `development \| test \| production` | All |
| `DATABASE_PATH` | no | `./data/dev.db` | Non-empty; relative values resolve from the working directory in every environment; the DB client creates the parent directory | DB client, Drizzle Kit, scripts |
| `BETTER_AUTH_SECRET` | yes | none | Min 32 chars; never logged | LLD 02 |
| `BETTER_AUTH_URL` | yes | `http://localhost:3000` (dev/test) | Absolute http(s) URL; trailing slash normalized | LLD 02, origin check |
| `LOG_LEVEL` | no | `info` (`silent` in test) | `fatal \| error \| warn \| info \| debug \| trace \| silent` | Logger |
| `IDEMPOTENCY_TTL_DAYS` | no | `30` | Integer 1–365 | Idempotency service |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | no | none | Both or neither; email format; password min 12 chars | `seed:admin` (LLD 02) |

`loadEnv()` uses a strict Zod schema plus a cross-field refinement for the admin pair. Failure throws `EnvValidationError` naming variables and reasons only, never values. Validation runs once in `instrumentation.ts` (Node runtime), in `drizzle.config.ts`, in seed/migrate scripts and in tests. Code outside `src/lib/env.ts` must not read `process.env` (Biome rule / module boundary).

### 4.3 SQLite connection

PRAGMAs: `foreign_keys = ON` (every open; HLD 4.2), `journal_mode = WAL` (once; HLD 4.8, 9.2), `synchronous = FULL` (every open; audit-grade durability), `busy_timeout = 5000` (every open; absorbs brief writer contention, HLD 9.2).

Open sequence: resolve `DATABASE_PATH`; in production assert the parent directory exists (fail fast rather than create a file in a read-only container), in dev/test create it; `new Database(path)`; apply PRAGMAs; wrap with `drizzle(sqlite, { schema })`. In non-production the instance is cached on `globalThis` so hot reload never opens a second connection. `closeDb()` is idempotent.

### 4.4 Drizzle schema and migrations

- One aggregate `src/server/db/schema/index.ts` re-exports every module fragment. Each fragment is owned by its LLD (`platform.ts` here; `auth.generated.ts` by LLD 02; catalog/inventory/purchases/transfers/assignments/audit by 03–09). The index exports the Better Auth fragment first so the first migration creates `user` before referencing tables.
- Conventions: explicit snake_case names; `TEXT` UUIDv7 primary keys; enums as `TEXT` with a TS union plus database `CHECK`; booleans as `INTEGER` (`mode: 'boolean'`); fixed-width ISO UTC `TEXT` timestamps; foreign keys with explicit `onDelete`.
- `drizzle.config.ts`: `dialect: 'sqlite'`, `schema: './src/server/db/schema/index.ts'`, `out: './drizzle/migrations'`, `dbCredentials.url = DATABASE_PATH`, `strict: true`, `verbose: true`; loads `.env.local` through the env module.
- Better Auth core tables are generated by its CLI into `auth.generated.ts` (LLD 02 owns content and the `auth:generate` script); never hand-edited.
- One linear, forward-only migration history for the whole database. Generated SQL and `meta/_journal.json` are committed. Custom SQL (triggers, partial indexes) is added with `drizzle-kit generate --custom`. `__drizzle_migrations` is framework-managed, not an application table.

## 5. Domain Rules and Invariants

1. **Process singletons.** `getEnv()` is the only reader of `process.env` (invalid configuration stops startup, naming variables but never values); application code uses `getDb()`, cached per process, while only scripts, migrations and tests open their own connection.
2. **Every write runs in `withTransaction`** (which opens `BEGIN IMMEDIATE`), with no network, filesystem, request-body logging or long computation between `BEGIN` and `COMMIT` (HLD 5.8). Direct `db.transaction` calls outside `tx.ts` and raw SQL writes outside a transaction are forbidden; the only exception is `withReadTransaction` (BEGIN DEFERRED) for read-only multi-query snapshots (§8.2).
3. **No nested transactions.** Nested business calls receive the existing `Tx`; `withTransaction` throws a programmer error when already inside one.
4. **Idempotency is per user, endpoint and key**, and the user comes from the session, never from a header or body.
5. **Only successful results persist, and replay is exact.** A domain error rolls back the key row too, so a corrected retry may proceed; a replay returns the stored status/body byte-for-byte with `Idempotency-Replayed: true`, runs no business logic and writes no rows.
6. **Post-expiry protection.** Document-creating stock commands persist `client_operation_id = toClientOperationId(userId, key)` under a single-column unique index, so a retry after the 30-day expiry is a `CONFLICT`, not a second document (HLD 7.5; §5.1).
7. **Typed errors only.** Handlers throw `AppError` subclasses; they never hand-build error envelopes.
8. **Request IDs are unique per request** and echoed in the response and every log line; logs carry no secrets or payloads (no cookies, authorization headers, passwords, tokens, bodies or query strings).
9. **UTC everywhere.** Fixed-width ISO timestamps; UTC calendar business dates; no local-time arithmetic.
10. **Migrations are forward-only**, applied by the release step while the app is stopped; the request path never migrates.
11. **Tests use real SQLite.** Integration tests run against a migrated file database; `better-sqlite3` is never mocked (contract 12).

Request pipeline for every `/api/v1` handler: `apiRoute` context → `requireAuth()` (LLD 02) → `requirePermission(ctx, permission)` and `requireBaseScope(ctx, baseId)` for base-bound routes (LLD 02) → Zod parsing of params/query/body → `idempotent()` for stock-affecting commands → service inside `withTransaction` → response helper → error mapping and access log.

### 5.1 `client_operation_id` convention (normative for LLDs 05–07)

- Only **document-creating** stock commands persist it: every command that creates a stock-affecting document adds `client_operation_id TEXT NOT NULL` to its header table with a single-column `UNIQUE (client_operation_id)`, valued by `toClientOperationId(userId, key)`.
- State-transition commands (dispatch, receive, reverse) persist no operation column. They rely on conditional `UPDATE ... WHERE status = <expected>` row-count guards (HLD 5.5) plus the `idempotency_keys` table, so a retry after expiry yields `INVALID_TRANSITION`, not double posting.
- No per-command columns (`dispatch_operation_id`, `receive_operation_id`, `reverse_operation_id` or similar); the one canonical column is the whole convention.
- Sibling LLDs own the columns; this LLD owns the naming rule and helper.

## 6. Service Interfaces

```ts
// lib/env.ts, lib/ids.ts, lib/clock.ts, lib/logger.ts
export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
export interface Env {
  NODE_ENV: NodeEnv; DATABASE_PATH: string; BETTER_AUTH_SECRET: string; BETTER_AUTH_URL: string;
  LOG_LEVEL: LogLevel; IDEMPOTENCY_TTL_DAYS: number; ADMIN_EMAIL?: string; ADMIN_PASSWORD?: string;
}
export class EnvValidationError extends Error {}
export function loadEnv(source?: NodeJS.ProcessEnv): Env; // pure; throws EnvValidationError
export function getEnv(): Env;                             // cached singleton
export function newId(): string;          // UUIDv7
export function newRequestId(): string;   // "req_" + 32 lowercase hex chars of a UUIDv7
export interface Clock { now(): Date; }
export const systemClock: Clock;
export interface Logger {
  (level: LogLevel, bindings: Record<string, unknown>, msg: string): void;
  child(bindings: Record<string, unknown>): Logger;
}
export function createLogger(bindings?: Record<string, unknown>): Logger;
```
```ts
// server/db/client.ts, server/db/tx.ts
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type * as schema from './schema';
export type Database = BetterSQLite3Database<typeof schema>;
export function getDb(): Database;
export function getSqlite(): import('better-sqlite3').Database; // PRAGMAs, backup, checkpoint, tests only
export function closeDb(): void; // idempotent
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
/** BEGIN IMMEDIATE, runs fn synchronously, commits; rolls back on throw; throws if already in a transaction. */
export function withTransaction<T>(fn: (tx: Tx) => T): T;
/** BEGIN DEFERRED, read-only snapshot for multi-query reads; same sync rules; throws if already in a transaction. */
export function withReadTransaction<T>(fn: (tx: Tx) => T): T;
```
```ts
// lib/errors.ts
export type ErrorCode = 'VALIDATION_ERROR' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND'
  | 'INVALID_TRANSITION' | 'INSUFFICIENT_STOCK' | 'CONFLICT' | 'IDEMPOTENCY_CONFLICT'
  | 'RATE_LIMITED' | 'INTERNAL_ERROR';
export class AppError extends Error {
  readonly code: ErrorCode; readonly httpStatus: number; readonly details?: Record<string, unknown>;
  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>);
}
export class ValidationError extends AppError {}         // 400
export class UnauthenticatedError extends AppError {}     // 401
export class ForbiddenError extends AppError {}           // 403
export class NotFoundError extends AppError {}            // 404
export class InvalidTransitionError extends AppError {}   // 409
export class InsufficientStockError extends AppError {}   // 409
export class ConflictError extends AppError {}            // 409
export class IdempotencyConflictError extends AppError {} // 422
export class RateLimitedError extends AppError {}         // 429
export class InternalError extends AppError {}            // 500
export function mapUnknownError(error: unknown): AppError;
```
```ts
// lib/http.ts, lib/api.ts
export interface RequestContext { requestId: string; logger: Logger; startedAt: number; release(): void; }
export type ApiHandler<P extends Record<string, string> = Record<string, string>> =
  (req: NextRequest, ctx: RequestContext, params: P) => Promise<Response>;
/** Adds request context, origin/content-type checks on mutations, error mapping and access logging. */
export function apiRoute<P extends Record<string, string> = Record<string, string>>(handler: ApiHandler<P>):
  (req: NextRequest, segment: { params: Promise<P> }) => Promise<Response>;
export function assertSameOrigin(req: NextRequest): void; // ForbiddenError on mismatch
export interface PageMeta { page: number; pageSize: number; total: number; }
export interface Paged<T> { items: T[]; meta: PageMeta; } // the only list payload type
export function resource<T>(body: T, status?: 200 | 201): Response;
export function collection<T>(items: T[], meta: PageMeta): Response;
export function metric<T>(data: T, meta?: Record<string, unknown>): Response;
export function empty(): Response; // 204
export function errorResponse(error: AppError, requestId: string): Response;
```
```ts
// lib/validation.ts, lib/pagination.ts, lib/filters.ts
export const MAX_JSON_BODY_BYTES = 1_048_576;
export function parseBody<S extends ZodType>(req: Request, schema: S): Promise<S['_output']>;
export function parseQuery<S extends ZodType>(url: URL, schema: S): S['_output'];
export function parseParams<S extends ZodType>(params: unknown, schema: S): S['_output'];
export const idSchema: ZodType<string>;           // UUID text
export const businessDateSchema: ZodType<string>; // YYYY-MM-DD, real calendar day
export const pageQuerySchema: ZodType<{ page: number; pageSize: number }>; // page >= 1; pageSize 1..100, default 25
export function pageMeta(total: number, query: { page: number; pageSize: number }): PageMeta;
export function dateRangeSchema(): ZodType<{ from?: string; to?: string }>; // from < to when both
export function sortSchema<F extends string>(fields: readonly F[]): ZodType<{ sort: F; order: 'asc' | 'desc' }>;
export function baseFilterSchema(): ZodType<{ baseId?: string; equipmentTypeId?: string; status?: string; q?: string }>;
```
```ts
// server/modules/platform/idempotency/{service,repository}.ts, lib/shutdown.ts
export interface CommandResult<T> { status: 200 | 201 | 204; body: T | null; }
export interface IdempotentInput { userId: string; requestBody: unknown; }
export function requireIdempotencyKey(req: Request): string; // ValidationError when missing/invalid
export function hashRequest(input: { method: string; pathname: string; body: unknown }): string;
export function toClientOperationId(userId: string, key: string): string;
/** Replays a stored 2xx response, or runs the command in one BEGIN IMMEDIATE transaction and stores the response in it. */
export function idempotent<T>(req: NextRequest, input: IdempotentInput,
  command: (tx: Tx) => CommandResult<T>): Promise<Response>;
export interface ShutdownCoordinator { readonly draining: boolean; track(): () => void; begin(reason: string): void; }
export function getShutdown(): ShutdownCoordinator;
export function installShutdownHandlers(options?: { graceMs?: number }): void; // default 10_000
```

## 7. API Endpoints

### 7.1 Cross-cutting API conventions (normative)

| Topic | Rule |
|---|---|
| Success bodies and status | Resource endpoints return the resource (`200`/`201`); collections and computed metrics return `{ "data": ..., "meta": ... }` (metric `meta` optional, period echo inside `data`, HLD 7.3); `204` for commands with no body. Only these plus the canonical errors in §10.1. |
| Error body | `{ "error": { "code": "...", "message": "...", "details": {} }, "requestId": "req_..." }`; `details` omitted when empty. |
| Headers | Request: `Content-Type: application/json` for bodies and `Idempotency-Key` on stock-affecting POSTs (§7.3). Response: `X-Request-Id` always, `Idempotency-Replayed: true` on replay, `Cache-Control: private, no-store` on all API responses. |
| Pagination | `page` (1-based, default 1), `pageSize` (default 25, max 100); `meta = { page, pageSize, total }`; list bodies are `Paged<T>` (§6). Ledger endpoints may add cursors in LLD 04. |
| Filters | `from`/`to` half-open `[from, to)` as `YYYY-MM-DD`, `baseId`, `equipmentTypeId`, `status`, `q` where applicable; unknown parameters rejected (`strict`). |
| Sorting | `sort`/`order` only over the endpoint's whitelist. |
| Body limit | 1 MiB JSON; larger payloads fail `VALIDATION_ERROR`. |
| Methods | No state change on `GET`; mutations are `POST`, `PATCH`, `PUT` or `DELETE`. |

### 7.2 `GET /api/health`

Public, unauthenticated, non-sensitive. Node runtime, `dynamic = 'force-dynamic'`, `Cache-Control: no-store`, no parameters or body.

`200` when the database answers, migrations are current and the process is not draining:

```json
{ "status": "ok", "db": "ok", "migrations": { "applied": 12, "expected": 12 },
  "uptimeSeconds": 842, "timestamp": "2026-12-18T09:14:03.123Z" }
```

`503` with the same shape (`status: "degraded"`, `db: "error"` or stale `migrations`) when a check fails. The body never includes `DATABASE_PATH`, SQL, error messages or stack traces; details go to logs under the request ID.

Algorithm: `SELECT 1`; count `__drizzle_migrations` (0 if absent); compare with the journal entry count cached at startup; `ok` only if `dbOk && applied === expected && !shuttingDown`. `applied > expected` is also degraded, with a message saying the database has migrations this binary does not know (the running build is older than the database).

### 7.3 Endpoint ownership

This LLD exposes only `/api/health`. `/api/auth/[...all]` belongs to `02-authentication-and-rbac.md`. All `/api/v1/*` routes belong to LLDs 02–09 and must use these conventions. `Idempotency-Key` is mandatory on: `POST /api/v1/purchases`, `POST /api/v1/transfers/{id}/dispatch`, `POST /api/v1/transfers/{id}/receive`, `POST /api/v1/transfers/{id}/reverse`, `POST /api/v1/assignments`, `POST /api/v1/assignments/{id}/return`, `POST /api/v1/expenditures`, `POST /api/v1/inventory/adjustments`.

## 8. Transaction and Concurrency Design

### 8.1 Connection lifecycle

One synchronous connection serializes writes in-process; WAL lets readers proceed concurrently (HLD 9.2). The singleton opens lazily and closes only on shutdown or test teardown. Scripts (`migrate`, `seed`) open and close their own connection.

### 8.2 `withTransaction` and `withReadTransaction`

```text
withTransaction(fn):
  if sqlite.inTransaction: throw ProgrammerError("nested transaction")
  t0 = performance.now()
  result = db.transaction(tx => {
    value = fn(tx)
    if value is Promise: throw ProgrammerError("callback must be synchronous")  // inside tx: rollback, no commit
    return value
  }, { behavior: 'immediate' })()      // BEGIN IMMEDIATE
  if elapsed(t0) > 250ms: log warn "db.tx.slow" { durationMs }
  return result

withReadTransaction(fn):
  if sqlite.inTransaction: throw ProgrammerError("nested transaction")
  return db.transaction(tx => {
    value = fn(tx)
    if value is Promise: throw ProgrammerError("callback must be synchronous")
    return value
  }, { behavior: 'deferred' })()       // BEGIN DEFERRED
```

The callback is synchronous (better-sqlite3 is synchronous), performs no network or filesystem I/O, and never calls either helper again; nested business calls receive `tx`. The Promise check runs inside the wrapped callback, before commit, so an async callback rolls back its synchronous part instead of committing it. Any throw rolls back everything. `withTransaction` is the only name for the write helper: modules and tests must not invent aliases such as `withImmediateTransaction` or `withTx`.

`withReadTransaction` is the only exception to §5 rule 2. Use it when a read-only operation runs several queries that must see one consistent snapshot: dashboard metrics, report totals, reconciliation read passes. `BEGIN DEFERRED` takes no write lock, so WAL readers never block the writer, and the snapshot is fixed at the first read. It must not write: no insert, update or delete inside it. Single-statement reads use `getDb()` directly. Single-writer SQLite plus `BEGIN IMMEDIATE` means read-check-write sequences cannot interleave with another writer (HLD 5.8, 9.2).

### 8.3 Idempotency

Client-visible states: `Lookup → Execute (absent/expired) | Replay (same hash) | Conflict (different hash)`; `Execute → Committed (row stored in the same tx) | Replay (unique violation, concurrent winner) | Failed (rollback)`.

```text
idempotent(req, { userId, requestBody }, command):
  key = requireIdempotencyKey(req)                    // 1..255 visible ASCII
  endpoint = `${req.method} ${pathname(req.url)}`
  hash = sha256hex(endpoint + "\n" + canonicalJson(requestBody ?? null))
  now = clock.now ISO; ttl = IDEMPOTENCY_TTL_DAYS

  existing = repo.find(getDb(), { userId, endpoint, key }, now)
  if existing is not expired:
    if existing.request_hash != hash: throw IdempotencyConflictError
    log info "idempotency.replayed" { originalRequestId: existing.request_id }
    return replay(existing)                          // stored status/body + Replayed header

  try:
    return withTransaction(tx =>
      current = repo.find(tx, scope, now)               // re-read inside the tx: `existing` may be stale
      if current is live:
        if current.request_hash != hash: throw IdempotencyConflictError
        return replay(current)                         // concurrent retry already stored a live row
      if current: repo.deleteByScope(tx, scope)         // delete only while it is still expired
      result = command(tx)                             // throws -> whole tx rolls back
      assert result.status in { 200, 201, 204 }
      repo.insert(tx, { id: newId(), scope, hash, status: result.status, body: serialize(result.body),
                        requestId, createdAt: now, expiresAt: now + ttl })
      return toResponse(result))
  catch UniqueViolation on idempotency_keys_user_endpoint_key_uq:
    winner = repo.find(getDb(), scope, now)           // committed by the concurrent request
    if winner && winner.request_hash == hash: return replay(winner)
    throw IdempotencyConflictError
```

The pre-transaction read is an optimization. Correctness comes from re-reading the row inside the transaction, the unique index and the post-violation re-read: an expired row is deleted only if it is still expired, and a live row is replayed (same hash) or rejected with `IDEMPOTENCY_CONFLICT` (different hash). A concurrent retry can therefore never have its live row deleted and the command run twice. `BEGIN IMMEDIATE` serializes the two writers; the loser's business rows roll back with its failed insert. Errors are not cached. Replays write no audit row: the business event happened once, on the original request.

`canonicalJson`: recursively sort object keys, preserve array order, omit `undefined` object properties, reject functions/symbols/BigInt/undefined array items; no whitespace. The hash covers the validated body, not raw bytes, so equivalent JSON retries replay correctly.

### 8.4 Contention and locking

`busy_timeout = 5000` absorbs short writer queues; on expiry SQLite raises `SQLITE_BUSY`. `withTransaction` does not retry automatically; the route returns `CONFLICT` (409, retryable) and the client retries with the same key, which is safe by construction. There are no lock upgrades (`BEGIN IMMEDIATE` takes the write lock up front), so no read-to-write deadlock window exists. One application instance per database file (HLD 9.2).

### 8.5 Migration workflow

1. Change the owning schema fragment. 2. If Better Auth changed: `pnpm auth:generate` (LLD 02). 3. `pnpm db:generate --name=<module>_<change>` and review the SQL. 4. Add triggers/partial indexes with `pnpm db:generate:custom --name=<module>_<trigger>`. 5. `pnpm db:migrate` locally, then `pnpm test`. 6. Commit schema, SQL and journal together.

Never edit an applied migration; fix forward. Migrations run only via `pnpm db:migrate` (release step, app stopped, single instance), never from a request or `instrumentation.ts`. CI runs `drizzle-kit check`, which fails on schema/migration drift. SQLite has limited `ALTER TABLE`, so Drizzle Kit may generate table rebuilds: review them and test against a production copy before release (HLD 11.4). A failed migration aborts the release.

### 8.6 Graceful shutdown

`installShutdownHandlers()` runs from `instrumentation.ts` on the Node runtime only.

```text
on SIGTERM | SIGINT | SIGBREAK (first):
  shutdown.begin(signal)                  // health becomes 503
  wait until inFlight == 0 or graceMs (10s) elapsed
  try sqlite.pragma('wal_checkpoint(TRUNCATE)'); try sqlite.close()
  log "app.shutdown.complete" { reason, durationMs }; process.exit(0)
on second signal: process.exit(130)
```

`RequestContext.release()` from `apiRoute` feeds the in-flight counter. Windows note: Node delivers `SIGINT` and `SIGBREAK`; `SIGTERM` arrives via `process.kill`/container runtimes. On `uncaughtException`/`unhandledRejection`: log fatal with stack, attempt checkpoint and close, exit non-zero.

## 9. Authorization

Authorization surfaces: `GET /api/health` is public and returns no sensitive data (no paths, error text or user data); idempotency lookup/store is internal to an authenticated command, and `userId` comes from the session resolved by LLD 02 guards, never from the header, body or query; `/api/auth/*` is owned by Better Auth and `02-authentication-and-rbac.md`; every `/api/v1/*` handler calls `requireAuth()` then `requirePermission(ctx, permission)` (and `requireBaseScope(ctx, baseId)` for base-bound routes) (LLD 02) before validation or service work, and the platform wrapper adds no bypass.

Idempotency cannot replay another user's response: the lookup is scoped by session `user_id`, which is part of the unique key. The header is a deduplication token, never an authentication token. Base scope is asserted by guards and re-asserted by services (LLD 02).

## 10. Error Handling

### 10.1 Taxonomy and HTTP mapping

| Error class | `code` | HTTP | Raised when |
|---|---|---|---|
| `ValidationError` | `VALIDATION_ERROR` | 400 | Zod failure, malformed JSON, wrong content type, oversized body, missing `Idempotency-Key` |
| `UnauthenticatedError` | `UNAUTHENTICATED` | 401 | Missing or invalid session |
| `ForbiddenError` | `FORBIDDEN` | 403 | Lacking permission, or failed origin check |
| `NotFoundError` | `NOT_FOUND` | 404 | Missing entity or out-of-scope resource |
| `InvalidTransitionError` | `INVALID_TRANSITION` | 409 | Status guard affected zero rows |
| `InsufficientStockError` | `INSUFFICIENT_STOCK` | 409 | On-hand or available check failed |
| `ConflictError` | `CONFLICT` | 409 | Unique/check/FK constraint, concurrent update, database busy |
| `IdempotencyConflictError` | `IDEMPOTENCY_CONFLICT` | 422 | Same key reused with a different payload |
| `RateLimitedError` | `RATE_LIMITED` | 429 | Limiter rejected the request |
| `InternalError` / unknown | `INTERNAL_ERROR` | 500 | Unexpected failure |

### 10.2 Envelope

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid request body.",
    "details": { "fieldErrors": { "items.0.quantity": ["Expected a positive integer"] }, "formErrors": [] } },
  "requestId": "req_01930f6e8c..." }
```

`requestId` is always present, including for 500. Validation details use flattened Zod field errors; domain errors may add structured details, never secrets, SQL or stack traces.

### 10.3 Mapping rules

- `ZodError` → `ValidationError` with flattened field errors; JSON `SyntaxError` → `ValidationError("Malformed JSON body.")`.
- SQLite: `SQLITE_CONSTRAINT_UNIQUE`/`PRIMARYKEY`/`CHECK`/`FOREIGNKEY` → `CONFLICT`; `SQLITE_BUSY`/`SQLITE_BUSY_SNAPSHOT` → `CONFLICT` with `details.retryable = true`; `SQLITE_FULL`, `SQLITE_IOERR`, `SQLITE_CORRUPT` → `INTERNAL_ERROR` plus an error-level log (disk-full is the classic SQLite outage). The idempotency unique index is handled inside the idempotency service (replay) before generic mapping.
- Unknown errors → `InternalError("An unexpected error occurred.")`; the original error and stack are logged, never returned. `AppError.message` must be client-safe by construction. The mapper runs once, in `apiRoute`; services only throw.

## 11. Observability and Audit

### 11.1 Request IDs

`newRequestId()` = `req_` + 32 lowercase hex characters of a UUIDv7. `apiRoute` accepts an inbound `X-Request-Id` matching `^[A-Za-z0-9_-]{8,128}$` (proxy propagation), else generates one. The ID is returned in `X-Request-Id`, placed in every log line, included in error envelopes, and passed to services as `correlationId` for `AuditService.record` (LLD 09), tying API logs to business audit. This LLD writes no business audit rows: idempotency replays are diagnostic events, not business events.

### 11.2 Structured logging

Pino writes single-line JSON to stdout; one child logger per request carries `requestId`. Fields: `level`, `time`, `msg`, `requestId`, `method`, `path` (no query), `status`, `durationMs`, `userId` (after auth only), `errorCode`, `idempotencyReplayed`.

| Event `msg` | Level | Bindings |
|---|---|---|
| `http.request` | info (2xx/3xx), warn (4xx), error (5xx) | requestId, method, path, status, durationMs, userId?, errorCode? |
| `idempotency.replayed` / `.conflict` | info / warn | requestId, endpoint, originalRequestId? |
| `db.tx.slow` / `db.busy` | warn | durationMs |
| `health.degraded` | warn | db, applied, expected |
| `env.validation_failed` | fatal | variables (names only) |
| `app.shutdown.begin` / `.complete` / `.timeout`, `migration.applied` | info (warn for timeout) | reason, durationMs, count |

Redaction: `cookie`, `set-cookie`, `authorization`, `password`, `token`, `secret`, and `*.password`/`*.token`. Bodies, query strings and SQL parameters are never logged; SQL text at `debug` only, without parameters.

## 12. Test Plan

### 12.1 Test infrastructure

Vitest, Node environment, `pool: 'forks'`. `tests/setup/env.ts` loads a test env with a per-worker `DATABASE_PATH` under `data/` and `LOG_LEVEL=silent`. A migrated template database is built once in `globalSetup`; each test file gets its own copy (`data/test-<workerId>-<file>.db`, real file, WAL enabled), so append-only tables start empty per file. In `beforeEach` the harness truncates mutable application tables only (`PRAGMA foreign_keys=OFF`, delete, `ON`) and keeps `__drizzle_migrations`; trigger-protected append-only tables (`audit_logs`, `stock_movements`) are exempt because their triggers reject `DELETE` (contract 11, LLD 09), and assertions on them filter by the IDs the test created. Fixed IDs from factories; injected `Clock` makes expiry deterministic. No mocking of `better-sqlite3` or Drizzle (contract 12).

### 12.2 Test cases

| # | Case | Setup | Expected result |
|---|---|---|---|
| 1 | Env validation | Unset `BETTER_AUTH_SECRET`; minimal dev env | Error names the variable, no value; defaults `./data/dev.db`, `info`, TTL 30 |
| 2 | Connection | `getDb()` twice; open connection; child with missing parent | Same instance; PRAGMAs (`foreign_keys=1`, `journal_mode=wal`, `synchronous=2`, `busy_timeout=5000`); FK error |
| 3 | Commit / rollback | Insert; then insert + throw | Row visible; then absent |
| 4 | Immediate lock | Tx A `BEGIN IMMEDIATE`; Tx B (busy_timeout 100) writes | Tx B gets `SQLITE_BUSY`, proving the up-front lock |
| 5 | Nested / async callback | `withTransaction` inside itself; callback returns Promise | Programmer error, rollback |
| 6 | Error mapping | Each `AppError` subclass; invalid Zod body; unknown `Error("SQL ...")` | Exact code/status/envelope; 400 with `details.fieldErrors`; 500 hides message, stack only in logs |
| 7 | Request context | No header; valid header; invalid header; cookie/password in request | Generated `req_[0-9a-f]{32}`; valid echoed; invalid replaced; no secret in logs |
| 8 | Idempotent first call and replay | POST with key; repeat same key and payload | 201, one document and one key row; replay same status/body with `Idempotency-Replayed: true`, no new rows |
| 9 | Concurrent retry | Two parallel calls, same key | Exactly one document; identical responses |
| 10 | Payload mismatch | Same key, different body | 422 `IDEMPOTENCY_CONFLICT` |
| 11 | Expiry / errors not cached | Past `expires_at` with `client_operation_id`; failure `INSUFFICIENT_STOCK` then restock and retry | 409 `CONFLICT` via document unique index; retry succeeds and stores a key row |
| 12 | Header / scoping | Missing header; same key for another user or endpoint | 400 with `details.header`; independent execution |
| 13 | Shared helpers | `page=0`, `pageSize=101`, defaults, `from > to`, unknown param; resource/list/metric envelopes; 1.1 MiB body; `text/plain` | 400 for invalid; default 25; `meta.total` correct; correct envelope shapes; 400 for bad body |
| 14 | Origin check | Mutation with foreign `Origin` | 403 `FORBIDDEN` |
| 15 | Health | Migrated DB; closed DB; pending or extra migration | 200 `ok`; 503 without path or error text |
| 16 | Shutdown / migrations | SIGTERM during in-flight request; migrate twice | Request completes, DB closes, exit 0, second signal forces exit; second migrate applies 0, `drizzle-kit check` clean |

### 12.3 CI pipeline

| Stage | Command | Fails when |
|---|---|---|
| Install | `pnpm install --frozen-lockfile` | Lockfile drift |
| Lint + format | `pnpm lint` (Biome check) | Any finding |
| Typecheck | `pnpm typecheck` (`tsc --noEmit`) | Any TS error |
| Schema check | `pnpm db:check` (`drizzle-kit check`) + migrate empty temp DB | Drift or broken migration |
| Test | `pnpm test` (`vitest run`) | Any failing test |
| Build | `pnpm build` (`next build`) with placeholder env | Build error |
| Dependency audit | `pnpm audit --audit-level=high` (scheduled) | High/critical advisory (non-blocking on PRs) |

`package.json` scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:watch`, `db:generate`, `db:generate:custom`, `db:migrate`, `db:check`, `db:studio`, `db:seed`, `seed:admin`, `auth:generate`. Versions are pinned in `pnpm-lock.yaml` at latest stable at implementation time; this document pins none.

## 13. Open Questions and Deviations

No deviations from the HLD or the contract are required. Decisions that interpret them:

- `IDEMPOTENCY_TTL_DAYS` is an added optional variable (default 30) implementing HLD 7.5 retention; the HLD 11.3 list is not exhaustive. `client_operation_id` covers document-creating stock commands only; state transitions rely on status guards plus the idempotency table (HLD 5.5, 7.5).
- `SQLITE_BUSY` maps to `CONFLICT` (409) because the canonical error list has no 503 code; the condition is retryable with the same key. Error responses are not cached by idempotency; only 2xx results are stored.
- `/api/health` returns plain JSON (200/503) instead of the `/api/v1` error envelope: it is outside the versioned API and must stay non-sensitive.

Open questions for reviewers:

1. Shutdown grace period (10 s default) versus the stop timeout of the eventual hosting platform (undecided).
2. `Idempotency-Key` format and replay contract: currently any 1–255 visible ASCII, and replay exposes `Idempotency-Replayed`; constrain to UUID and decide whether the original request ID is client-visible?
3. Coverage policy (no gate initially) and whether `/api/health` is public at the edge or restricted to the platform health checker.
