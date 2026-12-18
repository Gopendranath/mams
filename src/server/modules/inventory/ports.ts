import { eq } from "drizzle-orm";
import type { Role } from "@/lib/roles";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import type { Tx } from "@/server/db/tx";
import { bases, equipmentTypes } from "@/server/db/schema";
import { hasPermission } from "@/server/authorization/permissions";
import { inBaseScope } from "@/server/authorization/scope";
import { requireAuth as requireAuthReal } from "@/server/session";
import type { AuditContext } from "@/server/modules/audit/audit.types";
import type { AuditService } from "@/server/modules/audit/audit.service";
import type { TrackingMode } from "./types";

/**
 * Local ports for dependencies that are not merged into this worktree yet.
 * Each block is the smallest shape LLD 04 consumes, and each is marked with
 * the module that will replace it. Do not grow these into full implementations.
 */

// ---------------------------------------------------------------------------
// TODO(merge): replace with LLD 02 authentication and RBAC module.
// ---------------------------------------------------------------------------

export type BaseScope =
  { kind: "all" } | { kind: "bases"; baseIds: ReadonlySet<string> };

export interface SessionUser {
  id: string;
  role: Role;
}

export interface AuthContext {
  user: SessionUser;
  scope: BaseScope;
  requestId: string;
}

/** LLD 02 owns the full catalog; only inventory codes are needed here. */
export type Permission =
  "inventory:read" | "inventory:adjust" | "inventory:reconcile";

export interface AuthPort {
  requireAuth(request: Request, requestId?: string): Promise<AuthContext>;
  requirePermission(ctx: AuthContext, permission: Permission): void;
  requireBaseScope(ctx: AuthContext, baseId: string): void;
  baseScopeFilter(
    ctx: AuthContext,
  ): { kind: "all" } | { kind: "in"; baseIds: string[] };
}

// Guard mechanics come from LLD 02; this port narrows them to inventory's needs.
export function requirePermission(
  ctx: AuthContext,
  permission: Permission,
): void {
  if (!hasPermission(ctx.user.role, permission)) {
    throw new ForbiddenError(undefined, { permission });
  }
}

export function requireBaseScope(ctx: AuthContext, baseId: string): void {
  if (!inBaseScope(ctx.scope, baseId)) {
    throw new NotFoundError("Base not found.", { baseId });
  }
}

export function baseScopeFilter(
  ctx: AuthContext,
): { kind: "all" } | { kind: "in"; baseIds: string[] } {
  if (ctx.scope.kind === "all") return { kind: "all" };
  return { kind: "in", baseIds: [...ctx.scope.baseIds].sort() };
}

/** Local adapter over the merged session helper and `user_base_access`. */
export function createLocalAuthPort(): AuthPort {
  return {
    async requireAuth(request, requestId) {
      const ctx = await requireAuthReal(request, requestId);
      return {
        user: { id: ctx.user.id, role: ctx.user.role },
        scope: ctx.scope,
        requestId: ctx.requestId,
      };
    },
    requirePermission,
    requireBaseScope,
    baseScopeFilter,
  };
}

// ---------------------------------------------------------------------------
// TODO(merge): replace with LLD 03 bases and equipment catalog module.
// ---------------------------------------------------------------------------

export interface EquipmentTypeView {
  id: string;
  name: string;
  trackingMode: TrackingMode;
  isActive: boolean;
}

export interface BaseView {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface CatalogReader {
  getEquipmentType(tx: Tx, equipmentTypeId: string): EquipmentTypeView;
  getBase(tx: Tx, baseId: string): BaseView;
}

/** Read-only adapter over the merged catalog tables. Never writes them. */
export const catalogReader: CatalogReader = {
  getEquipmentType(tx, equipmentTypeId) {
    const row = tx
      .select({
        id: equipmentTypes.id,
        name: equipmentTypes.name,
        trackingMode: equipmentTypes.trackingMode,
        isActive: equipmentTypes.isActive,
      })
      .from(equipmentTypes)
      .where(eq(equipmentTypes.id, equipmentTypeId))
      .get();
    if (!row) {
      throw new NotFoundError("Equipment type not found.", {
        equipmentTypeId,
      });
    }
    return row;
  },
  getBase(tx, baseId) {
    const row = tx
      .select({
        id: bases.id,
        code: bases.code,
        name: bases.name,
        isActive: bases.isActive,
      })
      .from(bases)
      .where(eq(bases.id, baseId))
      .get();
    if (!row) {
      throw new NotFoundError("Base not found.", { baseId });
    }
    return row;
  },
};

// ---------------------------------------------------------------------------
// TODO(merge): replace with LLD 09 audit logging module.
// ---------------------------------------------------------------------------

// Audit types and storage are owned by LLD 09; inventory re-exports them.
export type {
  AuditAction,
  AuditContext,
  AuditEntityType,
  AuditEvent,
  JsonSnapshot,
  JsonValue,
} from "@/server/modules/audit/audit.types";
export { buildAuditEvent } from "@/server/modules/audit/audit.service";

/** LLD 09 `AuditService`: writes the row inside the caller's transaction. */
export type AuditSink = AuditService;
export type { AuditService };

/** Context for jobs with no signed-in actor (nightly reconciliation). */
export function systemAuditContext(requestId: string): AuditContext {
  return {
    actorId: null,
    correlationId: requestId,
    ipAddress: null,
    userAgent: null,
  };
}

/** Request audit identity for a manual command. */
export function requestAuditContext(
  actorId: string,
  correlationId: string,
  request: Request,
): AuditContext {
  const forwarded = request.headers.get("x-forwarded-for");
  return {
    actorId,
    correlationId,
    ipAddress: forwarded?.split(",")[0]?.trim() || null,
    userAgent: request.headers.get("user-agent"),
  };
}
