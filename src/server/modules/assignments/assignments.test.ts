import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ConflictError,
  ForbiddenError,
  IdempotencyConflictError,
  InsufficientStockError,
  InvalidTransitionError,
  NotFoundError,
} from "@/lib/errors";
import { getSqlite } from "@/server/db";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import { projectAssignmentStatus } from "@/server/modules/assignments/status";
import type {
  AssignmentDto,
  CreateAssignmentInput,
} from "@/server/modules/assignments/types";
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
  return `key-${keyCounter}`;
}

function assignmentInput(
  overrides: Partial<CreateAssignmentInput> = {},
): CreateAssignmentInput {
  return {
    baseId: BASE_A,
    assignee: {
      name: "Sgt. A. Mensah",
      serviceNumber: "SN-44821",
      rank: "Sergeant",
      unit: "3rd Signal Battalion",
    },
    assignedAt: "2026-12-18",
    items: [{ equipmentTypeId: TYPE_Q, quantity: 4 }],
    ...overrides,
  };
}

function createAssignment(
  input: CreateAssignmentInput = assignmentInput(),
  ctx = admin,
): { status: 200 | 201 | 204; body: AssignmentDto | null } {
  return withTransaction((tx) =>
    harness.assignments.create(tx, ctx, input, { idempotencyKey: nextKey() }),
  );
}

function returnAssignment(
  assignmentId: string,
  items: Array<{ assignmentItemId: string; quantity: number }>,
  ctx = admin,
): { status: 200 | 201 | 204; body: AssignmentDto | null } {
  return withTransaction((tx) =>
    harness.assignments.returnItems(
      tx,
      ctx,
      assignmentId,
      { items },
      { idempotencyKey: nextKey() },
    ),
  );
}

function balance(baseId = BASE_A, equipmentTypeId = TYPE_Q) {
  return withReadTransaction((tx) =>
    harness.inventory.getBalance(tx, baseId, equipmentTypeId),
  );
}

function assetStatus(assetId: string): string {
  const row = getSqlite()
    .prepare("SELECT status FROM assets WHERE id = ?")
    .get(assetId) as { status: string };
  return row.status;
}

