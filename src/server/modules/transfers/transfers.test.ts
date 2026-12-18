import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Clock } from "@/lib/clock";
import {
  ConflictError,
  ForbiddenError,
  IdempotencyConflictError,
  InsufficientStockError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { newId } from "@/lib/ids";
import { getSqlite } from "@/server/db";
import { type Tx, withTransaction } from "@/server/db/tx";
import { auditService } from "@/server/modules/audit/audit.service";
import { createInventoryService } from "@/server/modules/inventory/service";
import type { InventoryService } from "@/server/modules/inventory/types";
import { idempotent } from "@/server/modules/platform/idempotency/service";
import { readInTransit } from "@/server/modules/transfers/in-transit";
import { createTransferService } from "@/server/modules/transfers/service";
import type {
  TransferContext,
  TransferItemInput,
  TransferService,
} from "@/server/modules/transfers/types";
import {
  BASE_A,
  BASE_B,
  TYPE_Q,
  TYPE_S,
  USER_ID,
  resetInventoryDb,
  seedBase,
  seedEquipmentType,
  seedUser,
} from "../../../../tests/helpers/inventory";
import { teardownTestDatabase } from "../../../../tests/helpers/db";

const BASE_C = "01930000-0000-7000-8000-0000000000c3";
const ADMIN_ID = "01930000-0000-7000-8000-0000000000a0";
const COMMANDER_ID = "01930000-0000-7000-8000-0000000000a1";
const LOGISTICS_ID = "01930000-0000-7000-8000-0000000000a2";

let clockNow: Date;
let clock: Clock;
let inventory: InventoryService;
let transfers: TransferService;

function setNow(iso: string): void {
  clockNow = new Date(iso);
}

function inTx<T>(fn: (tx: Tx) => T): T {
  return withTransaction(fn);
}

function contextFor(
  role: "ADMIN" | "BASE_COMMANDER" | "LOGISTICS_OFFICER",
  baseIds: string[] = [],
  userId = USER_ID,
): TransferContext {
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
    requestId: "req_transfer_test_0001",
    ipAddress: null,
    userAgent: null,
  };
}

const adminCtx = () => contextFor("ADMIN", [], ADMIN_ID);
const commanderAt = (baseId: string) =>
  contextFor("BASE_COMMANDER", [baseId], COMMANDER_ID);
const logisticsAt = (baseId: string) =>
  contextFor("LOGISTICS_OFFICER", [baseId], LOGISTICS_ID);

function seedFixtures(): void {
  seedBase(BASE_A, "ALPHA");
  seedBase(BASE_B, "BRAVO");
  seedBase(BASE_C, "CHARLIE");
  seedEquipmentType({ id: TYPE_Q, trackingMode: "QUANTITY", name: "Ammo" });
  seedEquipmentType({ id: TYPE_S, trackingMode: "SERIALIZED", name: "Radio" });
  for (const userId of [USER_ID, ADMIN_ID, COMMANDER_ID, LOGISTICS_ID]) {
    seedUser(userId);
  }
}

function seedStock(baseId: string, quantity: number, typeId = TYPE_Q): void {
  inTx((tx) => {
    inventory.postMovement(tx, {
      baseId,
      equipmentTypeId: typeId,
      quantityDelta: quantity,
      kind: "PURCHASE",
      sourceType: "PURCHASE",
      sourceId: newId(),
      sourceLineId: newId(),
      actorId: USER_ID,
      occurredAt: "2026-12-01",
    });
  });
}

function seedSerializedStock(baseId: string, count: number): string[] {
  return inTx((tx) =>
    Array.from({ length: count }, (_, index) => {
      const asset = inventory.registerAsset(tx, {
        equipmentTypeId: TYPE_S,
        serialNumber: `SN-${baseId.slice(-4)}-${index}-${newId().slice(0, 8)}`,
        baseId,
        actorId: USER_ID,
      });
      inventory.postMovement(tx, {
        baseId,
        equipmentTypeId: TYPE_S,
        quantityDelta: 1,
        kind: "PURCHASE",
        sourceType: "PURCHASE",
        sourceId: asset.id,
        sourceLineId: asset.id,
        actorId: USER_ID,
        occurredAt: "2026-12-01",
        assetId: asset.id,
      });
      return asset.id;
    }),
  );
}

