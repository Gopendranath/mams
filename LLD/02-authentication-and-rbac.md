# 02 Authentication and RBAC

| | |
|---|---|
| **Document type** | Low-Level Design |
| **Scope** | Better Auth integration, sessions, middleware, permission catalog, base scope, guards, user administration |
| **Tables owned** | `user` extension (`role`, `is_active`), `user_base_access`; Better Auth manages `session`, `account`, `verification` |
| **Depends on** | `00-architecture-contract.md`, `01-platform-foundation.md`, `03-bases-and-equipment-catalog.md`, `09-audit-logging.md` |
| **Status** | Draft for implementation |

## 1. Purpose and Scope

This document specifies authentication and authorization for MAMS: Better Auth configuration and Next.js integration, sessions and revocation, optimistic middleware, the permission catalog encoding HLD 6.4, base-scope resolution, guards, 404 semantics, Admin user-management endpoints, escalation guards, audit and tests. It covers the HLD modules **Authentication and User Management** and **Role and Permission Management** (HLD 3).

Out of scope: error envelope, logging, DB connection (`01-platform-foundation.md`); base CRUD (`03-bases-and-equipment-catalog.md`); audit storage (`09-audit-logging.md`); email delivery and React components.

## 2. Context and Dependencies (HLD Traceability)

| HLD | Requirement | Handled in |
|---|---|---|
| 1.3 | Roles, responsibilities, data scope | §5.1, §9.1 |
| 6.1 | Better Auth mount, `additionalFields`, cookies, server session read, revocation | §4.3, §6.1, §8.5 |
| 6.2 | Authentication vs authorization; guards on every route | §9.4 |
| 6.3 | One role per user; Admin global; scope from `UserBaseAccess`; 404 out-of-scope | §9.2, §9.3 |
| 6.4 | Permission matrix per role | §9.1 |
| 6.5 | Enforcement layers | §9.4, §9.5 |
| 6.6 | Privilege-escalation protections | §5.2, §8.3 |
| 7.2 / 8.2 | User endpoints; user and access-control audit events | §7, §11.1 |
| A10 / A13 | Admin-provisioned accounts; only Admin adjusts inventory | §5.4, §9.1 |

Downstream: every LLD consumes `requireAuth`, `requirePermission`, `BaseScope` and `baseScopeFilter` (§6.2). No other module reads `user_base_access` directly; LLD 09 consumes `baseScopeFilter` for its audit queries.

## 3. Module Layout

```text
src/
  middleware.ts                             # optimistic cookie check only (§9.5)
  app/
    (auth)/sign-in/page.tsx
    (app)/layout.tsx                        # requirePageAuth()
    (app)/admin/users/page.tsx
    api/auth/[...all]/route.ts               # Better Auth handler
    api/v1/users/route.ts                    # GET, POST
    api/v1/users/[id]/route.ts               # PATCH
    api/v1/users/[id]/base-access/route.ts   # PUT
  server/
    auth/          # auth.ts, client.ts, session.ts, credential-provisioner.ts, session-store.ts
    authorization/ # permissions.ts, scope.ts, guards.ts, types.ts
    modules/users/ # service.ts, repository.ts, schema.ts, users.test.ts
    db/schema/auth.ts                       # user extension + user_base_access
```

Route handlers hold no business rules: they guard, validate with Zod and delegate to `UserAdminService`.

## 4. Detailed Data Model

### 4.1 `user` (Better Auth core, extended)

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PRIMARY KEY | UUIDv7 |
| `name` | TEXT | NOT NULL | 1-100 chars, app-validated |
| `email` | TEXT | NOT NULL, UNIQUE | Stored lower-case |
| `email_verified` | INTEGER | NOT NULL DEFAULT 0 | Better Auth; no email flow enabled |
| `role` | TEXT | NOT NULL DEFAULT `'LOGISTICS_OFFICER'`, CHECK IN (`ADMIN`,`BASE_COMMANDER`,`LOGISTICS_OFFICER`) | Application extension |
| `is_active` | INTEGER | NOT NULL DEFAULT 1, CHECK IN (0,1) | Application extension; soft state |
| `created_at`, `updated_at` | Better Auth types | NOT NULL | Better Auth-managed |

