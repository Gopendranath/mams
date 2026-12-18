import type { FieldErrors } from "./types";

export type ApiErrorDetails = Record<string, unknown>;

/** A non-2xx `/api/v1` response, unwrapped from the canonical envelope. */
export class ApiRequestError extends Error {
  readonly code: string;
  readonly details?: ApiErrorDetails;

  constructor(message: string, code: string, details?: ApiErrorDetails) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.details = details;
  }
}

type ErrorEnvelope = {
  error?: {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
};

export type MutationMethod = "POST" | "PATCH" | "PUT";

/**
 * Calls an existing `/api/v1` endpoint from a client component and returns
 * the parsed resource. The server stays authoritative for validation.
 */
export async function requestJson<T>(
  path: string,
  method: MutationMethod,
  body: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const envelope = payload as ErrorEnvelope | null;
    const error = envelope?.error;
    throw new ApiRequestError(
      typeof error?.message === "string"
        ? error.message
        : `Request failed with status ${response.status}.`,
      typeof error?.code === "string" ? error.code : "INTERNAL_ERROR",
      typeof error?.details === "object" && error.details !== null
        ? (error.details as ApiErrorDetails)
        : undefined,
    );
  }

  return (await response.json().catch(() => null)) as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  return "Something went wrong. Try again.";
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** Reads the Zod field errors that `flattenZodError` puts in `details`. */
export function fieldErrors(details: ApiErrorDetails | undefined): FieldErrors {
  const errors: FieldErrors = {};
  const raw = details?.fieldErrors;
  if (raw === null || typeof raw !== "object") return errors;
  for (const [field, messages] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    const first = strings(messages)[0];
    if (first) errors[field] = first;
  }
  return errors;
}

/** Maps a `CONFLICT` detail (`details.field`) onto its form field. */
export function conflictField(
  details: ApiErrorDetails | undefined,
): string | undefined {
  const field = details?.field;
  if (typeof field === "string") return field;
  if (Array.isArray(field) && typeof field[0] === "string") return field[0];
  return undefined;
}

/** Extra lines for the form-level alert (form errors, unknown base ids). */
export function extraErrorLines(
  details: ApiErrorDetails | undefined,
): string[] {
  if (!details) return [];
  const lines = strings(details.formErrors);
  const unknownBaseIds = strings(details.unknownBaseIds);
  if (unknownBaseIds.length > 0) {
    lines.push(`Unknown base IDs: ${unknownBaseIds.join(", ")}`);
  }
  return lines;
}
