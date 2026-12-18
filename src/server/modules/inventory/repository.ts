import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Tx } from "@/server/db/tx";
import {
  adjustments,
  assets,
  equipmentTypes,
  inventoryBalances,
  stockMovements,
} from "@/server/db/schema";
import type {
  AssetStatus,
  BalanceListQuery,
  MovementListQuery,
  StockMovementDTO,
} from "./types";

/**
 * The only code that reads or writes the four tables LLD 04 owns:
 * `stock_movements`, `inventory_balances`, `adjustments`, `assets`.
 * Siblings call the service, never this file.
 */

export type BalanceRow = typeof inventoryBalances.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type MovementRow = typeof stockMovements.$inferSelect;
export type AdjustmentRow = typeof adjustments.$inferSelect;

export type BalanceKey = { baseId: string; equipmentTypeId: string };

export function balanceKey(baseId: string, equipmentTypeId: string): string {
  return `${baseId}\u0000${equipmentTypeId}`;
}

function baseCondition(
  column: SQLiteColumn,
  baseIds: "ALL" | readonly string[],
): SQL | undefined {
  if (baseIds === "ALL") return undefined;
  if (baseIds.length === 0) return sql`1 = 0`;
  return inArray(column, [...baseIds]);
}

// ---------------------------------------------------------------------------
// stock_movements
// ---------------------------------------------------------------------------

export function insertMovement(
  tx: Tx,
  row: typeof stockMovements.$inferInsert,
): void {
  tx.insert(stockMovements).values(row).run();
}

export function sumMovementsByKey(tx: Tx): Map<string, number> {
  const rows = tx
    .select({
      baseId: stockMovements.baseId,
      equipmentTypeId: stockMovements.equipmentTypeId,
      total: sql<number>`coalesce(sum(${stockMovements.quantityDelta}), 0)`,
    })
    .from(stockMovements)
    .groupBy(stockMovements.baseId, stockMovements.equipmentTypeId)
    .all();
  return new Map(
    rows.map((row) => [balanceKey(row.baseId, row.equipmentTypeId), row.total]),
  );
}

export function globalLedgerTotals(tx: Tx): {
  purchases: number;
  adjustments: number;
  expenditures: number;
} {
  const row = tx
    .select({
      purchases: sql<number>`coalesce(sum(case when ${stockMovements.kind} = 'PURCHASE' then ${stockMovements.quantityDelta} else 0 end), 0)`,
      adjustments: sql<number>`coalesce(sum(case when ${stockMovements.kind} = 'ADJUSTMENT' then ${stockMovements.quantityDelta} else 0 end), 0)`,
      expenditures: sql<number>`coalesce(sum(case when ${stockMovements.kind} = 'EXPENDITURE' then -${stockMovements.quantityDelta} else 0 end), 0)`,
    })
    .from(stockMovements)
    .get();
  return row ?? { purchases: 0, adjustments: 0, expenditures: 0 };
}

export interface InTransitDbRow {
  transferId: string;
  sourceBaseId: string;
  equipmentTypeId: string;
  outstandingQty: number;
}

/**
 * Outstanding transfer quantity per `(transfer, equipment type)` as of the
 * exclusive business-date bound. Receipt and reversal both post `TRANSFER_IN`,
 * so both close the outstanding amount. Attribution is the dispatching base
 * (the base on the `TRANSFER_OUT` rows).
 */
export function inTransitRows(
  tx: Tx,
  asOf: string,
  filter: { baseId?: string; equipmentTypeId?: string } = {},
): InTransitDbRow[] {
  const rows = tx.all<InTransitDbRow>(sql`
    SELECT source_id AS transferId,
           MAX(CASE WHEN kind = 'TRANSFER_OUT' THEN base_id END) AS sourceBaseId,
           equipment_type_id AS equipmentTypeId,
           -SUM(quantity_delta) AS outstandingQty
    FROM stock_movements
    WHERE source_type = 'TRANSFER' AND occurred_at < ${asOf}
    GROUP BY source_id, equipment_type_id
    HAVING -SUM(quantity_delta) > 0
    ORDER BY sourceBaseId, equipmentTypeId, transferId
  `);
  return rows.filter(
    (row) =>
      (filter.baseId === undefined || row.sourceBaseId === filter.baseId) &&
      (filter.equipmentTypeId === undefined ||
        row.equipmentTypeId === filter.equipmentTypeId),
  );
}

