import type { TransferStatus } from "@/server/modules/transfers/types";

/**
 * Display formatting for transfer records. Every figure, date and reference
 * is rendered with tabular figures by the caller (the Tabular Ledger Rule).
 */

const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
  timeZoneName: "short",
});

const BUSINESS_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const QUANTITY = new Intl.NumberFormat("en-GB");

export const TRANSFER_STATUSES: readonly TransferStatus[] = [
  "DRAFT",
  "DISPATCHED",
  "RECEIVED",
  "CANCELLED",
  "REVERSED",
];

export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  DRAFT: "Draft",
  DISPATCHED: "Dispatched",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
  REVERSED: "Reversed",
};

/** Short display reference; the full ID stays available with a copy affordance. */
export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return DATE_TIME.format(date);
}

/** `YYYY-MM-DD` business date; parsed as UTC so server and client agree. */
export function formatBusinessDate(value: string | null | undefined): string {
  if (!value) return "Not set";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return BUSINESS_DATE.format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatQuantity(value: number): string {
  return QUANTITY.format(value);
}

export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return count === 1 ? singular : plural;
}

/** Business date input value for today, in UTC, matching the server's clock. */
export function todayBusinessDate(): string {
  return new Date().toISOString().slice(0, 10);
}
