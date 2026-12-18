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

export const transferStatuses = [
  "DRAFT",
  "DISPATCHED",
  "RECEIVED",
  "CANCELLED",
  "REVERSED",
] as const;
export type TransferStatus = (typeof transferStatuses)[number];

/**
 * Transfer header. Owned by LLD 06.
 * Status transitions are guarded updates; items are immutable after DRAFT.
 */
export const transfers = sqliteTable(
  "transfers",
  {
    id: text("id").primaryKey(),
    sourceBaseId: text("source_base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    destinationBaseId: text("destination_base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "restrict" }),
    status: text("status", { enum: transferStatuses })
      .notNull()
      .default("DRAFT"),
    notes: text("notes"),
    version: integer("version").notNull().default(1),
    clientOperationId: text("client_operation_id"),
    dispatchDate: text("dispatch_date"),
    receiveDate: text("receive_date"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    dispatchedBy: text("dispatched_by").references(() => user.id, {
      onDelete: "restrict",
    }),
    receivedBy: text("received_by").references(() => user.id, {
      onDelete: "restrict",
    }),
    cancelledBy: text("cancelled_by").references(() => user.id, {
      onDelete: "restrict",
    }),
    reversedBy: text("reversed_by").references(() => user.id, {
      onDelete: "restrict",
    }),
    dispatchedAt: text("dispatched_at"),
    receivedAt: text("received_at"),
    cancelledAt: text("cancelled_at"),
    reversedAt: text("reversed_at"),
  },
  (table) => [
    index("transfers_source_status_created_idx").on(
      table.sourceBaseId,
      table.status,
      table.createdAt,
    ),
    index("transfers_destination_status_created_idx").on(
      table.destinationBaseId,
      table.status,
      table.createdAt,
    ),
    index("transfers_status_dispatched_idx").on(
      table.status,
      table.dispatchedAt,
    ),
    index("transfers_status_dispatch_date_idx").on(
      table.status,
      table.dispatchDate,
    ),
    uniqueIndex("transfers_client_operation_uq").on(table.clientOperationId),
    check(
      "ck_transfers_source_destination",
      sql`${table.sourceBaseId} <> ${table.destinationBaseId}`,
    ),
    check(
      "ck_transfers_status",
      sql`${table.status} IN ('DRAFT', 'DISPATCHED', 'RECEIVED', 'CANCELLED', 'REVERSED')`,
    ),
    check("ck_transfers_version", sql`${table.version} >= 1`),
    check(
      "ck_transfers_business_dates",
      sql`(${table.dispatchDate} IS NULL
          OR ${table.dispatchDate} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
        AND (${table.receiveDate} IS NULL
          OR ${table.receiveDate} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')`,
    ),
    check(
      "ck_transfers_receive_after_dispatch",
      sql`${table.receiveDate} IS NULL
        OR ${table.dispatchDate} IS NULL
        OR ${table.receiveDate} >= ${table.dispatchDate}`,
    ),
    check(
      "ck_transfers_status_fields",
      sql`(${table.status} = 'DRAFT'
          AND ${table.dispatchDate} IS NULL AND ${table.dispatchedBy} IS NULL AND ${table.dispatchedAt} IS NULL
          AND ${table.receiveDate} IS NULL AND ${table.receivedBy} IS NULL AND ${table.receivedAt} IS NULL
          AND ${table.cancelledBy} IS NULL AND ${table.cancelledAt} IS NULL
          AND ${table.reversedBy} IS NULL AND ${table.reversedAt} IS NULL)
        OR (${table.status} = 'DISPATCHED'
          AND ${table.dispatchDate} IS NOT NULL AND ${table.dispatchedBy} IS NOT NULL AND ${table.dispatchedAt} IS NOT NULL
          AND ${table.receiveDate} IS NULL AND ${table.receivedBy} IS NULL AND ${table.receivedAt} IS NULL
          AND ${table.cancelledBy} IS NULL AND ${table.cancelledAt} IS NULL
          AND ${table.reversedBy} IS NULL AND ${table.reversedAt} IS NULL)
        OR (${table.status} = 'RECEIVED'
          AND ${table.dispatchDate} IS NOT NULL AND ${table.dispatchedBy} IS NOT NULL AND ${table.dispatchedAt} IS NOT NULL
          AND ${table.receiveDate} IS NOT NULL AND ${table.receivedBy} IS NOT NULL AND ${table.receivedAt} IS NOT NULL
          AND ${table.cancelledBy} IS NULL AND ${table.cancelledAt} IS NULL
          AND ${table.reversedBy} IS NULL AND ${table.reversedAt} IS NULL)
        OR (${table.status} = 'CANCELLED'
          AND ${table.dispatchDate} IS NULL AND ${table.dispatchedBy} IS NULL AND ${table.dispatchedAt} IS NULL
          AND ${table.receiveDate} IS NULL AND ${table.receivedBy} IS NULL AND ${table.receivedAt} IS NULL
          AND ${table.cancelledBy} IS NOT NULL AND ${table.cancelledAt} IS NOT NULL
          AND ${table.reversedBy} IS NULL AND ${table.reversedAt} IS NULL)
        OR (${table.status} = 'REVERSED'
          AND ${table.dispatchDate} IS NOT NULL AND ${table.dispatchedBy} IS NOT NULL AND ${table.dispatchedAt} IS NOT NULL
          AND ${table.receiveDate} IS NULL AND ${table.receivedBy} IS NULL AND ${table.receivedAt} IS NULL
          AND ${table.cancelledBy} IS NULL AND ${table.cancelledAt} IS NULL
          AND ${table.reversedBy} IS NOT NULL AND ${table.reversedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * Transfer line. Owned by LLD 06.
 * Cascade applies only to draft item replacement; headers are never deleted.
 */
export const transferItems = sqliteTable(
  "transfer_items",
  {
    id: text("id").primaryKey(),
    transferId: text("transfer_id")
      .notNull()
      .references(() => transfers.id, { onDelete: "cascade" }),
    equipmentTypeId: text("equipment_type_id")
      .notNull()
      .references(() => equipmentTypes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    assetIdsJson: text("asset_ids_json"),
  },
  (table) => [
    uniqueIndex("ux_transfer_items_type").on(
      table.transferId,
      table.equipmentTypeId,
    ),
    index("ix_transfer_items_transfer").on(table.transferId),
    index("ix_transfer_items_equipment").on(table.equipmentTypeId),
    check("ck_transfer_items_quantity", sql`${table.quantity} > 0`),
    check(
      "ck_transfer_items_asset_ids",
      sql`${table.assetIdsJson} IS NULL OR json_valid(${table.assetIdsJson})`,
    ),
  ],
);

export const transfersRelations = relations(transfers, ({ one, many }) => ({
  sourceBase: one(bases, {
    fields: [transfers.sourceBaseId],
    references: [bases.id],
    relationName: "transferSourceBase",
  }),
  destinationBase: one(bases, {
    fields: [transfers.destinationBaseId],
    references: [bases.id],
    relationName: "transferDestinationBase",
  }),
  createdBy: one(user, {
    fields: [transfers.createdBy],
    references: [user.id],
    relationName: "transferCreatedBy",
  }),
  dispatchedBy: one(user, {
    fields: [transfers.dispatchedBy],
    references: [user.id],
    relationName: "transferDispatchedBy",
  }),
  receivedBy: one(user, {
    fields: [transfers.receivedBy],
    references: [user.id],
    relationName: "transferReceivedBy",
  }),
  cancelledBy: one(user, {
    fields: [transfers.cancelledBy],
    references: [user.id],
    relationName: "transferCancelledBy",
  }),
  reversedBy: one(user, {
    fields: [transfers.reversedBy],
    references: [user.id],
    relationName: "transferReversedBy",
  }),
  items: many(transferItems),
}));

export const transferItemsRelations = relations(transferItems, ({ one }) => ({
  transfer: one(transfers, {
    fields: [transferItems.transferId],
    references: [transfers.id],
  }),
  equipmentType: one(equipmentTypes, {
    fields: [transferItems.equipmentTypeId],
    references: [equipmentTypes.id],
  }),
}));