Indexes: unique `email` (Better Auth), `(role, is_active)` for the last-admin count. Drizzle property names are camelCase (`isActive: integer("is_active")`) so Better Auth's `additionalFields` addresses `isActive` while the column follows the contract's snake_case convention.

### 4.2 `user_base_access` (owned here)

| Column | Type | Constraints |
|---|---|---|
| `user_id` | TEXT | NOT NULL, REFERENCES `user(id)` ON DELETE CASCADE |
| `base_id` | TEXT | NOT NULL, REFERENCES `bases(id)` ON DELETE RESTRICT |
| `granted_by` | TEXT | NULL, REFERENCES `user(id)` ON DELETE RESTRICT; NULL for seed |
| `created_at` | TEXT | NOT NULL, ISO-8601 UTC |

PRIMARY KEY `(user_id, base_id)` implements the HLD 4.5 unique pair and serves scope resolution; index `(base_id, user_id)` serves base administration. There is no update path: replacement is delete + insert, both audited. Rows survive base deactivation (bases are never deleted); rows for an `ADMIN` are allowed but inert (§9.2).

### 4.3 Better Auth tables

`session`, `account`, `verification` follow Better Auth's generated schema (the contract §4 exception for Better Auth tables). This LLD relies on three facts: `session.user_id`/`expires_at` (revocation unit, §8.5); `account.password` with `provider_id = 'credential'` (the only place a hash lives, HLD 6.6); `verification` exists for Better Auth's flows. Only the adapters of §6.4 touch them.

### 4.4 Types

```ts
export type Role = "ADMIN" | "BASE_COMMANDER" | "LOGISTICS_OFFICER";
export interface SessionUser { id: string; email: string; name: string; role: Role; isActive: boolean; }
export interface UserSummary extends SessionUser { baseIds: string[]; createdAt: string; updatedAt: string; }
```

## 5. Domain Rules and Invariants

### 5.1 Identity and scope

1. Every user has exactly one `role` (one of the three canonical values), stored in the database and read on every request; it is never put in the cookie, token claims or client state (HLD 6.1, 10).
2. `ADMIN` has global base scope. Every other role has exactly the bases granted in `user_base_access`; there is no default base.
3. Scope is re-derived per request with no cross-request cache, so revoked grants take effect on the next request.
4. An inactive user has no access even with a valid session: `requireAuth` returns `401`.
5. A non-admin with no grants is authenticated but base-less: base-bound requests return `404` and base-filtered lists return an empty page (never unfiltered); out-of-scope IDs are indistinguishable from nonexistent ones (HLD 6.3).

### 5.2 User administration

1. Only `user:manage` (Admin) lists, creates or changes users, roles or base access.
2. Payloads are explicit whitelists. `role` and base access are accepted only by the endpoints of §7; Better Auth's self-service `/api/auth/update-user` cannot set them (`additionalFields.input: false`).
3. The last active Admin cannot be demoted or deactivated: `409 CONFLICT`, `details.reason = "LAST_ADMIN"`. This is the backstop for every non-self path, including a stale concurrent request from another Admin.
4. An Admin cannot change their own `role`, `isActive` or base access (name only): `409 CONFLICT`, `details.reason = "SELF_MODIFICATION"`. The self check runs first, so a sole Admin removing their own rights always sees `SELF_MODIFICATION`, never `LAST_ADMIN`.
5. Role, status or base-access changes revoke all of the target's sessions in the same transaction (HLD 6.1, 6.6).
6. Every change writes audit rows in the same transaction (HLD 8.3); credentials never appear in `user`, responses or audit.

### 5.3 User lifecycle

```text
create (Admin) ──▶ ACTIVE (is_active = 1) ──deactivate (Admin, not last admin, not self)──▶ DEACTIVATED (0)
                        ▲                                                                        │
                        └─────────────────── reactivate (Admin; sessions NOT restored) ─────────┘
```

