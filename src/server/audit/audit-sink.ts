import { ProgrammerError } from "@/lib/errors";
import type { Tx } from "@/server/db/tx";

/**
 * Narrow local copy of the LLD 09 audit interface.
 *
 * TODO(merge): replace these declarations with imports from the merged
 * `src/server/audit/` module and wire `getAuditSink()` to LLD 09's
 * `AuditService`. No audit storage is implemented here.
 */

export type AuditAction =
  | "PURCHASE_CREATED"
  | "TRANSFER_CREATED"
  | "TRANSFER_UPDATED"
  | "TRANSFER_DISPATCHED"
  | "TRANSFER_RECEIVED"
  | "TRANSFER_CANCELLED"
  | "TRANSFER_REVERSED"
  | "ASSIGNMENT_CREATED"
  | "ASSIGNMENT_RETURNED"
  | "EXPENDITURE_RECORDED"
  | "ADJUSTMENT_POSTED"
  | "RECONCILIATION_RUN"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_DEACTIVATED"
  | "USER_ROLE_CHANGED"
  | "BASE_ACCESS_GRANTED"
  | "BASE_ACCESS_REVOKED"
  | "SESSIONS_REVOKED"
  | "BASE_CREATED"
  | "BASE_UPDATED"
  | "EQUIPMENT_TYPE_CREATED"
  | "EQUIPMENT_TYPE_UPDATED";

export type AuditEntityType =
  | "PURCHASE"
  | "TRANSFER"
  | "ASSIGNMENT"
  | "EXPENDITURE"
  | "ADJUSTMENT"
  | "RECONCILIATION"
  | "USER"
  | "USER_BASE_ACCESS"
  | "BASE"
  | "EQUIPMENT_TYPE";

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

export interface AuditSink {
  /** Records one audit event inside the caller's transaction. */
  record(tx: Tx, event: AuditEvent): void;
}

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

export interface RecordingAuditSink extends AuditSink {
  readonly events: AuditEvent[];
}

/**
 * Test adapter: keeps every event in memory and lets a test inject a failure
 * to prove the caller's transaction rolls back atomically.
 */
export function createRecordingAuditSink(
  onRecord?: (event: AuditEvent) => void,
): RecordingAuditSink {
  const events: AuditEvent[] = [];
  return {
    events,
    record(_tx: Tx, event: AuditEvent): void {
      onRecord?.(event);
      events.push(event);
    },
  };
}

/**
 * TODO(merge): wire LLD 09 AuditService.
 *
 * Until the audit module lands, user-administration commands refuse to run
 * rather than commit unaudited changes: an unaudited role or access change is
 * worse than an unavailable one.
 */
const pendingMergeAuditSink: AuditSink = {
  record(): void {
    throw new ProgrammerError(
      "TODO(merge): LLD 09 AuditService is not wired; refusing to commit an unaudited user change.",
    );
  },
};

export function getAuditSink(): AuditSink {
  return pendingMergeAuditSink;
}
