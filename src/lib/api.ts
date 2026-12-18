import type { AppError } from "./errors";
import type { PageMeta, Paged } from "./pagination";

export type { PageMeta, Paged };

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

/** Single resource payload: `200` by default, `201` on creation. */
export function resource<T>(body: T, status: 200 | 201 = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

/** Collection payload: `{ data: items, meta }`. */
export function collection<T>(items: T[], meta: PageMeta): Response {
  return Response.json({ data: items, meta }, { headers: NO_STORE });
}

/** Computed metric payload: `{ data, meta? }`. */
export function metric<T>(data: T, meta?: Record<string, unknown>): Response {
  return Response.json(meta ? { data, meta } : { data }, { headers: NO_STORE });
}

/** `204 No Content` for commands with no body. */
export function empty(): Response {
  return new Response(null, { status: 204, headers: NO_STORE });
}

/** Canonical error envelope. `details` is omitted when empty. */
export function errorResponse(error: AppError, requestId: string): Response {
  const details =
    error.details && Object.keys(error.details).length > 0
      ? error.details
      : undefined;
  return Response.json(
    {
      error: {
        code: error.code,
        message: error.message,
        ...(details ? { details } : {}),
      },
      requestId,
    },
    {
      status: error.httpStatus,
      headers: { ...NO_STORE, "X-Request-Id": requestId },
    },
  );
}
