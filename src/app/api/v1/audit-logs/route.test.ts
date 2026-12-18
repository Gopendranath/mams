import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UnauthenticatedError } from "@/lib/errors";
import { getDb, getSqlite } from "@/server/db";
import type {
  AuthContext,
  RequireAuth,
  Role,
} from "@/server/modules/audit/audit.auth-port";
import { createAuditLogsGet } from "@/server/modules/audit/audit.handler";
import {
  type NewAuditLog,
  insertAuditLog,
} from "@/server/modules/audit/audit.repository";
import {
  setupTestDatabase,
  teardownTestDatabase,
} from "../../../../../tests/helpers/db";
import * as route from "./route";

const ACTOR = "user_route_actor";
const BASE_A = "base_route_a";
const BASE_B = "base_route_b";
const REQUEST_ID = "req_route_test_0001";

let sequence = 0;

function unique(prefix: string): string {
  sequence += 1;
  return `${prefix}_${sequence}`;
}

function authContext(role: Role, baseIds: string[] = []): AuthContext {
  return {
    user: {
      id: `user_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@example.test`,
      name: `${role} User`,
      role,
      isActive: true,
    },
    scope:
      role === "ADMIN"
        ? { kind: "all" }
        : { kind: "bases", baseIds: new Set(baseIds) },
    requestId: REQUEST_ID,
  };
}

function authAs(context: AuthContext): RequireAuth {
  return async () => context;
}

function request(path = ""): NextRequest {
  return new NextRequest(`http://localhost:3000/api/v1/audit-logs${path}`, {
    headers: { "x-request-id": REQUEST_ID },
  });
}

