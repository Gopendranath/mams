import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "../auth-schema";

/**
 * Completed idempotent commands. A row exists only for a committed 2xx
 * response; immutable after commit except expiry deletion. Operational data,
 * not audit data (accountability lives in `audit_logs`).
 */
export const idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code").notNull(),
    responseBody: text("response_body").notNull(),
    requestId: text("request_id").notNull(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
  },
  (table) => [
    uniqueIndex("idempotency_keys_user_endpoint_key_uq").on(
      table.userId,
      table.endpoint,
      table.key,
    ),
    index("idempotency_keys_expires_at_idx").on(table.expiresAt),
    check(
      "idempotency_keys_endpoint_check",
      sql`length(${table.endpoint}) between 1 and 512`,
    ),
    check(
      "idempotency_keys_key_check",
      sql`length(${table.key}) between 1 and 255`,
    ),
    check(
      "idempotency_keys_request_hash_check",
      sql`length(${table.requestHash}) = 64`,
    ),
    check(
      "idempotency_keys_status_code_check",
      sql`${table.statusCode} between 200 and 299`,
    ),
  ],
);

export type IdempotencyKey = typeof idempotencyKeys.$inferSelect;
export type NewIdempotencyKey = typeof idempotencyKeys.$inferInsert;
