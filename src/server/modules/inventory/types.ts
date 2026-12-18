import type { Clock } from "@/lib/clock";
import type { Tx } from "@/server/db/tx";

/** Canonical ledger vocabulary (contract §6, LLD 04 §6). */
export type MovementKind =
  "PURCHASE" | "TRANSFER_OUT" | "TRANSFER_IN" | "EXPENDITURE" | "ADJUSTMENT";

export type StockSourceType =
  "PURCHASE" | "TRANSFER" | "EXPENDITURE" | "ADJUSTMENT";

export type AssetStatus =
  "IN_STOCK" | "IN_TRANSIT" | "ASSIGNED" | "EXPENDED" | "RETIRED";

export type TrackingMode = "QUANTITY" | "SERIALIZED";

export interface BalanceSnapshot {
  baseId: string;
  equipmentTypeId: string;
  onHandQty: number;
  assignedQty: number;
  availableQty: number;
  updatedAt: string | null;
}

export interface AssetSnapshot {
  id: string;
  equipmentTypeId: string;
  serialNumber: string;
  status: AssetStatus;
  baseId: string | null;
  updatedAt: string;
}

export interface PostMovementInput {
  baseId: string;
  equipmentTypeId: string;
  quantityDelta: number;
  kind: MovementKind;
  sourceType: StockSourceType;
  sourceId: string;
  sourceLineId: string;
  actorId: string;
  occurredAt: string;
  assetId?: string | null;
  fromAssignedQty?: number;
}

export interface MovementResult {
  movementId: string;
  balance: BalanceSnapshot;
  assetStatus?: AssetStatus;
}

export interface AvailabilityQuery {
  baseId: string;
  equipmentTypeId: string;
  quantity: number;
  check: "AVAILABLE" | "ON_HAND";
}

export interface AvailabilitySnapshot {
  baseId: string;
  equipmentTypeId: string;
  onHandQty: number;
  assignedQty: number;
  availableQty: number;
  requested: number;
  check: "AVAILABLE" | "ON_HAND";
}

export interface AllocationInput {
  baseId: string;
  equipmentTypeId: string;
  quantity: number;
  assignmentItemId: string;
  actorId: string;
  assetIds?: string[];
}

export interface AllocationResult {
  assignedQty: number;
  availableQty: number;
  assetIds: string[];
}

export interface ReleaseInput {
  baseId: string;
  equipmentTypeId: string;
  quantity: number;
  assignmentItemId: string;
  actorId: string;
  assetIds?: string[];
}

export interface ReleaseResult {
  assignedQty: number;
  availableQty: number;
  assetIds: string[];
}

export interface ExpendInput {
  baseId: string;
  equipmentTypeId: string;
  quantity: number;
  fromAssignedQty?: number;
  expenditureId: string;
  sourceLineId: string;
  actorId: string;
  occurredAt: string;
  assetIds?: string[];
}

export interface ExpendResult {
  movementIds: string[];
  balance: BalanceSnapshot;
}

export interface InTransitRow {
  transferId: string;
  sourceBaseId: string;
  equipmentTypeId: string;
  outstandingQty: number;
}

export interface InTransitSummary {
  rows: InTransitRow[];
  totalQty: number;
}

export interface AdjustmentInput {
  baseId: string;
  equipmentTypeId: string;
  quantityDelta: number;
  reason: string;
  occurredAt?: string;
  actorId: string;
  assetId?: string;
}

export interface AdjustmentResult {
  adjustmentId: string;
  movementId: string;
  balance: BalanceSnapshot;
}

export interface AssignedTotalInput {
  baseId: string;
  equipmentTypeId: string;
  assignedQty: number;
}

export interface ReconciliationOptions {
  repair?: boolean;
  expectedAssigned?: AssignedTotalInput[];
  trigger?: "MANUAL" | "SCHEDULED";
}

export interface DriftRow {
  baseId: string;
  equipmentTypeId: string;
  onHandProjected: number;
  onHandExpected: number;
  assignedProjected: number;
  assignedExpected: number | null;
  repaired: boolean;
  blockedReason?: string;
}

export interface AssetDriftRow {
  baseId: string | null;
  equipmentTypeId: string;
  status: AssetStatus;
  assetsCount: number;
  ledgerExpected: number | null;
}

export interface ReconciliationReport {
  ok: boolean;
  repaired: boolean;
  trigger: "MANUAL" | "SCHEDULED";
  rowsChecked: number;
  driftRows: DriftRow[];
  assetDriftRows: AssetDriftRow[];
  global: {
    onHandTotal: number;
    inTransitTotal: number;
    conservedTotal: number;
    expectedConservedTotal: number;
    difference: number;
  };
  startedAt: string;
  finishedAt: string;
}

export interface InventoryService {
  postMovement(tx: Tx, input: PostMovementInput): MovementResult;
  checkAvailable(tx: Tx, query: AvailabilityQuery): AvailabilitySnapshot;
  allocate(tx: Tx, input: AllocationInput): AllocationResult;
  release(tx: Tx, input: ReleaseInput): ReleaseResult;
  expend(tx: Tx, input: ExpendInput): ExpendResult;
  getBalance(tx: Tx, baseId: string, equipmentTypeId: string): BalanceSnapshot;
  getInTransit(
    tx: Tx,
    filter?: { baseId?: string; equipmentTypeId?: string; asOf?: string },
  ): InTransitSummary;
  postAdjustment(tx: Tx, input: AdjustmentInput): AdjustmentResult;
  rebuildBalances(
    tx: Tx,
    options?: ReconciliationOptions,
  ): ReconciliationReport;
  reconcile(tx: Tx, options?: ReconciliationOptions): ReconciliationReport;
  registerAsset(
    tx: Tx,
    input: {
      equipmentTypeId: string;
      serialNumber: string;
      baseId: string;
      actorId: string;
    },
  ): AssetSnapshot;
  getAsset(tx: Tx, assetId: string): AssetSnapshot | null;
}

/** Ledger row as returned by the read API (LLD 04 §7.2). */
export interface StockMovementDTO {
  id: string;
  baseId: string;
  equipmentTypeId: string;
  assetId: string | null;
  quantityDelta: number;
  kind: MovementKind;
  sourceType: StockSourceType;
  sourceId: string;
  sourceLineId: string;
  occurredAt: string;
  recordedAt: string;
  actorId: string;
}

export interface BalanceListQuery {
  baseId?: string;
  equipmentTypeId?: string;
  includeZero?: boolean;
  page: number;
  pageSize: number;
}

export interface MovementListQuery {
  baseId?: string;
  equipmentTypeId?: string;
  kind?: MovementKind;
  assetId?: string;
  from?: string;
  to?: string;
  sort: "occurredAt" | "recordedAt";
  order: "asc" | "desc";
  page: number;
  pageSize: number;
}

/** `YYYY-MM-DD` for the clock's UTC day. */
export function todayBusinessDate(clock: Clock): string {
  return clock.now().toISOString().slice(0, 10);
}

/** Adds whole UTC days to a `YYYY-MM-DD` business date. */
export function addDays(businessDate: string, days: number): string {
  const [year, month, day] = businessDate.split("-").map(Number);
  const date = new Date(
    Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days),
  );
  return date.toISOString().slice(0, 10);
}

/** Half-open business-date bounds: `[from, to)`. */
export function inBusinessDateRange(
  value: string,
  from?: string,
  to?: string,
): boolean {
  if (from !== undefined && value < from) return false;
  if (to !== undefined && value >= to) return false;
  return true;
}
