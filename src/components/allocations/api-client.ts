/**
 * Browser-side REST helpers for the allocation forms. The API is the only
 * authority for stock, balances and document status; these helpers just
 * transport and shape its responses.
 */

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiFailure {
  error: ApiErrorPayload;
  requestId?: string;
}

export type ApiResult<T> = { ok: true; data: T } | ({ ok: false } & ApiFailure);

async function toResult<T>(response: Response): Promise<ApiResult<T>> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.ok) return { ok: true, data: payload as T };

  const envelope = payload as {
    error?: ApiErrorPayload;
    requestId?: string;
  } | null;
  const error: ApiErrorPayload = envelope?.error ?? {
    code: "INTERNAL_ERROR",
    message:
      response.status === 401
        ? "Your session has expired. Sign in again."
        : `The request failed (${response.status}). Try again.`,
  };
  return {
    ok: false,
    error,
    ...(envelope?.requestId ? { requestId: envelope.requestId } : {}),
  };
}

export async function getJson<T>(
  url: string,
  signal?: AbortSignal,
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    });
    return await toResult<T>(response);
  } catch (error) {
    if ((error as { name?: string }).name === "AbortError") throw error;
    return {
      ok: false,
      error: {
        code: "NETWORK_ERROR",
        message: "Network error. Check your connection and try again.",
      },
    };
  }
}

export async function postJson<T>(
  url: string,
  body: unknown,
  idempotencyKey: string,
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    });
    return await toResult<T>(response);
  } catch {
    return {
      ok: false,
      error: {
        code: "NETWORK_ERROR",
        message: "Network error. Check your connection and try again.",
      },
    };
  }
}

/** One key per logical operation; callers reuse it for identical retries. */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Field errors from the API's flattened Zod details, keyed by dotted path. */
export function fieldErrorsFrom(
  error: ApiErrorPayload,
): Record<string, string> {
  const raw = error.details?.fieldErrors;
  if (!raw || typeof raw !== "object") return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(value) && typeof value[0] === "string") {
      result[key] = value[0];
    } else if (typeof value === "string") {
      result[key] = value;
    }
  }
  return result;
}

/** The most useful human sentence for a failed command. */
export function describeError(error: ApiErrorPayload): string {
  const formErrors = error.details?.formErrors;
  if (Array.isArray(formErrors) && typeof formErrors[0] === "string") {
    return formErrors[0];
  }
  return error.message;
}

export interface ErrorDetailLine {
  label: string;
  value: string;
}

/**
 * Restates the numbers the server returned with a stock or state conflict so
 * the user can see what changed instead of a bare "conflict".
 */
export function errorDetailLines(error: ApiErrorPayload): ErrorDetailLine[] {
  const details = error.details;
  if (!details) return [];
  const lines: ErrorDetailLine[] = [];
  const pick = (key: string, label: string) => {
    const value = details[key];
    if (typeof value === "string" || typeof value === "number") {
      lines.push({ label, value: String(value) });
    }
  };
  pick("requested", "Requested");
  pick("available", "Available");
  pick("outstanding", "Outstanding");
  pick("source", "Source");
  pick("status", "Status");
  pick("baseId", "Base");
  pick("equipmentTypeId", "Equipment");
  return lines;
}
