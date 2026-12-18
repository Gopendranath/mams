import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ConflictError,
  InvalidTransitionError,
  ValidationError,
} from "@/lib/errors";
import { getSqlite } from "@/server/db";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import type {
  AssetSnapshot,
  InventoryService,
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

function register(serialNumber: string): AssetSnapshot {
  return withTransaction((tx) =>
    service.registerAsset(tx, {
      equipmentTypeId: TYPE_S,
      serialNumber,
      baseId: BASE_A,
      actorId: USER_ID,
    }),
  );
}

function purchaseAsset(assetId: string, baseId: string = BASE_A): void {
  withTransaction((tx) =>
    service.postMovement(
      tx,
      movementInput({
        baseId,
        equipmentTypeId: TYPE_S,
        assetId,
        quantityDelta: 1,
      }),
    ),
  );
}

function assetOf(assetId: string): AssetSnapshot | null {
  return withReadTransaction((tx) => service.getAsset(tx, assetId));
}

function movementCount(): number {
  return (
    getSqlite().prepare("select count(*) as n from stock_movements").get() as {
      n: number;
    }
  ).n;
}

describe("inventory assets: serialized lifecycle", () => {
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

  it("T16 follows the full lifecycle and keeps IN_TRANSIT at a null base", () => {
    const asset = register("SN-LIFECYCLE");
    expect(asset).toMatchObject({ status: "IN_STOCK", baseId: BASE_A });

    purchaseAsset(asset.id);

    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          equipmentTypeId: TYPE_S,
          assetId: asset.id,
          kind: "TRANSFER_OUT",
          sourceType: "TRANSFER",
          quantityDelta: -1,
          sourceId: "transfer-lc",
          sourceLineId: "tl-lc",
        }),
      ),
    );
    expect(assetOf(asset.id)).toMatchObject({
      status: "IN_TRANSIT",
      baseId: null,
    });

    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          baseId: BASE_B,
          equipmentTypeId: TYPE_S,
          assetId: asset.id,
          kind: "TRANSFER_IN",
          sourceType: "TRANSFER",
          quantityDelta: 1,
          sourceId: "transfer-lc",
          sourceLineId: "tl-lc",
        }),
      ),
    );
    expect(assetOf(asset.id)).toMatchObject({
      status: "IN_STOCK",
      baseId: BASE_B,
    });

    withTransaction((tx) =>
      service.allocate(tx, {
        baseId: BASE_B,
        equipmentTypeId: TYPE_S,
        quantity: 1,
        assignmentItemId: "ai-lc",
        actorId: USER_ID,
        assetIds: [asset.id],
      }),
    );
    expect(assetOf(asset.id)).toMatchObject({
      status: "ASSIGNED",
      baseId: BASE_B,
    });

    withTransaction((tx) =>
      service.release(tx, {
        baseId: BASE_B,
        equipmentTypeId: TYPE_S,
        quantity: 1,
        assignmentItemId: "ai-lc",
        actorId: USER_ID,
        assetIds: [asset.id],
      }),
    );
    expect(assetOf(asset.id)).toMatchObject({
      status: "IN_STOCK",
      baseId: BASE_B,
    });

    withTransaction((tx) =>
      service.expend(tx, {
        baseId: BASE_B,
        equipmentTypeId: TYPE_S,
        quantity: 1,
        expenditureId: "exp-lc",
        sourceLineId: "el-lc",
        actorId: USER_ID,
        occurredAt: "2026-12-18",
        assetIds: [asset.id],
      }),
    );
    expect(assetOf(asset.id)).toMatchObject({
      status: "EXPENDED",
      baseId: BASE_B,
    });
    expect(() =>
      withTransaction((tx) =>
        service.postAdjustment(tx, {
          baseId: BASE_B,
          equipmentTypeId: TYPE_S,
          quantityDelta: -1,
          reason: "Terminal asset must not change",
          actorId: USER_ID,
          assetId: asset.id,
        }),
      ),
    ).toThrowError(ValidationError);
  });

  it("T16 retires a serialized asset through an Admin adjustment", () => {
    const asset = register("SN-RETIRE");
    purchaseAsset(asset.id);

    const result = withTransaction((tx) =>
      service.postAdjustment(tx, {
        baseId: BASE_A,
        equipmentTypeId: TYPE_S,
        quantityDelta: -1,
        reason: "Beyond economical repair",
        actorId: USER_ID,
        occurredAt: "2026-12-18",
        assetId: asset.id,
      }),
    );
    expect(result.balance).toMatchObject({ onHandQty: 0, assignedQty: 0 });
    expect(assetOf(asset.id)?.status).toBe("RETIRED");
    expect(() =>
      withTransaction((tx) =>
        service.postAdjustment(tx, {
          baseId: BASE_A,
          equipmentTypeId: TYPE_S,
          quantityDelta: -1,
          reason: "Retired is terminal",
          actorId: USER_ID,
          assetId: asset.id,
        }),
      ),
    ).toThrowError(ValidationError);
  });

  it("T17 rejects an illegal asset transition and rolls back the movement", () => {
    const first = register("SN-ILLEGAL-1");
    const second = register("SN-ILLEGAL-2");
    purchaseAsset(first.id);
    purchaseAsset(second.id);
    withTransaction((tx) =>
      service.allocate(tx, {
        baseId: BASE_A,
        equipmentTypeId: TYPE_S,
        quantity: 1,
        assignmentItemId: "ai-illegal",
        actorId: USER_ID,
        assetIds: [first.id],
      }),
    );
    const before = movementCount();

    expect(() =>
      withTransaction((tx) =>
        service.postMovement(
          tx,
          movementInput({
            equipmentTypeId: TYPE_S,
            assetId: first.id,
            kind: "TRANSFER_OUT",
            sourceType: "TRANSFER",
            quantityDelta: -1,
            sourceId: "transfer-illegal",
            sourceLineId: "tl-illegal",
          }),
        ),
      ),
    ).toThrowError(InvalidTransitionError);

    expect(movementCount()).toBe(before);
    expect(assetOf(first.id)).toMatchObject({
      status: "ASSIGNED",
      baseId: BASE_A,
    });
  });

  it("T18 enforces the IN_TRANSIT location CHECK", () => {
    const asset = register("SN-LOCATION");
    expect(() =>
      getSqlite()
        .prepare("update assets set status = 'IN_TRANSIT' where id = ?")
        .run(asset.id),
    ).toThrowError(/CHECK/);
    expect(assetOf(asset.id)).toMatchObject({
      status: "IN_STOCK",
      baseId: BASE_A,
    });
  });

  it("T20 rejects a duplicate serial number per equipment type", () => {
    register("SN-DUPLICATE");
    expect(() => register("SN-DUPLICATE")).toThrowError(ConflictError);
  });

  it("restores the serialized asset on transfer reversal", () => {
    const asset = register("SN-REVERSE");
    purchaseAsset(asset.id);
    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          equipmentTypeId: TYPE_S,
          assetId: asset.id,
          kind: "TRANSFER_OUT",
          sourceType: "TRANSFER",
          quantityDelta: -1,
          sourceId: "transfer-rev",
          sourceLineId: "tl-rev",
        }),
      ),
    );
    expect(assetOf(asset.id)?.status).toBe("IN_TRANSIT");

    withTransaction((tx) =>
      service.postMovement(
        tx,
        movementInput({
          equipmentTypeId: TYPE_S,
          assetId: asset.id,
          kind: "TRANSFER_IN",
          sourceType: "TRANSFER",
          quantityDelta: 1,
          sourceId: "transfer-rev",
          sourceLineId: "tl-rev",
        }),
      ),
    );
    expect(assetOf(asset.id)).toMatchObject({
      status: "IN_STOCK",
      baseId: BASE_A,
    });
    expect(withReadTransaction((tx) => service.getInTransit(tx)).totalQty).toBe(
      0,
    );
  });

  it("requires assetIds to match the serialized quantity", () => {
    const asset = register("SN-ALLOC");
    purchaseAsset(asset.id);
    expect(() =>
      withTransaction((tx) =>
        service.allocate(tx, {
          baseId: BASE_A,
          equipmentTypeId: TYPE_S,
          quantity: 1,
          assignmentItemId: "ai-mismatch",
          actorId: USER_ID,
        }),
      ),
    ).toThrowError(ValidationError);
  });
});
