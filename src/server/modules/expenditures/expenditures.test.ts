import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  IdempotencyConflictError,
  InsufficientStockError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { getSqlite } from "@/server/db";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import type { AssignmentDto } from "@/server/modules/assignments/types";
import type {
  CreateExpenditureInput,
  ExpenditureDto,
} from "@/server/modules/expenditures/types";
import { idempotent } from "@/server/modules/platform/idempotency/service";
import {
  ACTOR_ID,
  REQUEST_ID,
  authContext,
  countRows,
  createHarness,
  seedSerializedAsset,
  seedStock,
  type Harness,
} from "../../../../tests/helpers/allocations";
import {
  BASE_A,
  BASE_B,
  TYPE_Q,
  TYPE_S,
  resetInventoryDb,
  seedBase,
  seedEquipmentType,
  seedUser,
} from "../../../../tests/helpers/inventory";
import { teardownTestDatabase } from "../../../../tests/helpers/db";

let harness: Harness;
const admin = authContext("ADMIN");
let keyCounter = 0;

function nextKey(): string {
  keyCounter += 1;
  return `expend-key-${keyCounter}`;
}

function expenditureInput(
  overrides: Partial<CreateExpenditureInput> = {},
): CreateExpenditureInput {
  return {
    baseId: BASE_A,
    expendedAt: "2026-12-18",
    reason: "Training consumption",
    items: [{ equipmentTypeId: TYPE_Q, quantity: 4 }],
    ...overrides,
  };
}

function createAssignment(input: {
  baseId?: string;
  equipmentTypeId?: string;
  quantity: number;
}): AssignmentDto {
  const result = withTransaction((tx) =>
    harness.assignments.create(
      tx,
      admin,
      {
        baseId: input.baseId ?? BASE_A,
        assignee: {
          name: "Sgt. A. Mensah",
          serviceNumber: "SN-44821",
          rank: "Sergeant",
          unit: "3rd Signal Battalion",
        },
        assignedAt: "2026-12-18",
        items: [
          {
            equipmentTypeId: input.equipmentTypeId ?? TYPE_Q,
            quantity: input.quantity,
          },
        ],
      },
      { idempotencyKey: nextKey() },
    ),
  );
  return result.body as AssignmentDto;
}

function expend(
  input: CreateExpenditureInput = expenditureInput(),
  ctx = admin,
): { status: 200 | 201 | 204; body: ExpenditureDto | null } {
  return withTransaction((tx) =>
    harness.expenditures.create(tx, ctx, input, {
      idempotencyKey: nextKey(),
    }),
  );
}

function balance(baseId = BASE_A, equipmentTypeId = TYPE_Q) {
  return withReadTransaction((tx) =>
    harness.inventory.getBalance(tx, baseId, equipmentTypeId),
  );
}

function expenditureMovements(): number[] {
  return (
    getSqlite()
      .prepare(
        "SELECT quantity_delta AS delta FROM stock_movements WHERE kind = 'EXPENDITURE' ORDER BY rowid",
      )
      .all() as Array<{ delta: number }>
  ).map((row) => row.delta);
}

function assetStatus(assetId: string): string {
  const row = getSqlite()
    .prepare("SELECT status FROM assets WHERE id = ?")
    .get(assetId) as { status: string };
  return row.status;
}

function request(key: string): NextRequest {
  return new NextRequest("http://localhost:3000/api/v1/expenditures", {
    method: "POST",
    headers: { "idempotency-key": key, "content-type": "application/json" },
  });
}

beforeEach(() => {
  resetInventoryDb();
  seedUser(ACTOR_ID);
  seedBase(BASE_A, "ALPHA");
  seedBase(BASE_B, "BRAVO");
  seedEquipmentType({ id: TYPE_Q, trackingMode: "QUANTITY" });
  seedEquipmentType({ id: TYPE_S, trackingMode: "SERIALIZED" });
  harness = createHarness();
});

afterAll(() => {
  teardownTestDatabase();
});

describe("expenditure from available stock", () => {
  it("reduces on-hand and assigned stays untouched", () => {
    seedStock(harness.inventory, { quantity: 10 });
    createAssignment({ quantity: 2 });

    const result = expend();

    expect(result.status).toBe(201);
    expect(result.body?.items).toHaveLength(1);
    expect(balance()).toMatchObject({
      onHandQty: 6,
      assignedQty: 2,
      availableQty: 4,
    });
    expect(expenditureMovements()).toEqual([-4]);
  });

  it("rejects consumption beyond available stock without writing", () => {
    seedStock(harness.inventory, { quantity: 10 });
    createAssignment({ quantity: 8 });

    expect(() =>
      expend(
        expenditureInput({ items: [{ equipmentTypeId: TYPE_Q, quantity: 5 }] }),
      ),
    ).toThrowError(InsufficientStockError);

    expect(countRows("expenditures")).toBe(0);
    expect(expenditureMovements()).toEqual([]);
    expect(balance()).toMatchObject({ onHandQty: 10, assignedQty: 8 });
  });
});

