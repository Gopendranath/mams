import { InternalError } from "@/lib/errors";
import { createLogger } from "@/lib/logger";
import type {
  AuditAction,
  AuditEntityType,
  AuditLogDto,
  AuditLogRow,
  JsonSnapshot,
} from "./audit.types";

const logger = createLogger({ module: "audit" });

function parseSnapshot(
  raw: string | null,
  rowId: string,
  field: "before" | "after",
): JsonSnapshot | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      throw new Error("snapshot is not a JSON object");
    }
    return parsed as JsonSnapshot;
  } catch {
    // Logged with the row ID only: the payload never reaches the logs.
    logger("error", { auditLogId: rowId, field }, "audit.read.invalid_payload");
    throw new InternalError("Stored audit payload is invalid.");
  }
}

/**
 * §7.1 DTO: parsed snapshots, the immutable actor ID and a display name
 * resolved at read time. A null actor (system job) renders as "System"; a
 * rename changes the display name, never the identity.
 */
export function toAuditLogDto(row: AuditLogRow): AuditLogDto {
  return {
    id: row.id,
    actorId: row.actorId,
    actorName: row.actorId === null ? "System" : (row.actorName ?? "Unknown"),
    action: row.action as AuditAction,
    entityType: row.entityType as AuditEntityType,
    entityId: row.entityId,
    baseId: row.baseId,
    before: parseSnapshot(row.beforeJson, row.id, "before"),
    after: parseSnapshot(row.afterJson, row.id, "after"),
    correlationId: row.correlationId,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    createdAt: row.createdAt,
  };
}
