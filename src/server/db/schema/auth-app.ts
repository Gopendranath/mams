import { relations } from "drizzle-orm";
import { index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "../auth-schema";
import { bases } from "./bases";

/**
 * Base scope grants. Owned by LLD 02.
 * Composite PK implements the unique (user_id, base_id) pair and serves
 * scope resolution; there is no update path (replace = delete + insert).
 */
export const userBaseAccess = sqliteTable(
  "user_base_access",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    baseId: text("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    grantedBy: text("granted_by").references(() => user.id, {
      onDelete: "restrict",
    }),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.baseId] }),
    index("ix_user_base_access_base_user").on(table.baseId, table.userId),
  ],
);

export const userBaseAccessRelations = relations(userBaseAccess, ({ one }) => ({
  user: one(user, {
    fields: [userBaseAccess.userId],
    references: [user.id],
    relationName: "userBaseAccessUser",
  }),
  base: one(bases, {
    fields: [userBaseAccess.baseId],
    references: [bases.id],
  }),
  grantedBy: one(user, {
    fields: [userBaseAccess.grantedBy],
    references: [user.id],
    relationName: "userBaseAccessGrantedBy",
  }),
}));
