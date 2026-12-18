import { rmSync } from "node:fs";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Clock } from "@/lib/clock";
import { closeDb, getSqlite } from "@/server/db";
import {
  assignmentItems,
  assignmentReturns,
  assignments,
  expenditureItems,
  expenditures,
} from "@/server/db/schema";
import { createInventoryService } from "@/server/modules/inventory/service";
import type { AuditService } from "@/server/modules/audit/audit.service";
import type { AssignmentService } from "@/server/modules/dashboard/ports";
import type { InventoryService } from "@/server/modules/inventory/types";
import { setupTestDatabase } from "./db";

/**
 * Fixed IDs for the LLD 08 fixture F1 (contract §12). Symbolic fixture ids
 * become real UUIDv7-shaped values so they satisfy `idSchema`.
 */
export const USER_ID = "01930000-0000-7000-8000-0000000000ff";
export const BASE_A = "01930000-0000-7000-8000-0000000000a1";
export const BASE_B = "01930000-0000-7000-8000-0000000000b2";
export const TYPE_E1 = "01930000-0000-7000-8000-0000000000c1";
export const TYPE_E2 = "01930000-0000-7000-8000-0000000000c2";
export const TYPE_E3 = "01930000-0000-7000-8000-0000000000c3";

export function fixedClock(iso = "2026-12-18T09:00:00.000Z"): Clock {
  return { now: () => new Date(iso) };
}

/** Drops the per-test database file and migrates a fresh one. */
export function resetDashboardDb(): void {
  closeDb();
  const databasePath = process.env.DATABASE_PATH;
  if (databasePath) {
    for (const suffix of ["", "-wal", "-shm"]) {
      rmSync(`${databasePath}${suffix}`, { force: true });
    }
  }
  setupTestDatabase();
}

export function seedUser(id: string = USER_ID): void {
  getSqlite()
    .prepare("INSERT OR IGNORE INTO user (id, name, email) VALUES (?, ?, ?)")
    .run(id, "Test User", `${id}@example.test`);
}