function createTransfer(
  items: TransferItemInput[],
  ctx: TransferContext = commanderAt(BASE_A),
  overrides: Partial<{
    sourceBaseId: string;
    destinationBaseId: string;
    clientOperationId: string;
  }> = {},
) {
  return inTx((tx) =>
    transfers.create(
      tx,
      {
        sourceBaseId: BASE_A,
        destinationBaseId: BASE_B,
        items,
        ...overrides,
      },
      ctx,
    ),
  );
}

function dispatch(
  id: string,
  ctx: TransferContext = commanderAt(BASE_A),
  input: { dispatchDate?: string } = {},
) {
  return inTx((tx) => transfers.dispatch(tx, id, input, ctx));
}

function receive(
  id: string,
  ctx: TransferContext = commanderAt(BASE_B),
  input: { receiveDate?: string } = {},
) {
  return inTx((tx) => transfers.receive(tx, id, input, ctx));
}

function scalar(query: string, ...params: unknown[]): number {
  const row = getSqlite()
    .prepare(query)
    .get(...params) as { value: number };
  return row.value;
}

function movementCount(transferId: string): number {
  return scalar(
    "SELECT count(*) AS value FROM stock_movements WHERE source_type = 'TRANSFER' AND source_id = ?",
    transferId,
  );
}

function balance(
  baseId: string,
  typeId = TYPE_Q,
): {
  onHand: number;
  assigned: number;
} {
  const row = getSqlite()
    .prepare(
      "SELECT on_hand_qty AS onHand, assigned_qty AS assigned FROM inventory_balances WHERE base_id = ? AND equipment_type_id = ?",
    )
    .get(baseId, typeId) as { onHand: number; assigned: number } | undefined;
  return row ?? { onHand: 0, assigned: 0 };
}

function assetStatus(assetId: string): string {
  const row = getSqlite()
    .prepare("SELECT status FROM assets WHERE id = ?")
    .get(assetId) as { status: string };
  return row.status;
}

function transferStatus(id: string): string {
  const row = getSqlite()
    .prepare("SELECT status FROM transfers WHERE id = ?")
    .get(id) as { status: string };
  return row.status;
}

function auditActions(): string[] {
  return (
    getSqlite()
      .prepare("SELECT action FROM audit_logs ORDER BY created_at, id")
      .all() as Array<{ action: string }>
  ).map((row) => row.action);
}

beforeEach(() => {
  resetInventoryDb();
  seedFixtures();
  setNow("2026-12-18T09:00:00.000Z");
  clock = { now: () => clockNow };
  inventory = createInventoryService({ clock, audit: auditService });
  transfers = createTransferService({ clock, inventory, audit: auditService });
});

afterAll(() => {
  teardownTestDatabase();
});

