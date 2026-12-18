import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/server/db";
import { withTransaction } from "@/server/db/tx";
import type { AuditEvent } from "@/server/modules/inventory/ports";
import type { InventoryService } from "@/server/modules/inventory/types";
import { runNightlyReconciliation } from "@/server/modules/inventory/jobs";
import {
  BASE_A,
  BASE_B,
  TYPE_Q,
  TYPE_S,
  USER_ID,
  createTestInventory,
  fixedClock,
  movementInput,
  resetInventoryDb,
  seedBase,
  seedEquipmentType,
  seedUser,
} from "../../../../tests/helpers/inventory";
import { teardownTestDatabase } from "../../../../tests/helpers/db";

let service: InventoryService;

function purchase(quantity: number): void {
  withTransaction((tx) =>
    service.postMovement(tx, movementInput({ quantityDelta: quantity })),
  );
}

function allocate(quantity: number): void {
  withTransaction((tx) =>
    service.allocate(tx, {
      baseId: BASE_A,
      equipmentTypeId: TYPE_Q,
      quantity,
      assignmentItemId: "ai-rec",
      actorId: USER_ID,
    }),
  );
}

function balance(): { onHandQty: number; assignedQty: number } {
  const row = getSqlite()
    .prepare(
      "select on_hand_qty as onHandQty, assigned_qty as assignedQty from inventory_balances where base_id = ? and equipment_type_id = ?",
    )
    .get(BASE_A, TYPE_Q) as
    | { onHandQty: number; assignedQty: number }
    | undefined;
  return row ?? { onHandQty: 0, assignedQty: 0 };
}

