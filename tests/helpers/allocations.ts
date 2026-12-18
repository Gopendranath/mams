import type { Clock } from "@/lib/clock";
import type { Role } from "@/lib/roles";
import { getSqlite } from "@/server/db";
import type { AuditService } from "@/server/modules/audit/audit.service";
import type { AuditEvent } from "@/server/modules/audit/audit.types";
import type { AuthContext } from "@/server/authorization/types";
import { withTransaction } from "@/server/db/tx";
import { createAssignmentService } from "@/server/modules/assignments/service";
import type { AssignmentService } from "@/server/modules/assignments/types";
import { createExpenditureService } from "@/server/modules/expenditures/service";
import type { ExpenditureService } from "@/server/modules/expenditures/types";
import { createInventoryService } from "@/server/modules/inventory/service";
import type { InventoryService } from "@/server/modules/inventory/types";
import { BASE_A, TYPE_Q, TYPE_S, fixedClock } from "./inventory";

/** Distinct actor IDs so audit rows and created_by columns are traceable. */
export const ACTOR_ID = "01930000-0000-7000-8000-0000000000e1";
export const OTHER_ACTOR_ID = "01930000-0000-7000-8000-0000000000e2";
export const REQUEST_ID = "req_allocations_test_0001";

let sequence = 0;

export function nextSequence(): number {
  sequence += 1;
  return sequence;
}

export function authContext(
  role: Role = "ADMIN",
  baseIds: string[] = [],
  userId: string = ACTOR_ID,
): AuthContext {
  return {
    user: {
      id: userId,
      email: `${userId}@example.test`,
      name: `User ${userId}`,
      role,
      isActive: true,
    },
    scope:
      role === "ADMIN"
        ? { kind: "all" }
        : { kind: "bases", baseIds: new Set(baseIds) },
    requestId: REQUEST_ID,
    ipAddress: null,
    userAgent: "vitest",
  };
}

export interface Harness {
  inventory: InventoryService;
  assignments: AssignmentService;
  expenditures: ExpenditureService;
  auditEvents: AuditEvent[];
}

export function createHarness(
  options: { audit?: AuditService; clock?: Clock } = {},
): Harness {
  const clock = options.clock ?? fixedClock();
  const auditEvents: AuditEvent[] = [];
  const audit: AuditService =
    options.audit ??
    ({
      record(_tx, event) {
        auditEvents.push(event);
      },
    } satisfies AuditService);
  const inventory = createInventoryService({ clock, audit });
  const assignments = createAssignmentService({ clock, inventory, audit });
  const expenditures = createExpenditureService({
    clock,
    inventory,
    assignments,
    audit,
  });
  return { inventory, assignments, expenditures, auditEvents };
}

/**
 * Seeds on-hand stock through the ledger's public primitive (a purchase), so
 * the balance projection is real. A serialized purchase also carries the
 * already-registered asset.
 */
export function seedStock(
  inventory: InventoryService,
  input: {
    baseId?: string;
    equipmentTypeId?: string;
    quantity?: number;
    serializedAssetId?: string;
    occurredAt?: string;
  } = {},
): void {
  const baseId = input.baseId ?? BASE_A;
  const equipmentTypeId = input.equipmentTypeId ?? TYPE_Q;
  const sourceId = `purchase-${nextSequence()}`;
  withTransaction((tx) =>
    inventory.postMovement(tx, {
      baseId,
      equipmentTypeId,
      quantityDelta: input.serializedAssetId ? 1 : (input.quantity ?? 10),
      kind: "PURCHASE",
      sourceType: "PURCHASE",
      sourceId,
      sourceLineId: `${sourceId}-line`,
      actorId: ACTOR_ID,
      occurredAt: input.occurredAt ?? "2026-12-10",
      assetId: input.serializedAssetId ?? null,
    }),
  );
}

/** Registers one serialized asset at a base and returns its ID. */
export function seedSerializedAsset(
  inventory: InventoryService,
  input: { baseId?: string; serialNumber?: string } = {},
): string {
  return withTransaction(
    (tx) =>
      inventory.registerAsset(tx, {
        equipmentTypeId: TYPE_S,
        serialNumber: input.serialNumber ?? `SER-${nextSequence()}`,
        baseId: input.baseId ?? BASE_A,
        actorId: ACTOR_ID,
      }).id,
  );
}

export function countRows(table: string): number {
  const row = getSqlite()
    .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
    .get() as { n: number };
  return row.n;
}
