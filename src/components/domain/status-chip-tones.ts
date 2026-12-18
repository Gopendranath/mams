import type {
  AssetStatus,
  AssignmentStatus,
  TransferStatus,
} from "./status-chip-types";

export type Tone = "neutral" | "muted" | "ok" | "warn" | "danger" | "info";

export const TONE_CLASSES: Record<Tone, string> = {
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
