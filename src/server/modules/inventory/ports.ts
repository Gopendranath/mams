import { eq } from "drizzle-orm";
import type { Role } from "@/lib/roles";
import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from "@/lib/errors";
import { newRequestId } from "@/lib/ids";
import type { Tx } from "@/server/db/tx";
import { getDb } from "@/server/db";
import { bases, equipmentTypes, userBaseAccess } from "@/server/db/schema";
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

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  ADMIN: new Set<Permission>([
    "inventory:read",
    "inventory:adjust",
    "inventory:reconcile",
  ]),
  BASE_COMMANDER: new Set<Permission>(["inventory:read"]),
  LOGISTICS_OFFICER: new Set<Permission>(["inventory:read"]),
};

function toRole(value: string | null | undefined): Role {
  return value === "ADMIN" || value === "BASE_COMMANDER"
    ? value
    : "LOGISTICS_OFFICER";
}

async function resolveBaseScope(
  userId: string,
  role: Role,
): Promise<BaseScope> {
  if (role === "ADMIN") return { kind: "all" };
  const rows = getDb()
    .select({ baseId: userBaseAccess.baseId })
    .from(userBaseAccess)
    .where(eq(userBaseAccess.userId, userId))
    .all();
  return { kind: "bases", baseIds: new Set(rows.map((row) => row.baseId)) };
}

export function requirePermission(
  ctx: AuthContext,
  permission: Permission,
): void {
  if (!ROLE_PERMISSIONS[ctx.user.role].has(permission)) {
    throw new ForbiddenError(undefined, { permission });
  }
}

export function requireBaseScope(ctx: AuthContext, baseId: string): void {
  if (ctx.scope.kind === "all") return;
  if (ctx.scope.baseIds.has(baseId)) return;
  throw new NotFoundError("Base not found.", { baseId });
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
    async requireAuth(_request, requestId) {
      const { getSession } = await import("@/server/session");
      const session = await getSession();
      if (!session?.user) throw new UnauthenticatedError();
      const role = toRole(session.user.role);
      return {
        user: { id: session.user.id, role },
        scope: await resolveBaseScope(session.user.id, role),
        requestId: requestId ?? newRequestId(),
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

/** Only the actions inventory emits; LLD 09 owns the full catalog. */
export type AuditAction = "ADJUSTMENT_POSTED" | "RECONCILIATION_RUN";

export type AuditEntityType = "ADJUSTMENT" | "RECONCILIATION";

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type JsonSnapshot = { [key: string]: JsonValue };

export interface AuditContext {
  actorId: string | null;
  correlationId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface AuditEvent {
  actorId: string | null;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  baseId: string | null;
  before: JsonSnapshot | null;
  after: JsonSnapshot | null;
  correlationId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

/** LLD 09 `AuditService`: writes the row inside the caller's transaction. */
export interface AuditSink {
  record(tx: Tx, event: AuditEvent): void;
}

/** Alias matching the LLD 09 interface name. */
export type AuditService = AuditSink;

export function buildAuditEvent(
  ctx: AuditContext,
  fields: Pick<
    AuditEvent,
    "action" | "entityType" | "entityId" | "baseId" | "before" | "after"
  >,
): AuditEvent {
  return {
    actorId: ctx.actorId,
    correlationId: ctx.correlationId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    ...fields,
  };
}

/** Context for jobs with no signed-in actor (nightly reconciliation). */
export function systemAuditContext(requestId: string): AuditContext {
  return {
    actorId: null,
    correlationId: requestId,
    ipAddress: null,
    userAgent: null,
  };
}

/** No-op stand-in until LLD 09 is merged. Audit rows are not persisted. */
export const noopAuditSink: AuditSink = {
  record() {
    // TODO(merge): replace with LLD 09 AuditService.
  },
};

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
