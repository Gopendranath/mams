import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { InsufficientStockError } from "@/lib/errors";
import { getSqlite } from "@/server/db";
import type { Tx } from "@/server/db/tx";
import {
  ensureTestUser,
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../../../tests/helpers/db";
import {
  canonicalJson,
  hashRequest,
  idempotent,
  requireIdempotencyKey,
  toClientOperationId,
} from "./service";

const USER = "user_test";
const OTHER_USER = "user_other";

function request(
  key?: string,
  body: unknown = { value: 1 },
  path = "/api/v1/test",
): NextRequest {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (key) headers["idempotency-key"] = key;
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function count(table: "test_documents" | "idempotency_keys"): number {
  const row = getSqlite()
    .prepare(`select count(*) as n from ${table}`)
    .get() as { n: number };
  return row.n;
}

function makeCommand() {
  let executions = 0;
  const command = (tx: Tx) => {
    executions += 1;
    const id = `doc_${executions}`;
    tx.run(sql`insert into test_documents (id, value) values (${id}, ${"v"})`);
    return { status: 201 as const, body: { id } };
  };
  return { command, executions: () => executions };
}

describe("idempotency", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  beforeEach(() => {
    truncateTestTables();
    ensureTestUser(USER);
    ensureTestUser(OTHER_USER);
  });

  describe("key and hashing helpers", () => {
    it("requires a 1-255 visible-ASCII Idempotency-Key", () => {
      expect(requireIdempotencyKey(request("key-1"))).toBe("key-1");
      expect(() => requireIdempotencyKey(request())).toThrowError(
        /Idempotency-Key header is required/,
      );
      expect(() => requireIdempotencyKey(request("has space"))).toThrowError(
        /invalid/,
      );
      expect(() =>
        requireIdempotencyKey(request("x".repeat(256))),
      ).toThrowError(/invalid/);
    });

    it("hashes the canonical body, not raw bytes", () => {
      const a = hashRequest({
        method: "POST",
        pathname: "/api/v1/test",
        body: { b: 2, a: 1 },
      });
      const b = hashRequest({
        method: "POST",
        pathname: "/api/v1/test",
        body: { a: 1, b: 2 },
      });
      expect(a).toBe(b);
      expect(a).toMatch(/^[0-9a-f]{64}$/);
      expect(
        hashRequest({
          method: "POST",
          pathname: "/api/v1/test",
          body: [1, 2],
        }),
      ).not.toBe(
        hashRequest({
          method: "POST",
          pathname: "/api/v1/test",
          body: [2, 1],
        }),
      );
    });

    it("canonical JSON sorts keys, keeps array order and omits undefined", () => {
      expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
        '{"a":{"c":3,"d":2},"b":1}',
      );
      expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
      expect(canonicalJson([2, 1])).toBe("[2,1]");
      expect(() => canonicalJson([undefined])).toThrowError();
      expect(() => canonicalJson({ a: BigInt(1) })).toThrowError();
    });

    it("derives a stable client operation id from user and key", () => {
      const id = toClientOperationId(USER, "key-1");
      expect(id).toBe(toClientOperationId(USER, "key-1"));
      expect(id).toMatch(/^[0-9a-f]{64}$/);
      expect(id).not.toBe(toClientOperationId(OTHER_USER, "key-1"));
      expect(id).not.toBe(toClientOperationId(USER, "key-2"));
    });
  });

  describe("idempotent()", () => {
    it("executes once and replays the exact stored response", async () => {
      const { command, executions } = makeCommand();

      const first = await idempotent(
        request("key-1"),
        { userId: USER, requestBody: { value: 1 }, requestId: "req_first" },
        command,
      );
      expect(first.status).toBe(201);
      const firstBody = await first.text();

      const replay = await idempotent(
        request("key-1"),
        { userId: USER, requestBody: { value: 1 }, requestId: "req_second" },
        command,
      );
      expect(replay.status).toBe(201);
      expect(replay.headers.get("Idempotency-Replayed")).toBe("true");
      expect(await replay.text()).toBe(firstBody);

      expect(executions()).toBe(1);
      expect(count("test_documents")).toBe(1);
      expect(count("idempotency_keys")).toBe(1);
    });

    it("replays for an equivalent JSON payload with different key order", async () => {
      const { command, executions } = makeCommand();
      await idempotent(
        request("key-order", { a: 1, b: 2 }),
        { userId: USER, requestBody: { a: 1, b: 2 } },
        command,
      );
      const replay = await idempotent(
        request("key-order", { b: 2, a: 1 }),
        { userId: USER, requestBody: { b: 2, a: 1 } },
        command,
      );
      expect(replay.headers.get("Idempotency-Replayed")).toBe("true");
      expect(executions()).toBe(1);
    });

    it("rejects the same key with a different payload", async () => {
      const { command, executions } = makeCommand();
      await idempotent(
        request("key-conflict", { value: 1 }),
        { userId: USER, requestBody: { value: 1 } },
        command,
      );
      await expect(
        idempotent(
          request("key-conflict", { value: 2 }),
          { userId: USER, requestBody: { value: 2 } },
          command,
        ),
      ).rejects.toMatchObject({
        code: "IDEMPOTENCY_CONFLICT",
        httpStatus: 422,
      });
      expect(executions()).toBe(1);
      expect(count("test_documents")).toBe(1);
    });

    it("scopes keys per user and per endpoint", async () => {
      const { command, executions } = makeCommand();
      await idempotent(
        request("shared-key"),
        { userId: USER, requestBody: { value: 1 } },
        command,
      );
      await idempotent(
        request("shared-key"),
        { userId: OTHER_USER, requestBody: { value: 1 } },
        command,
      );
      await idempotent(
        request("shared-key", { value: 1 }, "/api/v1/other"),
        { userId: USER, requestBody: { value: 1 } },
        command,
      );
      expect(executions()).toBe(3);
      expect(count("idempotency_keys")).toBe(3);
    });

    it("does not cache errors: a corrected retry executes", async () => {
      let shouldFail = true;
      let executions = 0;
      const command = (tx: Tx) => {
        executions += 1;
        if (shouldFail) throw new InsufficientStockError();
        tx.run(
          sql`insert into test_documents (id, value) values ('doc_ok', 'v')`,
        );
        return { status: 201 as const, body: { id: "doc_ok" } };
      };

      await expect(
        idempotent(
          request("key-retry"),
          { userId: USER, requestBody: { value: 1 } },
          command,
        ),
      ).rejects.toBeInstanceOf(InsufficientStockError);
      expect(count("idempotency_keys")).toBe(0);
      expect(count("test_documents")).toBe(0);

      shouldFail = false;
      const retry = await idempotent(
        request("key-retry"),
        { userId: USER, requestBody: { value: 1 } },
        command,
      );
      expect(retry.status).toBe(201);
      expect(executions).toBe(2);
      expect(count("idempotency_keys")).toBe(1);
    });

    it("treats an expired row as absent and replaces it", async () => {
      getSqlite()
        .prepare(
          `insert into idempotency_keys
            (id, user_id, endpoint, key, request_hash, status_code, response_body, request_id, created_at, expires_at)
           values
            ('expired', ?, 'POST /api/v1/test', 'key-expired', ?, 201, '{"old":true}', 'req_old', '2000-01-01T00:00:00.000Z', '2000-01-02T00:00:00.000Z')`,
        )
        .run(USER, "0".repeat(64));

      const { command, executions } = makeCommand();
      const response = await idempotent(
        request("key-expired", { value: 9 }),
        { userId: USER, requestBody: { value: 9 } },
        command,
      );
      expect(response.status).toBe(201);
      expect(response.headers.get("Idempotency-Replayed")).toBeNull();
      expect(executions()).toBe(1);

      const row = getSqlite()
        .prepare(
          "select id, expires_at from idempotency_keys where key = 'key-expired'",
        )
        .get() as { id: string; expires_at: string };
      expect(row.id).not.toBe("expired");
      expect(row.expires_at > new Date().toISOString()).toBe(true);
      expect(count("idempotency_keys")).toBe(1);
    });

    it("stores and replays a 204 with an empty body", async () => {
      const command = () => ({ status: 204 as const, body: null });

      const first = await idempotent(
        request("key-204"),
        { userId: USER, requestBody: { value: 1 } },
        command,
      );
      expect(first.status).toBe(204);
      expect(await first.text()).toBe("");

      const replay = await idempotent(
        request("key-204"),
        { userId: USER, requestBody: { value: 1 } },
        command,
      );
      expect(replay.status).toBe(204);
      expect(replay.headers.get("Idempotency-Replayed")).toBe("true");
      expect(await replay.text()).toBe("");

      const stored = getSqlite()
        .prepare(
          "select response_body from idempotency_keys where key = 'key-204'",
        )
        .get() as { response_body: string };
      expect(stored.response_body).toBe("");
    });

    it("rejects a missing or malformed key with details.header", async () => {
      const { command } = makeCommand();
      await expect(
        idempotent(
          request(),
          { userId: USER, requestBody: { value: 1 } },
          command,
        ),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        details: { header: expect.any(Array) },
      });
      await expect(
        idempotent(
          request("bad key"),
          { userId: USER, requestBody: { value: 1 } },
          command,
        ),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });
  });
});