function seedRow(overrides: Partial<NewAuditLog> = {}): NewAuditLog {
  const entityId = overrides.entityId ?? unique("entity");
  return {
    id: unique("audit"),
    actorId: ACTOR,
    action: "PURCHASE_CREATED",
    entityType: "PURCHASE",
    entityId,
    baseId: BASE_A,
    beforeJson: null,
    afterJson: '{"status":"RECORDED"}',
    correlationId: `req_${entityId}`,
    ipAddress: null,
    userAgent: null,
    createdAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

async function body(response: Response): Promise<{
  data?: unknown;
  meta?: unknown;
  error?: { code?: string; details?: unknown };
  requestId?: string;
}> {
  return (await response.json()) as never;
}

beforeAll(() => {
  setupTestDatabase();
  const sqlite = getSqlite();
  sqlite
    .prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)")
    .run(ACTOR, "Route Actor", "route-actor@example.test");
  const insertBase = sqlite.prepare(
    "INSERT INTO bases (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
  );
  const now = "2026-12-01T00:00:00.000Z";
  insertBase.run(BASE_A, "RTA", "Route Base A", now, now);
  insertBase.run(BASE_B, "RTB", "Route Base B", now, now);
});

afterAll(() => {
  teardownTestDatabase();
});

describe("GET /api/v1/audit-logs", () => {
  it("returns the canonical collection envelope for Admin, all bases", async () => {
    const entityId = unique("route");
    insertAuditLog(getDb(), seedRow({ entityId, baseId: BASE_A }));
    insertAuditLog(
      getDb(),
      seedRow({
        entityId,
        baseId: null,
        actorId: null,
        action: "RECONCILIATION_RUN",
        entityType: "RECONCILIATION",
      }),
    );

    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("ADMIN")),
    });
    const response = await GET(request(`?entityId=${entityId}`));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Request-Id")).toBe(REQUEST_ID);
    const payload = await body(response);
    expect(payload.meta).toEqual({ page: 1, pageSize: 25, total: 2 });
    const data = payload.data as Array<Record<string, unknown>>;
    expect(data).toHaveLength(2);
    expect(data.map((item) => item.baseId).sort()).toEqual(
      [BASE_A, null].sort() as never,
    );
    expect(data.find((item) => item.actorId === null)?.actorName).toBe(
      "System",
    );
    expect(data.find((item) => item.actorId === ACTOR)?.actorName).toBe(
      "Route Actor",
    );
  });

  it("scopes a Base Commander to own bases, excluding global rows", async () => {
    const entityId = unique("route");
    insertAuditLog(getDb(), seedRow({ entityId, baseId: BASE_A }));
    insertAuditLog(getDb(), seedRow({ entityId, baseId: BASE_B }));
    insertAuditLog(
      getDb(),
      seedRow({
        entityId,
        baseId: null,
        actorId: null,
        action: "RECONCILIATION_RUN",
        entityType: "RECONCILIATION",
      }),
    );

    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("BASE_COMMANDER", [BASE_A])),
    });
    const response = await GET(request(`?entityId=${entityId}`));

    expect(response.status).toBe(200);
    const payload = await body(response);
    expect(payload.meta).toEqual({ page: 1, pageSize: 25, total: 1 });
    const data = payload.data as Array<Record<string, unknown>>;
    expect(data.map((item) => item.baseId)).toEqual([BASE_A]);
  });

  it("returns an empty page for a commander with no base grants", async () => {
    const entityId = unique("route");
    insertAuditLog(getDb(), seedRow({ entityId, baseId: BASE_A }));

    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("BASE_COMMANDER", [])),
    });
    const payload = await body(await GET(request(`?entityId=${entityId}`)));
    expect(payload.meta).toEqual({ page: 1, pageSize: 25, total: 0 });
    expect(payload.data).toEqual([]);
  });

  it("forbids the Logistics Officer with 403 FORBIDDEN", async () => {
    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("LOGISTICS_OFFICER", [BASE_A])),
    });
    const response = await GET(request());
    expect(response.status).toBe(403);
    const payload = await body(response);
    expect(payload.error?.code).toBe("FORBIDDEN");
    expect(payload.requestId).toBe(REQUEST_ID);
  });

  it("maps a missing session to 401 UNAUTHENTICATED", async () => {
    const GET = createAuditLogsGet({
      requireAuth: async () => {
        throw new UnauthenticatedError();
      },
    });
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect((await body(response)).error?.code).toBe("UNAUTHENTICATED");
  });

  it("returns 404 for a base filter outside the caller scope", async () => {
    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("BASE_COMMANDER", [BASE_A])),
    });
    const response = await GET(request(`?baseId=${BASE_B}`));
    expect(response.status).toBe(404);
    expect((await body(response)).error?.code).toBe("NOT_FOUND");
  });

  it("returns 404 for an unknown base filter, even for Admin", async () => {
    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("ADMIN")),
    });
    const response = await GET(request("?baseId=base_missing"));
    expect(response.status).toBe(404);
    expect((await body(response)).error?.code).toBe("NOT_FOUND");
  });

  it("accepts a base filter inside the caller scope", async () => {
    const entityId = unique("route");
    insertAuditLog(getDb(), seedRow({ entityId, baseId: BASE_A }));
    insertAuditLog(getDb(), seedRow({ entityId, baseId: BASE_B }));

    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("BASE_COMMANDER", [BASE_A])),
    });
    const response = await GET(
      request(`?entityId=${entityId}&baseId=${BASE_A}`),
    );
    expect(response.status).toBe(200);
    const payload = await body(response);
    expect(payload.meta).toEqual({ page: 1, pageSize: 25, total: 1 });
  });

  it("paginates with meta.total over the whole filtered set", async () => {
    const entityId = unique("route");
    for (let index = 0; index < 3; index += 1) {
      insertAuditLog(
        getDb(),
        seedRow({
          entityId,
          createdAt: `2026-12-1${index}T00:00:00.000Z`,
        }),
      );
    }

    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("ADMIN")),
    });
    const payload = await body(
      await GET(request(`?entityId=${entityId}&page=2&pageSize=2`)),
    );
    expect(payload.meta).toEqual({ page: 2, pageSize: 2, total: 3 });
    expect(payload.data).toHaveLength(1);
  });

  it("rejects an invalid query with 400 VALIDATION_ERROR", async () => {
    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("ADMIN")),
    });

    for (const path of [
      "?pageSize=101",
      "?page=0",
      "?action=NOPE",
      "?entityType=nope",
      "?from=2026-12-31&to=2026-12-01",
      "?from=2026-13-01",
      "?unknown=1",
      "?page=1&page=2",
    ]) {
      const response = await GET(request(path));
      expect(response.status, path).toBe(400);
      const payload = await body(response);
      expect(payload.error?.code, path).toBe("VALIDATION_ERROR");
      expect(payload.error?.details, path).toBeDefined();
    }
  });

  it("checks permission before query validation", async () => {
    const GET = createAuditLogsGet({
      requireAuth: authAs(authContext("LOGISTICS_OFFICER", [BASE_A])),
    });
    const response = await GET(request("?pageSize=999"));
    expect(response.status).toBe(403);
  });

  it("exports no mutation handlers", () => {
    expect(typeof route.GET).toBe("function");
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(method in route, method).toBe(false);
    }
  });
});
