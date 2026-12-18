import { NotFoundError } from "@/lib/errors";
import { requireAuth as requireAuthReal } from "@/server/session";
import {
  requireBaseScope as requireBaseScopeReal,
  requirePermission as requirePermissionReal,
} from "@/server/authorization/guards";
import { baseScopeFilter as baseScopeFilterReal } from "@/server/authorization/scope";
import { withReadTransaction } from "@/server/db/tx";
import { getCatalogReader } from "@/server/modules/catalog";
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
  // The scope guard proves access, not existence; a base filter must 404 when
  // unknown. LLD 03's reader returns null for a missing row.
  const base = withReadTransaction((tx) =>
    getCatalogReader().getBase(tx, baseId),
  );
  if (!base) throw new NotFoundError();
}

export function baseScopeFilter(ctx: AuthContext): AuditScope {
  return baseScopeFilterReal(ctx);
}
