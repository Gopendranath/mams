import { and, asc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/server/db/tx";
import { bases, equipmentTypes, stockMovements } from "@/server/db/schema";
import { withReadTransaction } from "@/server/db/tx";
import type { MovementAggregate, NetMovementAggregateRow } from "./types";

/**
 * Read-model SQL for LLD 08. This module owns no tables: it only reads
 * `stock_movements` plus catalog labels, always parameterized and always
 * inside the caller's snapshot.
 */
export interface DashboardRepository {
  readSnapshot<T>(work: (tx: Tx) => T): T;
  listBaseIds(tx: Tx): string[];
  findActiveBase(tx: Tx, baseId: string): { id: string } | undefined;
  findEquipmentType(
    tx: Tx,
    equipmentTypeId: string,
  ): { id: string; name: string } | undefined;
  aggregateMovements(
    tx: Tx,
    params: {
      baseIds: string[];
      from: string;
      to: string;
      equipmentTypeId?: string;
    },
  ): MovementAggregate;
  netMovementByEquipmentType(
    tx: Tx,
    params: {
      baseIds: string[];
      from: string;
      to: string;
      equipmentTypeId?: string;
    },
  ): NetMovementAggregateRow[];
}

const EMPTY_AGGREGATE: MovementAggregate = {
  opening: 0,
  purchases: 0,
  transfersIn: 0,
  transfersOut: 0,
  expended: 0,
  adjustments: 0,
  closingByLedger: 0,
};

/**
 * One conditional aggregate serves every ledger component (LLD 08 §6.1).
 * `occurred_at < to` is the index range; the CASE expressions classify rows.
 */
function aggregateMovements(
  tx: Tx,
  params: {
    baseIds: string[];
    from: string;
    to: string;
    equipmentTypeId?: string;
  },
): MovementAggregate {
  if (params.baseIds.length === 0) return EMPTY_AGGREGATE;
  const conditions: SQL[] = [
    lt(stockMovements.occurredAt, params.to),
    inArray(stockMovements.baseId, params.baseIds),
  ];
  if (params.equipmentTypeId) {
    conditions.push(eq(stockMovements.equipmentTypeId, params.equipmentTypeId));
  }

  const from = params.from;
  const row = tx
    .select({
      opening: sql<number>`coalesce(sum(case when ${stockMovements.occurredAt} < ${from} then ${stockMovements.quantityDelta} end), 0)`,
      purchases: sql<number>`coalesce(sum(case when ${stockMovements.occurredAt} >= ${from} and ${stockMovements.kind} = 'PURCHASE' then ${stockMovements.quantityDelta} end), 0)`,
      transfersIn: sql<number>`coalesce(sum(case when ${stockMovements.occurredAt} >= ${from} and ${stockMovements.kind} = 'TRANSFER_IN' then ${stockMovements.quantityDelta} end), 0)`,
      transfersOut: sql<number>`coalesce(sum(case when ${stockMovements.occurredAt} >= ${from} and ${stockMovements.kind} = 'TRANSFER_OUT' then abs(${stockMovements.quantityDelta}) end), 0)`,
      expended: sql<number>`coalesce(sum(case when ${stockMovements.occurredAt} >= ${from} and ${stockMovements.kind} = 'EXPENDITURE' then abs(${stockMovements.quantityDelta}) end), 0)`,
      adjustments: sql<number>`coalesce(sum(case when ${stockMovements.occurredAt} >= ${from} and ${stockMovements.kind} = 'ADJUSTMENT' then ${stockMovements.quantityDelta} end), 0)`,
      closingByLedger: sql<number>`coalesce(sum(case when ${stockMovements.occurredAt} < ${params.to} then ${stockMovements.quantityDelta} end), 0)`,
    })
    .from(stockMovements)
    .where(and(...conditions))
    .get();
  return row ?? EMPTY_AGGREGATE;
}

function netMovementByEquipmentType(
  tx: Tx,
  params: {
    baseIds: string[];
    from: string;
    to: string;
    equipmentTypeId?: string;
  },
): NetMovementAggregateRow[] {
  if (params.baseIds.length === 0) return [];
  const conditions: SQL[] = [
    gte(stockMovements.occurredAt, params.from),
    lt(stockMovements.occurredAt, params.to),
    inArray(stockMovements.baseId, params.baseIds),
  ];
  if (params.equipmentTypeId) {
    conditions.push(eq(stockMovements.equipmentTypeId, params.equipmentTypeId));
  }

  return tx
    .select({
      equipmentTypeId: stockMovements.equipmentTypeId,
      equipmentTypeName: equipmentTypes.name,
      category: equipmentTypes.category,
      unitOfMeasure: equipmentTypes.unitOfMeasure,
      purchases: sql<number>`coalesce(sum(case when ${stockMovements.kind} = 'PURCHASE' then ${stockMovements.quantityDelta} end), 0)`,
      transfersIn: sql<number>`coalesce(sum(case when ${stockMovements.kind} = 'TRANSFER_IN' then ${stockMovements.quantityDelta} end), 0)`,
      transfersOut: sql<number>`coalesce(sum(case when ${stockMovements.kind} = 'TRANSFER_OUT' then abs(${stockMovements.quantityDelta}) end), 0)`,
    })
    .from(stockMovements)
    .innerJoin(
      equipmentTypes,
      eq(equipmentTypes.id, stockMovements.equipmentTypeId),
    )
    .where(and(...conditions))
    .groupBy(
      stockMovements.equipmentTypeId,
      equipmentTypes.name,
      equipmentTypes.category,
      equipmentTypes.unitOfMeasure,
    )
    .orderBy(asc(equipmentTypes.name), asc(stockMovements.equipmentTypeId))
    .all();
}

export const dashboardRepository: DashboardRepository = {
  readSnapshot: (work) => withReadTransaction(work),
  listBaseIds(tx) {
    return tx
      .select({ id: bases.id })
      .from(bases)
      .orderBy(asc(bases.id))
      .all()
      .map((row) => row.id);
  },
  findActiveBase(tx, baseId) {
    return tx
      .select({ id: bases.id })
      .from(bases)
      .where(and(eq(bases.id, baseId), eq(bases.isActive, true)))
      .get();
  },
  findEquipmentType(tx, equipmentTypeId) {
    return tx
      .select({ id: equipmentTypes.id, name: equipmentTypes.name })
      .from(equipmentTypes)
      .where(eq(equipmentTypes.id, equipmentTypeId))
      .get();
  },
  aggregateMovements,
  netMovementByEquipmentType,
};
