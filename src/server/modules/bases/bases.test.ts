import { ZodError } from "zod";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Clock } from "@/lib/clock";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import type { Role } from "@/lib/roles";
import type { AuthContext } from "@/server/authorization/types";
import { getSqlite } from "@/server/db";
import { withTransaction } from "@/server/db/tx";
import type { AuditEvent } from "@/server/modules/audit/audit.types";
import { auditService } from "@/server/modules/audit/audit.service";
import type { AuditService } from "@/server/modules/audit/audit.service";
import {
  ensureTestBase,
  ensureTestUserWithRole,
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../../tests/helpers/db";
import * as repo from "./repository";
import { createBaseService } from "./service";
import type { BaseService } from "./types";

const BASE_A = "01930f6e-0000-7000-8000-00000000000a";
const BASE_B = "01930f6e-0000-7000-8000-00000000000b";
const BASE_C = "01930f6e-0000-7000-8000-00000000000c";
const ADMIN_ID = "user_admin";
const COMMANDER_ID = "user_commander";
const LOGISTICS_ID = "user_logistics";

function ctx(
  role: Role,
  baseIds: string[] = [],
  id = `user_${role}`,
): AuthContext {
  return {
    user: {
      id,
      name: `User ${id}`,
      email: `${id}@example.test`,
      role,
      isActive: true,
    },
    scope:
      role === "ADMIN"
        ? { kind: "all" }
        : { kind: "bases", baseIds: new Set(baseIds) },
    requestId: "req_bases_test",
    ipAddress: "203.0.113.7",
    userAgent: "vitest",
  };
}

const admin = () => ctx("ADMIN", [], ADMIN_ID);

interface RecordingAudit extends AuditService {
  events: AuditEvent[];
}

function createRecordingAudit(
  onRecord?: (event: AuditEvent) => void,
): RecordingAudit {
  const events: AuditEvent[] = [];
  return {
    events,
    record(_tx, event) {
      onRecord?.(event);
      events.push(event);
    },
  };
}

/** Mutable clock so a PATCH can be proven to advance `updated_at`. */
function mutableClock(start: string): Clock & { set(iso: string): void } {
  let current = start;
  return {
    now: () => new Date(current),
    set(iso) {
      current = iso;
    },
  };
}

function grant(userId: string, baseId: string): void {
  getSqlite()
    .prepare(
      "INSERT INTO user_base_access (user_id, base_id, granted_by, created_at) VALUES (?, ?, NULL, ?)",
    )
    .run(userId, baseId, "2026-12-01T00:00:00.000Z");
}

function baseCount(): number {
  const row = getSqlite().prepare("SELECT count(*) AS n FROM bases").get() as {
    n: number;
  };
  return row.n;
}

function baseRow(id: string): Record<string, unknown> | undefined {
  return getSqlite().prepare("SELECT * FROM bases WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
}

function auditRowsFor(entityId: string): Array<{ action: string }> {
  return getSqlite()
    .prepare("SELECT action FROM audit_logs WHERE entity_id = ? ORDER BY rowid")
    .all(entityId) as Array<{ action: string }>;
}

let audit: RecordingAudit;
let clock: ReturnType<typeof mutableClock>;
let service: BaseService;

function buildService(overrides: { audit?: AuditService } = {}): BaseService {
  return createBaseService({
    audit: overrides.audit ?? audit,
    clock,
  });
}

describe("base master data (LLD 03)", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  beforeEach(() => {
    truncateTestTables();
    ensureTestUserWithRole(ADMIN_ID, "ADMIN");
    ensureTestUserWithRole(COMMANDER_ID, "BASE_COMMANDER");
    ensureTestUserWithRole(LOGISTICS_ID, "LOGISTICS_OFFICER");
    audit = createRecordingAudit();
    clock = mutableClock("2026-12-18T09:00:00.000Z");
    service = buildService();
  });

  describe("authorization", () => {
    it.each([
      ["BASE_COMMANDER", COMMANDER_ID],
      ["LOGISTICS_OFFICER", LOGISTICS_ID],
    ] as const)("%s cannot manage bases", (role, id) => {
      const caller = ctx(role, [BASE_A], id);
      expect(() =>
        service.create(caller, { code: "ALPHA", name: "Alpha" }),
      ).toThrowError(ForbiddenError);
      expect(() =>
        service.update(caller, BASE_A, { name: "Nope" }),
      ).toThrowError(ForbiddenError);
    });

    it("lets every role read, scoped to their grants", () => {
      ensureTestBase(BASE_A, "ALPHA");
      ensureTestBase(BASE_B, "BRAVO");
      grant(COMMANDER_ID, BASE_A);

      const commander = service.list(
        ctx("BASE_COMMANDER", [BASE_A], COMMANDER_ID),
        {
          page: 1,
          pageSize: 25,
        },
      );
      expect(commander.items.map((item) => item.code)).toEqual(["ALPHA"]);
    });
  });

  describe("create", () => {
    it("normalizes the code, persists the row and audits BASE_CREATED", () => {
      const created = service.create(admin(), {
        code: " alpha-01 ",
        name: " Alpha Base ",
      });

      expect(created).toMatchObject({
        code: "ALPHA-01",
        name: "Alpha Base",
        isActive: true,
        createdAt: "2026-12-18T09:00:00.000Z",
        updatedAt: "2026-12-18T09:00:00.000Z",
      });
      expect(baseRow(created.id)).toMatchObject({
        code: "ALPHA-01",
        name: "Alpha Base",
        is_active: 1,
      });

      expect(audit.events).toHaveLength(1);
      expect(audit.events[0]).toMatchObject({
        actorId: ADMIN_ID,
        action: "BASE_CREATED",
        entityType: "BASE",
        entityId: created.id,
        baseId: created.id,
        before: null,
        after: {
          id: created.id,
          code: "ALPHA-01",
          name: "Alpha Base",
          isActive: true,
        },
        correlationId: "req_bases_test",
        ipAddress: "203.0.113.7",
        userAgent: "vitest",
      });
    });

    it("always creates active: isActive is rejected", () => {
      expect(() =>
        service.create(admin(), {
          code: "ALPHA",
          name: "Alpha",
          isActive: false,
        }),
      ).toThrowError(ZodError);
      expect(baseCount()).toBe(0);
      expect(audit.events).toEqual([]);
    });

    it("rejects a duplicate code case-insensitively with 409 and writes nothing", () => {
      ensureTestBase(BASE_A, "ALPHA-01");

      const error = (() => {
        try {
          service.create(admin(), { code: "alpha-01", name: "Duplicate" });
        } catch (caught) {
          return caught as ConflictError;
        }
      })();

      expect(error).toBeInstanceOf(ConflictError);
      expect(error?.details).toMatchObject({ field: "code" });
      expect(baseCount()).toBe(1);
      expect(audit.events).toEqual([]);
    });

    it.each([
      [{ code: "-ALPHA", name: "Alpha" }],
      [{ code: "A", name: "Alpha" }],
      [{ code: "ALPHA", name: "A" }],
      [{ code: "ALPHA" }],
      [{ name: "Alpha" }],
    ])("rejects an invalid payload %o", (payload) => {
      expect(() => service.create(admin(), payload)).toThrowError(ZodError);
      expect(baseCount()).toBe(0);
    });
  });

  describe("update", () => {
    it("renames, advances updatedAt and audits before/after", () => {
      const created = service.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });
      audit.events.splice(0);
      clock.set("2026-12-19T11:02:40.000Z");

      const updated = service.update(admin(), created.id, { name: "Alpha HQ" });

      expect(updated.name).toBe("Alpha HQ");
      expect(updated.createdAt).toBe(created.createdAt);
      expect(updated.updatedAt).toBe("2026-12-19T11:02:40.000Z");
      expect(audit.events).toHaveLength(1);
      expect(audit.events[0]).toMatchObject({
        action: "BASE_UPDATED",
        entityType: "BASE",
        entityId: created.id,
        baseId: created.id,
        before: {
          id: created.id,
          code: "ALPHA-01",
          name: "Alpha Base",
          isActive: true,
        },
        after: {
          id: created.id,
          code: "ALPHA-01",
          name: "Alpha HQ",
          isActive: true,
        },
      });
    });

    it("deactivates and reactivates, one BASE_UPDATED each", () => {
      const created = service.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });
      audit.events.splice(0);

      expect(
        service.update(admin(), created.id, { isActive: false }).isActive,
      ).toBe(false);
      clock.set("2026-12-19T12:00:00.000Z");
      expect(
        service.update(admin(), created.id, { isActive: true }).isActive,
      ).toBe(true);

      expect(audit.events.map((event) => event.action)).toEqual([
        "BASE_UPDATED",
        "BASE_UPDATED",
      ]);
      expect(audit.events.map((event) => event.after?.isActive)).toEqual([
        false,
        true,
      ]);
    });

    it("rejects code changes without touching the row", () => {
      const created = service.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });
      audit.events.splice(0);

      expect(() =>
        service.update(admin(), created.id, { code: "BETA-01" }),
      ).toThrowError(ZodError);

      expect(baseRow(created.id)).toMatchObject({ code: "ALPHA-01" });
      expect(audit.events).toEqual([]);
    });

    it("rejects an empty patch", () => {
      const created = service.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });
      expect(() => service.update(admin(), created.id, {})).toThrowError(
        ZodError,
      );
    });

    it("returns NOT_FOUND for an unknown id", () => {
      expect(() =>
        service.update(admin(), BASE_C, { name: "Ghost" }),
      ).toThrowError(NotFoundError);
    });
  });

  describe("list", () => {
    it("applies scope before pagination: Admin all, grants only, empty scope none", () => {
      ensureTestBase(BASE_A, "ALPHA");
      ensureTestBase(BASE_B, "BRAVO");
      ensureTestBase(BASE_C, "CHARLIE");
      grant(COMMANDER_ID, BASE_A);
      grant(LOGISTICS_ID, BASE_B);

      const all = service.list(admin(), { page: 1, pageSize: 25 });
      expect(all.meta.total).toBe(3);

      const commander = service.list(
        ctx("BASE_COMMANDER", [BASE_A], COMMANDER_ID),
        { page: 1, pageSize: 25 },
      );
      expect(commander.items.map((item) => item.code)).toEqual(["ALPHA"]);

      const logistics = service.list(
        ctx("LOGISTICS_OFFICER", [BASE_B], LOGISTICS_ID),
        { page: 1, pageSize: 25 },
      );
      expect(logistics.items.map((item) => item.code)).toEqual(["BRAVO"]);

      const none = service.list(ctx("BASE_COMMANDER", [], COMMANDER_ID), {
        page: 1,
        pageSize: 25,
      });
      expect(none.items).toEqual([]);
      expect(none.meta).toEqual({ page: 1, pageSize: 25, total: 0 });
    });

    it("filters by active flag and search term, and paginates", () => {
      ensureTestBase(BASE_A, "ALPHA", "Alpha One");
      ensureTestBase(BASE_B, "BRAVO", "Bravo Two");
      ensureTestBase(BASE_C, "ALPHA-2", "Alpha Two");
      getSqlite()
        .prepare("UPDATE bases SET is_active = 0 WHERE id = ?")
        .run(BASE_C);

      const filtered = service.list(admin(), {
        page: 1,
        pageSize: 25,
        isActive: "false",
        q: "alpha",
      });
      expect(filtered.items.map((item) => item.id)).toEqual([BASE_C]);
      expect(filtered.meta.total).toBe(1);

      const firstPage = service.list(admin(), {
        page: 1,
        pageSize: 2,
        sortBy: "name",
        sortDir: "asc",
      });
      expect(firstPage.items).toHaveLength(2);
      expect(firstPage.meta).toEqual({ page: 1, pageSize: 2, total: 3 });
      const secondPage = service.list(admin(), {
        page: 2,
        pageSize: 2,
        sortBy: "name",
        sortDir: "asc",
      });
      expect(secondPage.items).toHaveLength(1);
    });

    it("rejects unknown query parameters", () => {
      expect(() => service.list(admin(), { pageSize: 101 })).toThrowError(
        ZodError,
      );
      expect(() => service.list(admin(), { unknown: "1" })).toThrowError(
        ZodError,
      );
    });
  });

  describe("CatalogReader-facing reads", () => {
    it("getById returns inactive rows; requireActiveBase rejects them", () => {
      const created = service.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });
      service.update(admin(), created.id, { isActive: false });

      withTransaction((tx) => {
        expect(service.getById(tx, created.id)?.isActive).toBe(false);
        const error = (() => {
          try {
            service.requireActiveBase(tx, created.id);
          } catch (caught) {
            return caught as ValidationError;
          }
        })();
        expect(error).toBeInstanceOf(ValidationError);
        expect(error?.details).toMatchObject({
          entity: "BASE",
          id: created.id,
          isActive: false,
        });
      });
    });

    it("requireActiveBase returns the active projection and 404s unknown ids", () => {
      const created = service.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });

      withTransaction((tx) => {
        expect(service.requireActiveBase(tx, created.id)).toEqual({
          id: created.id,
          code: "ALPHA-01",
          name: "Alpha Base",
        });
        expect(() => service.requireActiveBase(tx, BASE_C)).toThrowError(
          NotFoundError,
        );
      });
    });

    it("getMany runs one query and keys the map by id", () => {
      ensureTestBase(BASE_A, "ALPHA");
      ensureTestBase(BASE_B, "BRAVO");

      withTransaction((tx) => {
        const many = service.getMany(tx, [BASE_A, BASE_B, BASE_A, BASE_C]);
        expect([...many.keys()].sort()).toEqual([BASE_A, BASE_B]);
        expect(many.get(BASE_A)?.code).toBe("ALPHA");
      });
    });
  });

  describe("audit atomicity", () => {
    it("rolls back the base insert when the audit write fails", () => {
      const failing = buildService({
        audit: {
          record() {
            throw new Error("audit down");
          },
        },
      });

      expect(() =>
        failing.create(admin(), { code: "ALPHA-01", name: "Alpha Base" }),
      ).toThrowError("audit down");

      expect(baseCount()).toBe(0);
      expect(auditRowsFor("anything")).toEqual([]);
    });

    it("writes exactly one audit row with the real AuditService", () => {
      const real = createBaseService({ audit: auditService, clock });
      const created = real.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });
      expect(auditRowsFor(created.id)).toEqual([{ action: "BASE_CREATED" }]);
    });
  });

  describe("no delete path", () => {
    it("exposes no delete method in the repository", () => {
      expect(Object.keys(repo).some((key) => /delete|remove/i.test(key))).toBe(
        false,
      );
    });

    it("the database RESTRICTs deleting a referenced base", () => {
      const created = service.create(admin(), {
        code: "ALPHA-01",
        name: "Alpha Base",
      });
      grant(ADMIN_ID, created.id);

      expect(() =>
        getSqlite().prepare("DELETE FROM bases WHERE id = ?").run(created.id),
      ).toThrowError(/FOREIGN KEY/);
      expect(baseRow(created.id)).toBeDefined();
    });
  });
});
