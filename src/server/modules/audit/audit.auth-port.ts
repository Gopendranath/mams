import { eq } from "drizzle-orm";
import { NotFoundError } from "@/lib/errors";
import { requireAuth as requireAuthReal } from "@/server/session";
import {
  requireBaseScope as requireBaseScopeReal,
  requirePermission as requirePermissionReal,
} from "@/server/authorization/guards";
import { baseScopeFilter as baseScopeFilterReal } from "@/server/authorization/scope";
import { getDb } from "@/server/db";
import { bases } from "@/server/db/schema";
import type { Permission } from "@/server/authorization/permissions";
import type {
  AuthContext,
  BaseScope,
  SessionUser,
} from "@/server/authorization/types";
import type { AuditScope } from "./audit.types";

/**
 * Adapter between the audit module and the merged authorization module
 * (LLD 02). Types and guards are re-exported, never reimplemented.
 */
export type { AuthContext, BaseScope, SessionUser };
export type { Permission };
export type { Role } from "@/lib/roles";

export type RequireAuth = (request: Request) => Promise<AuthContext>;

export const sessionAuthPort: RequireAuth = (request) =>
  requireAuthReal(request);

export function requirePermission(
  ctx: AuthContext,
  permission: Permission,
): void {
  requirePermissionReal(ctx, permission);
}

export function requireBaseScope(ctx: AuthContext, baseId: string): void {
  requireBaseScopeReal(ctx, baseId);
  // TODO(merge): replace with LLD 03 BaseService once it lands. The scope
  // guard proves access, not existence; a base filter must 404 when unknown.
  const exists = getDb()
    .select({ id: bases.id })
    .from(bases)
    .where(eq(bases.id, baseId))
    .get();
  if (!exists) throw new NotFoundError();
}

export function baseScopeFilter(ctx: AuthContext): AuditScope {
  return baseScopeFilterReal(ctx);
}
