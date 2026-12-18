// TODO(merge): replace with LLD 02 module
// (src/server/auth/session.ts, src/server/authorization/guards.ts and
// src/server/authorization/scope.ts). This is the smallest local port that
// implements the LLD 02 behavior this module consumes: AuthContext,
// requirePermission, baseScopeFilter and requireBaseScope.
import { eq } from "drizzle-orm";
import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from "@/lib/errors";
import { newRequestId } from "@/lib/ids";
import { getDb } from "@/server/db";
import { bases, userBaseAccess } from "@/server/db/schema";
import { getSession } from "@/server/session";
import type { AuditScope } from "./audit.types";

export type Role = "ADMIN" | "BASE_COMMANDER" | "LOGISTICS_OFFICER";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
}

/** LLD 02 §6.2: Admin is global; every other role is granted base by base. */
export type BaseScope =
  { kind: "all" } | { kind: "bases"; baseIds: ReadonlySet<string> };

export interface AuthContext {
  user: SessionUser;
  scope: BaseScope;
  requestId: string;
}

/** Only the code this module needs; the full catalog belongs to LLD 02. */
export type Permission = "audit:read";

export type RequireAuth = (request: Request) => Promise<AuthContext>;

/**
 * Minimal session resolver standing in for `requireAuth` (LLD 02 §6.2):
 * session, active user, role and base grants re-derived per request.
 */
export const sessionAuthPort: RequireAuth = async (request) => {
  const session = await getSession();
  if (!session?.user || session.user.isActive === false) {
    throw new UnauthenticatedError();
  }

  const role: Role =
    session.user.role === "ADMIN" || session.user.role === "BASE_COMMANDER"
      ? session.user.role
      : "LOGISTICS_OFFICER";
  const user: SessionUser = {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role,
    isActive: true,
  };

  const scope: BaseScope =
    role === "ADMIN"
      ? { kind: "all" }
      : {
          kind: "bases",
          baseIds: new Set(
            getDb()
              .select({ baseId: userBaseAccess.baseId })
              .from(userBaseAccess)
              .where(eq(userBaseAccess.userId, user.id))
              .all()
              .map((row) => row.baseId),
          ),
        };

  return {
    user,
    scope,
    requestId: request.headers.get("x-request-id") ?? newRequestId(),
  };
};

/** HLD 6.4 slice: Admin and Base Commander hold `audit:read`; Logistics not. */
const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  ADMIN: new Set(["audit:read"]),
  BASE_COMMANDER: new Set(["audit:read"]),
  LOGISTICS_OFFICER: new Set(),
};

export function requirePermission(
  ctx: AuthContext,
  permission: Permission,
): void {
  if (!ROLE_PERMISSIONS[ctx.user.role].has(permission)) {
    throw new ForbiddenError();
  }
}

/** LLD 02 §9.2: `in` with an empty set must compile to `WHERE 1 = 0`. */
export function baseScopeFilter(ctx: AuthContext): AuditScope {
  if (ctx.scope.kind === "all") return { kind: "all" };
  return { kind: "in", baseIds: [...ctx.scope.baseIds] };
}

/**
 * LLD 09 §9.1: an unknown base or one outside the caller's scope is 404,
 * never 403, and never distinguishable from a missing row.
 */
export function requireBaseScope(ctx: AuthContext, baseId: string): void {
  const exists = getDb()
    .select({ id: bases.id })
    .from(bases)
    .where(eq(bases.id, baseId))
    .get();
  const inScope = ctx.scope.kind === "all" || ctx.scope.baseIds.has(baseId);
  if (!exists || !inScope) {
    throw new NotFoundError();
  }
}