describe("create", () => {
  it("creates a quantity draft with audit and no operation id", () => {
    seedStock(BASE_A, 10);
    const dto = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);

    expect(dto.status).toBe("DRAFT");
    expect(dto.version).toBe(1);
    expect(dto.sourceBase).toMatchObject({ id: BASE_A, code: "ALPHA" });
    expect(dto.destinationBase).toMatchObject({ id: BASE_B, code: "BRAVO" });
    expect(dto.items).toHaveLength(1);
    expect(dto.items[0]).toMatchObject({
      equipmentTypeId: TYPE_Q,
      trackingMode: "QUANTITY",
      quantity: 4,
      assetIds: null,
    });
    expect(dto.allowedActions).toEqual(["EDIT", "DISPATCH", "CANCEL"]);
    expect(
      getSqlite()
        .prepare("SELECT client_operation_id FROM transfers WHERE id = ?")
        .get(dto.id),
    ).toEqual({ client_operation_id: null });
    expect(auditActions()).toContain("TRANSFER_CREATED");
  });

  it("derives serialized quantity from assets and persists asset ids", () => {
    const assetIds = seedSerializedStock(BASE_A, 2);
    const dto = createTransfer([
      { equipmentTypeId: TYPE_S, assetIds },
      { equipmentTypeId: TYPE_Q, quantity: 1 },
    ]);
    const serialized = dto.items.find(
      (item) => item.equipmentTypeId === TYPE_S,
    );

    expect(serialized?.quantity).toBe(2);
    expect(serialized?.assetIds).toEqual(assetIds);
    expect(serialized?.trackingMode).toBe("SERIALIZED");
  });

  it("persists the client operation id when the route supplied one", () => {
    seedStock(BASE_A, 10);
    const dto = createTransfer(
      [{ equipmentTypeId: TYPE_Q, quantity: 1 }],
      undefined,
      {
        clientOperationId: "op-123",
      },
    );
    expect(
      getSqlite()
        .prepare("SELECT client_operation_id FROM transfers WHERE id = ?")
        .get(dto.id),
    ).toEqual({ client_operation_id: "op-123" });
  });

  it("rejects serialized assets of another type or base", () => {
    const assetsAtB = seedSerializedStock(BASE_B, 1);
    expect(() =>
      createTransfer([{ equipmentTypeId: TYPE_S, assetIds: assetsAtB }]),
    ).toThrow(ValidationError);

    const assetsAtA = seedSerializedStock(BASE_A, 1);
    expect(() =>
      createTransfer(
        [{ equipmentTypeId: TYPE_S, assetIds: assetsAtA }],
        commanderAt(BASE_A),
        {
          destinationBaseId: BASE_C,
        },
      ),
    ).not.toThrow();

    expect(() =>
      createTransfer([{ equipmentTypeId: TYPE_Q, assetIds: assetsAtA }]),
    ).toThrow(ValidationError);
  });

  it("rejects same base, duplicate lines and inactive equipment", () => {
    seedStock(BASE_A, 10);
    expect(() =>
      createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 1 }], undefined, {
        destinationBaseId: BASE_A,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      createTransfer([
        { equipmentTypeId: TYPE_Q, quantity: 1 },
        { equipmentTypeId: TYPE_Q, quantity: 2 },
      ]),
    ).toThrow(ValidationError);

    seedEquipmentType({
      id: "01930000-0000-7000-8000-0000000000d9",
      trackingMode: "QUANTITY",
      isActive: false,
    });
    expect(() =>
      createTransfer([
        {
          equipmentTypeId: "01930000-0000-7000-8000-0000000000d9",
          quantity: 1,
        },
      ]),
    ).toThrow(ValidationError);
  });

  it("rejects a source base outside the caller scope with 404", () => {
    seedStock(BASE_A, 10);
    expect(() =>
      createTransfer(
        [{ equipmentTypeId: TYPE_Q, quantity: 1 }],
        commanderAt(BASE_B),
      ),
    ).toThrow(NotFoundError);
  });
});

describe("update draft", () => {
  it("replaces items, bumps version and audits", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    const updated = inTx((tx) =>
      transfers.updateDraft(
        tx,
        created.id,
        {
          version: 1,
          notes: "Updated",
          items: [{ equipmentTypeId: TYPE_Q, quantity: 7 }],
        },
        commanderAt(BASE_A),
      ),
    );

    expect(updated.version).toBe(2);
    expect(updated.notes).toBe("Updated");
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0]?.quantity).toBe(7);
    expect(auditActions()).toContain("TRANSFER_UPDATED");
  });

  it("rejects a stale version with CONFLICT and a non-draft with INVALID_TRANSITION", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    inTx((tx) =>
      transfers.updateDraft(
        tx,
        created.id,
        { version: 1, notes: "first" },
        commanderAt(BASE_A),
      ),
    );
    expect(() =>
      inTx((tx) =>
        transfers.updateDraft(
          tx,
          created.id,
          { version: 1, notes: "stale" },
          commanderAt(BASE_A),
        ),
      ),
    ).toThrow(ConflictError);

    dispatch(created.id);
    expect(() =>
      inTx((tx) =>
        transfers.updateDraft(
          tx,
          created.id,
          { version: 2, notes: "too late" },
          commanderAt(BASE_A),
        ),
      ),
    ).toThrow(InvalidTransitionError);
  });

  it("validates the new destination against the source", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 1 }]);
    expect(() =>
      inTx((tx) =>
        transfers.updateDraft(
          tx,
          created.id,
          { version: 1, destinationBaseId: BASE_A },
          commanderAt(BASE_A),
        ),
      ),
    ).toThrow(ValidationError);
  });
});

