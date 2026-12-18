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
import { equipmentTypes, trackingModes } from "./equipment";

export const purchaseStatuses = ["RECORDED"] as const;
export type PurchaseStatus = (typeof purchaseStatuses)[number];

/**
 * Posted purchase header. Owned by LLD 05.
 * Immutable after insert: no update, void or delete path.
 */
export const purchases = sqliteTable(
  "purchases",
  {
    id: text("id").primaryKey(),
    baseId: text("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    purchaseDate: text("purchase_date").notNull(),
    reference: text("reference"),
    status: text("status", { enum: purchaseStatuses })
      .notNull()
      .default("RECORDED"),
    clientOperationId: text("client_operation_id").notNull(),
    recordedBy: text("recorded_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    uniqueIndex("ux_purchases_operation").on(table.clientOperationId),
    index("ix_purchases_base_date").on(table.baseId, table.purchaseDate),
    index("ix_purchases_base_recorded").on(table.baseId, table.recordedAt),
    check("ck_purchases_status", sql`${table.status} IN ('RECORDED')`),
    check(
      "ck_purchases_date",
      sql`${table.purchaseDate} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND date(${table.purchaseDate}) IS ${table.purchaseDate}`,
    ),
    check(
      "ck_purchases_reference_length",
      sql`${table.reference} IS NULL
        OR length(${table.reference}) BETWEEN 1 AND 200`,
    ),
  ],
);

/**
 * Purchase line. Owned by LLD 05.
 * `tracking_mode` is a snapshot; `asset_ids_json` is the serialized line's
 * created asset IDs.
 */
export const purchaseItems = sqliteTable(
  "purchase_items",
  {
    id: text("id").primaryKey(),
    purchaseId: text("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "restrict" }),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    lineNo: integer("line_no").notNull(),
    trackingMode: text("tracking_mode", { enum: trackingModes }).notNull(),
    quantity: integer("quantity").notNull(),
    assetIdsJson: text("asset_ids_json"),
  },
  (table) => [
    uniqueIndex("ux_purchase_items_type").on(
      table.purchaseId,
      table.equipmentTypeId,
    ),
    uniqueIndex("ux_purchase_items_line").on(table.purchaseId, table.lineNo),
    index("ix_purchase_items_equipment").on(
      table.equipmentTypeId,
      table.purchaseId,
    ),
    check("ck_purchase_items_line_no", sql`${table.lineNo} > 0`),
    check("ck_purchase_items_quantity", sql`${table.quantity} > 0`),
    check(
      "ck_purchase_items_tracking_mode",
      sql`${table.trackingMode} IN ('QUANTITY', 'SERIALIZED')`,
    ),
    check(
      "ck_purchase_items_asset_ids",
      sql`(${table.trackingMode} = 'QUANTITY' AND ${table.assetIdsJson} IS NULL)
        OR (${table.trackingMode} = 'SERIALIZED'
          AND ${table.assetIdsJson} IS NOT NULL
          AND json_valid(${table.assetIdsJson})
          AND json_array_length(${table.assetIdsJson}) = ${table.quantity})`,
    ),
  ],
);

export const purchasesRelations = relations(purchases, ({ one, many }) => ({
  base: one(bases, {
    fields: [purchases.baseId],
    references: [bases.id],
  }),
  recordedBy: one(user, {
    fields: [purchases.recordedBy],
    references: [user.id],
  }),
  items: many(purchaseItems),
}));

export const purchaseItemsRelations = relations(purchaseItems, ({ one }) => ({
  purchase: one(purchases, {
    fields: [purchaseItems.purchaseId],
    references: [purchases.id],
  }),
  equipmentType: one(equipmentTypes, {
    fields: [purchaseItems.equipmentTypeId],
    references: [equipmentTypes.id],
  }),
}));