export function seedBase(id: string, code: string, isActive = true): void {
  const now = "2026-01-01T00:00:00.000Z";
  getSqlite()
    .prepare(
      "INSERT INTO bases (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(id, code, `Base ${code}`, isActive ? 1 : 0, now, now);
}

export function seedEquipmentType(input: {
  id: string;
  name: string;
  category: "VEHICLE" | "WEAPON" | "AMMUNITION" | "OTHER";
  unitOfMeasure: string;
  trackingMode?: "QUANTITY" | "SERIALIZED";
  isActive?: boolean;
}): void {
  const now = "2026-01-01T00:00:00.000Z";
  getSqlite()
    .prepare(
      "INSERT INTO equipment_types (id, name, category, tracking_mode, unit_of_measure, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      input.id,
      input.name,
      input.category,
      input.trackingMode ?? "QUANTITY",
      input.unitOfMeasure,
      input.isActive === false ? 0 : 1,
      now,
      now,
    );
}

type MovementKind =
  "PURCHASE" | "TRANSFER_OUT" | "TRANSFER_IN" | "EXPENDITURE" | "ADJUSTMENT";

const SOURCE_FOR_KIND: Record<MovementKind, string> = {
  PURCHASE: "PURCHASE",
  TRANSFER_OUT: "TRANSFER",
  TRANSFER_IN: "TRANSFER",
  EXPENDITURE: "EXPENDITURE",
  ADJUSTMENT: "ADJUSTMENT",
};

export function seedMovement(input: {
  id: string;
  baseId: string;
  equipmentTypeId: string;
  kind: MovementKind;
  quantityDelta: number;
  occurredAt: string;
  sourceId?: string;
  actorId?: string;
}): void {
  getSqlite()
    .prepare(
      `INSERT INTO stock_movements
        (id, base_id, equipment_type_id, asset_id, quantity_delta, kind, source_type,
         source_id, source_line_id, dedupe_key, occurred_at, recorded_at, actor_id)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.baseId,
      input.equipmentTypeId,
      input.quantityDelta,
      input.kind,
      SOURCE_FOR_KIND[input.kind],
      input.sourceId ?? `doc-${input.id}`,
      `line-${input.id}`,
      `dedupe-${input.id}`,
      input.occurredAt,
      `${input.occurredAt}T00:00:00.000Z`,
      input.actorId ?? USER_ID,
    );
}

export interface AssignmentFixture {
  id: string;
  baseId: string;
  equipmentTypeId: string;
  quantity: number;
  assignedAt: string;
  returns?: Array<{ quantity: number; returnedAt: string }>;
  expenditures?: Array<{ quantity: number; expendedAt: string }>;
}

let expenditureSequence = 0;

/** Seeds one assignment aggregate (header, item, returns, expenditure lines). */
export function seedAssignment(fixture: AssignmentFixture): void {
  const sqlite = getSqlite();
  const itemId = `${fixture.id}-item`;
  const returnedQty = (fixture.returns ?? []).reduce(
    (sum, row) => sum + row.quantity,
    0,
  );
  const expendedQty = (fixture.expenditures ?? []).reduce(
    (sum, row) => sum + row.quantity,
    0,
  );
  const createdAt = `${fixture.assignedAt}T00:00:00.000Z`;

  sqlite
    .prepare(
      `INSERT INTO assignments
        (id, base_id, assignee_name, assignee_service_number, assignee_rank, assignee_unit,
         assigned_at, status, notes, client_operation_id, created_by_id, closed_at, created_at, updated_at)
       VALUES (?, ?, 'Assignee', ?, 'SGT', 'Unit', ?, 'OPEN', NULL, ?, ?, NULL, ?, ?)`,
    )
    .run(
      fixture.id,
      fixture.baseId,
      `SN-${fixture.id}`,
      fixture.assignedAt,
      `op-${fixture.id}`,
      USER_ID,
      createdAt,
      createdAt,
    );

  sqlite
    .prepare(
      `INSERT INTO assignment_items
        (id, assignment_id, equipment_type_id, asset_id, quantity, returned_qty, expended_qty, created_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`,
    )
    .run(
      itemId,
      fixture.id,
      fixture.equipmentTypeId,
      fixture.quantity,
      returnedQty,
      expendedQty,
      createdAt,
    );

  (fixture.returns ?? []).forEach((row, index) => {
    sqlite
      .prepare(
        `INSERT INTO assignment_returns
          (id, assignment_item_id, quantity, returned_at, returned_by_id, notes, client_operation_id, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        `${fixture.id}-ret-${index}`,
        itemId,
        row.quantity,
        row.returnedAt,
        USER_ID,
        `op-${fixture.id}-ret-${index}`,
        row.returnedAt,
      );
  });

  for (const row of fixture.expenditures ?? []) {
    insertAssignmentExpenditure(fixture, itemId, row.quantity, row.expendedAt);
  }
}

function insertAssignmentExpenditure(
  fixture: AssignmentFixture,
  itemId: string,
  quantity: number,
  expendedAt: string,
): void {
  expenditureSequence += 1;
  const expenditureId = `${fixture.id}-exp-${expenditureSequence}`;
  const createdAt = `${expendedAt}T00:00:00.000Z`;
  const sqlite = getSqlite();
  sqlite
    .prepare(
      `INSERT INTO expenditures
        (id, base_id, expended_at, reason, notes, client_operation_id, recorded_by_id, created_at)
       VALUES (?, ?, ?, 'Fixture expenditure', NULL, ?, ?, ?)`,
    )
    .run(
      expenditureId,
      fixture.baseId,
      expendedAt,
      `op-${expenditureId}`,
      USER_ID,
      createdAt,
    );
  sqlite
    .prepare(
      `INSERT INTO expenditure_items
        (id, expenditure_id, equipment_type_id, quantity, asset_id, assignment_item_id, created_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
    )
    .run(
      `${expenditureId}-item`,
      expenditureId,
      fixture.equipmentTypeId,
      quantity,
      itemId,
      createdAt,
    );
  sqlite
    .prepare(
      "UPDATE assignment_items SET expended_qty = expended_qty + ? WHERE id = ?",
    )
    .run(quantity, itemId);
}

/** Adds an expenditure event against a seeded assignment and its ledger row. */
export function seedExpenditureFromAssignment(input: {
  assignment: AssignmentFixture;
  quantity: number;
  expendedAt: string;
  movementId: string;
}): void {
  const itemId = `${input.assignment.id}-item`;
  insertAssignmentExpenditure(
    input.assignment,
    itemId,
    input.quantity,
    input.expendedAt,
  );
  seedMovement({
    id: input.movementId,
    baseId: input.assignment.baseId,
    equipmentTypeId: input.assignment.equipmentTypeId,
    kind: "EXPENDITURE",
    quantityDelta: -input.quantity,
    occurredAt: input.expendedAt,
  });
}

interface AssignmentSlice {
  id: string;
  baseId: string;
  equipmentTypeId: string;
  quantity: number;
}

/**
 * Test stand-in for LLD 07's read models until that module merges.
 * Implements 07 §6: `getAssignedAt` reconstructs events by business date;
 * `getOutstandingTotals` reads the current item projection.
 */
export function createAssignmentReadModel(): AssignmentService {
  return {
    getAssignedAt(tx, filter) {
      if (filter.baseIds.length === 0) return [];
      const items: AssignmentSlice[] = tx
        .select({
          id: assignmentItems.id,
          baseId: assignments.baseId,
          equipmentTypeId: assignmentItems.equipmentTypeId,
          quantity: assignmentItems.quantity,
        })
        .from(assignmentItems)
        .innerJoin(
          assignments,
          eq(assignments.id, assignmentItems.assignmentId),
        )
        .where(
          and(
            inArray(assignments.baseId, filter.baseIds),
            lte(assignments.assignedAt, filter.at),
            filter.equipmentTypeId
              ? eq(assignmentItems.equipmentTypeId, filter.equipmentTypeId)
              : undefined,
          ),
        )
        .all();

      const totals = new Map<
        string,
        { baseId: string; equipmentTypeId: string; assignedQty: number }
      >();
      for (const item of items) {
        const returned =
          tx
            .select({
              value: sql<number>`coalesce(sum(${assignmentReturns.quantity}), 0)`,
            })
            .from(assignmentReturns)
            .where(
              and(
                eq(assignmentReturns.assignmentItemId, item.id),
                sql`date(${assignmentReturns.returnedAt}) <= ${filter.at}`,
              ),
            )
            .get()?.value ?? 0;
        const expended =
          tx
            .select({
              value: sql<number>`coalesce(sum(${expenditureItems.quantity}), 0)`,
            })
            .from(expenditureItems)
            .innerJoin(
              expenditures,
              eq(expenditures.id, expenditureItems.expenditureId),
            )
            .where(
              and(
                eq(expenditureItems.assignmentItemId, item.id),
                lte(expenditures.expendedAt, filter.at),
              ),
            )
            .get()?.value ?? 0;
        const assignedQty = Math.max(0, item.quantity - returned - expended);
        if (assignedQty === 0) continue;
        const key = `${item.baseId}\u0000${item.equipmentTypeId}`;
        const existing = totals.get(key);
        if (existing) {
          existing.assignedQty += assignedQty;
        } else {
          totals.set(key, {
            baseId: item.baseId,
            equipmentTypeId: item.equipmentTypeId,
            assignedQty,
          });
        }
      }
      return [...totals.values()];
    },
    getOutstandingTotals(tx, filter) {
      return tx
        .select({
          baseId: assignments.baseId,
          equipmentTypeId: assignmentItems.equipmentTypeId,
          outstandingQty: sql<number>`sum(${assignmentItems.quantity} - ${assignmentItems.returnedQty} - ${assignmentItems.expendedQty})`,
        })
        .from(assignmentItems)
        .innerJoin(
          assignments,
          eq(assignments.id, assignmentItems.assignmentId),
        )
        .where(
          and(
            filter.baseId ? eq(assignments.baseId, filter.baseId) : undefined,
            filter.equipmentTypeId
              ? eq(assignmentItems.equipmentTypeId, filter.equipmentTypeId)
              : undefined,
          ),
        )
        .groupBy(assignments.baseId, assignmentItems.equipmentTypeId)
        .all();
    },
  };
}

const noopAudit: AuditService = { record() {} };

export function createTestInventory(): InventoryService {
  return createInventoryService({
    clock: fixedClock(),
    audit: noopAudit,
  });
}

/** Seeds F1: two bases, two quantity-tracked types, the ledger and assignments. */
export function seedF1(): void {
  seedUser();
  seedBase(BASE_A, "ALPHA");
  seedBase(BASE_B, "BRAVO");
  seedEquipmentType({
    id: TYPE_E1,
    name: "5.56 mm Ammunition",
    category: "AMMUNITION",
    unitOfMeasure: "ROUND",
  });
  seedEquipmentType({
    id: TYPE_E2,
    name: "Field Radio",
    category: "OTHER",
    unitOfMeasure: "UNIT",
  });

  const movements: Array<{
    id: string;
    baseId: string;
    equipmentTypeId: string;
    kind: MovementKind;
    quantityDelta: number;
    occurredAt: string;
    sourceId?: string;
  }> = [
    {
      id: "m01",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "PURCHASE",
      quantityDelta: 100,
      occurredAt: "2026-11-10",
    },
    {
      id: "m02",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "TRANSFER_OUT",
      quantityDelta: -20,
      occurredAt: "2026-11-15",
      sourceId: "tr0",
    },
    {
      id: "m03",
      baseId: BASE_B,
      equipmentTypeId: TYPE_E1,
      kind: "TRANSFER_IN",
      quantityDelta: 20,
      occurredAt: "2026-11-16",
      sourceId: "tr0",
    },
    {
      id: "m04",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E2,
      kind: "PURCHASE",
      quantityDelta: 50,
      occurredAt: "2026-11-20",
    },
    {
      id: "m05",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "EXPENDITURE",
      quantityDelta: -5,
      occurredAt: "2026-11-30",
    },
    {
      id: "m06",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "PURCHASE",
      quantityDelta: 30,
      occurredAt: "2026-12-05",
    },
    {
      id: "m07",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "TRANSFER_OUT",
      quantityDelta: -10,
      occurredAt: "2026-12-10",
      sourceId: "tr1",
    },
    {
      id: "m08",
      baseId: BASE_B,
      equipmentTypeId: TYPE_E2,
      kind: "PURCHASE",
      quantityDelta: 7,
      occurredAt: "2026-12-12",
    },
    {
      id: "m09",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "EXPENDITURE",
      quantityDelta: -4,
      occurredAt: "2026-12-15",
    },
    {
      id: "m10",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "ADJUSTMENT",
      quantityDelta: 2,
      occurredAt: "2026-12-20",
    },
    {
      id: "m11",
      baseId: BASE_B,
      equipmentTypeId: TYPE_E1,
      kind: "TRANSFER_IN",
      quantityDelta: 10,
      occurredAt: "2026-12-28",
      sourceId: "tr1",
    },
    {
      id: "m12",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "TRANSFER_OUT",
      quantityDelta: -6,
      occurredAt: "2026-12-29",
      sourceId: "tr2",
    },
    {
      id: "m13",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "ADJUSTMENT",
      quantityDelta: -3,
      occurredAt: "2026-12-31",
    },
    {
      id: "m14",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "PURCHASE",
      quantityDelta: 999,
      occurredAt: "2027-01-01",
    },
  ];
  for (const movement of movements) seedMovement(movement);

  seedAssignment({
    id: "as1",
    baseId: BASE_A,
    equipmentTypeId: TYPE_E1,
    quantity: 8,
    assignedAt: "2026-11-25",
    returns: [
      { quantity: 3, returnedAt: "2026-12-05T10:00:00.000Z" },
      { quantity: 5, returnedAt: "2027-01-10T09:00:00.000Z" },
    ],
  });
  seedAssignment({
    id: "as2",
    baseId: BASE_A,
    equipmentTypeId: TYPE_E1,
    quantity: 4,
    assignedAt: "2026-12-20",
  });
  seedAssignment({
    id: "as3",
    baseId: BASE_A,
    equipmentTypeId: TYPE_E1,
    quantity: 100,
    assignedAt: "2027-01-03",
  });
  seedAssignment({
    id: "as4",
    baseId: BASE_A,
    equipmentTypeId: TYPE_E2,
    quantity: 2,
    assignedAt: "2026-12-28",
    returns: [{ quantity: 2, returnedAt: "2026-12-30T12:00:00.000Z" }],
  });
}