export function listMovements(
  tx: Tx,
  query: MovementListQuery,
  baseIds: "ALL" | readonly string[],
): { rows: StockMovementDTO[]; total: number } {
  const conditions = [
    baseCondition(stockMovements.baseId, baseIds),
    query.baseId ? eq(stockMovements.baseId, query.baseId) : undefined,
    query.equipmentTypeId
      ? eq(stockMovements.equipmentTypeId, query.equipmentTypeId)
      : undefined,
    query.kind ? eq(stockMovements.kind, query.kind) : undefined,
    query.assetId ? eq(stockMovements.assetId, query.assetId) : undefined,
    query.from ? gte(stockMovements.occurredAt, query.from) : undefined,
    query.to ? lt(stockMovements.occurredAt, query.to) : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = and(...conditions);
  const sortColumn =
    query.sort === "occurredAt"
      ? stockMovements.occurredAt
      : stockMovements.recordedAt;
  const orderBy =
    query.order === "asc"
      ? [asc(sortColumn), asc(stockMovements.id)]
      : [desc(sortColumn), desc(stockMovements.id)];

  const rows = tx
    .select()
    .from(stockMovements)
    .where(where)
    .orderBy(...orderBy)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all()
    .map(
      (row): StockMovementDTO => ({
        id: row.id,
        baseId: row.baseId,
        equipmentTypeId: row.equipmentTypeId,
        assetId: row.assetId,
        quantityDelta: row.quantityDelta,
        kind: row.kind,
        sourceType: row.sourceType,
        sourceId: row.sourceId,
        sourceLineId: row.sourceLineId,
        occurredAt: row.occurredAt,
        recordedAt: row.recordedAt,
        actorId: row.actorId,
      }),
    );

  const total =
    tx
      .select({ value: sql<number>`count(*)` })
      .from(stockMovements)
      .where(where)
      .get()?.value ?? 0;

  return { rows, total };
}

export interface AssetLastMovement {
  assetId: string;
  kind: string;
  quantityDelta: number;
}

/** Latest movement per asset, in insertion order (`rowid`). */
export function assetLastMovements(tx: Tx): AssetLastMovement[] {
  return tx.all<AssetLastMovement>(sql`
    SELECT movement.asset_id AS assetId,
           movement.kind AS kind,
           movement.quantity_delta AS quantityDelta
    FROM stock_movements AS movement
    JOIN (
      SELECT asset_id, MAX(rowid) AS max_rowid
      FROM stock_movements
      WHERE asset_id IS NOT NULL
      GROUP BY asset_id
    ) AS last ON last.max_rowid = movement.rowid
  `);
}

// ---------------------------------------------------------------------------
// inventory_balances
// ---------------------------------------------------------------------------

export function getBalanceRow(
  tx: Tx,
  baseId: string,
  equipmentTypeId: string,
): BalanceRow | undefined {
  return tx
    .select()
    .from(inventoryBalances)
    .where(
      and(
        eq(inventoryBalances.baseId, baseId),
        eq(inventoryBalances.equipmentTypeId, equipmentTypeId),
      ),
    )
    .get();
}

export function allBalances(tx: Tx): BalanceRow[] {
  return tx.select().from(inventoryBalances).all();
}

export function sumOnHand(tx: Tx): number {
  return (
    tx
      .select({
        value: sql<number>`coalesce(sum(${inventoryBalances.onHandQty}), 0)`,
      })
      .from(inventoryBalances)
      .get()?.value ?? 0
  );
}

/** Positive movement: insert at `delta` or add to the existing row. */
export function addToBalance(
  tx: Tx,
  key: BalanceKey,
  delta: number,
  now: string,
): void {
  tx.insert(inventoryBalances)
    .values({
      baseId: key.baseId,
      equipmentTypeId: key.equipmentTypeId,
      onHandQty: delta,
      assignedQty: 0,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [inventoryBalances.baseId, inventoryBalances.equipmentTypeId],
      set: {
        onHandQty: sql`${inventoryBalances.onHandQty} + ${delta}`,
        updatedAt: now,
      },
    })
    .run();
}

/**
 * Negative movement / expenditure: one statement so the
 * `assigned <= on_hand` CHECK never observes an intermediate violation.
 * Returns the number of changed rows (0 = guard failed).
 */
export function decrementGuarded(
  tx: Tx,
  key: BalanceKey,
  quantity: number,
  fromAssigned: number,
  now: string,
): number {
  return tx.run(sql`
    UPDATE inventory_balances
    SET on_hand_qty = on_hand_qty - ${quantity},
        assigned_qty = assigned_qty - ${fromAssigned},
        updated_at = ${now}
    WHERE base_id = ${key.baseId}
      AND equipment_type_id = ${key.equipmentTypeId}
      AND on_hand_qty >= ${quantity}
      AND assigned_qty >= ${fromAssigned}
      AND on_hand_qty - assigned_qty >= ${quantity - fromAssigned}
  `).changes;
}

export function allocateGuarded(
  tx: Tx,
  key: BalanceKey,
  quantity: number,
  now: string,
): number {
  return tx.run(sql`
    UPDATE inventory_balances
    SET assigned_qty = assigned_qty + ${quantity}, updated_at = ${now}
    WHERE base_id = ${key.baseId}
      AND equipment_type_id = ${key.equipmentTypeId}
      AND on_hand_qty - assigned_qty >= ${quantity}
  `).changes;
}

export function releaseGuarded(
  tx: Tx,
  key: BalanceKey,
  quantity: number,
  now: string,
): number {
  return tx.run(sql`
    UPDATE inventory_balances
    SET assigned_qty = assigned_qty - ${quantity}, updated_at = ${now}
    WHERE base_id = ${key.baseId}
      AND equipment_type_id = ${key.equipmentTypeId}
      AND assigned_qty >= ${quantity}
  `).changes;
}

/** Reconciliation repair: one CHECK-safe upsert to the expected values. */
export function upsertBalanceExact(
  tx: Tx,
  key: BalanceKey,
  onHandQty: number,
  assignedQty: number,
  now: string,
): void {
  tx.insert(inventoryBalances)
    .values({
      baseId: key.baseId,
      equipmentTypeId: key.equipmentTypeId,
      onHandQty,
      assignedQty,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [inventoryBalances.baseId, inventoryBalances.equipmentTypeId],
      set: { onHandQty, assignedQty, updatedAt: now },
    })
    .run();
}

export function listBalances(
  tx: Tx,
  query: BalanceListQuery,
  baseIds: "ALL" | readonly string[],
): { rows: BalanceRow[]; total: number } {
  const conditions = [
    baseCondition(inventoryBalances.baseId, baseIds),
    query.baseId ? eq(inventoryBalances.baseId, query.baseId) : undefined,
    query.equipmentTypeId
      ? eq(inventoryBalances.equipmentTypeId, query.equipmentTypeId)
      : undefined,
    query.includeZero
      ? undefined
      : or(
          gt(inventoryBalances.onHandQty, 0),
          gt(inventoryBalances.assignedQty, 0),
        ),
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = and(...conditions);

  const rows = tx
    .select()
    .from(inventoryBalances)
    .where(where)
    .orderBy(
      asc(inventoryBalances.baseId),
      asc(inventoryBalances.equipmentTypeId),
    )
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  const total =
    tx
      .select({ value: sql<number>`count(*)` })
      .from(inventoryBalances)
      .where(where)
      .get()?.value ?? 0;

  return { rows, total };
}

// ---------------------------------------------------------------------------
// adjustments
// ---------------------------------------------------------------------------

export function insertAdjustment(
  tx: Tx,
  row: typeof adjustments.$inferInsert,
): void {
  tx.insert(adjustments).values(row).run();
}

export function getAdjustmentRow(
  tx: Tx,
  adjustmentId: string,
): AdjustmentRow | undefined {
  return tx
    .select()
    .from(adjustments)
    .where(eq(adjustments.id, adjustmentId))
    .get();
}

// ---------------------------------------------------------------------------
// assets
// ---------------------------------------------------------------------------

export function insertAsset(tx: Tx, row: typeof assets.$inferInsert): void {
  tx.insert(assets).values(row).run();
}

export function getAssetRow(tx: Tx, assetId: string): AssetRow | undefined {
  return tx.select().from(assets).where(eq(assets.id, assetId)).get();
}

export interface AssetGroupRow {
  baseId: string | null;
  equipmentTypeId: string;
  status: AssetStatus;
  assetsCount: number;
}

/** Asset counts per location/type/status for SERIALIZED equipment. */
export function assetGroups(tx: Tx): AssetGroupRow[] {
  return tx
    .select({
      baseId: assets.baseId,
      equipmentTypeId: assets.equipmentTypeId,
      status: assets.status,
      assetsCount: sql<number>`count(*)`,
    })
    .from(assets)
    .innerJoin(equipmentTypes, eq(equipmentTypes.id, assets.equipmentTypeId))
    .where(eq(equipmentTypes.trackingMode, "SERIALIZED"))
    .groupBy(assets.baseId, assets.equipmentTypeId, assets.status)
    .all();
}

/** Equipment types tracked per serial number. Read-only catalog join. */
export function serializedEquipmentTypeIds(tx: Tx): string[] {
  return tx
    .select({ id: equipmentTypes.id })
    .from(equipmentTypes)
    .where(eq(equipmentTypes.trackingMode, "SERIALIZED"))
    .all()
    .map((row) => row.id);
}

export interface AssetHistoryRow {
  assetId: string;
  baseId: string | null;
  equipmentTypeId: string;
  status: AssetStatus;
  kind: string | null;
  quantityDelta: number | null;
}

/** Assets with the kind and delta of their latest movement. */
export function assetHistoryRows(tx: Tx): AssetHistoryRow[] {
  return tx.all<AssetHistoryRow>(sql`
    SELECT asset.id AS assetId,
           asset.base_id AS baseId,
           asset.equipment_type_id AS equipmentTypeId,
           asset.status AS status,
           movement.kind AS kind,
           movement.quantity_delta AS quantityDelta
    FROM assets AS asset
    LEFT JOIN (
      SELECT asset_id, kind, quantity_delta, MAX(rowid) AS max_rowid
      FROM stock_movements
      WHERE asset_id IS NOT NULL
      GROUP BY asset_id
    ) AS movement ON movement.asset_id = asset.id
  `);
}

/**
 * Guarded asset transition. Every condition is part of the WHERE clause and
 * the caller requires exactly one changed row.
 */
export function transitionAsset(
  tx: Tx,
  input: {
    assetId: string;
    fromStatuses: readonly AssetStatus[];
    toStatus: AssetStatus;
    toBaseId: string | null;
    /** `undefined` = no base guard; `null` = must currently be null. */
    requireBaseId?: string | null;
    now: string;
  },
): number {
  const conditions: Array<SQL | undefined> = [
    eq(assets.id, input.assetId),
    inArray(assets.status, [...input.fromStatuses]),
  ];
  if (input.requireBaseId === null) {
    conditions.push(isNull(assets.baseId));
  } else if (input.requireBaseId !== undefined) {
    conditions.push(eq(assets.baseId, input.requireBaseId));
  }
  return tx
    .update(assets)
    .set({
      status: input.toStatus,
      baseId: input.toBaseId,
      updatedAt: input.now,
    })
    .where(and(...conditions))
    .run().changes;
}