Rows are never deleted (HLD 4.2). Role changes are guarded transitions between the three roles; sessions are revoked on every change.

### 5.4 Provisioning

Public registration is disabled (`emailAndPassword.disableSignUp: true`, A10). An Admin creates accounts through `POST /api/v1/users`. The bootstrap Admin comes from the idempotent seed using `ADMIN_EMAIL`/`ADMIN_PASSWORD` (HLD 11.3, 12); it never resets an existing password. Forced password change on first sign-in is deferred (§13, DEVIATION). Password policy: 12-128 characters, length over composition rules.

## 6. Service Interfaces

### 6.1 Better Auth instance (configuration shape)

```ts
// src/server/auth/auth.ts
export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "sqlite", schema: authSchema }),
  baseURL: env.BETTER_AUTH_URL, secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.BETTER_AUTH_URL],
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12,
                      requireEmailVerification: false },
  user: { additionalFields: {
    role: { type: "string", required: true, defaultValue: "LOGISTICS_OFFICER", input: false },
    isActive: { type: "boolean", required: true, defaultValue: true, input: false },
  } },
  session: { expiresIn: 60 * 60 * 8, updateAge: 60 * 15,   // 8 h absolute; 15 min sliding
             cookieCache: { enabled: false } },            // revocation must be immediate
  advanced: { useSecureCookies: env.NODE_ENV === "production",
              defaultCookieAttributes: { httpOnly: true, sameSite: "lax" } },
  rateLimit: { enabled: true, window: 60, max: 100, customRules: {
    "/sign-in/email": { window: 60, max: 5 }, "/request-password-reset": { window: 60, max: 3 },
    "/change-password": { window: 60, max: 5 } } },
  databaseHooks: { session: { create: { before: rejectIfUserInactive } } }, // block inactive users
  plugins: [nextCookies()],
});
```

It is mounted once: `src/app/api/auth/[...all]/route.ts` exports `{ GET, POST } = toNextJsHandler(auth)`.

Cookie rules (HLD 6.1, 10): `HttpOnly` always, `Secure` in production, `SameSite=Lax`; the cookie holds only the session token, never role or permissions. CSRF relies on Better Auth's origin check plus `SameSite=Lax` and JSON-only bodies; `/api/v1` uses the Origin/Host check of `01-platform-foundation.md`. Server-side reads use `auth.api.getSession({ headers })`; the React client is for UI state only. The limiter protects auth endpoints: 5 sign-in attempts per minute per IP, 3 password-reset requests, 5 password changes, 100 requests/minute default. In-memory storage is correct for the single instance (HLD 9.2); DB-backed storage is needed only if instances are added. Exceeded limits return Better Auth's `429`; `/api/v1` writes use the per-session limiter of `01-platform-foundation.md`.

### 6.2 Guards and scope

```ts
export type BaseScope = { kind: "all" } | { kind: "bases"; baseIds: ReadonlySet<string> };
export interface AuthContext { user: SessionUser; scope: BaseScope; requestId: string; }

// src/server/auth/session.ts
export async function requireAuth(request: Request): Promise<AuthContext>; // 401
export async function requirePageAuth(): Promise<AuthContext>;             // redirect to /sign-in

// src/server/authorization/guards.ts
export function requirePermission(ctx: AuthContext, permission: Permission): void; // 403
export function requireBaseScope(ctx: AuthContext, baseId: string): void;          // 404
export function assertEntityScope(ctx: AuthContext, baseId: string | null): void;  // 404
export async function requirePermissionForBase(request: Request, permission: Permission,
  baseId: string): Promise<AuthContext>; // auth → permission → scope

// src/server/authorization/scope.ts
export async function resolveBaseScope(user: SessionUser): Promise<BaseScope>;
export function baseScopeFilter(ctx: AuthContext): { kind: "all" } | { kind: "in"; baseIds: string[] };
```

