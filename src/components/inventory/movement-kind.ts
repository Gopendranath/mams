export type MovementKind =
  "PURCHASE" | "TRANSFER_OUT" | "TRANSFER_IN" | "EXPENDITURE" | "ADJUSTMENT";

/** Movement vocabulary is fixed by the contract; labels stay sentence case. */
export const MOVEMENT_KIND_LABELS: Record<MovementKind, string> = {
  PURCHASE: "Purchase",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  EXPENDITURE: "Expenditure",
  ADJUSTMENT: "Adjustment",
};
