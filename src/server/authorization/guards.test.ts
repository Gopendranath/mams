import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { getDb, getSqlite } from "@/server/db";
import { bases } from "@/server/db/schema";
import { withTransaction } from "@/server/db/tx";
import {
  ensureTestBase,
  ensureTestUserWithRole,
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../tests/helpers/db";
import {
  assertEntityScope,
  requireBaseScope,
  requirePermission,
} from "./guards";
import {
  type BaseScopeFilter,
  baseScopeCondition,
  baseScopeFilter,
  inBaseScope,
  resolveBaseScope,
} from "./scope";
import type { AuthContext, SessionUser } from "./types";

const BASE_A = "01930f6e-0000-7000-8000-00000000000a";
const BASE_B = "01930f6e-0000-7000-8000-00000000000b";
const BASE_C = "01930f6e-0000-7000-8000-00000000000c";

function sessionUser(
  id: string,
  role: SessionUser["role"],
  isActive = true,
): SessionUser {
  return {
    id,
    name: `User ${id}`,
    email: `${id}@example.test`,
    role,
    isActive,
  };
}

async function contextFor(user: SessionUser): Promise<AuthContext> {
  return { user, scope: await resolveBaseScope(user), requestId: "req_test" };
}

function grant(userId: string, baseId: string): void {
  getSqlite()
    .prepare(
      "INSERT INTO user_base_access (user_id, base_id, granted_by, created_at) VALUES (?, ?, NULL, ?)",
    )
    .run(userId, baseId, new Date().toISOString());
}

function revoke(userId: string, baseId: string): void {
  getSqlite()
    .prepare("DELETE FROM user_base_access WHERE user_id = ? AND base_id = ?")
    .run(userId, baseId);
}

describe("base scope and guards", () => {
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
  });

  describe("resolveBaseScope", () => {
    it("gives Admin global scope regardless of grants", async () => {
      ensureTestUserWithRole("user_admin", "ADMIN");
      grant("user_admin", BASE_A);

      await expect(
        contextFor(sessionUser("user_admin", "ADMIN")),
      ).resolves.toMatchObject({
        scope: { kind: "all" },
      });
    });

    it("gives a non-admin exactly its granted bases", async () => {
      ensureTestUserWithRole("user_cmd", "BASE_COMMANDER");
      grant("user_cmd", BASE_A);
      grant("user_cmd", BASE_C);

      const ctx = await contextFor(sessionUser("user_cmd", "BASE_COMMANDER"));
      expect(ctx.scope).toEqual({
        kind: "bases",
        baseIds: new Set([BASE_A, BASE_C]),
      });
    });

    it("gives a non-admin with no grants an empty scope", async () => {
      ensureTestUserWithRole("user_log", "LOGISTICS_OFFICER");
      const ctx = await contextFor(
        sessionUser("user_log", "LOGISTICS_OFFICER"),
      );
      expect(ctx.scope).toEqual({ kind: "bases", baseIds: new Set() });
    });

    it("re-derives scope per call: a revoked grant disappears immediately", async () => {
      ensureTestUserWithRole("user_cmd", "BASE_COMMANDER");
      grant("user_cmd", BASE_A);

      const before = await contextFor(
        sessionUser("user_cmd", "BASE_COMMANDER"),
      );
      expect(inBaseScope(before.scope, BASE_A)).toBe(true);

      revoke("user_cmd", BASE_A);
      const after = await contextFor(sessionUser("user_cmd", "BASE_COMMANDER"));
      expect(inBaseScope(after.scope, BASE_A)).toBe(false);
    });
  });

  describe("baseScopeFilter and SQL compilation", () => {
    it("is a no-op predicate for Admin", async () => {
      const filter = baseScopeFilter({
        user: sessionUser("user_admin", "ADMIN"),
        scope: { kind: "all" },
        requestId: "req",
      });
      expect(filter).toEqual({ kind: "all" });
      expect(baseScopeCondition(bases.id, filter)).toBeUndefined();
    });

    it("filters a list query to the granted bases", async () => {
      const filter = baseScopeFilter({
        user: sessionUser("user_cmd", "BASE_COMMANDER"),
        scope: { kind: "bases", baseIds: new Set([BASE_C, BASE_A]) },
        requestId: "req",
      });
      expect(filter).toEqual({ kind: "in", baseIds: [BASE_A, BASE_C] });

      const rows = getDb()
        .select({ id: bases.id })
        .from(bases)
        .where(baseScopeCondition(bases.id, filter))
        .all();
      expect(rows.map((row) => row.id).sort()).toEqual([BASE_A, BASE_C]);
    });

    it("compiles an empty scope to WHERE 1 = 0, never an unfiltered list", async () => {
      const filter = baseScopeFilter({
        user: sessionUser("user_log", "LOGISTICS_OFFICER"),
        scope: { kind: "bases", baseIds: new Set() },
        requestId: "req",
      });
      expect(filter).toEqual({ kind: "in", baseIds: [] });

      const rows = getDb()
        .select({ id: bases.id })
        .from(bases)
        .where(baseScopeCondition(bases.id, filter))
        .all();
      expect(rows).toEqual([]);
    });

    it("composes inside a transaction handle", () => {
      const filter: BaseScopeFilter = { kind: "in", baseIds: [BASE_B] };
      const rows = withTransaction((tx) =>
        tx
          .select({ id: bases.id })
          .from(bases)
          .where(baseScopeCondition(bases.id, filter))
          .all(),
      );
      expect(rows.map((row) => row.id)).toEqual([BASE_B]);
    });
  });

  describe("guards", () => {
    it("rejects a role without the permission with 403", async () => {
      ensureTestUserWithRole("user_log", "LOGISTICS_OFFICER");
      const ctx = await contextFor(
        sessionUser("user_log", "LOGISTICS_OFFICER"),
      );
      expect(() => requirePermission(ctx, "assignment:create")).toThrowError(
        ForbiddenError,
      );
      expect(() => requirePermission(ctx, "user:manage")).toThrowError(
        ForbiddenError,
      );
      expect(() => requirePermission(ctx, "base:read")).not.toThrow();
    });

    it("reports an out-of-scope base as 404, identical to an unknown one", async () => {
      ensureTestUserWithRole("user_cmd", "BASE_COMMANDER");
      grant("user_cmd", BASE_A);
      const ctx = await contextFor(sessionUser("user_cmd", "BASE_COMMANDER"));

      expect(() => requireBaseScope(ctx, BASE_A)).not.toThrow();

      const outOfScope = (() => {
        try {
          requireBaseScope(ctx, BASE_B);
        } catch (error) {
          return error as NotFoundError;
        }
      })();
      const unknown = (() => {
        try {
          requireBaseScope(ctx, "01930f6e-0000-7000-8000-00000000ffff");
        } catch (error) {
          return error as NotFoundError;
        }
      })();

      expect(outOfScope).toBeInstanceOf(NotFoundError);
      expect(unknown).toBeInstanceOf(NotFoundError);
      expect(outOfScope?.message).toBe(unknown?.message);
      expect(outOfScope?.code).toBe(unknown?.code);
    });

    it("lets Admin reach every base", async () => {
      ensureTestUserWithRole("user_admin", "ADMIN");
      const ctx = await contextFor(sessionUser("user_admin", "ADMIN"));
      expect(() => requireBaseScope(ctx, BASE_B)).not.toThrow();
    });

    it("assertEntityScope passes global entities and 404s out-of-scope rows", async () => {
      ensureTestUserWithRole("user_cmd", "BASE_COMMANDER");
      grant("user_cmd", BASE_A);
      const ctx = await contextFor(sessionUser("user_cmd", "BASE_COMMANDER"));

      expect(() => assertEntityScope(ctx, null)).not.toThrow();
      expect(() => assertEntityScope(ctx, BASE_A)).not.toThrow();
      expect(() => assertEntityScope(ctx, BASE_B)).toThrowError(NotFoundError);
    });
  });
});