`requirePermissionForBase` resolves the base from query, body or path before any resource load. Handlers that load a resource by ID then call `assertEntityScope(ctx, resource.baseId)`; a mismatch is reported exactly like a missing row. `baseScopeFilter` returning `{ kind: "in", baseIds: [] }` MUST compile to `WHERE 1 = 0`.

### 6.3 User administration service

```ts
export interface UserAdminService {
  listUsers(ctx: AuthContext, query: ListUsersQuery): Promise<Paged<UserSummary>>;
  createUser(ctx: AuthContext, input: CreateUserInput): Promise<UserSummary>;
  updateUser(ctx: AuthContext, userId: string, input: UpdateUserInput): Promise<UserSummary>;
  replaceBaseAccess(ctx: AuthContext, userId: string, input: ReplaceBaseAccessInput): Promise<UserSummary>;
}
export interface ListUsersQuery { page: number; pageSize: number; q?: string; role?: Role;
  isActive?: boolean; sort?: "name" | "email" | "role" | "createdAt"; order?: "asc" | "desc"; }
```

`Paged<T>` is 01's `{ items, meta }`; the route serializes `items` as `data` (contract §9). Every method re-asserts `requirePermission(ctx, "user:manage")` at entry (defense in depth, HLD 6.5). The repository is the only code outside `scope.ts` that queries `user_base_access`.

### 6.4 Session and credential adapters

```ts
export function revokeAllForUser(tx: Tx, userId: string): number; // session-store.ts; deletes session rows
export function createCredentialUser(tx: Tx, // credential-provisioner.ts; Better Auth's own hashing
  input: { id: string; email: string; name: string; passwordHash: string }): void;
```

`Tx` is the transaction handle of `withTransaction` (`01-platform-foundation.md`). Password hashing happens **before** the transaction opens: scrypt is CPU-bound and contract §10 forbids long computation inside a transaction. The provisioner isolates Better Auth's credential schema; if the pinned version exposes a public admin user-creation API, only this adapter changes.

## 7. API Endpoints

### 7.1 HTTP surface

| Method | Route | Guard | Success | Errors |
|---|---|---|---|---|
| GET | `/api/v1/users` | `user:manage` | 200 `{ data, meta }` | 400, 401, 403 |
| POST | `/api/v1/users` | `user:manage` | 201 `UserSummary` | 400, 401, 403, 409 |
| PATCH | `/api/v1/users/{id}` | `user:manage` | 200 `UserSummary` | 400, 401, 403, 404, 409 |
| PUT | `/api/v1/users/{id}/base-access` | `user:manage` | 200 `UserSummary` | 400, 401, 403, 404, 409 |

Better Auth endpoints (not versioned by this API): `POST /api/auth/sign-in/email`, `POST /api/auth/sign-out`, `GET /api/auth/get-session`, `POST /api/auth/change-password`. They use Better Auth's error shape; only `/api/v1` uses the canonical envelope. `POST /api/auth/sign-up/email` is disabled. No `Idempotency-Key` is required here (not stock-affecting; email uniqueness and guards give safety). Responses are `Cache-Control: private, no-store`; no password or hash is ever serialized.

### 7.2 Schemas

```ts
export const createUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(12).max(128),
  role: roleSchema.default("LOGISTICS_OFFICER"),
  baseIds: z.array(idSchema).max(200).default([]),
}).strict();

export const updateUserSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  role: roleSchema.optional(),
  isActive: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "At least one field is required");

export const replaceBaseAccessSchema = z.object({ baseIds: z.array(idSchema).max(200) }).strict();
```

### 7.3 Representative calls

`POST /api/v1/users` with `{ "name": "Maj. K. Okafor", "email": "okafor@mams.mil", "password": "correct horse battery", "role": "BASE_COMMANDER", "baseIds": ["01930f6e-…"] }` returns `201` with the `UserSummary` (`isActive: true`). Duplicate email: `409 CONFLICT`, `details.field = "email"`.

`PATCH /api/v1/users/{id}` with `{ "role": "LOGISTICS_OFFICER", "isActive": true }` returns 200; `name` is the only field an Admin may change on themself. `PUT /api/v1/users/{id}/base-access` with `{ "baseIds": ["…", "…"] }` replaces the full set (unlisted grants are revoked); unknown bases give `400 VALIDATION_ERROR` with `details.unknownBaseIds` and no partial write.

