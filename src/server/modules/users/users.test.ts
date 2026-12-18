import { verifyPassword } from "better-auth/crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import type { Role } from "@/lib/roles";
import {
  type RecordingAuditSink,
  createRecordingAuditSink,
} from "@/server/audit/audit-sink";
import type { AuthContext } from "@/server/authorization/types";
import { getSqlite } from "@/server/db";
import {
  ensureTestBase,
  ensureTestUserWithRole,
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../../tests/helpers/db";
import {
  createUserSchema,
  listUsersQuerySchema,
  replaceBaseAccessSchema,
  updateUserSchema,
} from "./schema";
import { createUserAdminService } from "./service";
import type { UserAdminService } from "./types";

const ADMIN_ID = "user_admin";
const SECOND_ADMIN_ID = "user_admin_2";
const COMMANDER_ID = "user_commander";
const LOG_ID = "user_logistics";

const BASE_A = "01930f6e-0000-7000-8000-00000000000a";
const BASE_B = "01930f6e-0000-7000-8000-00000000000b";
const BASE_C = "01930f6e-0000-7000-8000-00000000000c";
const MISSING_BASE = "01930f6e-0000-7000-8000-00000000dead";

const PASSWORD = "correct horse battery staple";

let audit: RecordingAuditSink;
let service: UserAdminService;

function ctx(userId: string, role: Role, baseIds: string[] = []): AuthContext {
  return {
    user: {
      id: userId,
      name: `User ${userId}`,
      email: `${userId}@example.test`,
      role,
      isActive: true,
    },
    scope:
      role === "ADMIN"
        ? { kind: "all" }
        : { kind: "bases", baseIds: new Set(baseIds) },
    requestId: "req_users_test",
    ipAddress: "203.0.113.7",
    userAgent: "vitest",
  };
}

const admin = () => ctx(ADMIN_ID, "ADMIN");

async function capture(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error("expected the call to reject");
}

function actions(): string[] {
  return audit.events.map((event) => event.action);
}

function resetAudit(): void {
  audit.events.splice(0);
}

function insertSession(userId: string, token: string): void {
  const now = Date.now();
  getSqlite()
    .prepare(
      "INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(`sess_${token}`, token, userId, now + 3_600_000, now, now);
}

function countSessions(userId: string): number {
  const row = getSqlite()
    .prepare("SELECT count(*) AS n FROM session WHERE user_id = ?")
    .get(userId) as { n: number };
  return row.n;
}

function insertGrant(userId: string, baseId: string): void {
  getSqlite()
    .prepare(
      "INSERT INTO user_base_access (user_id, base_id, granted_by, created_at) VALUES (?, ?, NULL, ?)",
    )
    .run(userId, baseId, "2026-12-01T00:00:00.000Z");
}

function grantsOf(userId: string): string[] {
  return (
    getSqlite()
      .prepare(
        "SELECT base_id FROM user_base_access WHERE user_id = ? ORDER BY base_id",
      )
      .all(userId) as Array<{ base_id: string }>
  ).map((row) => row.base_id);
}

function userField<K extends "role" | "is_active" | "name">(
  userId: string,
  column: K,
): unknown {
  const row = getSqlite()
    .prepare(`SELECT ${column} AS value FROM user WHERE id = ?`)
    .get(userId) as { value: unknown };
  return row.value;
}

function setName(userId: string, name: string): void {
  getSqlite()
    .prepare("UPDATE user SET name = ? WHERE id = ?")
    .run(name, userId);
}

describe("user administration", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  beforeEach(() => {
    truncateTestTables();
    ensureTestBase(BASE_A, "ALPHA");
    ensureTestBase(BASE_B, "BRAVO");
    ensureTestBase(BASE_C, "CHARLIE");
    ensureTestUserWithRole(ADMIN_ID, "ADMIN");
    ensureTestUserWithRole(SECOND_ADMIN_ID, "ADMIN");
    ensureTestUserWithRole(COMMANDER_ID, "BASE_COMMANDER");
    ensureTestUserWithRole(LOG_ID, "LOGISTICS_OFFICER");
    audit = createRecordingAuditSink();
    service = createUserAdminService({
      audit,
      clock: { now: () => new Date("2026-12-18T09:00:00.000Z") },
    });
  });

  describe("authorization at the service seam", () => {
    it.each([
      ["BASE_COMMANDER", COMMANDER_ID],
      ["LOGISTICS_OFFICER", LOG_ID],
    ] as const)("%s cannot manage users", async (role, id) => {
      const caller = ctx(id, role, [BASE_A]);
      await expect(
        service.createUser(caller, {
          name: "X",
          email: "x@example.test",
          password: PASSWORD,
          role: "LOGISTICS_OFFICER",
          baseIds: [],
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        service.listUsers(caller, { page: 1, pageSize: 25 }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        service.updateUser(caller, COMMANDER_ID, { name: "Y" }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        service.replaceBaseAccess(caller, COMMANDER_ID, { baseIds: [] }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe("createUser", () => {
    it("creates user, credential account and grants, and audits them", async () => {
      const created = await service.createUser(admin(), {
        name: "Maj. K. Okafor",
        email: "OKAFOR@MAMS.MIL",
        password: PASSWORD,
        role: "BASE_COMMANDER",
        baseIds: [BASE_B, BASE_A],
      });

      expect(created).toMatchObject({
        name: "Maj. K. Okafor",
        email: "okafor@mams.mil",
        role: "BASE_COMMANDER",
        isActive: true,
        baseIds: [BASE_A, BASE_B],
      });
      expect(created).not.toHaveProperty("password");
      expect(JSON.stringify(created)).not.toContain(PASSWORD);

      const account = getSqlite()
        .prepare(
          "SELECT account_id, provider_id, password FROM account WHERE user_id = ?",
        )
        .get(created.id) as {
        account_id: string;
        provider_id: string;
        password: string;
      };
      expect(account.provider_id).toBe("credential");
      expect(account.account_id).toBe(created.id);
      expect(account.password).not.toBe(PASSWORD);
      await expect(
        verifyPassword({ hash: account.password, password: PASSWORD }),
      ).resolves.toBe(true);

      const grants = getSqlite()
        .prepare(
          "SELECT base_id, granted_by FROM user_base_access WHERE user_id = ? ORDER BY base_id",
        )
        .all(created.id) as Array<{ base_id: string; granted_by: string }>;
      expect(grants).toEqual([
        { base_id: BASE_A, granted_by: ADMIN_ID },
        { base_id: BASE_B, granted_by: ADMIN_ID },
      ]);

      expect(actions()).toEqual([
        "USER_CREATED",
        "BASE_ACCESS_GRANTED",
        "BASE_ACCESS_GRANTED",
      ]);
      expect(audit.events[0]).toMatchObject({
        actorId: ADMIN_ID,
        entityType: "USER",
        entityId: created.id,
        baseId: null,
        before: null,
        correlationId: "req_users_test",
        ipAddress: "203.0.113.7",
        userAgent: "vitest",
        after: {
          name: "Maj. K. Okafor",
          email: "okafor@mams.mil",
          role: "BASE_COMMANDER",
          isActive: true,
        },
      });
    });

    it("rejects a duplicate email case-insensitively with 409", async () => {
      const input = {
        name: "First",
        email: "dup@mams.mil",
        password: PASSWORD,
        role: "LOGISTICS_OFFICER" as const,
        baseIds: [],
      };
      await service.createUser(admin(), input);

      const error = await capture(
        service.createUser(admin(), { ...input, email: "DUP@MAMS.MIL" }),
      );
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.details).toMatchObject({ field: "email" });
    });

    it("rejects unknown base IDs and writes nothing", async () => {
      const error = await capture(
        service.createUser(admin(), {
          name: "Ghost Base",
          email: "ghost@mams.mil",
          password: PASSWORD,
          role: "BASE_COMMANDER",
          baseIds: [BASE_A, MISSING_BASE],
        }),
      );
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.details).toMatchObject({ unknownBaseIds: [MISSING_BASE] });

      const row = getSqlite()
        .prepare("SELECT count(*) AS n FROM user WHERE email = ?")
        .get("ghost@mams.mil") as { n: number };
      expect(row.n).toBe(0);
      expect(audit.events).toEqual([]);
    });
  });

  describe("listUsers", () => {
    it("pages, filters and loads base IDs without N+1", async () => {
      setName(ADMIN_ID, "Zulu");
      setName(COMMANDER_ID, "alpha");
      setName(LOG_ID, "Mike");
      insertGrant(COMMANDER_ID, BASE_A);
      insertGrant(COMMANDER_ID, BASE_B);

      const firstPage = await service.listUsers(admin(), {
        page: 1,
        pageSize: 2,
        sort: "name",
        order: "asc",
      });
      expect(firstPage.meta).toEqual({ page: 1, pageSize: 2, total: 4 });
      expect(firstPage.items.map((item) => item.name)).toEqual([
        "alpha",
        "Mike",
      ]);

      const secondPage = await service.listUsers(admin(), {
        page: 2,
        pageSize: 2,
        sort: "name",
        order: "asc",
      });
      expect(secondPage.items.map((item) => item.name)).toEqual([
        "User user_admin_2",
        "Zulu",
      ]);

      const commanders = await service.listUsers(admin(), {
        page: 1,
        pageSize: 25,
        role: "BASE_COMMANDER",
      });
      expect(commanders.items).toHaveLength(1);
      expect(commanders.items[0]?.id).toBe(COMMANDER_ID);
      expect(commanders.items[0]?.baseIds).toEqual([BASE_A, BASE_B]);

      const search = await service.listUsers(admin(), {
        page: 1,
        pageSize: 25,
        q: "COMMANDER",
      });
      expect(search.items.map((item) => item.id)).toEqual([COMMANDER_ID]);
    });

    it("filters by active flag", async () => {
      getSqlite()
        .prepare("UPDATE user SET is_active = 0 WHERE id = ?")
        .run(SECOND_ADMIN_ID);

      const inactive = await service.listUsers(admin(), {
        page: 1,
        pageSize: 25,
        isActive: false,
      });
      expect(inactive.items.map((item) => item.id)).toEqual([SECOND_ADMIN_ID]);
    });
  });

  describe("updateUser", () => {
    it("changes a role, revokes every session and audits both events", async () => {
      insertSession(COMMANDER_ID, "tok1");
      insertSession(COMMANDER_ID, "tok2");

      const updated = await service.updateUser(admin(), COMMANDER_ID, {
        role: "LOGISTICS_OFFICER",
      });

      expect(updated.role).toBe("LOGISTICS_OFFICER");
      expect(countSessions(COMMANDER_ID)).toBe(0);
      expect(actions()).toEqual(["USER_ROLE_CHANGED", "SESSIONS_REVOKED"]);
      expect(audit.events[1]?.after).toMatchObject({
        reason: "ROLE_OR_STATUS_CHANGED",
        sessionCount: 2,
      });
    });

    it("changes only the name without revoking sessions", async () => {
      insertSession(COMMANDER_ID, "tok1");

      const updated = await service.updateUser(admin(), COMMANDER_ID, {
        name: "Renamed Officer",
      });

      expect(updated.name).toBe("Renamed Officer");
      expect(countSessions(COMMANDER_ID)).toBe(1);
      expect(actions()).toEqual(["USER_UPDATED"]);
    });

    it("deactivates and reactivates, revoking sessions each time", async () => {
      insertSession(LOG_ID, "tok1");
      const deactivated = await service.updateUser(admin(), LOG_ID, {
        isActive: false,
      });
      expect(deactivated.isActive).toBe(false);
      expect(actions()).toEqual(["USER_DEACTIVATED", "SESSIONS_REVOKED"]);

      resetAudit();
      insertSession(LOG_ID, "tok2");
      const reactivated = await service.updateUser(admin(), LOG_ID, {
        isActive: true,
      });
      expect(reactivated.isActive).toBe(true);
      expect(actions()).toEqual(["USER_UPDATED", "SESSIONS_REVOKED"]);
    });

    it("writes nothing for a no-op update", async () => {
      insertSession(COMMANDER_ID, "tok1");
      await service.updateUser(admin(), COMMANDER_ID, {
        role: "BASE_COMMANDER",
      });
      expect(actions()).toEqual([]);
      expect(countSessions(COMMANDER_ID)).toBe(1);
    });

    it("checks self-modification before last-admin", async () => {
      getSqlite()
        .prepare("UPDATE user SET is_active = 0 WHERE id = ?")
        .run(SECOND_ADMIN_ID);

      const roleError = await capture(
        service.updateUser(admin(), ADMIN_ID, { role: "LOGISTICS_OFFICER" }),
      );
      expect(roleError).toBeInstanceOf(ConflictError);
      expect(roleError.details).toMatchObject({ reason: "SELF_MODIFICATION" });

      const statusError = await capture(
        service.updateUser(admin(), ADMIN_ID, { isActive: false }),
      );
      expect(statusError).toBeInstanceOf(ConflictError);
      expect(statusError.details).toMatchObject({
        reason: "SELF_MODIFICATION",
      });

      const accessError = await capture(
        service.replaceBaseAccess(admin(), ADMIN_ID, { baseIds: [BASE_A] }),
      );
      expect(accessError).toBeInstanceOf(ConflictError);
      expect(accessError.details).toMatchObject({
        reason: "SELF_MODIFICATION",
      });
    });

    it("blocks a stale Admin context from demoting the last active Admin", async () => {
      // A demotes B; B's stale context then tries to demote A.
      await service.updateUser(admin(), SECOND_ADMIN_ID, {
        role: "LOGISTICS_OFFICER",
      });
      resetAudit();

      const staleB = ctx(SECOND_ADMIN_ID, "ADMIN");
      const error = await capture(
        service.updateUser(staleB, ADMIN_ID, { role: "LOGISTICS_OFFICER" }),
      );

      expect(error).toBeInstanceOf(ConflictError);
      expect(error.details).toMatchObject({ reason: "LAST_ADMIN" });
      expect(userField(ADMIN_ID, "role")).toBe("ADMIN");
      expect(audit.events).toEqual([]);
    });

    it("returns 404 for an unknown user", async () => {
      await expect(
        service.updateUser(admin(), "does_not_exist", { name: "X" }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it("rolls back the change, revocation and audit together when audit fails", async () => {
      insertSession(COMMANDER_ID, "tok1");
      const failing = createUserAdminService({
        audit: createRecordingAuditSink(() => {
          throw new Error("audit down");
        }),
      });

      await expect(
        failing.updateUser(admin(), COMMANDER_ID, { role: "ADMIN" }),
      ).rejects.toThrow("audit down");

      expect(userField(COMMANDER_ID, "role")).toBe("BASE_COMMANDER");
      expect(countSessions(COMMANDER_ID)).toBe(1);
    });
  });

  describe("replaceBaseAccess", () => {
    it("replaces the set, revokes sessions and audits each change", async () => {
      insertGrant(COMMANDER_ID, BASE_A);
      insertGrant(COMMANDER_ID, BASE_B);
      insertSession(COMMANDER_ID, "tok1");

      const updated = await service.replaceBaseAccess(admin(), COMMANDER_ID, {
        baseIds: [BASE_B, BASE_C],
      });

      expect(updated.baseIds).toEqual([BASE_B, BASE_C]);
      expect(grantsOf(COMMANDER_ID)).toEqual([BASE_B, BASE_C]);
      expect(countSessions(COMMANDER_ID)).toBe(0);
      expect(actions()).toEqual([
        "BASE_ACCESS_GRANTED",
        "BASE_ACCESS_REVOKED",
        "SESSIONS_REVOKED",
      ]);
      expect(audit.events[0]?.after).toEqual({ baseId: BASE_C });
      expect(audit.events[1]?.before).toEqual({ baseId: BASE_A });
      expect(audit.events[2]?.after).toMatchObject({
        reason: "BASE_ACCESS_CHANGED",
        sessionCount: 1,
      });
    });

    it("is a true no-op for the same set: no rows, no revocation, no audit", async () => {
      insertGrant(COMMANDER_ID, BASE_B);
      insertGrant(COMMANDER_ID, BASE_C);
      insertSession(COMMANDER_ID, "tok1");
      resetAudit();

      const updated = await service.replaceBaseAccess(admin(), COMMANDER_ID, {
        baseIds: [BASE_C, BASE_B],
      });

      expect(updated.baseIds).toEqual([BASE_B, BASE_C]);
      expect(audit.events).toEqual([]);
      expect(countSessions(COMMANDER_ID)).toBe(1);
    });

    it("clears all grants when given an empty set", async () => {
      insertGrant(COMMANDER_ID, BASE_A);
      const updated = await service.replaceBaseAccess(admin(), COMMANDER_ID, {
        baseIds: [],
      });
      expect(updated.baseIds).toEqual([]);
      expect(grantsOf(COMMANDER_ID)).toEqual([]);
    });

    it("rejects unknown bases without a partial write", async () => {
      insertGrant(COMMANDER_ID, BASE_A);

      const error = await capture(
        service.replaceBaseAccess(admin(), COMMANDER_ID, {
          baseIds: [BASE_B, MISSING_BASE],
        }),
      );

      expect(error).toBeInstanceOf(ValidationError);
      expect(error.details).toMatchObject({ unknownBaseIds: [MISSING_BASE] });
      expect(grantsOf(COMMANDER_ID)).toEqual([BASE_A]);
      expect(audit.events).toEqual([]);
    });

    it("rejects duplicate base IDs", async () => {
      const error = await capture(
        service.replaceBaseAccess(admin(), COMMANDER_ID, {
          baseIds: [BASE_A, BASE_A],
        }),
      );
      expect(error).toBeInstanceOf(ValidationError);
    });

    it("returns 404 for an unknown user", async () => {
      await expect(
        service.replaceBaseAccess(admin(), "does_not_exist", { baseIds: [] }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe("request schemas", () => {
    const validCreate = {
      name: "Valid Name",
      email: "valid@example.test",
      password: PASSWORD,
    };

    it("normalizes email and applies defaults", () => {
      const parsed = createUserSchema.parse({
        ...validCreate,
        email: "  USER@Example.TEST ",
      });
      expect(parsed.email).toBe("user@example.test");
      expect(parsed.role).toBe("LOGISTICS_OFFICER");
      expect(parsed.baseIds).toEqual([]);
    });

    it("rejects unknown fields on create and update", () => {
      expect(() =>
        createUserSchema.parse({ ...validCreate, isActive: false }),
      ).toThrow();
      expect(() => updateUserSchema.parse({ baseIds: [] })).toThrow();
      expect(() =>
        updateUserSchema.parse({ password: "x".repeat(12) }),
      ).toThrow();
    });

    it("requires at least one PATCH field", () => {
      expect(() => updateUserSchema.parse({})).toThrow(/At least one field/);
    });

    it("rejects duplicate base IDs and short passwords", () => {
      expect(() =>
        createUserSchema.parse({
          ...validCreate,
          password: "short",
        }),
      ).toThrow();
      expect(() =>
        replaceBaseAccessSchema.parse({ baseIds: [BASE_A, BASE_A] }),
      ).toThrow(/Duplicate base IDs/);
    });

    it("parses list filters and rejects unknown ones", () => {
      const url = new URL(
        "http://x/api/v1/users?page=2&pageSize=10&role=ADMIN&isActive=false&q=oka&sort=email&order=desc",
      );
      const query: Record<string, string> = {};
      for (const [key, value] of url.searchParams) query[key] = value;
      expect(listUsersQuerySchema.parse(query)).toEqual({
        page: 2,
        pageSize: 10,
        role: "ADMIN",
        isActive: false,
        q: "oka",
        sort: "email",
        order: "desc",
      });
      expect(() => listUsersQuerySchema.parse({ sort: "password" })).toThrow();
      expect(() => listUsersQuerySchema.parse({ pageSize: "101" })).toThrow();
      expect(() => listUsersQuerySchema.parse({ isActive: "yes" })).toThrow();
    });
  });
});
