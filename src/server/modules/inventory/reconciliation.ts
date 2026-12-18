import type { Clock } from "@/lib/clock";
import { newRequestId } from "@/lib/ids";
import { createLogger } from "@/lib/logger";
import type { Tx } from "@/server/db/tx";
import {
  buildAuditEvent,
  systemAuditContext,
  type AuditContext,
  type AuditSink,
} from "./ports";
import * as repo from "./repository";
import {
  addDays,
  todayBusinessDate,
  type AssetDriftRow,
  type AssetStatus,
  type DriftRow,
  type ReconciliationOptions,
  type ReconciliationReport,
} from "./types";

export interface ReconciliationDeps {
  clock: Clock;
  audit: AuditSink;
  auditContext?: AuditContext;
}

interface ExpectedAssetGroup {
  baseId: string | null;
  equipmentTypeId: string;
  status: AssetStatus;
  assetsCount: number;
  ledgerExpected: number | null;
}

function groupKey(
  baseId: string | null,
  equipmentTypeId: string,
  status: string,
): string {
  return `${baseId ?? "-"}\u0000${equipmentTypeId}\u0000${status}`;
}

function assetDriftRows(
  tx: Tx,
  asOf: string,
  assignedMap: Map<string, number>,
  hasAssignedSnapshot: boolean,
): AssetDriftRow[] {
  const groups = new Map<string, ExpectedAssetGroup>();
  const typeIds = repo.serializedEquipmentTypeIds(tx);
  const typeSet = new Set(typeIds);

  for (const group of repo.assetGroups(tx)) {
    groups.set(groupKey(group.baseId, group.equipmentTypeId, group.status), {
      baseId: group.baseId,
      equipmentTypeId: group.equipmentTypeId,
      status: group.status,
      assetsCount: group.assetsCount,
      ledgerExpected: 0,
    });
  }

  const expectedOnHand = repo.sumMovementsByKey(tx);
  const history = repo.assetHistoryRows(tx);
  const inTransit = new Map<string, number>();
  for (const row of repo.inTransitRows(tx, asOf)) {
    inTransit.set(
      row.equipmentTypeId,
      (inTransit.get(row.equipmentTypeId) ?? 0) + row.outstandingQty,
    );
  }

  const rows: AssetDriftRow[] = [];

  // IN_STOCK and ASSIGNED per (base, type).
  for (const typeId of typeIds) {
    const keys = new Set<string>();
    for (const key of expectedOnHand.keys()) {
      if (key.endsWith(`\u0000${typeId}`)) keys.add(key);
    }
    if (hasAssignedSnapshot) {
      for (const key of assignedMap.keys()) {
        if (key.endsWith(`\u0000${typeId}`)) keys.add(key);
      }
    }
    for (const group of groups.values()) {
      if (
        group.equipmentTypeId === typeId &&
        group.baseId !== null &&
        (group.status === "IN_STOCK" || group.status === "ASSIGNED")
      ) {
        keys.add(`${group.baseId}\u0000${typeId}`);
      }
    }
    for (const key of keys) {
      const [baseId, equipmentTypeId] = key.split("\u0000") as [string, string];
      const expected = expectedOnHand.get(key) ?? 0;
      const actualAssigned =
        groups.get(groupKey(baseId, equipmentTypeId, "ASSIGNED"))
          ?.assetsCount ?? 0;
      const actualInStock =
        groups.get(groupKey(baseId, equipmentTypeId, "IN_STOCK"))
          ?.assetsCount ?? 0;
      const expectedInStock =
        expected -
        (hasAssignedSnapshot ? (assignedMap.get(key) ?? 0) : actualAssigned);
      if (actualInStock !== expectedInStock) {
        rows.push({
          baseId,
          equipmentTypeId,
          status: "IN_STOCK",
          assetsCount: actualInStock,
          ledgerExpected: expectedInStock,
        });
      }
      if (hasAssignedSnapshot) {
        const expectedAssignedCount = assignedMap.get(key) ?? 0;
        if (actualAssigned !== expectedAssignedCount) {
          rows.push({
            baseId,
            equipmentTypeId,
            status: "ASSIGNED",
            assetsCount: actualAssigned,
            ledgerExpected: expectedAssignedCount,
          });
        }
      }
    }
  }

  // IN_TRANSIT per serialized type; the asset has no base.
  for (const typeId of typeSet) {
    const expected = inTransit.get(typeId) ?? 0;
    const actual =
      groups.get(groupKey(null, typeId, "IN_TRANSIT"))?.assetsCount ?? 0;
    if (actual !== expected) {
      rows.push({
        baseId: null,
        equipmentTypeId: typeId,
        status: "IN_TRANSIT",
        assetsCount: actual,
        ledgerExpected: expected,
      });
    }
  }

  // EXPENDED / RETIRED: status must agree with the last movement.
  type HistoryAggregate = {
    baseId: string | null;
    equipmentTypeId: string;
    status: AssetStatus;
    assetsCount: number;
    ledgerExpected: number;
  };
  const historyAggregates = new Map<string, HistoryAggregate>();
  for (const row of history) {
    if (row.status !== "EXPENDED" && row.status !== "RETIRED") continue;
    const key = groupKey(row.baseId, row.equipmentTypeId, row.status);
    const aggregate = historyAggregates.get(key) ?? {
      baseId: row.baseId,
      equipmentTypeId: row.equipmentTypeId,
      status: row.status,
      assetsCount: 0,
      ledgerExpected: 0,
    };
    aggregate.assetsCount += 1;
    const matches =
      row.status === "EXPENDED"
        ? row.kind === "EXPENDITURE"
        : row.kind === "ADJUSTMENT" && row.quantityDelta === -1;
    if (matches) aggregate.ledgerExpected += 1;
    historyAggregates.set(key, aggregate);
  }
  for (const aggregate of historyAggregates.values()) {
    if (aggregate.assetsCount !== aggregate.ledgerExpected) {
      rows.push({
        baseId: aggregate.baseId,
        equipmentTypeId: aggregate.equipmentTypeId,
        status: aggregate.status,
        assetsCount: aggregate.assetsCount,
        ledgerExpected: aggregate.ledgerExpected,
      });
    }
  }

  return rows.sort(
    (a, b) =>
      (a.baseId ?? "").localeCompare(b.baseId ?? "") ||
      a.equipmentTypeId.localeCompare(b.equipmentTypeId) ||
      a.status.localeCompare(b.status),
  );
}

