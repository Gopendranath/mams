import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ConflictError,
  ForbiddenError,
  InsufficientStockError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import { getSqlite } from "@/server/db";
import {
  requireBaseScope,
  requirePermission,
  type AuthContext,
} from "@/server/modules/inventory/ports";
import type {
  AllocationInput,
  BalanceSnapshot,
  ExpendInput,
  InventoryService,
  AdjustmentInput,
} from "@/server/modules/inventory/types";
import {
  BASE_A,
  BASE_B,
  TYPE_Q,
  TYPE_S,
  USER_ID,
  createTestInventory,
  movementInput,
  resetInventoryDb,
  seedBase,
  seedEquipmentType,
  seedUser,
} from "../../../../tests/helpers/inventory";
import { teardownTestDatabase } from "../../../../tests/helpers/db";

let service: InventoryService;

function movementCount(): number {
  return (
    getSqlite().prepare("select count(*) as n from stock_movements").get() as {
      n: number;
    }
  ).n;
}

function balanceOf(
  baseId: string = BASE_A,
  equipmentTypeId: string = TYPE_Q,
): BalanceSnapshot {
  return withReadTransaction((tx) =>
    service.getBalance(tx, baseId, equipmentTypeId),
  );
}

function allocation(
  quantity: number,
  overrides: Partial<AllocationInput> = {},
): AllocationInput {
  return {
    baseId: BASE_A,
    equipmentTypeId: TYPE_Q,
    quantity,
    assignmentItemId: "ai-1",
    actorId: USER_ID,
    ...overrides,
  };
}

function expenditure(
  quantity: number,
  fromAssignedQty = 0,
  overrides: Partial<ExpendInput> = {},
): ExpendInput {
  return {
    baseId: BASE_A,
    equipmentTypeId: TYPE_Q,
    quantity,
    fromAssignedQty,
    expenditureId: "exp-1",
    sourceLineId: "exp-line-1",
    actorId: USER_ID,
    occurredAt: "2026-12-18",
    ...overrides,
  };
}

function adjustment(
  quantityDelta: number,
  overrides: Partial<AdjustmentInput> = {},
): AdjustmentInput {
  return {
    baseId: BASE_A,
    equipmentTypeId: TYPE_Q,
    quantityDelta,
    reason: "Damaged rounds destroyed during inspection",
    actorId: USER_ID,
    occurredAt: "2026-12-18",
    ...overrides,
  };
}

function purchase(quantity: number): void {
  withTransaction((tx) =>
    service.postMovement(tx, movementInput({ quantityDelta: quantity })),
  );
}

