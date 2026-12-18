import { cn } from "@/lib/utils";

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

const TONES: Record<MovementKind, string> = {
  PURCHASE: "bg-ok-soft text-ok",
  TRANSFER_IN: "bg-info-soft text-info",
  TRANSFER_OUT: "bg-warn-soft text-warn",
  EXPENDITURE: "bg-danger-soft text-danger",
  ADJUSTMENT: "bg-surface-sunken text-ink-secondary",
};

/** Ledger kind as a text-first chip; colour is the second channel. */
export function MovementKindChip({
  kind,
  className,
}: {
  kind: MovementKind;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-label font-semibold uppercase",
        TONES[kind],
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {MOVEMENT_KIND_LABELS[kind]}
    </span>
  );
}
