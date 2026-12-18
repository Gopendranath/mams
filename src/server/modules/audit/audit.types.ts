/**
 * Audit vocabulary, shared by the write path (LLD 09 §6) and the read API.
 * The unions are the single source of truth: the constants below derive the
 * runtime membership sets, and the catalog keeps action and entity type in
 * sync with §5.2.
 */

export const AUDIT_ACTIONS = [
  "PURCHASE_CREATED",
  "TRANSFER_CREATED",
  "TRANSFER_UPDATED",
  "TRANSFER_DISPATCHED",
  "TRANSFER_RECEIVED",
  "TRANSFER_CANCELLED",
  "TRANSFER_REVERSED",
  "ASSIGNMENT_CREATED",
  "ASSIGNMENT_RETURNED",
  "EXPENDITURE_RECORDED",
  "ADJUSTMENT_POSTED",
  "RECONCILIATION_RUN",
  "USER_CREATED",
  "USER_UPDATED",
  "USER_DEACTIVATED",
  "USER_ROLE_CHANGED",
  "BASE_ACCESS_GRANTED",
  "BASE_ACCESS_REVOKED",
  "SESSIONS_REVOKED",
  "BASE_CREATED",
  "BASE_UPDATED",
  "EQUIPMENT_TYPE_CREATED",
  "EQUIPMENT_TYPE_UPDATED",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITY_TYPES = [
  "PURCHASE",
  "TRANSFER",
  "ASSIGNMENT",
  "EXPENDITURE",
  "ADJUSTMENT",
  "RECONCILIATION",
  "USER",
  "USER_BASE_ACCESS",
  "BASE",
  "EQUIPMENT_TYPE",
] as const;

export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/**
 * The `entity_type` half of the §5.2 event catalog. `satisfies` makes a
 * missing or extra action a compile error; the unit test checks the same
 * relation at runtime.
 */
export const AUDIT_EVENT_CATALOG = {
  PURCHASE_CREATED: "PURCHASE",
  TRANSFER_CREATED: "TRANSFER",
  TRANSFER_UPDATED: "TRANSFER",
  TRANSFER_DISPATCHED: "TRANSFER",
  TRANSFER_RECEIVED: "TRANSFER",
  TRANSFER_CANCELLED: "TRANSFER",
  TRANSFER_REVERSED: "TRANSFER",
  ASSIGNMENT_CREATED: "ASSIGNMENT",
  ASSIGNMENT_RETURNED: "ASSIGNMENT",
  EXPENDITURE_RECORDED: "EXPENDITURE",
  ADJUSTMENT_POSTED: "ADJUSTMENT",
  RECONCILIATION_RUN: "RECONCILIATION",
  USER_CREATED: "USER",
  USER_UPDATED: "USER",
  USER_DEACTIVATED: "USER",
  USER_ROLE_CHANGED: "USER",
  BASE_ACCESS_GRANTED: "USER_BASE_ACCESS",
  BASE_ACCESS_REVOKED: "USER_BASE_ACCESS",
  SESSIONS_REVOKED: "USER",
  BASE_CREATED: "BASE",
  BASE_UPDATED: "BASE",
  EQUIPMENT_TYPE_CREATED: "EQUIPMENT_TYPE",
  EQUIPMENT_TYPE_UPDATED: "EQUIPMENT_TYPE",
} satisfies Record<AuditAction, AuditEntityType>;

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Top-level JSON object; arrays and scalars are wrapped as `{items: […]}`. */
export type JsonSnapshot = { [key: string]: JsonValue };

/** Request facts shared by every event produced for one command. */
export interface AuditContext {
  /** Null only for scheduled system jobs. */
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

/** Validated `GET /api/v1/audit-logs` query (LLD 09 §7.1). */
export interface AuditQuery {
  page: number;
  pageSize: number;
  entityType?: AuditEntityType;
  entityId?: string;
  actorId?: string;
  baseId?: string;
  action?: AuditAction;
  /** Inclusive UTC day, `YYYY-MM-DD`. */
  from?: string;
  /** Exclusive UTC day, `YYYY-MM-DD`. */
  to?: string;
  order: "asc" | "desc";
}

/**
 * Caller's read scope. Mirrors `baseScopeFilter` (LLD 02): `all` for Admin,
 * `in` for a scoped role. An empty `baseIds` must compile to `WHERE 1 = 0`.
 */
export type AuditScope =
  { kind: "all" } | { kind: "in"; baseIds: readonly string[] };

/** One `audit_logs` row as stored. */
export interface AuditLogRecord {
  id: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  baseId: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  correlationId: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

/** Row plus the read-time actor display name (left join on `user`). */
export interface AuditLogRow extends AuditLogRecord {
  actorName: string | null;
}

/** §7.1 response item: parsed snapshots, immutable actor ID, display name. */
export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorName: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  baseId: string | null;
  before: JsonSnapshot | null;
  after: JsonSnapshot | null;
  correlationId: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}
