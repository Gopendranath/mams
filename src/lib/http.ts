import type { NextRequest } from "next/server";
import { errorResponse } from "./api";
import { ForbiddenError, ValidationError, mapUnknownError } from "./errors";
import { newRequestId } from "./ids";
import { type Logger, createLogger } from "./logger";
import { getShutdown } from "./shutdown";

export interface RequestContext {
  requestId: string;
  logger: Logger;
  startedAt: number;
  /** Feeds the shutdown in-flight counter. Always called by `apiRoute`. */
  release(): void;
}

export type ApiHandler<
  P extends Record<string, string> = Record<string, string>,
> = (req: NextRequest, ctx: RequestContext, params: P) => Promise<Response>;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const JSON_CONTENT_TYPE = /^application\/json(?:\s*;|$)/i;

function resolveRequestId(req: NextRequest): string {
  const inbound = req.headers.get("x-request-id");
  if (inbound && REQUEST_ID_PATTERN.test(inbound)) return inbound;
  return newRequestId();
}

/** Rejects a cross-origin mutation. A missing Origin (CLI, tests) is allowed. */
export function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const expected = req.nextUrl.origin;
  if (origin.replace(/\/+$/, "") !== expected.replace(/\/+$/, "")) {
    throw new ForbiddenError("Request origin is not allowed.");
  }
}

function assertJsonContentType(req: NextRequest): void {
  if (!MUTATION_METHODS.has(req.method)) return;
  const contentLength = req.headers.get("content-length");
  const hasBody =
    (contentLength !== null && contentLength !== "0") ||
    req.headers.has("transfer-encoding");
  if (!hasBody) return;
  const contentType = req.headers.get("content-type") ?? "";
  if (!JSON_CONTENT_TYPE.test(contentType)) {
    throw new ValidationError("Content-Type must be application/json.", {
      header: ["Content-Type must be application/json."],
    });
  }
}

/**
 * Wraps an API handler with request identity, request logging, origin and
 * content-type checks on mutations, and one canonical error mapping. Error
 * responses carry no stack traces; the original error is logged instead.
 */
export function apiRoute<
  P extends Record<string, string> = Record<string, string>,
>(handler: ApiHandler<P>) {
  return async (
    req: NextRequest,
    segment: { params: Promise<P> } = {
      params: Promise.resolve({} as P),
    },
  ): Promise<Response> => {
    const requestId = resolveRequestId(req);
    const startedAt = performance.now();
    const release = getShutdown().track();
    const logger = createLogger({
      requestId,
      method: req.method,
      path: req.nextUrl.pathname,
    });
    const ctx: RequestContext = { requestId, logger, startedAt, release };

    let response: Response;
    let errorCode: string | undefined;
    try {
      assertSameOrigin(req);
      assertJsonContentType(req);
      const params = await segment.params;
      response = await handler(req, ctx, params);
    } catch (error) {
      const appError = mapUnknownError(error);
      errorCode = appError.code;
      if (appError.httpStatus >= 500) {
        logger(
          "error",
          { errorCode: appError.code, err: error },
          "http.request.error",
        );
      }
      response = errorResponse(appError, requestId);
    } finally {
      release();
    }

    response.headers.set("X-Request-Id", requestId);
    response.headers.set("Cache-Control", "private, no-store");

    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    const level =
      response.status >= 500
        ? "error"
        : response.status >= 400
          ? "warn"
          : "info";
    logger(
      level,
      {
        status: response.status,
        durationMs,
        ...(errorCode ? { errorCode } : {}),
        ...(response.headers.get("Idempotency-Replayed") === "true"
          ? { idempotencyReplayed: true }
          : {}),
      },
      "http.request",
    );

    return response;
  };
}
