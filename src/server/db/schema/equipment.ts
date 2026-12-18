import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const equipmentCategories = [
  "VEHICLE",
  "WEAPON",
  "AMMUNITION",
  "OTHER",
] as const;
export type EquipmentCategory = (typeof equipmentCategories)[number];

export const trackingModes = ["QUANTITY", "SERIALIZED"] as const;
export type TrackingMode = (typeof trackingModes)[number];

/**
 * Global equipment catalog. Owned by LLD 03.
 * Name uniqueness is case-insensitive; rows are deactivated, never deleted.
 */
export const equipmentTypes = sqliteTable(
  "equipment_types",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    category: text("category", { enum: equipmentCategories }).notNull(),
    trackingMode: text("tracking_mode", { enum: trackingModes }).notNull(),
    unitOfMeasure: text("unit_of_measure").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("ux_equipment_types_name").on(
      sql`${table.name} COLLATE NOCASE`,
    ),
    index("ix_equipment_types_active_category").on(
      table.isActive,
      table.category,
    ),
    check(
      "ck_equipment_types_category",
      sql`${table.category} IN ('VEHICLE', 'WEAPON', 'AMMUNITION', 'OTHER')`,
    ),
    check(
      "ck_equipment_types_tracking_mode",
      sql`${table.trackingMode} IN ('QUANTITY', 'SERIALIZED')`,
    ),
    check(
      "ck_equipment_types_name_length",
      sql`length(trim(${table.name})) BETWEEN 2 AND 80`,
    ),
    check(
      "ck_equipment_types_uom_format",
      sql`length(${table.unitOfMeasure}) BETWEEN 1 AND 16
        AND ${table.unitOfMeasure} GLOB '[A-Z][A-Z0-9_]*'
        AND ${table.unitOfMeasure} NOT GLOB '*[^A-Z0-9_]*'`,
    ),
    check("ck_equipment_types_is_active", sql`${table.isActive} IN (0, 1)`),
  ],
);

export type EquipmentTypeRow = typeof equipmentTypes.$inferSelect;
export type NewEquipmentTypeRow = typeof equipmentTypes.$inferInsert;
