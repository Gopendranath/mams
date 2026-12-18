import { isIP } from "node:net";
import { type Clock, systemClock } from "@/lib/clock";
import { InternalError, ProgrammerError } from "@/lib/errors";
import { newId } from "@/lib/ids";
import { getSqlite } from "@/server/db";
import type { Tx } from "@/server/db/tx";
import { sanitizeSnapshot } from "./audit.redact";
import { insertAuditLog } from "./audit.repository";
import {
  AUDIT_EVENT_CATALOG,
  type AuditContext,
  type AuditEvent,
} from "./audit.types";

const MAX_ID_LENGTH = 128;
const MAX_USER_AGENT_LENGTH = 512;

/**
 * Canonical event factory. Callers pass `before`/`after` by name; positional
 * snapshot arguments are not accepted (LLD 09 §6).
 */
export function buildAuditEvent(
  ctx: AuditContext,
  fields: Pick<
    AuditEvent,
    "action" | "entityType" | "entityId" | "baseId" | "before" | "after"
  >,
): AuditEvent {
  return {
    actorId: ctx.actorId,
    action: fields.action,
    entityType: fields.entityType,
    entityId: fields.entityId,
    baseId: fields.baseId,
    before: fields.before,
    after: fields.after,
    correlationId: ctx.correlationId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  };
}

/** IPv4 as-is; IPv6 lowercased; anything unparsable is unknown (null). */
function normalizeIpAddress(value: string | null): string | null {
  if (value === null) return null;
  const raw = value.trim();
  if (raw.length === 0) return null;
  if (isIP(raw) === 4) return raw;
  if (isIP(raw) === 6) return raw.toLowerCase();
  return null;
}

function normalizeUserAgent(value: string | null): string | null {
  if (value === null) return null;
  const raw = value.trim();
  if (raw.length === 0) return null;
  return raw.slice(0, MAX_USER_AGENT_LENGTH);
}

/**
 * record() joins the caller's write transaction; it never opens one. Without
 * an active transaction the contract is broken, so this is a programmer
 * error rather than a best-effort write.
 */
function assertActiveTransaction(): void {
  if (!getSqlite().inTransaction) {
    throw new ProgrammerError(
      "AuditService.record requires an active transaction: pass the caller's Tx.",
    );
  }
}

function assertEvent(event: AuditEvent): void {
  if (event.actorId === null && event.action !== "RECONCILIATION_RUN") {
    throw new ProgrammerError(
      "A null audit actor is allowed only for RECONCILIATION_RUN.",
    );
  }
  if (!Object.hasOwn(AUDIT_EVENT_CATALOG, event.action)) {
    throw new ProgrammerError(`Unknown audit action: ${event.action}.`);
  }
  if (AUDIT_EVENT_CATALOG[event.action] !== event.entityType) {
    throw new ProgrammerError(
      `Audit action ${event.action} belongs to ${AUDIT_EVENT_CATALOG[event.action]}, not ${event.entityType}.`,
    );
  }
  if (
    event.correlationId.length < 1 ||
    event.correlationId.length > MAX_ID_LENGTH
  ) {
    throw new ProgrammerError("Audit correlationId must be 1-128 characters.");
  }
  if (event.entityId.length < 1 || event.entityId.length > MAX_ID_LENGTH) {
    throw new ProgrammerError("Audit entityId must be 1-128 characters.");
  }
  if (event.before === null && event.after === null) {
    throw new ProgrammerError(
      "Audit event needs a before or an after snapshot.",
    );
  }
}

function writeAuditEvent(tx: Tx, event: AuditEvent, clock: Clock): void {
  assertActiveTransaction();
  assertEvent(event);

  // Snapshots are sanitized and bounded before storage (AUD-5, AUD-6).
  const beforeJson =
    event.before === null
      ? null
      : JSON.stringify(sanitizeSnapshot(event.before));
  const afterJson =
    event.after === null ? null : JSON.stringify(sanitizeSnapshot(event.after));

  try {
    insertAuditLog(tx, {
      id: newId(),
      actorId: event.actorId,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      baseId: event.baseId,
      beforeJson,
      afterJson,
      correlationId: event.correlationId,
      ipAddress: normalizeIpAddress(event.ipAddress),
      userAgent: normalizeUserAgent(event.userAgent),
      createdAt: clock.now().toISOString(),
    });
  } catch (error) {
    // A failed audit insert means the audit trail is broken: always a server
    // fault (500 INTERNAL_ERROR), never a 409 CONFLICT even for SQLite
    // constraint errors (LLD 09 §10).
    const wrapped = new InternalError("Audit write failed.");
    (wrapped as { cause?: unknown }).cause = error;
    throw wrapped;
  }
}

/** The only write path into `audit_logs` (AUD-1). */
export interface AuditService {
  /** Inserts one audit row inside the caller's transaction. */
  record(tx: Tx, event: AuditEvent): void;
}

export interface AuditServiceDeps {
  clock?: Clock;
}

export function createAuditService(deps: AuditServiceDeps = {}): AuditService {
  const clock = deps.clock ?? systemClock;
  return {
    record: (tx, event) => writeAuditEvent(tx, event, clock),
  };
}

export const auditService: AuditService = createAuditService();
