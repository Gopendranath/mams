import { relations, sql } from "drizzle-orm";
import { check, index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "../auth-schema";
import { bases } from "./bases";

/**
 * Append-only business audit trail. Owned by LLD 09.
 * UPDATE/DELETE triggers live in the custom migration, not in this schema.
 */
export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").references(() => user.id, {
      onDelete: "restrict",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    baseId: text("base_id").references(() => bases.id, {
      onDelete: "restrict",
    }),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    correlationId: text("correlation_id").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
  (table) => [
    index("idx_audit_logs_entity").on(
      table.entityType,
      table.entityId,
      table.createdAt,
    ),
    index("idx_audit_logs_actor").on(table.actorId, table.createdAt),
    index("idx_audit_logs_base").on(table.baseId, table.createdAt),
    index("idx_audit_logs_action").on(table.action, table.createdAt),
    index("idx_audit_logs_correlation").on(table.correlationId),
    check(
      "ck_audit_logs_action_format",
      sql`length(${table.action}) <= 64
        AND ${table.action} GLOB '[A-Z][A-Z0-9]*_[A-Z][A-Z0-9_]*'`,
    ),
    check(
      "ck_audit_logs_entity_type_format",
      sql`length(${table.entityType}) <= 64
        AND ${table.entityType} GLOB '[A-Z][A-Z0-9_]*'`,
    ),
    check(
      "ck_audit_logs_entity_id_length",
      sql`length(${table.entityId}) BETWEEN 1 AND 128`,
    ),
    check(
      "ck_audit_logs_correlation_id_length",
      sql`length(${table.correlationId}) BETWEEN 1 AND 128`,
    ),
    check(
      "ck_audit_logs_ip_address_length",
      sql`${table.ipAddress} IS NULL OR length(${table.ipAddress}) <= 45`,
    ),
    check(
      "ck_audit_logs_user_agent_length",
      sql`${table.userAgent} IS NULL OR length(${table.userAgent}) <= 512`,
    ),
    check(
      "ck_audit_logs_before_json",
      sql`${table.beforeJson} IS NULL OR json_valid(${table.beforeJson})`,
    ),
    check(
      "ck_audit_logs_after_json",
      sql`${table.afterJson} IS NULL OR json_valid(${table.afterJson})`,
    ),
    check(
      "ck_audit_logs_actor_or_system",
      sql`${table.actorId} IS NOT NULL OR ${table.action} = 'RECONCILIATION_RUN'`,
    ),
    check(
      "ck_audit_logs_snapshot_present",
      sql`${table.beforeJson} IS NOT NULL OR ${table.afterJson} IS NOT NULL`,
    ),
  ],
);

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(user, {
    fields: [auditLogs.actorId],
    references: [user.id],
  }),
  base: one(bases, {
    fields: [auditLogs.baseId],
    references: [bases.id],
  }),
}));
