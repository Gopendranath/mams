import type { Tx } from "@/server/db/tx";

export interface CommandResult<T> {
  status: 200 | 201 | 204;
  body: T | null;
}

export interface IdempotentInput {
  userId: string;
  /** The validated request body: the hash covers it, not raw bytes. */
  requestBody: unknown;
  /**
   * Correlation ID of the current request. Route handlers pass
   * `ctx.requestId`; falls back to an inbound `X-Request-Id` header.
   */
  requestId?: string;
}

export interface IdempotencyScope {
  userId: string;
  endpoint: string;
  key: string;
}

export type IdempotentCommand<T> = (tx: Tx) => CommandResult<T>;