describe("expenditure of assigned stock", () => {
  it("consumes assigned and on-hand in one CHECK-safe statement", () => {
    seedStock(harness.inventory, { quantity: 5 });
    const assignment = createAssignment({ quantity: 5 });
    const itemId = assignment.items[0]?.id as string;

    const result = expend(
      expenditureInput({
        items: [
          { equipmentTypeId: TYPE_Q, quantity: 5, assignmentItemId: itemId },
        ],
      }),
    );

    expect(result.status).toBe(201);
    expect(balance()).toMatchObject({
      onHandQty: 0,
      assignedQty: 0,
      availableQty: 0,
    });
    // One expend call: no separate release movement and no second consume step.
    expect(expenditureMovements()).toEqual([-5]);
    expect(countRows("stock_movements")).toBe(2); // purchase + expenditure
  });

  it("settles the assignment item and projects the status", async () => {
    seedStock(harness.inventory, { quantity: 10 });
    const assignment = createAssignment({ quantity: 4 });
    const itemId = assignment.items[0]?.id as string;

    expend(
      expenditureInput({
        items: [
          { equipmentTypeId: TYPE_Q, quantity: 2, assignmentItemId: itemId },
        ],
      }),
    );

    const partial = await harness.assignments.getById(admin, assignment.id);
    expect(partial.status).toBe("PARTIALLY_RETURNED");
    expect(partial.items[0]?.expendedQty).toBe(2);
    expect(partial.items[0]?.outstandingQty).toBe(2);

    const assignedAt = withReadTransaction((tx) =>
      harness.assignments.getAssignedAt(tx, {
        baseIds: [BASE_A],
        at: "2026-12-18",
      }),
    );
    expect(assignedAt).toEqual([
      { baseId: BASE_A, equipmentTypeId: TYPE_Q, assignedQty: 2 },
    ]);

    expend(
      expenditureInput({
        items: [
          { equipmentTypeId: TYPE_Q, quantity: 2, assignmentItemId: itemId },
        ],
      }),
    );
    const closed = await harness.assignments.getById(admin, assignment.id);
    expect(closed.status).toBe("RETURNED");
    expect(closed.closedAt).not.toBeNull();
    expect(balance()).toMatchObject({ onHandQty: 6, assignedQty: 0 });
  });

  it("keeps assigned <= on-hand when expending part of a full allocation", () => {
    seedStock(harness.inventory, { quantity: 5 });
    const assignment = createAssignment({ quantity: 5 });
    const itemId = assignment.items[0]?.id as string;

    expend(
      expenditureInput({
        items: [
          { equipmentTypeId: TYPE_Q, quantity: 3, assignmentItemId: itemId },
        ],
      }),
    );

    expect(balance()).toMatchObject({ onHandQty: 2, assignedQty: 2 });
  });

  it("rejects more than the item's outstanding quantity", () => {
    seedStock(harness.inventory, { quantity: 5 });
    const assignment = createAssignment({ quantity: 5 });
    const itemId = assignment.items[0]?.id as string;

    expect(() =>
      expend(
        expenditureInput({
          items: [
            { equipmentTypeId: TYPE_Q, quantity: 6, assignmentItemId: itemId },
          ],
        }),
      ),
    ).toThrowError(InsufficientStockError);

    expect(countRows("expenditures")).toBe(0);
    expect(balance()).toMatchObject({ onHandQty: 5, assignedQty: 5 });
  });
});

describe("mixed and serialized expenditures", () => {
  it("posts one CHECK-safe expend per line for mixed sources", () => {
    seedStock(harness.inventory, { quantity: 10 });
    const assignment = createAssignment({ quantity: 4 });
    const itemId = assignment.items[0]?.id as string;

    expend(
      expenditureInput({
        items: [
          { equipmentTypeId: TYPE_Q, quantity: 3 },
          { equipmentTypeId: TYPE_Q, quantity: 2, assignmentItemId: itemId },
        ],
      }),
    );

    expect(balance()).toMatchObject({
      onHandQty: 5,
      assignedQty: 2,
      availableQty: 3,
    });
    expect(expenditureMovements().sort()).toEqual([-3, -2].sort());
    expect(countRows("expenditure_items")).toBe(2);
  });

  it("drives the serialized lifecycle for available and assigned assets", () => {
    const availableAsset = seedSerializedAsset(harness.inventory);
    seedStock(harness.inventory, {
      equipmentTypeId: TYPE_S,
      serializedAssetId: availableAsset,
    });
    expend(
      expenditureInput({
        items: [
          { equipmentTypeId: TYPE_S, assetId: availableAsset, quantity: 1 },
        ],
      }),
    );
    expect(assetStatus(availableAsset)).toBe("EXPENDED");

    const assignedAsset = seedSerializedAsset(harness.inventory);
    seedStock(harness.inventory, {
      equipmentTypeId: TYPE_S,
      serializedAssetId: assignedAsset,
    });
    const assignment = withTransaction((tx) =>
      harness.assignments.create(
        tx,
        admin,
        {
          baseId: BASE_A,
          assignee: {
            name: "Sgt. B. Owusu",
            serviceNumber: "SN-1",
            rank: "Sergeant",
            unit: "Signals",
          },
          assignedAt: "2026-12-18",
          items: [{ equipmentTypeId: TYPE_S, assetIds: [assignedAsset] }],
        },
        { idempotencyKey: nextKey() },
      ),
    );
    const itemId = (assignment.body as AssignmentDto).items[0]?.id as string;
    expend(
      expenditureInput({
        items: [
          {
            equipmentTypeId: TYPE_S,
            assignmentItemId: itemId,
            quantity: 1,
          },
        ],
      }),
    );

    expect(assetStatus(assignedAsset)).toBe("EXPENDED");
    expect(balance(BASE_A, TYPE_S)).toMatchObject({
      onHandQty: 0,
      assignedQty: 0,
    });
  });

  it("rejects duplicate available lines of one equipment type", () => {
    seedStock(harness.inventory, { quantity: 10 });
    expect(() =>
      expend(
        expenditureInput({
          items: [
            { equipmentTypeId: TYPE_Q, quantity: 1 },
            { equipmentTypeId: TYPE_Q, quantity: 2 },
          ],
        }),
      ),
    ).toThrowError(ValidationError);
  });
});

