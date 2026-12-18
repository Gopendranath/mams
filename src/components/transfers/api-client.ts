/**
 * Browser-side REST client for the transfers screens. The server stays the
 * authority: this only shapes requests and the canonical error envelope
 * `{ error: { code, message, details }, requestId }` for display.
 */

export interface ApiErrorPayload {
  error?: { code?: string; message?: string; details?: unknown };
  requestId?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(
    message: string,
    status: number,
    code: string,
    details: unknown = undefined,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!response.ok) {
    const payload = (json ?? {}) as ApiErrorPayload;
    throw new ApiError(
      payload.error?.message ?? `Request failed (${response.status}).`,
      response.status,
      payload.error?.code ?? "INTERNAL_ERROR",
      payload.error?.details,
      payload.requestId ?? null,
    );
  }

  return json as T;
}

/** One key per logical command; retries of the same payload replay it. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/** Human-readable error line, including stock details when the server sends them. */
export function describeApiError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "Something went wrong. Check your connection and try again.";
  }
  const details = error.details;
  if (
    details !== null &&
    typeof details === "object" &&
    "available" in details &&
    "requested" in details
  ) {
    const { available, requested } = details as {
      available?: unknown;
      requested?: unknown;
    };
    return `${error.message} Available: ${String(available)}, requested: ${String(requested)}.`;
  }
  return error.message;
}
