import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "../auth-schema";
import { bases } from "./bases";
import { equipmentTypes } from "./equipment";
import { assets } from "./inventory";

export const assignmentStatuses = [
  "OPEN",
  "PARTIALLY_RETURNED",
  "RETURNED",
] as const;
export type AssignmentStatus = (typeof assignmentStatuses)[number];

/**
 * Assignment header. Owned by LLD 07.
 * RETURNED is terminal; closed_at is non-null exactly in that state.
 */
export const assignments = sqliteTable(
  "assignments",
  {
    id: text("id").primaryKey(),
    baseId: text("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    assigneeName: text("assignee_name").notNull(),
    assigneeServiceNumber: text("assignee_service_number").notNull(),
    assigneeRank: text("assignee_rank").notNull(),
    assigneeUnit: text("assignee_unit").notNull(),
    assignedAt: text("assigned_at").notNull(),
    status: text("status", { enum: assignmentStatuses })
      .notNull()
      .default("OPEN"),
    notes: text("notes"),
    clientOperationId: text("client_operation_id").notNull(),
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    closedAt: text("closed_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("ux_assignments_operation").on(table.clientOperationId),
    index("ix_assignments_base_status").on(table.baseId, table.status),
    index("ix_assignments_base_assigned_at").on(table.baseId, table.assignedAt),
    index("ix_assignments_service_number").on(table.assigneeServiceNumber),
    check(
      "ck_assignments_status",
      sql`${table.status} IN ('OPEN', 'PARTIALLY_RETURNED', 'RETURNED')`,
    ),
    check(
      "ck_assignments_closed_at",
      sql`(${table.status} = 'RETURNED') = (${table.closedAt} IS NOT NULL)`,
    ),
    check(
      "ck_assignments_assignee_name",
      sql`length(trim(${table.assigneeName})) BETWEEN 1 AND 200`,
    ),
    check(
      "ck_assignments_service_number",
      sql`length(${table.assigneeServiceNumber}) BETWEEN 1 AND 64`,
    ),
    check(
      "ck_assignments_rank",
      sql`length(${table.assigneeRank}) BETWEEN 1 AND 64`,
    ),
    check(
      "ck_assignments_unit",
      sql`length(${table.assigneeUnit}) BETWEEN 1 AND 120`,
    ),
    check(
      "ck_assignments_notes",
      sql`${table.notes} IS NULL OR length(${table.notes}) <= 1000`,
    ),
    check(
      "ck_assignments_assigned_at",
      sql`${table.assignedAt} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
  ],
);

/**
 * Assignment line: allocation plus settlement projection. Owned by LLD 07.
 * `returned_qty` and `expended_qty` are projections of the event tables.
 */
export const assignmentItems = sqliteTable(
  "assignment_items",
  {
    id: text("id").primaryKey(),
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "restrict" }),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    assetId: text("asset_id").references(() => assets.id, {
      onDelete: "restrict",
    }),
    quantity: integer("quantity").notNull(),
    returnedQty: integer("returned_qty").notNull().default(0),
    expendedQty: integer("expended_qty").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("ix_assignment_items_assignment").on(table.assignmentId),
    index("ix_assignment_items_equipment").on(table.equipmentTypeId),
    uniqueIndex("ux_assignment_items_assignment_asset")
      .on(table.assignmentId, table.assetId)
      .where(sql`${table.assetId} IS NOT NULL`),
    uniqueIndex("ux_assignment_items_assignment_type")
      .on(table.assignmentId, table.equipmentTypeId)
      .where(sql`${table.assetId} IS NULL`),
    check("ck_assignment_items_quantity", sql`${table.quantity} > 0`),
    check(
      "ck_assignment_items_serialized_quantity",
      sql`${table.assetId} IS NULL OR ${table.quantity} = 1`,
    ),
    check("ck_assignment_items_returned_qty", sql`${table.returnedQty} >= 0`),
    check("ck_assignment_items_expended_qty", sql`${table.expendedQty} >= 0`),
    check(
      "ck_assignment_items_settled_lte_quantity",
      sql`${table.returnedQty} + ${table.expendedQty} <= ${table.quantity}`,
    ),
  ],
);

/**
 * Append-only return event. Owned by LLD 07.
 * A trigger rejects UPDATE/DELETE in the custom migration.
 */
export const assignmentReturns = sqliteTable(
  "assignment_returns",
  {
    id: text("id").primaryKey(),
    assignmentItemId: text("assignment_item_id")
      .notNull()
      .references(() => assignmentItems.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    returnedAt: text("returned_at").notNull(),
    returnedById: text("returned_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    notes: text("notes"),
    clientOperationId: text("client_operation_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("ix_assignment_returns_item_returned").on(
      table.assignmentItemId,
      table.returnedAt,
    ),
    uniqueIndex("ux_assignment_returns_operation").on(table.clientOperationId),
    check("ck_assignment_returns_quantity", sql`${table.quantity} > 0`),
    check(
      "ck_assignment_returns_notes",
      sql`${table.notes} IS NULL OR length(${table.notes}) <= 500`,
    ),
  ],
);

/**
 * Expenditure header. Owned by LLD 07.
 * Terminal at creation; no status column and no update/delete path.
 */
export const expenditures = sqliteTable(
  "expenditures",
  {
    id: text("id").primaryKey(),
    baseId: text("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    expendedAt: text("expended_at").notNull(),
    reason: text("reason").notNull(),
    notes: text("notes"),
    clientOperationId: text("client_operation_id").notNull(),
    recordedById: text("recorded_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("ux_expenditures_operation").on(table.clientOperationId),
    index("ix_expenditures_base_expended_at").on(
      table.baseId,
      table.expendedAt,
    ),
    index("ix_expenditures_recorded_by_created").on(
      table.recordedById,
      table.createdAt,
    ),
    check(
      "ck_expenditures_expended_at",
      sql`${table.expendedAt} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      "ck_expenditures_reason",
      sql`length(trim(${table.reason})) BETWEEN 1 AND 500`,
    ),
    check(
      "ck_expenditures_notes",
      sql`${table.notes} IS NULL OR length(${table.notes}) <= 1000`,
    ),
  ],
);

/**
 * Expenditure line. Owned by LLD 07.
 * `assignment_item_id` is set iff stock came from an assignment.
 */
export const expenditureItems = sqliteTable(
  "expenditure_items",
  {
    id: text("id").primaryKey(),
    expenditureId: text("expenditure_id")
      .notNull()
      .references(() => expenditures.id, { onDelete: "restrict" }),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    assetId: text("asset_id").references(() => assets.id, {
      onDelete: "restrict",
    }),
    assignmentItemId: text("assignment_item_id").references(
      () => assignmentItems.id,
      { onDelete: "restrict" },
    ),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("ix_expenditure_items_expenditure").on(table.expenditureId),
    index("ix_expenditure_items_assignment").on(table.assignmentItemId),
    uniqueIndex("ux_expenditure_items_asset")
      .on(table.expenditureId, table.assetId)
      .where(sql`${table.assetId} IS NOT NULL`),
    uniqueIndex("ux_expenditure_items_type")
      .on(table.expenditureId, table.equipmentTypeId)
      .where(
        sql`${table.assetId} IS NULL AND ${table.assignmentItemId} IS NULL`,
      ),
    uniqueIndex("ux_expenditure_items_assignment")
      .on(table.expenditureId, table.assignmentItemId)
      .where(sql`${table.assignmentItemId} IS NOT NULL`),
    check("ck_expenditure_items_quantity", sql`${table.quantity} > 0`),
    check(
      "ck_expenditure_items_serialized_quantity",
      sql`${table.assetId} IS NULL OR ${table.quantity} = 1`,
    ),
  ],
);

export const assignmentsRelations = relations(assignments, ({ one, many }) => ({
  base: one(bases, {
    fields: [assignments.baseId],
    references: [bases.id],
  }),
  createdBy: one(user, {
    fields: [assignments.createdById],
    references: [user.id],
  }),
  items: many(assignmentItems),
}));

export const assignmentItemsRelations = relations(
  assignmentItems,
  ({ one, many }) => ({
    assignment: one(assignments, {
      fields: [assignmentItems.assignmentId],
      references: [assignments.id],
    }),
    equipmentType: one(equipmentTypes, {
      fields: [assignmentItems.equipmentTypeId],
      references: [equipmentTypes.id],
    }),
    asset: one(assets, {
      fields: [assignmentItems.assetId],
      references: [assets.id],
    }),
    returns: many(assignmentReturns),
  }),
);

export const assignmentReturnsRelations = relations(
  assignmentReturns,
  ({ one }) => ({
    assignmentItem: one(assignmentItems, {
      fields: [assignmentReturns.assignmentItemId],
      references: [assignmentItems.id],
    }),
    returnedBy: one(user, {
      fields: [assignmentReturns.returnedById],
      references: [user.id],
    }),
  }),
);

export const expendituresRelations = relations(
  expenditures,
  ({ one, many }) => ({
    base: one(bases, {
      fields: [expenditures.baseId],
      references: [bases.id],
    }),
    recordedBy: one(user, {
      fields: [expenditures.recordedById],
      references: [user.id],
    }),
    items: many(expenditureItems),
  }),
);

export const expenditureItemsRelations = relations(
  expenditureItems,
  ({ one }) => ({
    expenditure: one(expenditures, {
      fields: [expenditureItems.expenditureId],
      references: [expenditures.id],
    }),
    equipmentType: one(equipmentTypes, {
      fields: [expenditureItems.equipmentTypeId],
      references: [equipmentTypes.id],
    }),
    asset: one(assets, {
      fields: [expenditureItems.assetId],
      references: [assets.id],
    }),
    assignmentItem: one(assignmentItems, {
      fields: [expenditureItems.assignmentItemId],
      references: [assignmentItems.id],
    }),
  }),
);
