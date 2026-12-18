/** Display helpers shared by server components and client forms. */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const BUSINESS_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` to `18 Dec 2026`; anything else is returned unchanged. */
export function formatBusinessDate(value: string): string {
  const match = BUSINESS_DATE.exec(value);
  if (!match) return value;
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return value;
  return `${Number(match[3])} ${month} ${match[1]}`;
}

/** ISO timestamp to `18 Dec 2026, 09:14 UTC` (deterministic, UTC). */
export function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const day = date.getUTCDate();
  const month = MONTHS[date.getUTCMonth()];
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${date.getUTCFullYear()}, ${hours}:${minutes} UTC`;
}

const QUANTITY_FORMAT = new Intl.NumberFormat("en-US");

/** Tabular-ledger figure with thousands separators. */
export function formatQuantity(value: number): string {
  return QUANTITY_FORMAT.format(value);
}

/** UTC business date for today (`YYYY-MM-DD`), matching the API contract. */
export function todayBusinessDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return `${formatQuantity(count)} ${count === 1 ? singular : plural}`;
}