describe("expenditure authorization and atomicity", () => {
  it("hides another base from a scoped commander", () => {
    seedStock(harness.inventory, { quantity: 10, baseId: BASE_B });

    expect(() =>
      expend(
        expenditureInput({ baseId: BASE_B }),
        authContext("BASE_COMMANDER", [BASE_A]),
      ),
    ).toThrowError(NotFoundError);
  });

  it("rolls back header, items and movements when the audit write fails", () => {
    seedStock(harness.inventory, { quantity: 10 });
    const failing = createHarness({
      audit: {
        record() {
          throw new Error("audit write failed");
        },
      },
    });

    expect(() =>
      withTransaction((tx) =>
        failing.expenditures.create(tx, admin, expenditureInput(), {
          idempotencyKey: nextKey(),
        }),
      ),
    ).toThrowError("audit write failed");

    expect(countRows("expenditures")).toBe(0);
    expect(countRows("expenditure_items")).toBe(0);
    expect(expenditureMovements()).toEqual([]);
    expect(balance()).toMatchObject({ onHandQty: 10, assignedQty: 0 });
  });
});

describe("idempotent expenditure commands", () => {
  it("replays the stored response and rejects key reuse with a new payload", async () => {
    seedStock(harness.inventory, { quantity: 10 });
    const input = expenditureInput();
    const key = "idem-expenditure-1";
    const command = (
      tx: Parameters<Parameters<typeof withTransaction>[0]>[0],
    ) => harness.expenditures.create(tx, admin, input, { idempotencyKey: key });

    const first = await idempotent(
      request(key),
      { userId: ACTOR_ID, requestBody: input, requestId: REQUEST_ID },
      command,
    );
    const replay = await idempotent(
      request(key),
      { userId: ACTOR_ID, requestBody: input, requestId: REQUEST_ID },
      command,
    );

    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.headers.get("Idempotency-Replayed")).toBe("true");
    expect(countRows("expenditures")).toBe(1);
    expect(expenditureMovements()).toEqual([-4]);

    await expect(
      idempotent(
        request(key),
        {
          userId: ACTOR_ID,
          requestBody: { ...input, reason: "different payload" },
          requestId: REQUEST_ID,
        },
        command,
      ),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });
});

describe("expenditure read models", () => {
  it("lists only in-scope expenditures and hides details out of scope", async () => {
    seedStock(harness.inventory, { quantity: 10, baseId: BASE_A });
    seedStock(harness.inventory, { quantity: 10, baseId: BASE_B });
    const own = expend(expenditureInput({ baseId: BASE_A }));
    expend(expenditureInput({ baseId: BASE_B }));

    const commander = authContext("BASE_COMMANDER", [BASE_A]);
    const page = await harness.expenditures.list(commander, {
      page: 1,
      pageSize: 25,
    });
    expect(page.meta.total).toBe(1);
    expect(page.items.map((item) => item.baseId)).toEqual([BASE_A]);
    expect(page.items[0]?.totalQuantity).toBe(4);

    const byType = await harness.expenditures.list(commander, {
      page: 1,
      pageSize: 25,
      equipmentTypeId: TYPE_Q,
    });
    expect(byType.meta.total).toBe(1);
    const byOtherType = await harness.expenditures.list(commander, {
      page: 1,
      pageSize: 25,
      equipmentTypeId: TYPE_S,
    });
    expect(byOtherType.meta.total).toBe(0);
    const bySearch = await harness.expenditures.list(commander, {
      page: 1,
      pageSize: 25,
      q: "Training",
    });
    expect(bySearch.meta.total).toBe(1);

    await expect(
      harness.expenditures.getById(commander, own.body?.id as string),
    ).resolves.toMatchObject({ baseId: BASE_A });
  });
});
