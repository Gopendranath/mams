import type { Tx } from "@/server/db/tx";
import { auditService } from "@/server/modules/audit/audit.service";
import type { AuditEvent } from "@/server/modules/audit/audit.types";

/**
 * Composition shim between the users module and the merged audit module.
 * The audit module (LLD 09) is the only owner of audit storage and types.
 */
export type {
  AuditAction,
  AuditContext,
  AuditEntityType,
  AuditEvent,
  JsonSnapshot,
  JsonValue,
} from "@/server/modules/audit/audit.types";
export { buildAuditEvent } from "@/server/modules/audit/audit.service";

/** Narrow write port used by user administration. */
export interface AuditSink {
  record(tx: Tx, event: AuditEvent): void;
}

export function getAuditSink(): AuditSink {
  return auditService;
}

export interface RecordingAuditSink extends AuditSink {
  readonly events: AuditEvent[];
}

/** Test adapter: keeps events in memory and can inject a failure. */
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