`GET /api/v1/users?page=1&pageSize=25&role=BASE_COMMANDER&q=okafor&sort=name&order=asc` returns `{ "data": [UserSummary…], "meta": { "page": 1, "pageSize": 25, "total": 1 } }`. `baseIds` for a page is loaded with one `WHERE user_id IN (…)` query, never N+1.

## 8. Transaction and Concurrency Design

### 8.1 Concurrency model

All commands use the `withTransaction` helper of `01-platform-foundation.md` on the single `better-sqlite3` connection, opening `BEGIN IMMEDIATE`. SQLite's single writer serializes the read-check-write sequences below, so guards cannot race.

### 8.2 Create user

```text
createUser(ctx, input):
  requirePermission(ctx, "user:manage")
  if exists(user.email): throw CONFLICT(email)
  hash = await hashPassword(input.password)          // outside the transaction
  BEGIN IMMEDIATE
    validate input.baseIds against bases            // else VALIDATION_ERROR
    INSERT user(role, is_active = 1); createCredentialUser(tx, …)
    INSERT user_base_access per base
    audit USER_CREATED + BASE_ACCESS_GRANTED per base
  COMMIT
```

A unique-constraint race on `user.email` maps to `409 CONFLICT`.

### 8.3 Update user

```text
updateUser(ctx, userId, input):
  requirePermission(ctx, "user:manage"); BEGIN IMMEDIATE
    target = SELECT user WHERE id = userId          // else NOT_FOUND
    if self and (role or isActive requested): throw CONFLICT(SELF_MODIFICATION)  // order: self first
    if active ADMIN losing admin status and COUNT(active admins) <= 1: throw CONFLICT(LAST_ADMIN)
    UPDATE user SET <whitelisted fields>
    audit USER_ROLE_CHANGED / USER_UPDATED / USER_DEACTIVATED as applicable
    if role or isActive changed: n = revokeAllForUser(tx, target.id)
        audit SESSIONS_REVOKED { reason: "ROLE_OR_STATUS_CHANGED", sessionCount: n }
  COMMIT
```

### 8.4 Replace base access

```text
replaceBaseAccess(ctx, userId, { baseIds }):
  reject duplicates (VALIDATION_ERROR); BEGIN IMMEDIATE
    target = SELECT user WHERE id = userId          // else NOT_FOUND
    if self: throw CONFLICT(SELF_MODIFICATION)
    current = SELECT base_id FROM user_base_access WHERE user_id = userId
    if unknown baseIds: throw VALIDATION_ERROR(unknownBaseIds)
    added = baseIds - current; removed = current - baseIds
    if added or removed:
      DELETE removed; INSERT added (granted_by)
      audit BASE_ACCESS_GRANTED/REVOKED per base
      n = revokeAllForUser(tx, userId); audit SESSIONS_REVOKED { reason: "BASE_ACCESS_CHANGED", sessionCount: n }
  COMMIT
```

A PUT with the same set is a no-op: no rows change, no sessions are revoked and no `SESSIONS_REVOKED` audit row is written.

### 8.5 Revocation semantics

- A session is valid only while its row exists, is unexpired and Better Auth checks it on every request (cookie cache off, §6.1). Deleting rows is immediate revocation.
- Revocation runs in the same transaction as the role/access change: no window where a demoted user keeps rights, and none where a rolled-back change logged the user out.
- Better Auth owns the session lifecycle; `session-store.ts` is the single narrowly typed adapter that touches session rows, covered by integration tests (§12). Sign-out and password flows use Better Auth's own endpoints.

## 9. Authorization

### 9.1 Permission catalog and role mapping

Twenty-four codes, exactly as fixed by contract §8. `ADMIN` holds all of them.

