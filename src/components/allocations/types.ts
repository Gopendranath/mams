/**
 * UI-facing shapes for the assignments and expenditures screens. These are
 * deliberately local: client components never import server modules, even
 * for types, so the REST payloads are described here.
 */

export type TrackingMode = "QUANTITY" | "SERIALIZED";

export type AssignmentStatusValue = "OPEN" | "PARTIALLY_RETURNED" | "RETURNED";

export const ASSIGNMENT_STATUSES: readonly AssignmentStatusValue[] = [
  "OPEN",
  "PARTIALLY_RETURNED",
  "RETURNED",
];

export interface BaseOption {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface EquipmentOption {
  id: string;
  name: string;
  category: string;
  trackingMode: TrackingMode;
  unitOfMeasure: string;
  isActive: boolean;
}

/** One outstanding line of an open assignment, offered as an expenditure source. */
export interface AssignmentSourceItem {
  assignmentId: string;
  assignmentItemId: string;
  assigneeName: string;
  serviceNumber: string;
  assignmentStatus: AssignmentStatusValue;
  equipmentTypeId: string;
  assetId: string | null;
  outstandingQty: number;
}

/** `GET /api/v1/assignments` row. */
export interface AssignmentSummaryJson {
  id: string;
  baseId: string;
  assigneeName: string;
  serviceNumber: string;
  status: AssignmentStatusValue;
  assignedAt: string;
  outstandingQty: number;
  createdAt: string;
}

/** `GET /api/v1/expenditures` row. */
export interface ExpenditureSummaryJson {
  id: string;
  baseId: string;
  expendedAt: string;
  reason: string;
  itemCount: number;
  totalQuantity: number;
  recordedById: string;
  createdAt: string;
}

/** List row after resolving the base name and (for assignments) item count. */
export interface AssignmentRowView extends AssignmentSummaryJson {
  baseName: string;
  itemCount: number;
}

export interface ExpenditureRowView extends ExpenditureSummaryJson {
  baseName: string;
}

export interface BalanceJson {
  baseId: string;
  equipmentTypeId: string;
  onHandQty: number;
  assignedQty: number;
  availableQty: number;
  updatedAt: string;
}

export interface CollectionJson<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number };
}