describe("dispatch", () => {
  it("posts TRANSFER_OUT and reduces source stock", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    const dispatched = dispatch(created.id);

    expect(dispatched.status).toBe("DISPATCHED");
    expect(dispatched.dispatchDate).toBe("2026-12-18");
    expect(dispatched.inTransitQuantity).toBe(4);
    expect(balance(BASE_A)).toEqual({ onHand: 6, assigned: 0 });
    expect(movementCount(created.id)).toBe(1);
    expect(auditActions()).toContain("TRANSFER_DISPATCHED");
    expect(transferStatus(created.id)).toBe("DISPATCHED");
  });

  it("rejects a double dispatch and leaves one movement set", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    dispatch(created.id);

    expect(() => dispatch(created.id)).toThrow(InvalidTransitionError);
    expect(movementCount(created.id)).toBe(1);
    expect(balance(BASE_A)).toEqual({ onHand: 6, assigned: 0 });
  });

  it("rejects insufficient stock, including assigned stock, and rolls back the guard", () => {
    seedStock(BASE_A, 5);
    const tooLarge = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 6 }]);
    expect(() => dispatch(tooLarge.id)).toThrow(InsufficientStockError);
    expect(transferStatus(tooLarge.id)).toBe("DRAFT");
    expect(movementCount(tooLarge.id)).toBe(0);

    inTx((tx) =>
      inventory.allocate(tx, {
        baseId: BASE_A,
        equipmentTypeId: TYPE_Q,
        quantity: 4,
        assignmentItemId: newId(),
        actorId: USER_ID,
      }),
    );
    const assignedBlocked = createTransfer([
      { equipmentTypeId: TYPE_Q, quantity: 2 },
    ]);
    expect(() => dispatch(assignedBlocked.id)).toThrow(InsufficientStockError);
    expect(transferStatus(assignedBlocked.id)).toBe("DRAFT");
  });

  it("rejects a future dispatch date and one before the transfer date", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 1 }]);
    expect(() =>
      dispatch(created.id, commanderAt(BASE_A), {
        dispatchDate: "2026-12-19",
      }),
    ).toThrow(ValidationError);
    expect(() =>
      dispatch(created.id, commanderAt(BASE_A), {
        dispatchDate: "2026-12-17",
      }),
    ).toThrow(ValidationError);
  });

  it("moves serialized assets to IN_TRANSIT", () => {
    const assetIds = seedSerializedStock(BASE_A, 2);
    const created = createTransfer([{ equipmentTypeId: TYPE_S, assetIds }]);
    dispatch(created.id);
    expect(assetIds.map(assetStatus)).toEqual(["IN_TRANSIT", "IN_TRANSIT"]);
    expect(movementCount(created.id)).toBe(2);
  });

  it("rejects dispatch by a destination-only user with 404", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 1 }]);
    expect(() => dispatch(created.id, commanderAt(BASE_B))).toThrow(
      NotFoundError,
    );
  });
});

