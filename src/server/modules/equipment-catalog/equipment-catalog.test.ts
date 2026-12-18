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
import { createEquipmentTypeService } from "./service";
import type { EquipmentTypeService } from "./types";

const ADMIN_ID = "user_admin";
const COMMANDER_ID = "user_commander";
const LOGISTICS_ID = "user_logistics";

function ctx(role: Role, id = `user_${role}`): AuthContext {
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
        : { kind: "bases", baseIds: new Set() },
    requestId: "req_equipment_test",
    ipAddress: "203.0.113.7",
    userAgent: "vitest",
  };
}

const admin = () => ctx("ADMIN", ADMIN_ID);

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

function mutableClock(start: string): Clock & { set(iso: string): void } {
  let current = start;
  return {
    now: () => new Date(current),
    set(iso) {
      current = iso;
    },
  };
}

function typeCount(): number {
  const row = getSqlite()
    .prepare("SELECT count(*) AS n FROM equipment_types")
    .get() as { n: number };
  return row.n;
}

function typeRow(id: string): Record<string, unknown> | undefined {
  return getSqlite()
    .prepare("SELECT * FROM equipment_types WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
}

let audit: RecordingAudit;
let clock: ReturnType<typeof mutableClock>;
let service: EquipmentTypeService;

function buildService(
  overrides: { audit?: AuditService } = {},
): EquipmentTypeService {
  return createEquipmentTypeService({
    audit: overrides.audit ?? audit,
    clock,
  });
}

const validCreate = {
  name: "Ammunition 7.62mm",
  category: "AMMUNITION" as const,
  trackingMode: "QUANTITY" as const,
  unitOfMeasure: "round",
};

describe("equipment catalog (LLD 03)", () => {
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
    clock = mutableClock("2026-12-18T09:20:00.000Z");
    service = buildService();
  });

  describe("authorization", () => {
    it.each([
      ["BASE_COMMANDER", COMMANDER_ID],
      ["LOGISTICS_OFFICER", LOGISTICS_ID],
    ] as const)("%s cannot manage the catalog", (role, id) => {
      const caller = ctx(role, id);
      expect(() => service.create(caller, validCreate)).toThrowError(
        ForbiddenError,
      );
      expect(() =>
        service.update(caller, "01930f80-0000-7000-8000-000000000001", {
          name: "Nope",
        }),
      ).toThrowError(ForbiddenError);
    });
  });

  describe("create", () => {
    it("normalizes the UoM, persists the row and audits EQUIPMENT_TYPE_CREATED", () => {
      const created = service.create(admin(), validCreate);

      expect(created).toMatchObject({
        name: "Ammunition 7.62mm",
        category: "AMMUNITION",
        trackingMode: "QUANTITY",
        unitOfMeasure: "ROUND",
        isActive: true,
        createdAt: "2026-12-18T09:20:00.000Z",
        updatedAt: "2026-12-18T09:20:00.000Z",
      });
      expect(typeRow(created.id)).toMatchObject({
        unit_of_measure: "ROUND",
        is_active: 1,
      });

      expect(audit.events).toHaveLength(1);
      expect(audit.events[0]).toMatchObject({
        actorId: ADMIN_ID,
        action: "EQUIPMENT_TYPE_CREATED",
        entityType: "EQUIPMENT_TYPE",
        entityId: created.id,
        baseId: null,
        before: null,
        after: {
          id: created.id,
          name: "Ammunition 7.62mm",
          category: "AMMUNITION",
          trackingMode: "QUANTITY",
          unitOfMeasure: "ROUND",
          isActive: true,
        },
        correlationId: "req_equipment_test",
      });
    });

    it("rejects a duplicate name ignoring case with 409", () => {
      service.create(admin(), { ...validCreate, name: "Rifle 5.56mm" });

      const error = (() => {
        try {
          service.create(admin(), { ...validCreate, name: "rifle 5.56mm" });
        } catch (caught) {
          return caught as ConflictError;
        }
      })();

      expect(error).toBeInstanceOf(ConflictError);
      expect(error?.details).toMatchObject({ field: "name" });
      expect(typeCount()).toBe(1);
    });

    it("rejects invalid enums and a malformed UoM", () => {
      expect(() =>
        service.create(admin(), { ...validCreate, category: "PLANE" }),
      ).toThrowError(ZodError);
      expect(() =>
        service.create(admin(), { ...validCreate, trackingMode: "BATCH" }),
      ).toThrowError(ZodError);
      expect(() =>
        service.create(admin(), { ...validCreate, unitOfMeasure: "9mm" }),
      ).toThrowError(ZodError);
      expect(typeCount()).toBe(0);
    });

    it("rejects isActive on create", () => {
      expect(() =>
        service.create(admin(), { ...validCreate, isActive: false }),
      ).toThrowError(ZodError);
    });
  });

  describe("update", () => {
    it("edits category and UoM, audits before/after and advances updatedAt", () => {
      const created = service.create(admin(), validCreate);
      audit.events.splice(0);
      clock.set("2026-12-19T10:00:00.000Z");

      const updated = service.update(admin(), created.id, {
        category: "OTHER",
        unitOfMeasure: "set",
      });

      expect(updated.category).toBe("OTHER");
      expect(updated.unitOfMeasure).toBe("SET");
      expect(updated.updatedAt).toBe("2026-12-19T10:00:00.000Z");
      expect(audit.events).toHaveLength(1);
      expect(audit.events[0]).toMatchObject({
        action: "EQUIPMENT_TYPE_UPDATED",
        entityType: "EQUIPMENT_TYPE",
        baseId: null,
        before: { category: "AMMUNITION", unitOfMeasure: "ROUND" },
        after: { category: "OTHER", unitOfMeasure: "SET" },
      });
    });

    it("rejects trackingMode changes without touching the row", () => {
      const created = service.create(admin(), validCreate);
      expect(() =>
        service.update(admin(), created.id, { trackingMode: "SERIALIZED" }),
      ).toThrowError(ZodError);
      expect(typeRow(created.id)).toMatchObject({ tracking_mode: "QUANTITY" });
    });

    it("deactivates: hidden behind isActive=true, still returned to history readers", () => {
      const created = service.create(admin(), validCreate);
      service.update(admin(), created.id, { isActive: false });

      const activeList = service.list({
        page: 1,
        pageSize: 25,
        isActive: "true",
      });
      expect(activeList.items).toEqual([]);
      const inactiveList = service.list({
        page: 1,
        pageSize: 25,
        isActive: "false",
      });
      expect(inactiveList.items.map((item) => item.id)).toEqual([created.id]);

      withTransaction((tx) => {
        expect(service.getById(tx, created.id)?.isActive).toBe(false);
        const error = (() => {
          try {
            service.requireActiveEquipmentType(tx, created.id);
          } catch (caught) {
            return caught as ValidationError;
          }
        })();
        expect(error).toBeInstanceOf(ValidationError);
        expect(error?.details).toMatchObject({
          entity: "EQUIPMENT_TYPE",
          id: created.id,
          isActive: false,
        });
      });
    });

    it("rejects a rename onto an existing name and an empty patch", () => {
      service.create(admin(), { ...validCreate, name: "Rifle 5.56mm" });
      const second = service.create(admin(), {
        ...validCreate,
        name: "Ammunition 7.62mm",
      });

      expect(() =>
        service.update(admin(), second.id, { name: "rifle 5.56mm" }),
      ).toThrowError(ConflictError);
      expect(() => service.update(admin(), second.id, {})).toThrowError(
        ZodError,
      );
    });

    it("returns NOT_FOUND for an unknown id", () => {
      expect(() =>
        service.update(admin(), "01930f80-0000-7000-8000-0000000000ff", {
          name: "Ghost",
        }),
      ).toThrowError(NotFoundError);
    });
  });

  describe("list", () => {
    it("filters by category, tracking mode and search term, and paginates", () => {
      service.create(admin(), {
        ...validCreate,
        name: "Rifle 5.56mm",
        category: "WEAPON",
        trackingMode: "SERIALIZED",
      });
      service.create(admin(), {
        ...validCreate,
        name: "Truck",
        category: "VEHICLE",
        unitOfMeasure: "UNIT",
      });
      service.create(admin(), {
        ...validCreate,
        name: "Rifle 7.62mm",
        category: "WEAPON",
        trackingMode: "SERIALIZED",
      });

      const weapons = service.list({
        page: 1,
        pageSize: 25,
        category: "WEAPON",
        sortBy: "name",
        sortDir: "asc",
      });
      expect(weapons.items.map((item) => item.name)).toEqual([
        "Rifle 5.56mm",
        "Rifle 7.62mm",
      ]);

      const serialized = service.list({
        page: 1,
        pageSize: 25,
        trackingMode: "SERIALIZED",
      });
      expect(serialized.meta.total).toBe(2);

      const searched = service.list({ page: 1, pageSize: 25, q: "truck" });
      expect(searched.items.map((item) => item.name)).toEqual(["Truck"]);

      const page = service.list({ page: 2, pageSize: 2, sortBy: "name" });
      expect(page.meta).toEqual({ page: 2, pageSize: 2, total: 3 });
      expect(page.items).toHaveLength(1);
    });

    it("rejects unknown query parameters", () => {
      expect(() => service.list({ baseId: "x" })).toThrowError(ZodError);
    });
  });

  describe("CatalogReader-facing reads", () => {
    it("getMany keys one IN query by id and omits unknown ids", () => {
      const first = service.create(admin(), { ...validCreate, name: "First" });
      const second = service.create(admin(), {
        ...validCreate,
        name: "Second",
      });
      withTransaction((tx) => {
        const many = service.getMany(tx, [first.id, second.id, first.id]);
        expect([...many.keys()].sort()).toEqual([first.id, second.id].sort());
      });
    });
  });

  describe("audit atomicity", () => {
    it("rolls back the type insert when the audit write fails", () => {
      const failing = buildService({
        audit: {
          record() {
            throw new Error("audit down");
          },
        },
      });
      expect(() => failing.create(admin(), validCreate)).toThrowError(
        "audit down",
      );
      expect(typeCount()).toBe(0);
    });

    it("writes one audit row with the real AuditService", () => {
      const real = createEquipmentTypeService({ audit: auditService, clock });
      const created = real.create(admin(), validCreate);
      const rows = getSqlite()
        .prepare("SELECT action FROM audit_logs WHERE entity_id = ?")
        .all(created.id) as Array<{ action: string }>;
      expect(rows).toEqual([{ action: "EQUIPMENT_TYPE_CREATED" }]);
    });
  });

  describe("no delete path", () => {
    it("exposes no delete method in the repository", () => {
      expect(Object.keys(repo).some((key) => /delete|remove/i.test(key))).toBe(
        false,
      );
    });

    it("the database RESTRICTs deleting a referenced equipment type", () => {
      const created = service.create(admin(), validCreate);
      const baseId = "01930f6e-0000-7000-8000-00000000000a";
      const assetId = "01930f90-0000-7000-8000-000000000001";
      ensureTestBase(baseId, "ALPHA");
      const now = "2026-12-18T09:00:00.000Z";
      getSqlite()
        .prepare(
          "INSERT INTO assets (id, equipment_type_id, serial_number, status, base_id, created_at, updated_at) VALUES (?, ?, ?, 'IN_STOCK', ?, ?, ?)",
        )
        .run(assetId, created.id, "SN-1", baseId, now, now);

      expect(() =>
        getSqlite()
          .prepare("DELETE FROM equipment_types WHERE id = ?")
          .run(created.id),
      ).toThrowError(/FOREIGN KEY/);
      expect(typeRow(created.id)).toBeDefined();
      getSqlite().prepare("DELETE FROM assets WHERE id = ?").run(assetId);
    });
  });
});
