import { randomBytes } from "node:crypto";

/**
 * UUIDv7: 48-bit Unix epoch milliseconds, then random bits with version 7 and
 * the RFC 9562 variant. Time-sortable, which keeps primary keys locality
 * friendly for SQLite's B-tree.
 */
export function newId(): string {
  const bytes = randomBytes(16);
  let timestamp = Date.now();
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = timestamp % 256;
    timestamp = Math.floor(timestamp / 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

/** `req_` plus 32 lowercase hex characters of a UUIDv7. */
export function newRequestId(): string {
  return `req_${newId().replaceAll("-", "")}`;
}
