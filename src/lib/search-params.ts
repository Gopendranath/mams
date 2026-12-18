/**
 * Small helpers for reading and rewriting URL search params on pages and in
 * client filter bars. Unknown parameters are ignored by the caller, not here.
 */

export type SearchParams = Record<string, string | string[] | undefined>;

/** First value of a possibly repeated parameter. */
export function firstParam(
  params: SearchParams,
  key: string,
): string | undefined {
  const value = params[key];
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Copies the known keys that carry a non-empty value. A repeated parameter
 * collapses to its first value, matching what the page filters render.
 */
export function pickSearchParams(
  params: SearchParams,
  keys: readonly string[],
): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const key of keys) {
    const value = firstParam(params, key);
    if (value !== undefined && value !== "") picked[key] = value;
  }
  return picked;
}

export type QueryValue = string | number | boolean | null | undefined;

/** Serializes defined, non-empty values; `false` and `0` are kept. */
export function buildQueryString(values: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  return params.toString();
}

/** `path` plus a query string, or the bare path when nothing is set. */
export function withQuery(
  path: string,
  values: Record<string, QueryValue>,
): string {
  const query = buildQueryString(values);
  return query ? `${path}?${query}` : path;
}
