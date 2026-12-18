/**
 * Domain types for the dashboard read model (LLD 08 §4.1, §6).
 * No runtime code: the shapes are shared by the service, repository and UI.
 */

export interface DashboardQuery {
  from?: string;
  to?: string;
  baseId?: string;
  equipmentTypeId?: string;
}

export interface DashboardPeriod {
  from: string;
  to: string;
  exclusiveEnd: true;
}

/**
 * Base set one request may read. `ALL` is Admin scope; its `baseIds` are
 * resolved inside the read snapshot because the ids come from `bases`.
 * `ACCESSIBLE` may be empty, which is a valid zero-result request.
 */
export interface ResolvedBaseScope {
  baseIds: string[];
  mode: "ALL" | "SINGLE" | "ACCESSIBLE";
}

/** One scan of `stock_movements` for the period decomposition. */
export interface MovementAggregate {
  opening: number;
  purchases: number;
  transfersIn: number;
  transfersOut: number;
  expended: number;
  adjustments: number;
  closingByLedger: number;
}

export interface NetMovementAggregateRow {
  equipmentTypeId: string;
  equipmentTypeName: string;
  category: "VEHICLE" | "WEAPON" | "AMMUNITION" | "OTHER";
  unitOfMeasure: string;
  purchases: number;
  transfersIn: number;
  transfersOut: number;
}

export interface SummaryMetrics {
  period: DashboardPeriod;
  openingBalance: number;
  closingBalance: number;
  netMovement: number;
  purchases: number;
  transfersIn: number;
  transfersOut: number;
  expended: number;
  adjustments: number;
  assignedAssets: number;
  availableAssets: number;
  inTransit: number;
  reconciliationDifference: number;
}

export type DashboardMeta = {
  generatedAt: string;
  filters: { baseId: string | null; equipmentTypeId: string | null };
  resolvedBaseCount: number;
};

export interface SummaryResponse {
  data: SummaryMetrics;
  meta: DashboardMeta;
}

export interface NetMovementRow {
  equipmentTypeId: string;
  equipmentTypeName: string;
  category: "VEHICLE" | "WEAPON" | "AMMUNITION" | "OTHER";
  unitOfMeasure: string;
  purchases: number;
  transfersIn: number;
  transfersOut: number;
  netMovement: number;
}

export interface NetMovementResponse {
  data: {
    period: DashboardPeriod;
    totals: {
      purchases: number;
      transfersIn: number;
      transfersOut: number;
      netMovement: number;
    };
    rows: NetMovementRow[];
  };
  meta: DashboardMeta;
}

export interface DashboardWarning {
  event: "dashboard.reconciliation_mismatch" | "dashboard.negative_available";
  details: Record<string, number>;
}

export interface DashboardService {
  getSummary(query: DashboardQuery, scope: ResolvedBaseScope): SummaryResponse;
  getNetMovement(
    query: DashboardQuery,
    scope: ResolvedBaseScope,
  ): NetMovementResponse;
}
