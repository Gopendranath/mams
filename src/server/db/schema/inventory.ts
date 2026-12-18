import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "../auth-schema";
import { bases } from "./bases";
import { equipmentTypes } from "./equipment";

export const assetStatuses = [
  "IN_STOCK",
  "IN_TRANSIT",
  "ASSIGNED",
  "EXPENDED",
  "RETIRED",
] as const;
export type AssetStatus = (typeof assetStatuses)[number];

export const movementKinds = [
  "PURCHASE",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "EXPENDITURE",
  "ADJUSTMENT",
] as const;
export type MovementKind = (typeof movementKinds)[number];

export const movementSourceTypes = [
  "PURCHASE",
  "TRANSFER",
  "EXPENDITURE",
  "ADJUSTMENT",
] as const;
export type MovementSourceType = (typeof movementSourceTypes)[number];

/**
 * Serialized asset registry. Owned by LLD 04.
 * Identity columns are immutable; status and location move through guarded
 * transitions. `base_id` is null only while IN_TRANSIT.
 */
export const assets = sqliteTable(
  "assets",
  {
    id: text("id").primaryKey(),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    serialNumber: text("serial_number").notNull(),
    status: text("status", { enum: assetStatuses }).notNull(),
    baseId: text("base_id").references(() => bases.id, {
      onDelete: "restrict",
    }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("ux_assets_type_serial").on(
      table.equipmentTypeId,
      table.serialNumber,
    ),
    index("ix_assets_base_type_status").on(
      table.baseId,
      table.equipmentTypeId,
      table.status,
    ),
    index("ix_assets_status").on(table.status),
    check(
      "ck_assets_serial_length",
      sql`length(trim(${table.serialNumber})) BETWEEN 1 AND 64`,
    ),
    check(
      "ck_assets_status",
      sql`${table.status} IN ('IN_STOCK', 'IN_TRANSIT', 'ASSIGNED', 'EXPENDED', 'RETIRED')`,
    ),
    check(
      "ck_assets_location",
      sql`(${table.status} = 'IN_TRANSIT' AND ${table.baseId} IS NULL)
        OR (${table.status} <> 'IN_TRANSIT' AND ${table.baseId} IS NOT NULL)`,
    ),
  ],
);

/**
 * Append-only signed stock ledger. Owned by LLD 04.
 * `dedupe_key` is the document-line identity; a duplicate insert fails
 * UNIQUE and maps to CONFLICT.
 */
export const stockMovements = sqliteTable(
  "stock_movements",
  {
    id: text("id").primaryKey(),
    baseId: text("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    assetId: text("asset_id").references(() => assets.id, {
      onDelete: "restrict",
    }),
    quantityDelta: integer("quantity_delta").notNull(),
    kind: text("kind", { enum: movementKinds }).notNull(),
    sourceType: text("source_type", { enum: movementSourceTypes }).notNull(),
    sourceId: text("source_id").notNull(),
    sourceLineId: text("source_line_id").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    occurredAt: text("occurred_at").notNull(),
    recordedAt: text("recorded_at").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
  },
  (table) => [
    uniqueIndex("ux_stock_movements_dedupe_key").on(table.dedupeKey),
    index("ix_stock_movements_base_type_occurred").on(
      table.baseId,
      table.equipmentTypeId,
      table.occurredAt,
    ),
    index("ix_stock_movements_type_occurred").on(
      table.equipmentTypeId,
      table.occurredAt,
    ),
    index("ix_stock_movements_occurred").on(table.occurredAt),
    index("ix_stock_movements_base_recorded").on(
      table.baseId,
      table.recordedAt,
    ),
    index("ix_stock_movements_asset").on(table.assetId),
    index("ix_stock_movements_source").on(table.sourceType, table.sourceId),
    check(
      "ck_stock_movements_quantity_nonzero",
      sql`${table.quantityDelta} <> 0`,
    ),
    check(
      "ck_stock_movements_kind",
      sql`${table.kind} IN ('PURCHASE', 'TRANSFER_OUT', 'TRANSFER_IN', 'EXPENDITURE', 'ADJUSTMENT')`,
    ),
    check(
      "ck_stock_movements_source_type",
      sql`${table.sourceType} IN ('PURCHASE', 'TRANSFER', 'EXPENDITURE', 'ADJUSTMENT')`,
    ),
    check(
      "ck_stock_movements_sign",
      sql`(${table.kind} = 'PURCHASE' AND ${table.quantityDelta} > 0)
        OR (${table.kind} = 'TRANSFER_IN' AND ${table.quantityDelta} > 0)
        OR (${table.kind} = 'TRANSFER_OUT' AND ${table.quantityDelta} < 0)
        OR (${table.kind} = 'EXPENDITURE' AND ${table.quantityDelta} < 0)
        OR (${table.kind} = 'ADJUSTMENT' AND ${table.quantityDelta} <> 0)`,
    ),
    check(
      "ck_stock_movements_source_kind",
      sql`(${table.sourceType} = 'PURCHASE' AND ${table.kind} = 'PURCHASE')
        OR (${table.sourceType} = 'TRANSFER' AND ${table.kind} IN ('TRANSFER_OUT', 'TRANSFER_IN'))
        OR (${table.sourceType} = 'EXPENDITURE' AND ${table.kind} = 'EXPENDITURE')
        OR (${table.sourceType} = 'ADJUSTMENT' AND ${table.kind} = 'ADJUSTMENT')`,
    ),
    check(
      "ck_stock_movements_occurred_at",
      sql`${table.occurredAt} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
  ],
);

/**
 * Rebuildable balance projection, updated in the same transaction as the
 * ledger. Owned by LLD 04. Composite PK is the UPSERT conflict target.
 */
export const inventoryBalances = sqliteTable(
  "inventory_balances",
  {
    baseId: text("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    onHandQty: integer("on_hand_qty").notNull().default(0),
    assignedQty: integer("assigned_qty").notNull().default(0),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.baseId, table.equipmentTypeId] }),
    check("ck_inventory_balances_on_hand", sql`${table.onHandQty} >= 0`),
    check("ck_inventory_balances_assigned", sql`${table.assignedQty} >= 0`),
    check(
      "ck_inventory_balances_assigned_lte_on_hand",
      sql`${table.assignedQty} <= ${table.onHandQty}`,
    ),
  ],
);

/**
 * Admin stock corrections. Owned by LLD 04; append-only after posting.
 */
export const adjustments = sqliteTable(
  "adjustments",
  {
    id: text("id").primaryKey(),
    baseId: text("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    assetId: text("asset_id").references(() => assets.id, {
      onDelete: "restrict",
    }),
    quantityDelta: integer("quantity_delta").notNull(),
    reason: text("reason").notNull(),
    occurredAt: text("occurred_at").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("ix_adjustments_base_occurred").on(table.baseId, table.occurredAt),
    index("ix_adjustments_type_occurred").on(
      table.equipmentTypeId,
      table.occurredAt,
    ),
    check("ck_adjustments_quantity_nonzero", sql`${table.quantityDelta} <> 0`),
    check(
      "ck_adjustments_reason_length",
      sql`length(trim(${table.reason})) BETWEEN 5 AND 500`,
    ),
    check(
      "ck_adjustments_occurred_at",
      sql`${table.occurredAt} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
  ],
);

export const assetsRelations = relations(assets, ({ one }) => ({
  equipmentType: one(equipmentTypes, {
    fields: [assets.equipmentTypeId],
    references: [equipmentTypes.id],
  }),
  base: one(bases, {
    fields: [assets.baseId],
    references: [bases.id],
  }),
}));

export const stockMovementsRelations = relations(stockMovements, ({ one }) => ({
  base: one(bases, {
    fields: [stockMovements.baseId],
    references: [bases.id],
  }),
  equipmentType: one(equipmentTypes, {
    fields: [stockMovements.equipmentTypeId],
    references: [equipmentTypes.id],
  }),
  asset: one(assets, {
    fields: [stockMovements.assetId],
    references: [assets.id],
  }),
  actor: one(user, {
    fields: [stockMovements.actorId],
    references: [user.id],
  }),
}));

export const inventoryBalancesRelations = relations(
  inventoryBalances,
  ({ one }) => ({
    base: one(bases, {
      fields: [inventoryBalances.baseId],
      references: [bases.id],
    }),
    equipmentType: one(equipmentTypes, {
      fields: [inventoryBalances.equipmentTypeId],
      references: [equipmentTypes.id],
    }),
  }),
);

export const adjustmentsRelations = relations(adjustments, ({ one }) => ({
  base: one(bases, {
    fields: [adjustments.baseId],
    references: [bases.id],
  }),
  equipmentType: one(equipmentTypes, {
    fields: [adjustments.equipmentTypeId],
    references: [equipmentTypes.id],
  }),
  asset: one(assets, {
    fields: [adjustments.assetId],
    references: [assets.id],
  }),
  actor: one(user, {
    fields: [adjustments.actorId],
    references: [user.id],
  }),
}));
