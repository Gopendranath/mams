import type { AssignmentStatus } from "./types";

/** The settlement projection fields of one assignment line. */
export interface SettlementRow {
  quantity: number;
  returnedQty: number;
  expendedQty: number;
}

export interface AssignmentProjection {
  status: AssignmentStatus;
  /** Every line settled: `RETURNED` is terminal and sets `closed_at`. */
  allSettled: boolean;
}

/**
 * Pure status projection (LLD 07 §5.7). An item is settled when returned plus
 * expended equals its quantity; the header is `RETURNED` when every item is
 * settled, `PARTIALLY_RETURNED` when any is settled, `OPEN` otherwise.
 */
export function projectAssignmentStatus(
  items: readonly SettlementRow[],
): AssignmentProjection {
  if (items.length === 0) return { status: "OPEN", allSettled: false };
  const allSettled = items.every(
    (item) => item.returnedQty + item.expendedQty === item.quantity,
  );
  const anySettled = items.some(
    (item) => item.returnedQty + item.expendedQty > 0,
  );
  return {
    status: allSettled
      ? "RETURNED"
      : anySettled
        ? "PARTIALLY_RETURNED"
        : "OPEN",
    allSettled,
  };
}
