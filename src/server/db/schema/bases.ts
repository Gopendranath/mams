import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Military bases (tenant boundary). Owned by LLD 03.
 * Rows are deactivated, never deleted; every referencing table uses RESTRICT.
 */
export const bases = sqliteTable(
  "bases",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("ux_bases_code").on(table.code),
    index("ix_bases_active_name").on(table.isActive, table.name),
    check(
      "ck_bases_code_format",
      sql`${table.code} = upper(${table.code})
        AND length(${table.code}) BETWEEN 2 AND 16
        AND ${table.code} GLOB '[A-Z][A-Z0-9-]*'
        AND ${table.code} NOT GLOB '*[^A-Z0-9-]*'`,
    ),
    check(
      "ck_bases_name_length",
      sql`length(trim(${table.name})) BETWEEN 2 AND 120`,
    ),
    check("ck_bases_is_active", sql`${table.isActive} IN (0, 1)`),
  ],
);

export type BaseRow = typeof bases.$inferSelect;
export type NewBaseRow = typeof bases.$inferInsert;
