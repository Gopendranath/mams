import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { requireAuth } from "@/server/session";
import { type Permission, hasPermission } from "./permissions";
import { inBaseScope } from "./scope";
import type { AuthContext } from "./types";

/**
 * Role-level check (403). Reveals nothing about data: the permission is a
 * property of the role, not of any base or entity.
 */
export function requirePermission(
  ctx: AuthContext,
  permission: Permission,
): void {
  if (!hasPermission(ctx.user.role, permission)) {
    throw new ForbiddenError();
  }
}

/**
 * Base-scope check (404, never 403). An out-of-scope base must be
 * indistinguishable from a nonexistent one (HLD 6.3).
 */
export function requireBaseScope(ctx: AuthContext, baseId: string): void {
  if (!inBaseScope(ctx.scope, baseId)) throw new NotFoundError();
}

/**
 * Scope check for a loaded entity. `null` means a global entity with no base
 * binding; entity-level permission is still the caller's responsibility.
 * A mismatch is reported exactly like a missing row.
 */
export function assertEntityScope(
  ctx: AuthContext,
  baseId: string | null,
): void {
  if (baseId === null) return;
  requireBaseScope(ctx, baseId);
}

/**
 * Guard order (LLD 02 §9.3): authenticate (401) → permission (403) →
 * base scope (404). The base id must be resolved from query, body or path
 * before any resource load.
 */
export async function requirePermissionForBase(
  request: Request,
  permission: Permission,
  baseId: string,
  requestId?: string,
): Promise<AuthContext> {
  const ctx = await requireAuth(request, requestId);
  requirePermission(ctx, permission);
  requireBaseScope(ctx, baseId);
  return ctx;
}
