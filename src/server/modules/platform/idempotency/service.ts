import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { systemClock } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import {
  IdempotencyConflictError,
  ProgrammerError,
  ValidationError,
} from "@/lib/errors";
import { newId, newRequestId } from "@/lib/ids";
import { createLogger } from "@/lib/logger";
import { getDb } from "@/server/db";
import { type Tx, withTransaction } from "@/server/db/tx";
import * as repo from "./repository";
import type { CommandResult, IdempotentInput, IdempotencyScope } from "./types";

const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7E]{1,255}$/;
const REPLAY_HEADER = "Idempotency-Replayed";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Reads and validates the `Idempotency-Key` header (1-255 visible ASCII). */
export function requireIdempotencyKey(req: Request): string {
  const key = req.headers.get("idempotency-key");
  if (!key) {
    throw new ValidationError("Idempotency-Key header is required.", {
      header: ["Idempotency-Key header is required."],
    });
  }
  if (!IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw new ValidationError("Idempotency-Key header is invalid.", {
      header: ["Idempotency-Key must be 1-255 visible ASCII characters."],
    });
  }
  return key;
}

/**
 * Canonical JSON: object keys sorted recursively, array order preserved,
 * `undefined` object properties omitted. Functions, symbols, BigInt and
 * `undefined` array items are rejected.
 */
export function canonicalJson(value: unknown): string {
  const stack = new Set<object>();

  const encode = (entry: unknown): string => {
    if (entry === null) return "null";
    switch (typeof entry) {
      case "string":
        return JSON.stringify(entry);
      case "number":
        if (!Number.isFinite(entry)) {
          throw new ValidationError(
            "Request body contains a non-finite number.",
          );
        }
        return JSON.stringify(entry);
      case "boolean":
        return entry ? "true" : "false";
      case "object": {
        if (stack.has(entry)) {
          throw new ValidationError("Request body contains a cycle.");
        }
        stack.add(entry);
        try {
          if (Array.isArray(entry)) {
            const items = entry.map((item) => {
              if (item === undefined) {
                throw new ValidationError(
                  "Request body contains an undefined array item.",
                );
              }
              return encode(item);
            });
            return `[${items.join(",")}]`;
          }
          const record = entry as Record<string, unknown>;
          const fields = Object.keys(record)
            .sort()
            .filter((key) => record[key] !== undefined)
            .map((key) => `${JSON.stringify(key)}:${encode(record[key])}`);
          return `{${fields.join(",")}}`;
        } finally {
          stack.delete(entry);
        }
      }
      default:
        throw new ValidationError(
          `Request body contains an unsupported ${typeof entry} value.`,
        );
    }
  };

  return encode(value);
}

/** SHA-256 hex of `<METHOD> <pathname>\n<canonical body>`. */
export function hashRequest(input: {
  method: string;
  pathname: string;
  body: unknown;
}): string {
  const endpoint = `${input.method.toUpperCase()} ${input.pathname}`;
  const payload = `${endpoint}\n${canonicalJson(input.body ?? null)}`;
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/**
 * Deterministic operation ID persisted by document-creating stock commands
 * under a unique index, so a retry after idempotency expiry is a CONFLICT
 * instead of a second document.
 */
export function toClientOperationId(userId: string, key: string): string {
  return createHash("sha256").update(`${userId}\n${key}`, "utf8").digest("hex");
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

function replayResponse(row: {
  statusCode: number;
  responseBody: string;
}): Response {
  const headers = new Headers({ [REPLAY_HEADER]: "true" });
  if (row.statusCode !== 204) {
    headers.set("Content-Type", "application/json");
  }
  return new Response(row.statusCode === 204 ? null : row.responseBody, {
    status: row.statusCode,
    headers,
  });
}

function toExecutionResponse<T>(result: CommandResult<T>): Response {
  if (result.status === 204) {
    return new Response(null, { status: 204 });
  }
  return new Response(JSON.stringify(result.body ?? null), {
    status: result.status,
    headers: { "Content-Type": "application/json" },
  });
}

function assertCommandResult<T>(result: CommandResult<T>): void {
  if (result.status !== 200 && result.status !== 201 && result.status !== 204) {
    throw new ProgrammerError(
      `Idempotent command returned unsupported status ${String(result.status)}; expected 200, 201 or 204.`,
    );
  }
}

function isIdempotencyUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return (
    typeof code === "string" &&
    code.startsWith("SQLITE_CONSTRAINT") &&
    typeof message === "string" &&
    message.includes("idempotency_keys.user_id")
  );
}

/**
 * Replays a stored 2xx response, or runs the command in one BEGIN IMMEDIATE
 * transaction and stores the response in the same transaction. Errors are
 * never cached: a failed command rolls back both its rows and the key row.
 */
export async function idempotent<T>(
  req: NextRequest,
  input: IdempotentInput,
  command: (tx: Tx) => CommandResult<T>,
): Promise<Response> {
  const key = requireIdempotencyKey(req);
  const pathname = new URL(req.url).pathname;
  const endpoint = `${req.method.toUpperCase()} ${pathname}`;
  const requestHash = hashRequest({
    method: req.method,
    pathname,
    body: input.requestBody,
  });
  const scope: IdempotencyScope = {
    userId: input.userId,
    endpoint,
    key,
  };
  const now = systemClock.now().toISOString();
  const ttlDays = getEnv().IDEMPOTENCY_TTL_DAYS;
  const requestId =
    input.requestId ?? req.headers.get("x-request-id") ?? newRequestId();
  const logger = createLogger({ requestId, endpoint });

  // Fast path: a live row replays without opening a write transaction.
  const existing = repo.findIdempotencyKey(getDb(), scope);
  if (existing && existing.expiresAt > now) {
    if (existing.requestHash !== requestHash) {
      logger("warn", {}, "idempotency.conflict");
      throw new IdempotencyConflictError();
    }
    logger(
      "info",
      { originalRequestId: existing.requestId },
      "idempotency.replayed",
    );
    return replayResponse(existing);
  }

  try {
    return withTransaction((tx) => {
      // Re-read inside the transaction: `existing` may be stale.
      const current = repo.findIdempotencyKey(tx, scope);
      if (current && current.expiresAt > now) {
        if (current.requestHash !== requestHash) {
          logger("warn", {}, "idempotency.conflict");
          throw new IdempotencyConflictError();
        }
        logger(
          "info",
          { originalRequestId: current.requestId },
          "idempotency.replayed",
        );
        return replayResponse(current);
      }
      if (current) {
        repo.deleteExpiredIdempotencyKey(tx, scope, now);
      }

      const result = command(tx);
      assertCommandResult(result);
      repo.insertIdempotencyKey(tx, {
        id: newId(),
        userId: scope.userId,
        endpoint,
        key,
        requestHash,
        statusCode: result.status,
        responseBody:
          result.status === 204 ? "" : JSON.stringify(result.body ?? null),
        requestId,
        createdAt: now,
        expiresAt: addDays(now, ttlDays),
      });
      return toExecutionResponse(result);
    });
  } catch (error) {
    if (isIdempotencyUniqueViolation(error)) {
      // A concurrent request committed the same scope first.
      const winner = repo.findIdempotencyKey(getDb(), scope);
      if (winner && winner.requestHash === requestHash) {
        logger(
          "info",
          { originalRequestId: winner.requestId },
          "idempotency.replayed",
        );
        return replayResponse(winner);
      }
      logger("warn", {}, "idempotency.conflict");
      throw new IdempotencyConflictError();
    }
    throw error;
  }
}