describe("inventory reconciliation", () => {
  beforeEach(() => {
    resetInventoryDb();
    seedBase(BASE_A, "ALPHA");
    seedBase(BASE_B, "BRAVO");
    seedUser();
    seedEquipmentType({ id: TYPE_Q, trackingMode: "QUANTITY" });
    seedEquipmentType({ id: TYPE_S, trackingMode: "SERIALIZED" });
    service = createTestInventory().service;
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  it("T15 detects projection drift and rebuilds it from the ledger", () => {
    purchase(10);
    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          kind: "TRANSFER_OUT",
          sourceType: "TRANSFER",
          quantityDelta: -4,
          sourceId: "transfer-rebuild",
          sourceLineId: "tl-rebuild",
        }),
      ),
    );
    withTransaction((tx) =>
      service.postAdjustment(tx, {
        baseId: BASE_A,
        equipmentTypeId: TYPE_Q,
        quantityDelta: -1,
        reason: "Shortfall found in stocktake",
        actorId: USER_ID,
        occurredAt: "2026-12-18",
      }),
    );
    withTransaction((tx) =>
      service.expend(tx, {
        baseId: BASE_A,
        equipmentTypeId: TYPE_Q,
        quantity: 2,
        expenditureId: "exp-rebuild",
        sourceLineId: "el-rebuild",
        actorId: USER_ID,
        occurredAt: "2026-12-18",
      }),
    );

    getSqlite()
      .prepare(
        "update inventory_balances set on_hand_qty = on_hand_qty + 5 where base_id = ? and equipment_type_id = ?",
      )
      .run(BASE_A, TYPE_Q);

    const drift = withTransaction((tx) => service.reconcile(tx));
    expect(drift.ok).toBe(false);
    expect(
      drift.driftRows.some(
        (row) => row.onHandProjected === 8 && row.onHandExpected === 3,
      ),
    ).toBe(true);
    expect(drift.global.difference).toBe(5);

    const rebuilt = withTransaction((tx) => service.rebuildBalances(tx));
    expect(rebuilt.repaired).toBe(true);

    const clean = withTransaction((tx) => service.reconcile(tx));
    expect(clean.ok).toBe(true);
    expect(balance()).toEqual({ onHandQty: 3, assignedQty: 0 });

    const rows = getSqlite()
      .prepare(
        `select b.base_id as baseId, b.equipment_type_id as equipmentTypeId,
                b.on_hand_qty as onHand,
                (select coalesce(sum(quantity_delta), 0) from stock_movements m
                  where m.base_id = b.base_id
                    and m.equipment_type_id = b.equipment_type_id) as ledger
         from inventory_balances b`,
      )
      .all() as Array<{ onHand: number; ledger: number }>;
    for (const row of rows) expect(row.onHand).toBe(row.ledger);
  });

  it("T23 includes in-transit stock in global conservation", () => {
    purchase(10);
    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          kind: "TRANSFER_OUT",
          sourceType: "TRANSFER",
          quantityDelta: -4,
          sourceId: "transfer-cons",
          sourceLineId: "tl-cons",
        }),
      ),
    );
    const report = withTransaction((tx) => service.reconcile(tx));
    expect(report.ok).toBe(true);
    expect(report.global).toMatchObject({
      onHandTotal: 6,
      inTransitTotal: 4,
      conservedTotal: 10,
      expectedConservedTotal: 10,
      difference: 0,
    });
  });

  it("T25 blocks a repair whose expected assigned exceeds expected on-hand", () => {
    purchase(5);
    allocate(5);
    const report = withTransaction((tx) =>
      service.reconcile(tx, {
        repair: true,
        expectedAssigned: [
          { baseId: BASE_A, equipmentTypeId: TYPE_Q, assignedQty: 10 },
        ],
      }),
    );
    const row = report.driftRows.find(
      (entry) => entry.baseId === BASE_A && entry.equipmentTypeId === TYPE_Q,
    );
    expect(row).toMatchObject({
      onHandExpected: 5,
      assignedExpected: 10,
      blockedReason: "assigned_exceeds_on_hand",
      repaired: false,
    });
    expect(report.repaired).toBe(false);
    expect(balance()).toEqual({ onHandQty: 5, assignedQty: 5 });
  });

  it("T27 treats a missing key in the assigned snapshot as zero", () => {
    purchase(5);
    allocate(5);
    const report = withTransaction((tx) =>
      service.reconcile(tx, { expectedAssigned: [] }),
    );
    expect(report.ok).toBe(false);
    expect(
      report.driftRows.find(
        (row) => row.baseId === BASE_A && row.equipmentTypeId === TYPE_Q,
      ),
    ).toMatchObject({ assignedProjected: 5, assignedExpected: 0 });
  });

  it("T28 inserts a missing balance row on rebuild", () => {
    purchase(10);
    getSqlite()
      .prepare(
        "delete from inventory_balances where base_id = ? and equipment_type_id = ?",
      )
      .run(BASE_A, TYPE_Q);

    const drift = withTransaction((tx) => service.reconcile(tx));
    expect(drift.driftRows).toContainEqual(
      expect.objectContaining({
        baseId: BASE_A,
        equipmentTypeId: TYPE_Q,
        onHandProjected: 0,
        onHandExpected: 10,
      }),
    );

    const rebuilt = withTransaction((tx) => service.rebuildBalances(tx));
    expect(rebuilt.repaired).toBe(true);
    expect(balance()).toEqual({ onHandQty: 10, assignedQty: 0 });
  });

  it("T22 reports asset location drift without silent repair", () => {
    const asset = withTransaction((tx) =>
      service.registerAsset(tx, {
        equipmentTypeId: TYPE_S,
        serialNumber: "SN-DRIFT",
        baseId: BASE_A,
        actorId: USER_ID,
      }),
    );
    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          equipmentTypeId: TYPE_S,
          assetId: asset.id,
          quantityDelta: 1,
        }),
      ),
    );
    getSqlite()
      .prepare("update assets set base_id = ? where id = ?")
      .run(BASE_B, asset.id);

    const report = withTransaction((tx) => service.reconcile(tx));
    expect(report.ok).toBe(false);
    expect(report.assetDriftRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          baseId: BASE_A,
          equipmentTypeId: TYPE_S,
          status: "IN_STOCK",
          assetsCount: 0,
          ledgerExpected: 1,
        }),
        expect.objectContaining({
          baseId: BASE_B,
          equipmentTypeId: TYPE_S,
          status: "IN_STOCK",
          assetsCount: 1,
          ledgerExpected: 0,
        }),
      ]),
    );

    withTransaction((tx) => service.rebuildBalances(tx));
    expect(
      getSqlite()
        .prepare("select base_id as baseId from assets where id = ?")
        .get(asset.id),
    ).toEqual({ baseId: BASE_B });
  });

  it("records the reconciliation audit event with request identity", () => {
    purchase(1);
    const events: AuditEvent[] = [];
    const audited = createTestInventory({
      audit: {
        record(_tx, event) {
          events.push(event);
        },
      },
      auditContext: {
        actorId: USER_ID,
        correlationId: "req_audit_1",
        ipAddress: null,
        userAgent: null,
      },
    }).service;

    withTransaction((tx) => audited.reconcile(tx));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "RECONCILIATION_RUN",
      entityType: "RECONCILIATION",
      actorId: USER_ID,
      correlationId: "req_audit_1",
      after: { trigger: "MANUAL", repaired: false, driftRows: 0 },
    });
  });

  it("nightly hook exits 2 on drift and 0 when the books balance", () => {
    purchase(5);
    const events: AuditEvent[] = [];
    const audit = {
      record(_tx: unknown, event: AuditEvent) {
        events.push(event);
      },
    };
    const options = {
      loadExpectedAssigned: () => [],
      clock: fixedClock(),
      audit,
    };

    expect(runNightlyReconciliation(options).exitCode).toBe(0);
    expect(events[0]).toMatchObject({
      actorId: null,
      action: "RECONCILIATION_RUN",
      after: { trigger: "SCHEDULED" },
    });

    getSqlite()
      .prepare(
        "update inventory_balances set on_hand_qty = on_hand_qty + 3 where base_id = ? and equipment_type_id = ?",
      )
      .run(BASE_A, TYPE_Q);
    expect(runNightlyReconciliation(options).exitCode).toBe(2);
  });
});
