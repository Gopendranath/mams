import { InternalError } from "@/lib/errors";
import type { JsonSnapshot, JsonValue } from "./audit.types";

/**
 * Snapshot capture bounds (LLD 09 §5.4). Truncation never drops the audit row:
 * it preserves the fact that the action occurred, only the payload shrinks.
 */
export const MAX_SNAPSHOT_DEPTH = 6;
export const MAX_ARRAY_ITEMS = 100;
export const MAX_STRING_LENGTH = 2048;
export const MAX_SNAPSHOT_BYTES = 8 * 1024;
export const STRING_TRUNCATION_MARKER = "…[TRUNCATED]";
export const DEPTH_TRUNCATION_MARKER = "[TRUNCATED]";
export const REDACTED = "[REDACTED]";

/** A snapshot cannot be serialized: the caller must build a JSON projection. */
export class AuditSnapshotError extends InternalError {
  constructor(reason: string) {
    super(`Audit snapshot is invalid: ${reason}`);
  }
}

/**
 * Deny-list on normalized keys (lowercase, non-alphanumerics removed), so
 * `password_hash`, `passwordHash` and `PASSWORD-HASH` all match.
 */
const DENIED_KEYS: ReadonlySet<string> = new Set(
  [
    "password",
    "passwordHash",
    "token",
    "sessionToken",
    "accessToken",
    "refreshToken",
    "secret",
    "apiKey",
    "authorization",
    "cookie",
    "setCookie",
    "credential",
    "privateKey",
    "idempotencyKey",
  ].map(normalizeKey),
);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

let truncatedSnapshots = 0;

/** Metric hook for `audit_snapshot_truncated_total` (LLD 09 §11.2). */
export function getSnapshotTruncationCount(): number {
  return truncatedSnapshots;
}

export function resetSnapshotTruncationCount(): void {
  truncatedSnapshots = 0;
}

interface SanitizeState {
  truncated: boolean;
}

function sanitizeValue(
  value: unknown,
  depth: number,
  state: SanitizeState,
): JsonValue {
  if (depth > MAX_SNAPSHOT_DEPTH) {
    state.truncated = true;
    return DEPTH_TRUNCATION_MARKER;
  }

  if (value === null) return null;
  switch (typeof value) {
    case "string":
      if (value.length > MAX_STRING_LENGTH) {
        state.truncated = true;
        return value.slice(0, MAX_STRING_LENGTH) + STRING_TRUNCATION_MARKER;
      }
      return value;
    case "number":
      return Number.isFinite(value) ? value : null;
    case "boolean":
      return value;
    case "undefined":
      return null;
    case "object":
      break; // arrays and plain objects are handled below
    default:
      throw new AuditSnapshotError(`unsupported ${typeof value} value`);
  }

  if (Array.isArray(value)) {
    const kept = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeValue(item, depth + 1, state));
    const omitted = value.length - kept.length;
    if (omitted > 0) {
      state.truncated = true;
      kept.push(`[OMITTED ${omitted} ITEMS]`);
    }
    return kept;
  }

  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new AuditSnapshotError("only plain objects are supported");
  }
  const record = value as Record<string, unknown>;
  const output: Record<string, JsonValue> = {};
  for (const key of Object.keys(record)) {
    const entry = record[key];
    if (DENIED_KEYS.has(normalizeKey(key))) {
      output[key] = REDACTED;
    } else if (entry !== undefined) {
      output[key] = sanitizeValue(entry, depth + 1, state);
    }
  }
  return output;
}

/**
 * Redacts secrets, applies depth/item/string bounds and enforces the 8 KiB
 * serialized limit. The top level must be an object. When the serialized
 * snapshot is still too large it is replaced by
 * `{_truncated: true, _bytes, _keys}` and the truncation counter increments.
 */
export function sanitizeSnapshot(snapshot: unknown): JsonSnapshot {
  if (
    snapshot === null ||
    typeof snapshot !== "object" ||
    Array.isArray(snapshot)
  ) {
    throw new AuditSnapshotError("the top level must be a JSON object");
  }

  const state: SanitizeState = { truncated: false };
  const sanitized = sanitizeValue(snapshot, 0, state) as JsonSnapshot;
  const serialized = JSON.stringify(sanitized);
  const bytes = Buffer.byteLength(serialized, "utf8");

  let result = sanitized;
  if (bytes > MAX_SNAPSHOT_BYTES) {
    state.truncated = true;
    const keys = Object.keys(sanitized)
      .slice(0, 50)
      .map((key) => key.slice(0, 64));
    result = { _truncated: true, _bytes: bytes, _keys: keys };
  }

  if (state.truncated) truncatedSnapshots += 1;
  return result;
}