describe("inventory service: movements and balances", () => {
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

  it("T1 posts a purchase and projects on-hand", () => {
    const result = withTransaction((tx) =>
      service.postMovement(tx, movementInput()),
    );
    expect(result.balance).toMatchObject({
      baseId: BASE_A,
      equipmentTypeId: TYPE_Q,
      onHandQty: 10,
      assignedQty: 0,
      availableQty: 10,
    });
    expect(movementCount()).toBe(1);
    expect(balanceOf()).toMatchObject({ onHandQty: 10, availableQty: 10 });
  });

  it("T2 rejects a duplicate movement and keeps the balance", () => {
    purchase(10);
    expect(() =>
      withTransaction((tx) => service.postMovement(tx, movementInput())),
    ).toThrowError(ConflictError);
    expect(movementCount()).toBe(1);
    expect(balanceOf().onHandQty).toBe(10);
  });

  it("T3 rejects the same movement identity with a different payload", () => {
    purchase(10);
    expect(() =>
      withTransaction((tx) =>
        service.postMovement(tx, movementInput({ quantityDelta: 5 })),
      ),
    ).toThrowError(ConflictError);
    expect(movementCount()).toBe(1);
    expect(balanceOf().onHandQty).toBe(10);
  });

  it("T4 rejects a dispatch larger than on-hand", () => {
    purchase(5);
    expect(() =>
      withTransaction((tx) =>
        service.postMovement(
          tx,
          movementInput({
            kind: "TRANSFER_OUT",
            sourceType: "TRANSFER",
            quantityDelta: -10,
            sourceId: "transfer-1",
            sourceLineId: "tl-1",
          }),
        ),
      ),
    ).toThrowError(InsufficientStockError);
    expect(movementCount()).toBe(1);
    expect(balanceOf().onHandQty).toBe(5);
  });

  it("T5 treats assigned stock as unavailable", () => {
    purchase(10);
    withTransaction((tx) => service.allocate(tx, allocation(4)));
    expect(() =>
      withTransaction((tx) =>
        service.postMovement(
          tx,
          movementInput({
            kind: "TRANSFER_OUT",
            sourceType: "TRANSFER",
            quantityDelta: -7,
            sourceId: "transfer-1",
            sourceLineId: "tl-1",
          }),
        ),
      ),
    ).toThrowError(InsufficientStockError);
    expect(balanceOf()).toMatchObject({ onHandQty: 10, assignedQty: 4 });
  });

  it("T6 limits allocation to available stock", () => {
    purchase(5);
    const first = withTransaction((tx) => service.allocate(tx, allocation(5)));
    expect(first.assignedQty).toBe(5);
    expect(() =>
      withTransaction((tx) => service.allocate(tx, allocation(1))),
    ).toThrowError(InsufficientStockError);
  });

  it("T7 rejects releasing more than assigned", () => {
    purchase(5);
    withTransaction((tx) => service.allocate(tx, allocation(3)));
    expect(() =>
      withTransaction((tx) =>
        service.release(tx, {
          baseId: BASE_A,
          equipmentTypeId: TYPE_Q,
          quantity: 4,
          assignmentItemId: "ai-1",
          actorId: USER_ID,
        }),
      ),
    ).toThrowError(ConflictError);
    expect(balanceOf().assignedQty).toBe(3);
  });

  it("T8 expends from available stock", () => {
    purchase(10);
    withTransaction((tx) => service.allocate(tx, allocation(2)));
    withTransaction((tx) => service.expend(tx, expenditure(8)));
    expect(balanceOf()).toMatchObject({
      onHandQty: 2,
      assignedQty: 2,
      availableQty: 0,
    });
  });

  it("T9 expends from assigned stock in one statement", () => {
    purchase(5);
    withTransaction((tx) => service.allocate(tx, allocation(5)));
    withTransaction((tx) => service.expend(tx, expenditure(3, 3)));
    expect(balanceOf()).toMatchObject({
      onHandQty: 2,
      assignedQty: 2,
      availableQty: 0,
    });
  });

  it("T10 rejects an expenditure that overdraws available stock", () => {
    purchase(5);
    withTransaction((tx) => service.allocate(tx, allocation(5)));
    expect(() =>
      withTransaction((tx) => service.expend(tx, expenditure(3, 1))),
    ).toThrowError(InsufficientStockError);
    expect(balanceOf()).toMatchObject({ onHandQty: 5, assignedQty: 5 });
  });

  it("T11 rejects a negative adjustment below assigned stock", () => {
    purchase(10);
    withTransaction((tx) => service.allocate(tx, allocation(8)));
    expect(() =>
      withTransaction((tx) => service.postAdjustment(tx, adjustment(-5))),
    ).toThrowError(InsufficientStockError);
    expect(balanceOf()).toMatchObject({ onHandQty: 10, assignedQty: 8 });
  });

  it("T12 allows a negative adjustment down to the assigned floor", () => {
    purchase(10);
    withTransaction((tx) => service.allocate(tx, allocation(8)));
    const result = withTransaction((tx) =>
      service.postAdjustment(tx, adjustment(-2)),
    );
    expect(result.balance).toMatchObject({ onHandQty: 8, assignedQty: 8 });
  });

  it("T13 conserves stock through dispatch and receipt", () => {
    purchase(10);
    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          kind: "TRANSFER_OUT",
          sourceType: "TRANSFER",
          quantityDelta: -4,
          sourceId: "transfer-1",
          sourceLineId: "tl-1",
        }),
      ),
    );
    const transit = withReadTransaction((tx) => service.getInTransit(tx));
    expect(transit.totalQty).toBe(4);
    expect(transit.rows[0]).toMatchObject({
      transferId: "transfer-1",
      sourceBaseId: BASE_A,
      equipmentTypeId: TYPE_Q,
      outstandingQty: 4,
    });
    expect(balanceOf().onHandQty + transit.totalQty).toBe(10);

    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          baseId: BASE_B,
          kind: "TRANSFER_IN",
          sourceType: "TRANSFER",
          quantityDelta: 4,
          sourceId: "transfer-1",
          sourceLineId: "tl-1",
        }),
      ),
    );
    expect(withReadTransaction((tx) => service.getInTransit(tx)).totalQty).toBe(
      0,
    );
    expect(balanceOf().onHandQty).toBe(6);
    expect(balanceOf(BASE_B).onHandQty).toBe(4);
  });

  it("T14 reverses a dispatch back to the source base", () => {
    purchase(10);
    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          kind: "TRANSFER_OUT",
          sourceType: "TRANSFER",
          quantityDelta: -4,
          sourceId: "transfer-2",
          sourceLineId: "tl-2",
        }),
      ),
    );
    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          kind: "TRANSFER_IN",
          sourceType: "TRANSFER",
          quantityDelta: 4,
          sourceId: "transfer-2",
          sourceLineId: "tl-2",
        }),
      ),
    );
    expect(withReadTransaction((tx) => service.getInTransit(tx)).totalQty).toBe(
      0,
    );
    expect(balanceOf().onHandQty).toBe(10);
  });

  it("T21 enforces tracking mode against assetId", () => {
    expect(() =>
      withTransaction((tx) =>
        service.postMovement(
          tx,
          movementInput({ assetId: "01930000-0000-7000-8000-000000000099" }),
        ),
      ),
    ).toThrowError(ValidationError);

    expect(() =>
      withTransaction((tx) =>
        service.postMovement(
          tx,
          movementInput({ equipmentTypeId: TYPE_S, assetId: null }),
        ),
      ),
    ).toThrowError(ValidationError);
    expect(movementCount()).toBe(0);
  });

  it("T26 rejects a serialized expenditure whose assigned count is wrong", () => {
    const asset = withTransaction((tx) =>
      service.registerAsset(tx, {
        equipmentTypeId: TYPE_S,
        serialNumber: "SN-1",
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
    withTransaction((tx) =>
      service.allocate(
        tx,
        allocation(1, { equipmentTypeId: TYPE_S, assetIds: [asset.id] }),
      ),
    );

    expect(() =>
      withTransaction((tx) =>
        service.expend(
          tx,
          expenditure(1, 0, {
            equipmentTypeId: TYPE_S,
            assetIds: [asset.id],
          }),
        ),
      ),
    ).toThrowError(ValidationError);

    expect(balanceOf(BASE_A, TYPE_S)).toMatchObject({
      onHandQty: 1,
      assignedQty: 1,
    });
    expect(
      withReadTransaction((tx) => service.getAsset(tx, asset.id))?.status,
    ).toBe("ASSIGNED");
  });

  it("validates adjustment input and permissions", () => {
    purchase(5);
    expect(() =>
      withTransaction((tx) =>
        service.postAdjustment(
          tx,
          adjustment(-1, { occurredAt: "2026-12-19" }),
        ),
      ),
    ).toThrowError(ValidationError);
    expect(() =>
      withTransaction((tx) =>
        service.postAdjustment(tx, adjustment(1, { equipmentTypeId: TYPE_S })),
      ),
    ).toThrowError(ValidationError);
    expect(() =>
      withTransaction((tx) =>
        service.postAdjustment(
          tx,
          adjustment(-1, { assetId: "01930000-0000-7000-8000-000000000099" }),
        ),
      ),
    ).toThrowError(ValidationError);

    const admin: AuthContext = {
      user: { id: USER_ID, role: "ADMIN" },
      scope: { kind: "all" },
      requestId: "req_test",
    };
    const commander: AuthContext = {
      user: { id: USER_ID, role: "BASE_COMMANDER" },
      scope: { kind: "bases", baseIds: new Set([BASE_A]) },
      requestId: "req_test",
    };
    expect(() => requirePermission(admin, "inventory:adjust")).not.toThrow();
    expect(() => requirePermission(commander, "inventory:adjust")).toThrowError(
      ForbiddenError,
    );
    expect(() => requireBaseScope(commander, BASE_A)).not.toThrow();
    expect(() => requireBaseScope(commander, BASE_B)).toThrowError(
      NotFoundError,
    );
  });
});