describe("receive", () => {
  it("posts TRANSFER_IN at the destination and attributes the audit", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    dispatch(created.id);
    const received = receive(created.id, logisticsAt(BASE_B));

    expect(received.status).toBe("RECEIVED");
    expect(received.receiveDate).toBe("2026-12-18");
    expect(received.inTransitQuantity).toBe(0);
    expect(balance(BASE_A)).toEqual({ onHand: 6, assigned: 0 });
    expect(balance(BASE_B)).toEqual({ onHand: 4, assigned: 0 });

    const receipt = getSqlite()
      .prepare(
        "SELECT base_id FROM audit_logs WHERE action = 'TRANSFER_RECEIVED' ORDER BY id DESC LIMIT 1",
      )
      .get() as { base_id: string };
    expect(receipt.base_id).toBe(BASE_B);
  });

  it("rejects wrong-base callers with 404", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 1 }]);
    dispatch(created.id);

    expect(() => receive(created.id, commanderAt(BASE_A))).toThrow(
      NotFoundError,
    );
    expect(() =>
      inTx((tx) => transfers.get(tx, created.id, commanderAt(BASE_C))),
    ).toThrow(NotFoundError);
  });

  it("rejects double receipt, receipt before dispatch and bad dates", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);

    expect(() => receive(created.id)).toThrow(InvalidTransitionError);

    dispatch(created.id);
    expect(() =>
      receive(created.id, commanderAt(BASE_B), {
        receiveDate: "2026-12-17",
      }),
    ).toThrow(ValidationError);

    receive(created.id);
    expect(() => receive(created.id)).toThrow(InvalidTransitionError);
    expect(
      scalar(
        "SELECT count(*) AS value FROM stock_movements WHERE source_type = 'TRANSFER' AND source_id = ? AND kind = 'TRANSFER_IN'",
        created.id,
      ),
    ).toBe(1);
  });

  it("returns serialized assets to IN_STOCK at the destination", () => {
    const assetIds = seedSerializedStock(BASE_A, 2);
    const created = createTransfer([{ equipmentTypeId: TYPE_S, assetIds }]);
    dispatch(created.id);
    receive(created.id, commanderAt(BASE_B));

    expect(assetIds.map(assetStatus)).toEqual(["IN_STOCK", "IN_STOCK"]);
    const locations = getSqlite()
      .prepare("SELECT base_id FROM assets WHERE id IN (?, ?)")
      .all(...assetIds) as Array<{ base_id: string }>;
    expect(locations.map((row) => row.base_id)).toEqual([BASE_B, BASE_B]);
  });
});

describe("cancel", () => {
  it("cancels a draft without stock effects", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    const cancelled = inTx((tx) =>
      transfers.cancel(
        tx,
        created.id,
        { reason: "Wrong destination" },
        commanderAt(BASE_A),
      ),
    );

    expect(cancelled.status).toBe("CANCELLED");
    expect(movementCount(created.id)).toBe(0);
    expect(balance(BASE_A).onHand).toBe(10);
    expect(auditActions()).toContain("TRANSFER_CANCELLED");
  });

  it("rejects cancelling a dispatched transfer", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    dispatch(created.id);
    expect(() =>
      inTx((tx) => transfers.cancel(tx, created.id, {}, commanderAt(BASE_A))),
    ).toThrow(InvalidTransitionError);
  });
});

describe("reverse", () => {
  it("returns stock to the source as Admin and audits the reason", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    dispatch(created.id);
    const reversed = inTx((tx) =>
      transfers.reverse(
        tx,
        created.id,
        { reason: "Shipment refused at destination" },
        adminCtx(),
      ),
    );

    expect(reversed.status).toBe("REVERSED");
    expect(balance(BASE_A)).toEqual({ onHand: 10, assigned: 0 });
    expect(
      scalar(
        "SELECT count(*) AS value FROM stock_movements WHERE source_type = 'TRANSFER' AND source_id = ? AND kind = 'TRANSFER_IN'",
        created.id,
      ),
    ).toBe(1);
    expect(auditActions()).toContain("TRANSFER_REVERSED");
  });

  it("is forbidden for non-Admins and invalid after receipt or a second reverse", () => {
    seedStock(BASE_A, 10);
    const first = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 1 }]);
    dispatch(first.id);
    expect(() =>
      inTx((tx) =>
        transfers.reverse(
          tx,
          first.id,
          { reason: "Not allowed" },
          commanderAt(BASE_A),
        ),
      ),
    ).toThrow(ForbiddenError);
    inTx((tx) =>
      transfers.reverse(
        tx,
        first.id,
        { reason: "Lost in transit" },
        adminCtx(),
      ),
    );
    expect(() =>
      inTx((tx) =>
        transfers.reverse(tx, first.id, { reason: "Again" }, adminCtx()),
      ),
    ).toThrow(InvalidTransitionError);

    const second = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 1 }]);
    dispatch(second.id);
    receive(second.id);
    expect(() =>
      inTx((tx) =>
        transfers.reverse(tx, second.id, { reason: "Too late" }, adminCtx()),
      ),
    ).toThrow(InvalidTransitionError);
  });

  it("returns serialized assets to IN_STOCK at the source", () => {
    const assetIds = seedSerializedStock(BASE_A, 2);
    const created = createTransfer([{ equipmentTypeId: TYPE_S, assetIds }]);
    dispatch(created.id);
    inTx((tx) =>
      transfers.reverse(tx, created.id, { reason: "Refused" }, adminCtx()),
    );

    expect(assetIds.map(assetStatus)).toEqual(["IN_STOCK", "IN_STOCK"]);
    const locations = getSqlite()
      .prepare("SELECT base_id FROM assets WHERE id IN (?, ?)")
      .all(...assetIds) as Array<{ base_id: string }>;
    expect(locations.map((row) => row.base_id)).toEqual([BASE_A, BASE_A]);
  });
});