```ts
export const PERMISSIONS = [
  "dashboard:read", "inventory:read", "inventory:adjust", "inventory:reconcile", "purchase:read",
  "purchase:create", "transfer:read", "transfer:create", "transfer:update", "transfer:dispatch",
  "transfer:receive", "transfer:cancel", "transfer:reverse", "assignment:read", "assignment:create",
  "assignment:return", "expenditure:read", "expenditure:create", "equipment:read", "equipment:manage",
  "base:read", "base:manage", "user:manage", "audit:read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export function hasPermission(role: Role, permission: Permission): boolean;

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  ADMIN: new Set(PERMISSIONS),
  BASE_COMMANDER: new Set([
    "dashboard:read", "inventory:read", "purchase:read", "purchase:create", "transfer:read", "transfer:create",
    "transfer:update", "transfer:dispatch", "transfer:receive", "transfer:cancel", "assignment:read",
    "assignment:create", "assignment:return", "expenditure:read", "expenditure:create", "equipment:read",
    "base:read", "audit:read",
  ]),
  LOGISTICS_OFFICER: new Set([
    "dashboard:read", "inventory:read", "purchase:read", "purchase:create", "transfer:read",
    "transfer:create", "transfer:update", "transfer:dispatch", "transfer:receive", "transfer:cancel",
    "assignment:read", "expenditure:read", "equipment:read", "base:read",
  ]),
};
```

HLD 6.4 mapping notes (all other rows are one-to-one): both Dashboard rows map to `dashboard:read`; `base:read` is granted to all roles and narrowed by base scope; `audit:read` (Admin + Commander) is scope-filtered by LLD 09; `inventory:adjust`/`inventory:reconcile` are Admin-only (A13); `transfer:reverse` is Admin-only; `assignment:create|return` and `expenditure:create` are Admin + Commander; `equipment:manage`, `base:manage`, `user:manage` are Admin-only. A unit test snapshots the mapping against HLD 6.4 (§12).

### 9.2 Base-scope resolution

```text
resolveBaseScope(user):
  if user.role == ADMIN: return { kind: "all" }
  ids = SELECT base_id FROM user_base_access WHERE user_id = user.id
  return { kind: "bases", baseIds: new Set(ids) }
```

One query per request, stored in `AuthContext`; no TTL cache (HLD 6.5 re-derives from the database every request). `baseScopeFilter` drives list SQL: no predicate for Admin; `base_id IN (…)` otherwise; an empty ID array becomes `WHERE 1 = 0`, and a helper throws if a scoped list is built without a predicate. Transfers are visible when scoped to source *or* destination: LLD 06 applies the ID set to both columns. Grants on inactive bases are retained; the base list is LLD 03's concern.

### 9.3 Guard order and 404 semantics

`requirePermissionForBase`: **authenticate (401) → permission (403) → base scope (404)**. Permission is a role-level fact that reveals nothing about data, so it is checked first. A user holding the permission but naming an out-of-scope base gets `404 NOT_FOUND` with the generic message "Resource not found." - identical to a nonexistent base or entity. Resource-by-ID handlers report out-of-scope rows as 404 via `assertEntityScope`, never 403. Lists never post-filter: the scope predicate is in SQL (HLD 6.3).

### 9.4 Enforcement layers (HLD 6.5)

| Layer | What it does here | Authority |
|---|---|---|
| UI | Hides admin routes/actions from the session user's role | Usability only |
| Middleware | Redirects when the session cookie is absent | Optimistic, UX only |
| `(app)/layout.tsx` | `requirePageAuth()` for page render | UX, not API security |
| Route handlers | `requireAuth` + `requirePermission` (+ base scope) | **Authoritative** |
| Services | Re-assert permission and entity scope when loading by ID | Defense in depth |

### 9.5 Middleware

```ts
// src/middleware.ts
import { getSessionCookie } from "better-auth/cookies";

const PROTECTED = ["/dashboard", "/inventory", "/purchases", "/transfers",
  "/assignments", "/expenditures", "/admin", "/audit"];

export function middleware(request: NextRequest) {
  const hasCookie = Boolean(getSessionCookie(request));
  const { pathname } = request.nextUrl;
  if (!hasCookie && PROTECTED.some((p) => pathname.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in"; url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if (hasCookie && pathname === "/sign-in") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"] };
```

