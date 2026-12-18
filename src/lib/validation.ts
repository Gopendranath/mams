import { z } from "zod";
import { ValidationError } from "./errors";

export const MAX_JSON_BODY_BYTES = 1_048_576;

const JSON_CONTENT_TYPE = /^application\/json(?:\s*;|$)/i;
const BUSINESS_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parses a strict JSON request body. Rejects a non-JSON content type, bodies
 * above `MAX_JSON_BODY_BYTES` and malformed JSON as `ValidationError`; schema
 * failures surface as `ZodError` for the API boundary to map.
 */
export async function parseBody<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<z.output<S>> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!JSON_CONTENT_TYPE.test(contentType)) {
    throw new ValidationError("Content-Type must be application/json.", {
      header: ["Content-Type must be application/json."],
    });
  }

  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
    throw new ValidationError("Request body is too large.", {
      limitBytes: MAX_JSON_BODY_BYTES,
    });
  }

  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_JSON_BODY_BYTES) {
    throw new ValidationError("Request body is too large.", {
      limitBytes: MAX_JSON_BODY_BYTES,
    });
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ValidationError("Malformed JSON body.");
  }
  return schema.parse(json);
}

/**
 * Parses URLSearchParams into a plain object. A repeated parameter becomes an
 * array, so schemas expecting a single value reject the ambiguity.
 */
export function parseQuery<S extends z.ZodType>(
  url: URL,
  schema: S,
): z.output<S> {
  const query: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const values = url.searchParams.getAll(key);
    query[key] = values.length === 1 ? (values[0] as string) : values;
  }
  return schema.parse(query);
}

export function parseParams<S extends z.ZodType>(
  params: unknown,
  schema: S,
): z.output<S> {
  return schema.parse(params);
}

export const idSchema = z.uuid();

function isRealCalendarDay(value: string): boolean {
  const match = BUSINESS_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** `YYYY-MM-DD` UTC calendar day that actually exists. */
export const businessDateSchema = z
  .string()
  .regex(BUSINESS_DATE, "Expected a date in YYYY-MM-DD form")
  .refine(isRealCalendarDay, "Expected a real calendar day");
