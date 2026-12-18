/**
 * Display formatting for ledger values. Quantities stay plain integers; the
 * table and cell classes supply tabular figures.
 */

const QUANTITY_FORMAT = new Intl.NumberFormat("en-US");

export function formatQuantity(value: number): string {
  return QUANTITY_FORMAT.format(value);
}

/** Signed ledger quantity: `+7`, `-3`, `0`. */
export function formatSignedQuantity(value: number): string {
  return value > 0
    ? `+${QUANTITY_FORMAT.format(value)}`
    : QUANTITY_FORMAT.format(value);
}

/** ISO-8601 UTC timestamp as `YYYY-MM-DD HH:mm UTC`; never a local guess. */
export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "Not yet";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** Half-open business-date period, e.g. `2026-12-01 – 2027-01-01`. */
export function formatPeriod(from: string, to: string): string {
  return `${from} – ${to}`;
}