Cookie presence only: no database call, no role check, no scope check. A stale or forged cookie passes by design; the layout and every handler still validate the session. `/api/*` is excluded from the matcher; API routes are protected by guards, never by middleware.

## 10. Error Handling

`/api/v1` errors use the canonical envelope (contract §9):

| Condition | HTTP | Code | Details |
|---|---|---|---|
| Missing, expired or revoked session; inactive user | 401 | `UNAUTHENTICATED` | - (same message; no account-state leak) |
| Role lacks permission | 403 | `FORBIDDEN` | - |
| Base or entity out of scope; unknown user ID | 404 | `NOT_FOUND` | - (identical bodies) |
| Invalid body/query, unknown field, duplicate or unknown baseIds | 400 | `VALIDATION_ERROR` | `field`, `unknownBaseIds` |
| Last active admin demoted/deactivated by another admin (including a stale context) | 409 | `CONFLICT` | `reason: "LAST_ADMIN"` |
| Self role/status/access change (checked before last-admin) | 409 | `CONFLICT` | `reason: "SELF_MODIFICATION"` |
| Duplicate email | 409 | `CONFLICT` | `field: "email"` |
| Auth endpoint throttled | 429 | `RATE_LIMITED` | Better Auth shape on `/api/auth/*` |
| Unexpected failure | 500 | `INTERNAL_ERROR` | never SQL, stack or paths |

Example: `{ "error": { "code": "CONFLICT", "message": "The last active administrator cannot be demoted or deactivated.", "details": { "reason": "LAST_ADMIN" } }, "requestId": "req_01930f6e8a7b7c3d9e4f5a6b7c8d9e0f" }`.

