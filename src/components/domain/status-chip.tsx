import { cn } from "@/lib/utils";
import type {
  AssetStatus,
  AssignmentStatus,
  TransferStatus,
} from "./status-chip-types";
import {
  ASSET_STATUS_TONES,
  ASSIGNMENT_STATUS_TONES,
  TONE_CLASSES,
  TRANSFER_STATUS_TONES,
  type Tone,
} from "./status-chip-tones";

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