describe("list", () => {
  function createThree(): void {
    seedStock(BASE_A, 20);
    seedStock(BASE_B, 20);
    seedStock(BASE_C, 20);
    setNow("2026-12-10T09:00:00.000Z");
    createTransfer(
      [{ equipmentTypeId: TYPE_Q, quantity: 1 }],
      commanderAt(BASE_A),
      {
        destinationBaseId: BASE_B,
      },
    );
    setNow("2026-12-11T09:00:00.000Z");
    createTransfer(
      [{ equipmentTypeId: TYPE_Q, quantity: 2 }],
      commanderAt(BASE_B),
      {
        sourceBaseId: BASE_B,
        destinationBaseId: BASE_C,
      },
    );
    setNow("2026-12-12T09:00:00.000Z");
    createTransfer(
      [{ equipmentTypeId: TYPE_Q, quantity: 3 }],
      commanderAt(BASE_C),
      {
        sourceBaseId: BASE_C,
        destinationBaseId: BASE_A,
      },
    );
    setNow("2026-12-18T09:00:00.000Z");
  }

  it("keeps only source-or-destination transfers in scope", () => {
    createThree();
    const page = inTx((tx) => transfers.list(tx, {}, commanderAt(BASE_A)));
    expect(page.meta.total).toBe(2);
    expect(page.items.map((item) => item.sourceBase.id).sort()).toEqual(
      [BASE_A, BASE_C].sort(),
    );

    const outOnly = inTx((tx) =>
      transfers.list(tx, { direction: "out" }, commanderAt(BASE_A)),
    );
    expect(outOnly.items).toHaveLength(1);
    expect(outOnly.items[0]?.sourceBase.id).toBe(BASE_A);

    const inOnly = inTx((tx) =>
      transfers.list(tx, { direction: "in" }, commanderAt(BASE_A)),
    );
    expect(inOnly.items).toHaveLength(1);
    expect(inOnly.items[0]?.destinationBase.id).toBe(BASE_A);

    expect(inTx((tx) => transfers.list(tx, {}, adminCtx())).meta.total).toBe(3);
  });

  it("rejects an out-of-scope baseId filter and honours date, type and paging filters", () => {
    createThree();
    expect(() =>
      inTx((tx) => transfers.list(tx, { baseId: BASE_C }, commanderAt(BASE_A))),
    ).toThrow(NotFoundError);

    const ranged = inTx((tx) =>
      transfers.list(tx, { from: "2026-12-11", to: "2026-12-12" }, adminCtx()),
    );
    expect(ranged.meta.total).toBe(1);
    expect(ranged.items[0]?.totalQuantity).toBe(2);

    const paged = inTx((tx) =>
      transfers.list(tx, { page: 1, pageSize: 2 }, adminCtx()),
    );
    expect(paged.items).toHaveLength(2);
    expect(paged.meta).toMatchObject({ page: 1, pageSize: 2, total: 3 });

    const typed = inTx((tx) =>
      transfers.list(tx, { equipmentTypeId: TYPE_S }, adminCtx()),
    );
    expect(typed.meta.total).toBe(0);
  });

  it("reports the operational DISPATCHED total in meta", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    dispatch(created.id);

    const page = inTx((tx) =>
      transfers.list(tx, { status: "DISPATCHED" }, commanderAt(BASE_A)),
    );
    expect(page.meta.inTransitQuantity).toBe(4);
    expect(page.items[0]?.inTransitQuantity).toBe(4);

    receive(created.id, commanderAt(BASE_B));
    const received = inTx((tx) =>
      transfers.list(tx, { status: "RECEIVED" }, commanderAt(BASE_A)),
    );
    expect(received.meta.inTransitQuantity).toBe(0);
  });
});