Services throw the typed errors of `01-platform-foundation.md` (`UnauthenticatedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `ValidationError`); the shared handler maps them as above. Sign-in failures stay generic ("Invalid email or password") whether the email is unknown, the password is wrong or the account is inactive - no user enumeration (HLD 10).

## 11. Observability and Audit

### 11.1 Business audit events (HLD 8.2)

| Action | Trigger | `entityType` | Before / after |
|---|---|---|---|
| `USER_CREATED` | Create user | `USER` | - / `{ name, email, role, isActive }` |
| `USER_UPDATED` | Name change, reactivation | `USER` | changed fields only |
| `USER_DEACTIVATED` | `isActive` 1→0 | `USER` | `{ isActive: true }` / `{ isActive: false }` |
| `USER_ROLE_CHANGED` | Role change | `USER` | `{ role }` / `{ role }` |
| `BASE_ACCESS_GRANTED` / `BASE_ACCESS_REVOKED` | Per base added/removed | `USER_BASE_ACCESS` | `{ baseId }` |
| `SESSIONS_REVOKED` | After role/status change, or a non-empty access change | `USER` | - / `{ reason, sessionCount }` |

All rows carry `actorId`, `baseId = null` (global administrative actions), correlation ID and request context (`requestId`; IP address and user agent when available, HLD 8.1). `AuditService.record(tx, …)` (`09-audit-logging.md`) writes them inside the same transaction. Password material is never included.

### 11.2 Diagnostic logs and metrics

Structured JSON logs: sign-in success/failure (user ID when known, never the password), rate-limit trips, revocation counts, 403/404 guard rejections with request ID and path. Never logged: passwords, hashes, session tokens, cookie headers. Metrics: `auth_signin_failures_total`, `auth_rate_limited_total`, `sessions_revoked_total`, `rbac_forbidden_total`.

## 12. Test Plan

Integration tests run against a real migrated SQLite database (contract §12); unit tests cover pure mappings.

| # | Case | Setup | Expected result |
|---|---|---|---|
| 1 | Permission parity | Compare `ROLE_PERMISSIONS` to an explicit HLD 6.4 table | Admin 24, Commander 18, Logistics 14; exact set equality |
| 2 | Session required | No cookie on `/api/v1/users` | 401 `UNAUTHENTICATED` |
| 3 | Expired/inactive session | Expired row; and valid row with `is_active = 0` | 401 in both cases, no data |
| 4 | Permission denied | Logistics guard check for `assignment:create` | 403 `FORBIDDEN` |
| 5 | Out-of-scope base | Commander granted A requests base B | 404, not 403 |
| 6 | Out-of-scope entity | GET a purchase at an ungranted base | 404, body identical to unknown ID |
| 7 | Scoped list | Commander granted 2 of 3 bases | Only those 2 bases' rows |
| 8 | Empty scope | No grants, list inventory | Empty page; predicate is `1 = 0` |
| 9 | Admin global | Admin with zero grants | Sees all bases |
| 10 | Non-admin user management | Commander `POST /api/v1/users` | 403 |
| 11 | Create user | Admin posts a valid payload | 201; user + account + grants + `USER_CREATED`; no password in response |
| 12 | Created user signs in | Credentials from #11 | Session issued with the requested role |
| 13 | Duplicate email | Create the same email twice | 409 `CONFLICT` |
| 14 | Role change | Target signed in; Admin changes role | Sessions deleted; `USER_ROLE_CHANGED` + `SESSIONS_REVOKED`; old cookie 401 |
| 15 | Last-admin backstop | Two active admins A,B: A demotes B, then B's stale context demotes A | 409 `LAST_ADMIN`; A stays Admin; no change, no audit |
| 16 | Self before last-admin | Sole active admin changes own role, `isActive` or base access | 409 `SELF_MODIFICATION` (never `LAST_ADMIN`) |
| 17 | Strict schema | PATCH includes `baseIds` or `password` | 400 `VALIDATION_ERROR` |
| 18 | Replace base access | Grants A,B; PUT `[B,C]`; then PUT `[B,C]` again | First: A revoked, C granted, B kept, sessions revoked, audit per change. Second: no revocation, no `SESSIONS_REVOKED` |
| 19 | Unknown base | PUT `["missing"]` | 400 `unknownBaseIds`; grants unchanged |
| 20 | Inactive cannot sign in | Correct credentials, `is_active = 0` | Generic 401; no session row |
| 21 | Middleware | No cookie to `/dashboard`; then forged cookie | 302 to sign-in; forged cookie passes middleware but is rejected by the guard |
| 22 | Mass assignment | `/api/auth/update-user` with `role`/`isActive` | Values not applied |
| 23 | Audit atomicity | Force the audit insert to fail | Whole change rolls back |

## 13. Open Questions and Deviations

1. **Password lifecycle.** Follow-up to the deviation below: add `mustChangePassword` to the user extension, force a change on first sign-in, and clear it after a successful change.
2. **Session durations.** 8 h absolute / 15 min sliding are proposals; confirm against shift patterns.
3. **Better Auth user-creation entry point.** Confirm the pinned version's supported server-side path (public admin API vs the `credential-provisioner.ts` adapter). The adapter isolates the choice; test #12 proves compatibility.
4. **Middleware file name.** Newer Next.js releases renamed `middleware.ts` to `proxy.ts`; behavior is identical, the file name follows the installed version.
5. **Base deactivation and grants.** Grants are retained so reactivation restores access; confirm that is intended.
6. **Email verification and rate-limit storage.** No SMTP exists, so verification stays off; in-memory rate-limit storage is correct for one instance and must move to the database only if instances are added.

```text
DEVIATION: The bootstrap Admin keeps the seeded password until a forced-change flow exists.
HLD reference: 12 (Initial administrator: the seed "forces a password change").
Rationale: The user extension has no must-change flag and the UI has no password-change screen; forcing a change now would lock the bootstrap Admin out. The seed password is one-time and the environment values are removed after seeding (HLD 11.3).
Impact: 02 (user extension, sign-in redirect, seed command); no other LLD.
```

Other than the recorded deviation, none. `/api/auth/*` keeps Better Auth's error format instead of the `/api/v1` envelope, consistent with HLD 7.1 (Better Auth endpoints are not versioned by that API).
