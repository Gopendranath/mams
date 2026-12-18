import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UnauthenticatedError } from "@/lib/errors";
import { createRecordingAuditSink } from "@/server/audit/audit-sink";
import { auth } from "@/server/auth";
import type { AuthContext } from "@/server/authorization/types";
import { getDb } from "@/server/db";
import { session, user } from "@/server/db/schema";
import type { UserAdminService } from "@/server/modules/users/types";
import { createUserAdminService } from "@/server/modules/users/service";
import { requireAuth } from "@/server/session";
import {
  ensureTestBase,
  ensureTestUserWithRole,
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../tests/helpers/db";

const ADMIN_ID = "admin_session_test";
const BASE_A = "01930f6e-0000-7000-8000-00000000000a";
const PASSWORD = "correct horse battery staple";

let service: UserAdminService;

function adminCtx(): AuthContext {
  return {
    user: {
      id: ADMIN_ID,
      name: "Admin",
      email: "admin@example.test",
      role: "ADMIN",
      isActive: true,
    },
    scope: { kind: "all" },
    requestId: "req_session_test",
  };
}

function request(cookie?: string): Request {
  return new Request("http://localhost:3000/api/v1/users", {
    headers: cookie ? { cookie } : {},
  });
}

async function signIn(email: string, password = PASSWORD): Promise<string> {
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  if (!cookie) throw new Error("sign-in returned no cookie");
  return cookie;
}

describe("requireAuth", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  beforeEach(() => {
    truncateTestTables();
    ensureTestBase(BASE_A, "ALPHA");
    ensureTestUserWithRole(ADMIN_ID, "ADMIN");
    service = createUserAdminService({
      audit: createRecordingAuditSink(),
    });
  });

  it("rejects a request without a session cookie with 401", async () => {
    await expect(requireAuth(request())).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it("rejects a forged or unknown cookie with 401", async () => {
    await expect(
      requireAuth(request("better-auth.session_token=forged")),
    ).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it("resolves the identity and scope of a valid session", async () => {
    const created = await service.createUser(adminCtx(), {
      name: "Maj. Okafor",
      email: "okafor@mams.mil",
      password: PASSWORD,
      role: "BASE_COMMANDER",
      baseIds: [BASE_A],
    });

    const cookie = await signIn("okafor@mams.mil");
    const ctx = await requireAuth(request(cookie), "req_inbound");

    expect(ctx.requestId).toBe("req_inbound");
    expect(ctx.user).toMatchObject({
      id: created.id,
      email: "okafor@mams.mil",
      role: "BASE_COMMANDER",
      isActive: true,
    });
    expect(ctx.scope).toEqual({
      kind: "bases",
      baseIds: new Set([BASE_A]),
    });
  });

  it("rejects an expired session row with 401", async () => {
    await service.createUser(adminCtx(), {
      name: "Expired User",
      email: "expired@mams.mil",
      password: PASSWORD,
      role: "LOGISTICS_OFFICER",
      baseIds: [],
    });
    const cookie = await signIn("expired@mams.mil");

    getDb()
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .run();

    await expect(requireAuth(request(cookie))).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it("rejects a valid session whose user was deactivated with 401", async () => {
    const created = await service.createUser(adminCtx(), {
      name: "Soon Inactive",
      email: "inactive@mams.mil",
      password: PASSWORD,
      role: "LOGISTICS_OFFICER",
      baseIds: [],
    });
    const cookie = await signIn("inactive@mams.mil");

    // Bypass revocation to prove the guard itself rejects an inactive user.
    getDb()
      .update(user)
      .set({ isActive: false })
      .where(eq(user.id, created.id))
      .run();

    await expect(requireAuth(request(cookie))).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it("does not issue a session to an inactive account", async () => {
    const created = await service.createUser(adminCtx(), {
      name: "Blocked",
      email: "blocked@mams.mil",
      password: PASSWORD,
      role: "LOGISTICS_OFFICER",
      baseIds: [],
    });
    getDb()
      .update(user)
      .set({ isActive: false })
      .where(eq(user.id, created.id))
      .run();

    await expect(signIn("blocked@mams.mil")).rejects.toThrow();
    expect(getDb().select().from(session).all()).toEqual([]);
  });

  it("does not let the self-service update-user endpoint set role or isActive", async () => {
    const created = await service.createUser(adminCtx(), {
      name: "Self Service",
      email: "self@mams.mil",
      password: PASSWORD,
      role: "LOGISTICS_OFFICER",
      baseIds: [],
    });
    const cookie = await signIn("self@mams.mil");

    const updateUser = (body: Record<string, unknown>) =>
      auth.handler(
        new Request("http://localhost:3000/api/auth/update-user", {
          method: "POST",
          headers: {
            cookie,
            "content-type": "application/json",
            origin: "http://localhost:3000",
          },
          body: JSON.stringify(body),
        }),
      );

    for (const payload of [{ role: "ADMIN" }, { isActive: false }]) {
      const response = await updateUser(payload);
      expect(response.status).toBe(400);
    }

    // The legitimate self-service field still works.
    expect((await updateUser({ name: "New Name" })).status).toBe(200);

    expect(
      getDb()
        .select({
          name: user.name,
          role: user.role,
          isActive: user.isActive,
        })
        .from(user)
        .where(eq(user.id, created.id))
        .get(),
    ).toEqual({
      name: "New Name",
      role: "LOGISTICS_OFFICER",
      isActive: true,
    });
  });
});
