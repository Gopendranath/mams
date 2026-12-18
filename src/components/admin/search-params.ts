export type RawSearchParams = Record<string, string | string[] | undefined>;

/**
 * Keeps scalar parameters only. Repeated parameters are ambiguous for the
 * strict page schemas, so they are dropped and the page falls back to defaults.
 */
export function toQueryObject(raw: RawSearchParams): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && value.length > 0) query[key] = value;
  }
  return query;
}