describe("in-transit boundary (LLD 04 definition)", () => {
  it("uses the exclusive business-date bound and closes on receipt or reversal", () => {
    seedStock(BASE_A, 20);
    setNow("2026-12-10T09:00:00.000Z");
    const first = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    setNow("2026-12-18T09:00:00.000Z");
    dispatch(first.id, commanderAt(BASE_A), { dispatchDate: "2026-12-15" });

    const asOf = (date: string) =>
      inTx((tx) => readInTransit(inventory, tx, { asOf: date }).totalQty);
    expect(asOf("2026-12-15")).toBe(0);
    expect(asOf("2026-12-16")).toBe(4);

    receive(first.id, commanderAt(BASE_B), { receiveDate: "2026-12-17" });
    expect(asOf("2026-12-17")).toBe(4);
    expect(asOf("2026-12-18")).toBe(0);

    const second = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 3 }]);
    dispatch(second.id);
    // Today's dispatch is excluded at asOf = today (exclusive bound) and
    // included at asOf = tomorrow, matching LLD 04's default.
    expect(asOf("2026-12-18")).toBe(0);
    expect(asOf("2026-12-19")).toBe(3);
    inTx((tx) =>
      transfers.reverse(tx, second.id, { reason: "Lost" }, adminCtx()),
    );
    expect(asOf("2026-12-19")).toBe(0);
  });
});

describe("audit atomicity", () => {
  it("rolls back the status change and movements when the audit write fails", () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    const failing = createTransferService({
      clock,
      inventory,
      audit: {
        record() {
          throw new Error("audit unavailable");
        },
      },
    });

    expect(() =>
      inTx((tx) => failing.dispatch(tx, created.id, {}, commanderAt(BASE_A))),
    ).toThrow("audit unavailable");
    expect(transferStatus(created.id)).toBe("DRAFT");
    expect(movementCount(created.id)).toBe(0);
    expect(balance(BASE_A)).toEqual({ onHand: 10, assigned: 0 });
  });
});

describe("route-level idempotency", () => {
  it("replays a dispatch and rejects key reuse with a different payload", async () => {
    seedStock(BASE_A, 10);
    const created = createTransfer([{ equipmentTypeId: TYPE_Q, quantity: 4 }]);
    const url = `http://localhost:3000/api/v1/transfers/${created.id}/dispatch`;
    const request = (key: string) =>
      new NextRequest(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key,
        },
        body: "{}",
      });
    const run = (key: string, requestBody: unknown) =>
      idempotent(request(key), { userId: ADMIN_ID, requestBody }, (tx) => ({
        status: 200,
        body: transfers.dispatch(tx, created.id, {}, adminCtx()),
      }));

    const first = await run("key-1", {});
    const second = await run("key-1", {});
    expect(first.status).toBe(200);
    expect(second.headers.get("Idempotency-Replayed")).toBe("true");
    expect(movementCount(created.id)).toBe(1);
    expect(
      getSqlite()
        .prepare("SELECT client_operation_id FROM transfers WHERE id = ?")
        .get(created.id),
    ).toEqual({ client_operation_id: null });

    await expect(
      run("key-1", { dispatchDate: "2026-12-17" }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });
});