/**
 * LLD 04 §8.5: compare the balance projection with the ledger (and the
 * optional complete assigned snapshot), then optionally repair on-hand.
 */
export function reconcileInternal(
  tx: Tx,
  deps: ReconciliationDeps,
  options: ReconciliationOptions = {},
): ReconciliationReport {
  const logger = createLogger();
  const startedAt = deps.clock.now().toISOString();
  const repair = options.repair ?? false;
  const trigger = options.trigger ?? "MANUAL";
  const hasAssignedSnapshot = options.expectedAssigned !== undefined;
  const assignedMap = new Map<string, number>(
    (options.expectedAssigned ?? []).map((row) => [
      repo.balanceKey(row.baseId, row.equipmentTypeId),
      row.assignedQty,
    ]),
  );

  const expectedOnHand = repo.sumMovementsByKey(tx);
  const actual = new Map<string, repo.BalanceRow>(
    repo
      .allBalances(tx)
      .map((row) => [repo.balanceKey(row.baseId, row.equipmentTypeId), row]),
  );

  const keys = new Set<string>([...expectedOnHand.keys(), ...actual.keys()]);
  const driftRows: DriftRow[] = [];
  for (const key of keys) {
    const actualRow = actual.get(key);
    const [baseId, equipmentTypeId] = (
      actualRow
        ? [actualRow.baseId, actualRow.equipmentTypeId]
        : (key.split("\u0000") as [string, string])
    ) as [string, string];
    const onHandExpected = expectedOnHand.get(key) ?? 0;
    const onHandProjected = actualRow?.onHandQty ?? 0;
    const assignedProjected = actualRow?.assignedQty ?? 0;
    const assignedExpected = hasAssignedSnapshot
      ? (assignedMap.get(key) ?? 0)
      : null;

    const drifted =
      onHandProjected !== onHandExpected ||
      (assignedExpected !== null && assignedProjected !== assignedExpected) ||
      assignedProjected < 0 ||
      assignedProjected > onHandProjected;

    if (!drifted) continue;
    let blockedReason: string | undefined;
    if (repair) {
      if (assignedExpected !== null && assignedExpected > onHandExpected) {
        blockedReason = "assigned_exceeds_on_hand";
      } else if (onHandExpected < 0) {
        blockedReason = "negative_on_hand";
      }
    }
    driftRows.push({
      baseId,
      equipmentTypeId,
      onHandProjected,
      onHandExpected,
      assignedProjected,
      assignedExpected,
      repaired: false,
      ...(blockedReason ? { blockedReason } : {}),
    });
  }

  const asOf = addDays(todayBusinessDate(deps.clock), 1);
  const transitRows = repo.inTransitRows(tx, asOf);
  const inTransitTotal = transitRows.reduce(
    (sum, row) => sum + row.outstandingQty,
    0,
  );
  const assetDrift = assetDriftRows(tx, asOf, assignedMap, hasAssignedSnapshot);

  const onHandTotal = repo.sumOnHand(tx);
  const ledger = repo.globalLedgerTotals(tx);
  const expectedConservedTotal =
    ledger.purchases + ledger.adjustments - ledger.expenditures;
  const conservedTotal = onHandTotal + inTransitTotal;
  const difference = conservedTotal - expectedConservedTotal;

  if (repair) {
    const now = deps.clock.now().toISOString();
    for (const row of driftRows) {
      if (row.blockedReason) continue;
      const targetAssigned =
        row.assignedExpected ??
        Math.min(row.assignedProjected, row.onHandExpected);
      repo.upsertBalanceExact(
        tx,
        { baseId: row.baseId, equipmentTypeId: row.equipmentTypeId },
        row.onHandExpected,
        targetAssigned,
        now,
      );
      row.repaired = true;
    }
  }

  const repaired = driftRows.some((row) => row.repaired);
  const ok =
    driftRows.length === 0 && assetDrift.length === 0 && difference === 0;
  const finishedAt = deps.clock.now().toISOString();

  const auditContext =
    trigger === "SCHEDULED"
      ? systemAuditContext(newRequestId())
      : (deps.auditContext ?? systemAuditContext(newRequestId()));
  deps.audit.record(
    tx,
    buildAuditEvent(auditContext, {
      action: "RECONCILIATION_RUN",
      entityType: "RECONCILIATION",
      entityId: auditContext.correlationId,
      baseId: null,
      before: null,
      after: {
        trigger,
        repaired,
        driftRows: driftRows.length,
        assetDriftRows: assetDrift.length,
        difference,
      },
    }),
  );

  logger(
    ok ? "info" : "error",
    {
      trigger,
      ok,
      repaired,
      driftRows: driftRows.length,
      assetDriftRows: assetDrift.length,
      difference,
    },
    "inventory.reconciliation.completed",
  );

  return {
    ok,
    repaired,
    trigger,
    rowsChecked: keys.size,
    driftRows,
    assetDriftRows: assetDrift,
    global: {
      onHandTotal,
      inTransitTotal,
      conservedTotal,
      expectedConservedTotal,
      difference,
    },
    startedAt,
    finishedAt,
  };
}
