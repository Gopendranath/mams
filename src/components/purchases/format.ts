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

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Renders a `YYYY-MM-DD` business day as `18 Dec 2026` without timezone
 * shifts (the value is a calendar day, not an instant).
 */
export function formatDay(day: string): string {
  const match = DAY.exec(day);
  if (!match) return day;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const monthName = MONTHS[month - 1];
  if (!monthName) return day;
  return `${date} ${monthName} ${year}`;
}

/** Renders an ISO instant as a UTC timestamp: `18 Dec 2026, 19:26 UTC`. */
export function formatInstant(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return instant;
  const day = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${day}, ${hours}:${minutes} UTC`;
}

/** Short display form of a UUID; the full id is shown on detail pages. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/** Grouped integer, e.g. `1,250`. */
export function formatQuantity(value: number): string {
  return value.toLocaleString("en-GB");
}
