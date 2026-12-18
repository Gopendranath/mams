import { cn } from "@/lib/utils";

export type TransferStatus =
  "DRAFT" | "DISPATCHED" | "RECEIVED" | "CANCELLED" | "REVERSED";

export type AssignmentStatus = "OPEN" | "PARTIALLY_RETURNED" | "RETURNED";

export type AssetStatus =
  "IN_STOCK" | "IN_TRANSIT" | "ASSIGNED" | "EXPENDED" | "RETIRED";

type Tone = "neutral" | "muted" | "ok" | "warn" | "danger" | "info";

const TONE_CLASSES: Record<Tone, string> = {
  neutral: "bg-surface-sunken text-ink-secondary",
  muted: "bg-surface-sunken/60 text-ink-muted",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
};

/** Mapping is owned by DESIGN.md ("Status Chips"). */
export const TRANSFER_STATUS_TONES: Record<TransferStatus, Tone> = {
  DRAFT: "neutral",
  DISPATCHED: "warn",
  RECEIVED: "ok",
  CANCELLED: "muted",
  REVERSED: "danger",
};

export const ASSIGNMENT_STATUS_TONES: Record<AssignmentStatus, Tone> = {
  OPEN: "info",
  PARTIALLY_RETURNED: "warn",
  RETURNED: "ok",
};

export const ASSET_STATUS_TONES: Record<AssetStatus, Tone> = {
  IN_STOCK: "neutral",
  IN_TRANSIT: "warn",
  ASSIGNED: "info",
  EXPENDED: "danger",
  RETIRED: "muted",
};

type StatusChipProps =
  | { kind: "transfer"; status: TransferStatus }
  | { kind: "assignment"; status: AssignmentStatus }
  | { kind: "asset"; status: AssetStatus };

function toneFor(kind: StatusChipProps["kind"], status: string): Tone {
  switch (kind) {
    case "transfer":
      return TRANSFER_STATUS_TONES[status as TransferStatus] ?? "neutral";
    case "assignment":
      return ASSIGNMENT_STATUS_TONES[status as AssignmentStatus] ?? "neutral";
    case "asset":
      return ASSET_STATUS_TONES[status as AssetStatus] ?? "neutral";
  }
}

/**
 * Status is always text first: the colour is the second channel, never the
 * only one.
 */
export function StatusChip({
  kind,
  status,
  className,
}: StatusChipProps & { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-label font-semibold uppercase",
        TONE_CLASSES[toneFor(kind, status)],
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {status.replaceAll("_", " ")}
    </span>
  );
}