function request(key: string): NextRequest {
  return new NextRequest("http://localhost:3000/api/v1/assignments", {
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

describe("projectAssignmentStatus", () => {
  it("stays OPEN while nothing is settled", () => {
    expect(
      projectAssignmentStatus([
        { quantity: 4, returnedQty: 0, expendedQty: 0 },
      ]),
    ).toEqual({ status: "OPEN", allSettled: false });
  });

  it("is PARTIALLY_RETURNED when some quantity is settled", () => {
    expect(
      projectAssignmentStatus([
        { quantity: 4, returnedQty: 1, expendedQty: 0 },
        { quantity: 2, returnedQty: 0, expendedQty: 0 },
      ]),
    ).toEqual({ status: "PARTIALLY_RETURNED", allSettled: false });
  });

  it("is RETURNED when every item is settled", () => {
    expect(
      projectAssignmentStatus([
        { quantity: 4, returnedQty: 1, expendedQty: 3 },
        { quantity: 2, returnedQty: 2, expendedQty: 0 },
      ]),
    ).toEqual({ status: "RETURNED", allSettled: true });
  });
});

describe("assignment creation", () => {
  it("allocates without touching on-hand or the ledger", () => {
    seedStock(harness.inventory, { quantity: 10 });

    const result = createAssignment();

    expect(result.status).toBe(201);
    expect(result.body?.status).toBe("OPEN");
    expect(balance()).toMatchObject({
      onHandQty: 10,
      assignedQty: 4,
      availableQty: 6,
    });
    expect(countRows("stock_movements")).toBe(1); // the seeding purchase only
    expect(harness.auditEvents.map((event) => event.action)).toEqual([
      "ASSIGNMENT_CREATED",
    ]);
  });

  it("rejects over-assignment and rolls the whole command back", () => {
    seedStock(harness.inventory, { quantity: 10 });
    createAssignment(
      assignmentInput({ items: [{ equipmentTypeId: TYPE_Q, quantity: 8 }] }),
    );

    expect(() =>
      createAssignment(
        assignmentInput({ items: [{ equipmentTypeId: TYPE_Q, quantity: 3 }] }),
      ),
    ).toThrowError(InsufficientStockError);

    expect(countRows("assignments")).toBe(1);
    expect(balance().assignedQty).toBe(8);
    expect(harness.auditEvents).toHaveLength(1);
  });

  it("denies a Logistics Officer (permission) and a foreign base (scope)", () => {
    seedStock(harness.inventory, { quantity: 10, baseId: BASE_A });
    seedStock(harness.inventory, { quantity: 10, baseId: BASE_B });

    expect(() =>
      createAssignment(
        assignmentInput(),
        authContext("LOGISTICS_OFFICER", [BASE_A]),
      ),
    ).toThrowError(ForbiddenError);

    expect(() =>
      createAssignment(
        assignmentInput({ baseId: BASE_B }),
        authContext("BASE_COMMANDER", [BASE_A]),
      ),
    ).toThrowError(NotFoundError);
  });

  it("rejects future business dates and mismatched item shapes", () => {
    seedStock(harness.inventory, { quantity: 10 });

    expect(() =>
      createAssignment(assignmentInput({ assignedAt: "2026-12-19" })),
    ).toThrowError("assignedAt must not be in the future.");

    expect(() =>
      createAssignment(
        assignmentInput({ items: [{ equipmentTypeId: TYPE_S, quantity: 1 }] }),
      ),
    ).toThrowError("Serialized equipment requires assetIds.");
  });
});

describe("assignment returns", () => {
  it("records partial then full returns as append-only events", () => {
    seedStock(harness.inventory, { quantity: 10 });
    const created = createAssignment(
      assignmentInput({ items: [{ equipmentTypeId: TYPE_Q, quantity: 10 }] }),
    );
    const itemId = created.body?.items[0]?.id as string;

    const partial = returnAssignment(created.body?.id as string, [
      { assignmentItemId: itemId, quantity: 3 },
    ]);
    expect(partial.body?.status).toBe("PARTIALLY_RETURNED");
    expect(partial.body?.items[0]?.returnedQty).toBe(3);
    expect(partial.body?.returns).toHaveLength(1);
    expect(balance()).toMatchObject({
      onHandQty: 10,
      assignedQty: 7,
      availableQty: 3,
    });

    const full = returnAssignment(created.body?.id as string, [
      { assignmentItemId: itemId, quantity: 7 },
    ]);
    expect(full.body?.status).toBe("RETURNED");
    expect(full.body?.closedAt).not.toBeNull();
    expect(full.body?.returns).toHaveLength(2);
    expect(balance()).toMatchObject({ onHandQty: 10, assignedQty: 0 });
    expect(countRows("stock_movements")).toBe(1);
  });

  it("rejects an over-return and keeps the first event", () => {
    seedStock(harness.inventory, { quantity: 10 });
    const created = createAssignment(
      assignmentInput({ items: [{ equipmentTypeId: TYPE_Q, quantity: 10 }] }),
    );
    const itemId = created.body?.items[0]?.id as string;
    returnAssignment(created.body?.id as string, [
      { assignmentItemId: itemId, quantity: 4 },
    ]);

    expect(() =>
      returnAssignment(created.body?.id as string, [
        { assignmentItemId: itemId, quantity: 7 },
      ]),
    ).toThrowError(ConflictError);

    expect(countRows("assignment_returns")).toBe(1);
    expect(balance().assignedQty).toBe(6);
  });

  it("rejects a return on a RETURNED assignment", () => {
    seedStock(harness.inventory, { quantity: 4 });
    const created = createAssignment();
    const itemId = created.body?.items[0]?.id as string;
    returnAssignment(created.body?.id as string, [
      { assignmentItemId: itemId, quantity: 4 },
    ]);

    expect(() =>
      returnAssignment(created.body?.id as string, [
        { assignmentItemId: itemId, quantity: 1 },
      ]),
    ).toThrowError(InvalidTransitionError);
  });

  it("hides another base's assignment as 404 for the return pre-check", async () => {
    seedStock(harness.inventory, { quantity: 4, baseId: BASE_B });
    const created = createAssignment(assignmentInput({ baseId: BASE_B }));
    const commanderA = authContext("BASE_COMMANDER", [BASE_A]);

    expect(() =>
      harness.assignments.assertInScope(commanderA, created.body?.id as string),
    ).toThrowError(NotFoundError);
    await expect(
      harness.assignments.getById(commanderA, created.body?.id as string),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("serialized assignments", () => {
  it("moves one asset IN_STOCK → ASSIGNED → IN_STOCK without movements", () => {
    const assetId = seedSerializedAsset(harness.inventory);
    seedStock(harness.inventory, {
      equipmentTypeId: TYPE_S,
      serializedAssetId: assetId,
    });

    const created = createAssignment(
      assignmentInput({
        items: [{ equipmentTypeId: TYPE_S, assetIds: [assetId] }],
      }),
    );
    expect(created.body?.items).toHaveLength(1);
    expect(assetStatus(assetId)).toBe("ASSIGNED");
    expect(balance(BASE_A, TYPE_S)).toMatchObject({
      onHandQty: 1,
      assignedQty: 1,
    });

    returnAssignment(created.body?.id as string, [
      { assignmentItemId: created.body?.items[0]?.id as string, quantity: 1 },
    ]);

    expect(assetStatus(assetId)).toBe("IN_STOCK");
    expect(balance(BASE_A, TYPE_S)).toMatchObject({
      onHandQty: 1,
      assignedQty: 0,
    });
    const kinds = getSqlite()
      .prepare(
        "SELECT kind FROM stock_movements WHERE asset_id = ? ORDER BY rowid",
      )
      .all(assetId) as Array<{ kind: string }>;
    expect(kinds.map((row) => row.kind)).toEqual(["PURCHASE"]);
  });
});

describe("idempotent assignment commands", () => {
  it("replays the stored response and rejects key reuse with a new payload", async () => {
    seedStock(harness.inventory, { quantity: 10 });
    const input = assignmentInput();
    const key = "idem-assignment-1";
    const command = (
      tx: Parameters<Parameters<typeof withTransaction>[0]>[0],
    ) => harness.assignments.create(tx, admin, input, { idempotencyKey: key });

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
    expect(countRows("assignments")).toBe(1);

    await expect(
      idempotent(
        request(key),
        {
          userId: ACTOR_ID,
          requestBody: { ...input, notes: "different payload" },
          requestId: REQUEST_ID,
        },
        command,
      ),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("rolls back the assignment when the audit write fails", () => {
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
        failing.assignments.create(tx, admin, assignmentInput(), {
          idempotencyKey: nextKey(),
        }),
      ),
    ).toThrowError("audit write failed");

    expect(countRows("assignments")).toBe(0);
    expect(balance()).toMatchObject({ assignedQty: 0, onHandQty: 10 });
  });
});

describe("assignment read models", () => {
  it("reports outstanding totals and historical assigned quantity", () => {
    seedStock(harness.inventory, { quantity: 10 });
    const created = createAssignment(
      assignmentInput({ items: [{ equipmentTypeId: TYPE_Q, quantity: 4 }] }),
    );
    returnAssignment(created.body?.id as string, [
      { assignmentItemId: created.body?.items[0]?.id as string, quantity: 1 },
    ]);

    const outstanding = withReadTransaction((tx) =>
      harness.assignments.getOutstandingTotals(tx, {}),
    );
    expect(outstanding).toEqual([
      { baseId: BASE_A, equipmentTypeId: TYPE_Q, outstandingQty: 3 },
    ]);

    const atToday = withReadTransaction((tx) =>
      harness.assignments.getAssignedAt(tx, {
        baseIds: [BASE_A],
        at: "2026-12-18",
      }),
    );
    expect(atToday).toEqual([
      { baseId: BASE_A, equipmentTypeId: TYPE_Q, assignedQty: 3 },
    ]);

    const beforeAssignment = withReadTransaction((tx) =>
      harness.assignments.getAssignedAt(tx, {
        baseIds: [BASE_A],
        at: "2026-12-17",
      }),
    );
    expect(beforeAssignment).toEqual([]);
  });

  it("filters lists by base scope in SQL", async () => {
    seedStock(harness.inventory, { quantity: 10, baseId: BASE_A });
    seedStock(harness.inventory, { quantity: 10, baseId: BASE_B });
    createAssignment(assignmentInput({ baseId: BASE_A }));
    createAssignment(assignmentInput({ baseId: BASE_B }));

    const page = await harness.assignments.list(
      authContext("BASE_COMMANDER", [BASE_A]),
      { page: 1, pageSize: 25 },
    );

    expect(page.meta.total).toBe(1);
    expect(page.items.map((item) => item.baseId)).toEqual([BASE_A]);
    expect(page.items[0]?.outstandingQty).toBe(4);
  });
});
