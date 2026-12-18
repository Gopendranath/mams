import { rmSync } from "node:fs";
import type { Clock } from "@/lib/clock";
import { closeDb, getSqlite } from "@/server/db";
import {
  createInventoryService,
  type InventoryServiceDeps,
} from "@/server/modules/inventory/service";
import type { AuditEvent, AuditSink } from "@/server/modules/inventory/ports";
import type {
  InventoryService,
  PostMovementInput,
} from "@/server/modules/inventory/types";
import { setupTestDatabase } from "./db";

/** Fixed IDs (contract §12) reused by the inventory suites. */
export const USER_ID = "01930000-0000-7000-8000-0000000000ff";
export const BASE_A = "01930000-0000-7000-8000-0000000000a1";
export const BASE_B = "01930000-0000-7000-8000-0000000000b2";
export const TYPE_Q = "01930000-0000-7000-8000-0000000000c1";
export const TYPE_S = "01930000-0000-7000-8000-0000000000c2";

/** Drops the per-test database file and migrates a fresh one. */
export function resetInventoryDb(): void {
  closeDb();
  const databasePath = process.env.DATABASE_PATH;
  if (databasePath) {
    for (const suffix of ["", "-wal", "-shm"]) {
      rmSync(`${databasePath}${suffix}`, { force: true });
    }
  }
  setupTestDatabase();
}

export function seedBase(
  id: string = BASE_A,
  code = "ALPHA",
  isActive = true,
): void {
  const now = "2026-01-01T00:00:00.000Z";
  getSqlite()
    .prepare(
      "INSERT INTO bases (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(id, code, `Base ${code}`, isActive ? 1 : 0, now, now);
}

export function seedEquipmentType(input: {
  id: string;
  trackingMode: "QUANTITY" | "SERIALIZED";
  isActive?: boolean;
  name?: string;
}): void {
  const now = "2026-01-01T00:00:00.000Z";
  getSqlite()
    .prepare(
      "INSERT INTO equipment_types (id, name, category, tracking_mode, unit_of_measure, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      input.id,
      input.name ?? `Type ${input.id.slice(-4)}`,
      "OTHER",
      input.trackingMode,
      "UNIT",
      input.isActive === false ? 0 : 1,
      now,
      now,
    );
}

export function seedUser(id: string = USER_ID): void {
  getSqlite()
    .prepare("INSERT OR IGNORE INTO user (id, name, email) VALUES (?, ?, ?)")
    .run(id, "Test User", `${id}@example.test`);
}

export function fixedClock(iso = "2026-12-18T09:00:00.000Z"): Clock {
  return { now: () => new Date(iso) };
}

export interface TestInventory {
  service: InventoryService;
  auditEvents: AuditEvent[];
}

export function createTestInventory(
  options: Partial<InventoryServiceDeps> & { audit?: AuditSink } = {},
): TestInventory {
  const auditEvents: AuditEvent[] = [];
  const audit: AuditSink =
    options.audit ??
    ({
      record(_tx, event) {
        auditEvents.push(event);
      },
    } satisfies AuditSink);
  const service = createInventoryService({
    clock: options.clock ?? fixedClock(),
    audit,
    auditContext: options.auditContext ?? {
      actorId: USER_ID,
      correlationId: "req_test_0000000000000000000000000000",
      ipAddress: null,
      userAgent: null,
    },
  });
  return { service, auditEvents };
}

/** Default signed movement for the QUANTITY type at base A. */
export function movementInput(
  overrides: Partial<PostMovementInput> = {},
): PostMovementInput {
  return {
    baseId: BASE_A,
    equipmentTypeId: TYPE_Q,
    quantityDelta: 10,
    kind: "PURCHASE",
    sourceType: "PURCHASE",
    sourceId: "doc-1",
    sourceLineId: "line-1",
    actorId: USER_ID,
    occurredAt: "2026-12-18",
    ...overrides,
  };
}
