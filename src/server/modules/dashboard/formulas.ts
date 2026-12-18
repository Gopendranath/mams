import { ValidationError } from "@/lib/errors";
import type {
  DashboardPeriod,
  DashboardQuery,
  DashboardWarning,
  MovementAggregate,
  NetMovementAggregateRow,
  NetMovementRow,
  SummaryMetrics,
} from "./types";

/** Pure derivation functions (LLD 08 §5.2-§5.5, §6). No I/O. */

export const zeroMovementAggregate: MovementAggregate = {
  opening: 0,
  purchases: 0,
  transfersIn: 0,
  transfersOut: 0,
  expended: 0,
  adjustments: 0,
  closingByLedger: 0,
};

function addUtcDays(businessDate: string, days: number): string {
  const [year, month, day] = businessDate.split("-").map(Number);
  const date = new Date(
    Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days),
  );
  return date.toISOString().slice(0, 10);
}

/**
 * Applies the independent defaults (LLD 08 §5.5): `from` is the first day of
 * the current UTC month, `to` is tomorrow (UTC). A resolved empty or reversed
 * range is a validation error, not an empty report.
 */
export function resolvePeriod(
  input: Partial<Pick<DashboardQuery, "from" | "to">>,
  todayUtc: string,
): DashboardPeriod {
  const from = input.from ?? `${todayUtc.slice(0, 7)}-01`;
  const to = input.to ?? addUtcDays(todayUtc, 1);
  if (from >= to) {
    throw new ValidationError("from must be earlier than to.", {
      from,
      to,
    });
  }
  return { from, to, exclusiveEnd: true };
}

/**
 * Builds the reported metrics from one ledger aggregate plus the two
 * point-in-time read models. `closingBalance` is the decomposition, never the
 * ledger prefix: the difference between them is surfaced separately.
 */
export function deriveSummary(
  movements: MovementAggregate,
  assigned: number,
  inTransit: number,
  period: DashboardPeriod,
): SummaryMetrics {
  const closing =
    movements.opening +
    movements.purchases +
    movements.transfersIn -
    movements.transfersOut -
    movements.expended +
    movements.adjustments;
  return {
    period,
    openingBalance: movements.opening,
    closingBalance: closing,
    netMovement: netMovementOf(movements),
    purchases: movements.purchases,
    transfersIn: movements.transfersIn,
    transfersOut: movements.transfersOut,
    expended: movements.expended,
    adjustments: movements.adjustments,
    assignedAssets: assigned,
    availableAssets: closing - assigned,
    inTransit,
    reconciliationDifference: reconciliationDifference(movements, closing),
  };
}

export function netMovementOf(movements: {
  purchases: number;
  transfersIn: number;
  transfersOut: number;
}): number {
  return movements.purchases + movements.transfersIn - movements.transfersOut;
}

export function reconciliationDifference(
  movements: MovementAggregate,
  derivedClosing: number,
): number {
  return movements.closingByLedger - derivedClosing;
}

/** Conditions worth a warning; the response is still returned unchanged. */
export function summaryWarnings(metrics: SummaryMetrics): DashboardWarning[] {
  const warnings: DashboardWarning[] = [];
  if (metrics.reconciliationDifference !== 0) {
    warnings.push({
      event: "dashboard.reconciliation_mismatch",
      details: { difference: metrics.reconciliationDifference },
    });
  }
  if (metrics.availableAssets < 0) {
    warnings.push({
      event: "dashboard.negative_available",
      details: { availableAssets: metrics.availableAssets },
    });
  }
  return warnings;
}

/** Adds the derived net figure and drops all-zero breakdown rows. */
export function deriveNetMovementRows(
  rows: NetMovementAggregateRow[],
): NetMovementRow[] {
  return rows
    .map((row) => ({ ...row, netMovement: netMovementOf(row) }))
    .filter(
      (row) =>
        row.purchases !== 0 || row.transfersIn !== 0 || row.transfersOut !== 0,
    );
}

export function netMovementTotals(rows: NetMovementRow[]): {
  purchases: number;
  transfersIn: number;
  transfersOut: number;
  netMovement: number;
} {
  const totals = rows.reduce(
    (sum, row) => ({
      purchases: sum.purchases + row.purchases,
      transfersIn: sum.transfersIn + row.transfersIn,
      transfersOut: sum.transfersOut + row.transfersOut,
    }),
    { purchases: 0, transfersIn: 0, transfersOut: 0 },
  );
  return { ...totals, netMovement: netMovementOf(totals) };
}
