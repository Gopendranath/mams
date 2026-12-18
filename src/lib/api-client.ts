/**
 * Minimal client-side access to the REST API. Only mutations use it; reads run
 * in server components. Responses follow the contract envelope
 * `{ data }` on success and `{ error: { code, message, details }, requestId }`
 * on failure, so one parser handles both.
 */

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
  requestId?: string;
}

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;
  readonly requestId: string | undefined;

  constructor(
    message: string,
    options: {
      code: string;
      status: number;
      details?: unknown;
      requestId?: string;
    },
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.code = options.code;
    this.status = options.status;
    this.details = options.details;
    this.requestId = options.requestId;
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** POSTs JSON and resolves with the parsed success body. */
export async function postJson<T>(
  path: string,
  body: unknown,
  options: { headers?: Record<string, string> } = {},
): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...options.headers,
    },
    body: JSON.stringify(body),
  });

  const payload = await readJson(response);
  if (!response.ok) {
    const envelope = payload as ApiErrorBody | null;
    throw new ApiRequestError(
      envelope?.error?.message ?? `The request failed (${response.status}).`,
      {
        code: envelope?.error?.code ?? "INTERNAL_ERROR",
        status: response.status,
        details: envelope?.error?.details,
        requestId: envelope?.requestId,
      },
    );
  }
  return payload as T;
}

/** A fresh `Idempotency-Key`; regenerate whenever the payload changes. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
