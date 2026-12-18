import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NotFoundError, ValidationError } from "@/lib/errors";
import type { BaseScope } from "@/server/authorization/types";
import type { AuthContext } from "@/server/authorization/types";
import { getSqlite } from "@/server/db";
import { withTransaction } from "@/server/db/tx";
import { createBaseService } from "@/server/modules/bases/service";
import type { BaseService } from "@/server/modules/bases/types";
import { createEquipmentTypeService } from "@/server/modules/equipment-catalog/service";
import type { EquipmentTypeService } from "@/server/modules/equipment-catalog/types";
import type { AuditService } from "@/server/modules/audit/audit.service";
import {
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../../tests/helpers/db";
import { createCatalogReader } from "./reader";
import type { CatalogReader } from "./reader";

const ADMIN_ID = "user_admin";
const BASE_A = "01930f6e-0000-7000-8000-00000000000a";
const BASE_B = "01930f6e-0000-7000-8000-00000000000b";
const BASE_C = "01930f6e-0000-7000-8000-00000000000c";
const MISSING = "01930f6e-0000-7000-8000-00000000dead";

const noopAudit: AuditService = { record() {} };

function adminContext(): AuthContext {
  return {
    user: {
      id: ADMIN_ID,
      name: "Admin",
      email: "admin@example.test",
      role: "ADMIN",
      isActive: true,
    },
    scope: { kind: "all" },
    requestId: "req_catalog_test",
  };
}

let bases: BaseService;
let equipment: EquipmentTypeService;
let reader: CatalogReader;

function insertBase(
  id: string,
  code: string,
  name: string,
  active: boolean,
): void {
  const now = "2026-12-01T00:00:00.000Z";
  getSqlite()
    .prepare(
      "INSERT INTO bases (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(id, code, name, active ? 1 : 0, now, now);
}

describe("CatalogReader (LLD 03 §6.2)", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  beforeEach(() => {
    truncateTestTables();
    insertBase(BASE_A, "ALPHA", "Alpha Base", true);
    insertBase(BASE_B, "BRAVO", "Bravo Base", false);
    insertBase(BASE_C, "CHARLIE", "Charlie Base", true);

    bases = createBaseService({ audit: noopAudit });
    equipment = createEquipmentTypeService({ audit: noopAudit });
    reader = createCatalogReader({ bases, equipment });
  });

  it("returns rows (including inactive) by id, null when missing", () => {
    withTransaction((tx) => {
      expect(reader.getBase(tx, BASE_B)).toMatchObject({
        id: BASE_B,
        code: "BRAVO",
        isActive: false,
      });
      expect(reader.getBase(tx, MISSING)).toBeNull();
      expect(reader.getEquipmentType(tx, MISSING)).toBeNull();
    });
  });

  it("getEquipmentTypes keys one query by id", () => {
    const created = equipment.create(adminContext(), {
      name: "Rifle 5.56mm",
      category: "WEAPON",
      trackingMode: "SERIALIZED",
      unitOfMeasure: "UNIT",
    });
    withTransaction((tx) => {
      const many = reader.getEquipmentTypes(tx, [created.id, BASE_A]);
      expect([...many.keys()]).toEqual([created.id]);
      expect(many.get(created.id)?.trackingMode).toBe("SERIALIZED");
    });
  });

  it("requires an active base: 400 with details when inactive, 404 when missing", () => {
    withTransaction((tx) => {
      expect(reader.requireActiveBase(tx, BASE_A)).toEqual({
        id: BASE_A,
        code: "ALPHA",
        name: "Alpha Base",
      });

      const inactive = (() => {
        try {
          reader.requireActiveBase(tx, BASE_B);
        } catch (caught) {
          return caught as ValidationError;
        }
      })();
      expect(inactive).toBeInstanceOf(ValidationError);
      expect(inactive?.details).toMatchObject({
        entity: "BASE",
        id: BASE_B,
        isActive: false,
      });

      expect(() => reader.requireActiveBase(tx, MISSING)).toThrowError(
        NotFoundError,
      );
    });
  });

  it("requires an active equipment type with the same error mapping", () => {
    const created = equipment.create(adminContext(), {
      name: "Truck",
      category: "VEHICLE",
      trackingMode: "QUANTITY",
      unitOfMeasure: "UNIT",
    });
    equipment.update(adminContext(), created.id, { isActive: false });

    withTransaction((tx) => {
      const inactive = (() => {
        try {
          reader.requireActiveEquipmentType(tx, created.id);
        } catch (caught) {
          return caught as ValidationError;
        }
      })();
      expect(inactive).toBeInstanceOf(ValidationError);
      expect(inactive?.details).toMatchObject({
        entity: "EQUIPMENT_TYPE",
        id: created.id,
        isActive: false,
      });
      expect(() => reader.requireActiveEquipmentType(tx, BASE_A)).toThrowError(
        NotFoundError,
      );
    });
  });

  it("lists active bases within the resolved scope: all, subset, empty", () => {
    const scope = (baseIds: string[] | "all"): BaseScope =>
      baseIds === "all"
        ? { kind: "all" }
        : { kind: "bases", baseIds: new Set(baseIds) };

    withTransaction((tx) => {
      expect(
        reader.listActiveBases(tx, scope("all")).map((row) => row.code),
      ).toEqual(["ALPHA", "CHARLIE"]);
      expect(
        reader.listActiveBases(tx, scope([BASE_A])).map((row) => row.code),
      ).toEqual(["ALPHA"]);
      expect(
        reader.listActiveBases(tx, scope([BASE_B])).map((row) => row.code),
      ).toEqual([]);
      expect(reader.listActiveBases(tx, scope([]))).toEqual([]);
    });
  });
});
