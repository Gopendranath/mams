import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ConflictError,
  IdempotencyConflictError,
  InternalError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import type { AuthContext } from "@/server/authorization/types";
import { getSqlite } from "@/server/db";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import { auditService } from "@/server/modules/audit/audit.service";
import { createInventoryService } from "@/server/modules/inventory/service";
import type { InventoryService } from "@/server/modules/inventory/types";
import { idempotent } from "@/server/modules/platform/idempotency/service";
import { teardownTestDatabase } from "../../../../tests/helpers/db";
import {
  BASE_A,
  BASE_B,
  TYPE_Q,
  TYPE_S,
  USER_ID,
  fixedClock,
  resetInventoryDb,
  seedBase,
  seedEquipmentType,
  seedUser,
} from "../../../../tests/helpers/inventory";
import { catalogReader } from "./catalog";
import { createPurchaseSchema, purchasesQuerySchema } from "./schema";
import { createPurchaseService } from "./service";
import type {
  CreatePurchaseInput,
  PurchaseRequestMeta,
  PurchaseService,
} from "./types";

const BASE_INACTIVE = "01930000-0000-7000-8000-0000000000a3";
const TYPE_INACTIVE = "01930000-0000-7000-8000-0000000000c3";
const TYPE_OTHER_Q = "01930000-0000-7000-8000-0000000000c4";

const clock = fixedClock("2026-12-18T09:00:00.000Z");

let service: PurchaseService;
let inventoryService: InventoryService;

function adminAuth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    user: {
      id: USER_ID,
      email: `${USER_ID}@example.test`,
      name: "Test User",
      role: "ADMIN",
      isActive: true,
    },
    scope: { kind: "all" },
    requestId: "req_test_0000000000000000000000000000",
    ipAddress: null,
    userAgent: null,
    ...overrides,
  };
}

function scopedAuth(baseIds: string[]): AuthContext {
  return adminAuth({
    user: {
      id: USER_ID,
      email: `${USER_ID}@example.test`,
      name: "Commander",
      role: "BASE_COMMANDER",
      isActive: true,
    },
    scope: { kind: "bases", baseIds: new Set(baseIds) },
  });
}

function requestMeta(
  overrides: Partial<PurchaseRequestMeta> = {},
): PurchaseRequestMeta {
  return {
    requestId: "req_test_0000000000000000000000000000",
    ipAddress: "203.0.113.7",
    userAgent: "vitest",
    ...overrides,
  };
}

function purchaseInput(
  overrides: Partial<CreatePurchaseInput> = {},
): CreatePurchaseInput {
  return {
    baseId: BASE_A,
    purchaseDate: "2026-12-10",
    reference: "PO-2026-0142",
    items: [{ equipmentTypeId: TYPE_Q, quantity: 5 }],
    ...overrides,
  };
}

function post(
  input: CreatePurchaseInput = purchaseInput(),
  key = "key-1",
  auth: AuthContext = adminAuth(),
  target: PurchaseService = service,
) {
  return withTransaction((tx) =>
    target.create(tx, input, auth, key, requestMeta()),
  );
}

function count(table: string): number {
  const row = getSqlite()
    .prepare(`select count(*) as n from ${table}`)
    .get() as { n: number };
  return row.n;
}

function balanceOf(baseId: string, equipmentTypeId: string) {
  return withReadTransaction((tx) =>
    inventoryService.getBalance(tx, baseId, equipmentTypeId),
  );
}

function idempotentRequest(key: string): NextRequest {
  return new NextRequest("http://localhost:3000/api/v1/purchases", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
    },
    body: JSON.stringify({ placeholder: true }),
  });
}

async function postIdempotent(
  input: CreatePurchaseInput,
  key: string,
  auth: AuthContext = adminAuth(),
): Promise<Response> {
  return idempotent(
    idempotentRequest(key),
    { userId: auth.user.id, requestBody: input, requestId: "req_idem" },
    (tx) => ({
      status: 201,
      body: service.create(tx, input, auth, key, requestMeta()),
    }),
  );
}

function listPurchases(
  query: Parameters<PurchaseService["list"]>[1],
  auth: AuthContext = adminAuth(),
) {
  return withReadTransaction((tx) => service.list(tx, query, auth));
}

function detail(id: string, auth: AuthContext = adminAuth()) {
  return withReadTransaction((tx) => service.getById(tx, id, auth));
}

describe("purchases", () => {
  beforeEach(() => {
    resetInventoryDb();
    seedUser();
    seedBase(BASE_A, "ALPHA");
    seedBase(BASE_B, "BRAVO");
    seedBase(BASE_INACTIVE, "CHARLIE", false);
    seedEquipmentType({ id: TYPE_Q, trackingMode: "QUANTITY" });
    seedEquipmentType({ id: TYPE_S, trackingMode: "SERIALIZED" });
    seedEquipmentType({ id: TYPE_OTHER_Q, trackingMode: "QUANTITY" });
    inventoryService = createInventoryService({ clock, audit: auditService });
    service = createPurchaseService({
      clock,
      inventory: inventoryService,
      audit: auditService,
      catalog: catalogReader,
    });
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  describe("posting", () => {
    it("posts a multiline purchase with movements, balances, assets and one audit row", () => {
      const result = post(
        purchaseInput({
          items: [
            { equipmentTypeId: TYPE_Q, quantity: 5 },
            { equipmentTypeId: TYPE_S, assetSerialNumbers: ["SN-1", "SN-2"] },
          ],
        }),
      );

      expect(result.status).toBe("RECORDED");
      expect(result.base).toEqual({
        id: BASE_A,
        code: "ALPHA",
        name: "Base ALPHA",
      });
      expect(result.items.map((item) => item.lineNo)).toEqual([1, 2]);
      expect(
        result.items[1]?.assets?.map((asset) => asset.serialNumber),
      ).toEqual(["SN-1", "SN-2"]);

      expect(count("purchases")).toBe(1);
      expect(count("purchase_items")).toBe(2);
      expect(count("stock_movements")).toBe(3);
      expect(count("assets")).toBe(2);
      expect(count("audit_logs")).toBe(1);

      expect(balanceOf(BASE_A, TYPE_Q)).toMatchObject({
        onHandQty: 5,
        assignedQty: 0,
        availableQty: 5,
      });
      expect(balanceOf(BASE_A, TYPE_S)).toMatchObject({
        onHandQty: 2,
        assignedQty: 0,
        availableQty: 2,
      });

      const movements = getSqlite()
        .prepare(
          "select source_type, source_id, source_line_id, occurred_at, asset_id, quantity_delta from stock_movements order by quantity_delta desc",
        )
        .all() as Array<{
        source_type: string;
        source_id: string;
        source_line_id: string;
        occurred_at: string;
        asset_id: string | null;
        quantity_delta: number;
      }>;
      expect(movements).toHaveLength(3);
      for (const movement of movements) {
        expect(movement.source_type).toBe("PURCHASE");
        expect(movement.source_id).toBe(result.id);
        expect(movement.occurred_at).toBe("2026-12-10");
      }
      expect(movements[0]).toMatchObject({
        quantity_delta: 5,
        asset_id: null,
        source_line_id: result.items[0]?.id,
      });
      expect(
        movements.filter((movement) => movement.asset_id !== null),
      ).toHaveLength(2);

      const serializedItem = getSqlite()
        .prepare("select asset_ids_json from purchase_items where id = ?")
        .get(result.items[1]?.id) as { asset_ids_json: string };
      expect(JSON.parse(serializedItem.asset_ids_json)).toHaveLength(2);

      const audit = getSqlite()
        .prepare(
          "select action, entity_type, entity_id, base_id, correlation_id, actor_id from audit_logs",
        )
        .get() as Record<string, string>;
      expect(audit).toMatchObject({
        action: "PURCHASE_CREATED",
        entity_type: "PURCHASE",
        entity_id: result.id,
        base_id: BASE_A,
        correlation_id: requestMeta().requestId,
        actor_id: USER_ID,
      });

      const assets = getSqlite()
        .prepare("select status, base_id from assets")
        .all() as Array<{ status: string; base_id: string }>;
      expect(assets).toEqual([
        { status: "IN_STOCK", base_id: BASE_A },
        { status: "IN_STOCK", base_id: BASE_A },
      ]);
    });

    it("rolls back the whole document when a later line fails catalog validation", () => {
      expect(() =>
        post(
          purchaseInput({
            items: [
              { equipmentTypeId: TYPE_Q, quantity: 3 },
              { equipmentTypeId: TYPE_INACTIVE, quantity: 1 },
            ],
          }),
        ),
      ).toThrowError(ValidationError);

      expect(() =>
        post(
          purchaseInput({
            items: [
              { equipmentTypeId: TYPE_Q, quantity: 3 },
              {
                equipmentTypeId: "01930000-0000-7000-8000-00000000dead",
                quantity: 1,
              },
            ],
          }),
          "key-2",
        ),
      ).toThrowError(ValidationError);

      expect(count("purchases")).toBe(0);
      expect(count("purchase_items")).toBe(0);
      expect(count("stock_movements")).toBe(0);
      expect(count("audit_logs")).toBe(0);
      expect(balanceOf(BASE_A, TYPE_Q).onHandQty).toBe(0);
    });

    it("rejects a tracking-mode mismatch against the catalog without writing rows", () => {
      expect(() =>
        post(
          purchaseInput({
            items: [{ equipmentTypeId: TYPE_S, quantity: 2 }],
          }),
        ),
      ).toThrowError(ValidationError);
      expect(() =>
        post(
          purchaseInput({
            items: [{ equipmentTypeId: TYPE_Q, assetSerialNumbers: ["SN-X"] }],
          }),
          "key-2",
        ),
      ).toThrowError(ValidationError);
      expect(count("purchases")).toBe(0);
      expect(count("stock_movements")).toBe(0);
      expect(count("assets")).toBe(0);
    });

    it("rolls back every asset and movement when a serial already exists", () => {
      post(
        purchaseInput({
          items: [
            { equipmentTypeId: TYPE_S, assetSerialNumbers: ["SN-EXIST"] },
          ],
        }),
        "seed-key",
      );
      expect(count("assets")).toBe(1);

      expect(() =>
        post(
          purchaseInput({
            items: [
              {
                equipmentTypeId: TYPE_S,
                assetSerialNumbers: ["SN-NEW", "SN-EXIST"],
              },
            ],
          }),
          "second-key",
        ),
      ).toThrowError(ConflictError);

      expect(count("purchases")).toBe(1);
      expect(count("assets")).toBe(1);
      expect(count("stock_movements")).toBe(1);
      expect(
        (
          getSqlite()
            .prepare("select count(*) as n from assets where serial_number = ?")
            .get("SN-NEW") as { n: number }
        ).n,
      ).toBe(0);
    });

    it("returns 404 for an out-of-scope base and 400 for an inactive one", () => {
      expect(() =>
        post(purchaseInput({ baseId: BASE_A }), "key-1", scopedAuth([BASE_B])),
      ).toThrowError(NotFoundError);
      expect(count("purchases")).toBe(0);

      expect(() =>
        post(purchaseInput({ baseId: BASE_INACTIVE }), "key-2"),
      ).toThrowError(ValidationError);
      expect(count("purchases")).toBe(0);
    });

    it("rolls back the purchase when the audit write fails", () => {
      const failingAudit = {
        record(): void {
          throw new InternalError("Audit write failed.");
        },
      };
      const failingService = createPurchaseService({
        clock,
        inventory: createInventoryService({ clock, audit: auditService }),
        audit: failingAudit,
        catalog: catalogReader,
      });

      expect(() =>
        post(
          purchaseInput({
            items: [
              { equipmentTypeId: TYPE_Q, quantity: 2 },
              { equipmentTypeId: TYPE_S, assetSerialNumbers: ["SN-ROLLBACK"] },
            ],
          }),
          "key-1",
          adminAuth(),
          failingService,
        ),
      ).toThrowError(InternalError);

      expect(count("purchases")).toBe(0);
      expect(count("purchase_items")).toBe(0);
      expect(count("stock_movements")).toBe(0);
      expect(count("assets")).toBe(0);
      expect(count("audit_logs")).toBe(0);
      expect(balanceOf(BASE_A, TYPE_Q).onHandQty).toBe(0);
    });
  });

  describe("idempotency", () => {
    it("replays the stored 201 for a retry with the same key and payload", async () => {
      const input = purchaseInput();
      const first = await postIdempotent(input, "retry-key");
      expect(first.status).toBe(201);
      const firstBody = await first.json();

      const second = await postIdempotent(input, "retry-key");
      expect(second.status).toBe(201);
      expect(second.headers.get("Idempotency-Replayed")).toBe("true");
      expect(await second.json()).toEqual(firstBody);

      expect(count("purchases")).toBe(1);
      expect(count("stock_movements")).toBe(1);
      expect(count("audit_logs")).toBe(1);
    });

    it("rejects the same key with a different payload as IDEMPOTENCY_CONFLICT", async () => {
      await postIdempotent(purchaseInput(), "conflict-key");

      await expect(
        postIdempotent(
          purchaseInput({ items: [{ equipmentTypeId: TYPE_Q, quantity: 9 }] }),
          "conflict-key",
        ),
      ).rejects.toBeInstanceOf(IdempotencyConflictError);

      expect(count("purchases")).toBe(1);
      expect(count("stock_movements")).toBe(1);
    });

    it("rejects a retry after the idempotency row expired as CONFLICT", async () => {
      const input = purchaseInput();
      await postIdempotent(input, "expired-key");

      getSqlite().prepare("delete from idempotency_keys").run();

      await expect(postIdempotent(input, "expired-key")).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(count("purchases")).toBe(1);
      expect(count("stock_movements")).toBe(1);
      expect(count("audit_logs")).toBe(1);
    });
  });

  describe("history", () => {
    function seedHistory(): {
      quantityId: string;
      serialId: string;
      otherId: string;
    } {
      const quantity = post(
        purchaseInput({
          baseId: BASE_A,
          purchaseDate: "2026-12-01",
          reference: "Alpha order",
          items: [{ equipmentTypeId: TYPE_Q, quantity: 4 }],
        }),
        "history-1",
      );
      const serial = post(
        purchaseInput({
          baseId: BASE_A,
          purchaseDate: "2026-12-05",
          reference: "Serial order",
          items: [{ equipmentTypeId: TYPE_S, assetSerialNumbers: ["H-1"] }],
        }),
        "history-2",
      );
      const other = post(
        purchaseInput({
          baseId: BASE_B,
          purchaseDate: "2026-12-10",
          reference: "Bravo order",
          items: [{ equipmentTypeId: TYPE_Q, quantity: 2 }],
        }),
        "history-3",
      );
      return {
        quantityId: quantity.id,
        serialId: serial.id,
        otherId: other.id,
      };
    }

    it("applies date, base, equipment and text filters in SQL", () => {
      const ids = seedHistory();
      const base = {
        page: 1,
        pageSize: 25,
        sort: "purchaseDate" as const,
        order: "desc" as const,
      };

      expect(listPurchases(base).meta.total).toBe(3);
      expect(listPurchases(base).items.map((item) => item.id)).toEqual([
        ids.otherId,
        ids.serialId,
        ids.quantityId,
      ]);

      const ranged = listPurchases({
        ...base,
        from: "2026-12-05",
        to: "2026-12-10",
      });
      expect(ranged.meta.total).toBe(1);
      expect(ranged.items[0]?.id).toBe(ids.serialId);

      expect(listPurchases({ ...base, baseId: BASE_B }).items[0]?.id).toBe(
        ids.otherId,
      );
      expect(
        listPurchases({ ...base, equipmentTypeId: TYPE_S }).items[0]?.id,
      ).toBe(ids.serialId);
      expect(listPurchases({ ...base, q: "bravo" }).items[0]?.id).toBe(
        ids.otherId,
      );

      const ascending = listPurchases({ ...base, order: "asc" });
      expect(ascending.items.map((item) => item.id)).toEqual([
        ids.quantityId,
        ids.serialId,
        ids.otherId,
      ]);
    });

    it("paginates with a matching total and summary aggregates", () => {
      seedHistory();
      const first = listPurchases({
        page: 1,
        pageSize: 2,
        sort: "purchaseDate",
        order: "desc",
      });
      expect(first.items).toHaveLength(2);
      expect(first.meta).toEqual({ page: 1, pageSize: 2, total: 3 });
      expect(first.items[0]).toMatchObject({ lineCount: 1, totalQuantity: 2 });

      const second = listPurchases({
        page: 2,
        pageSize: 2,
        sort: "purchaseDate",
        order: "desc",
      });
      expect(second.items).toHaveLength(1);
    });

    it("filters lists by base scope, including the empty scope", () => {
      seedHistory();
      const query = {
        page: 1,
        pageSize: 25,
        sort: "purchaseDate" as const,
        order: "desc" as const,
      };
      const scoped = listPurchases(query, scopedAuth([BASE_B]));
      expect(scoped.meta.total).toBe(1);
      expect(scoped.items[0]?.baseId).toBe(BASE_B);

      expect(listPurchases(query, scopedAuth([])).meta.total).toBe(0);
    });

    it("returns detail with serial numbers and hides other-base documents", () => {
      const posted = post(
        purchaseInput({
          items: [
            { equipmentTypeId: TYPE_S, assetSerialNumbers: ["D-1", "D-2"] },
          ],
        }),
      );

      const result = detail(posted.id);
      expect(result.recordedBy.displayName).toBe("Test User");
      expect(
        result.items[0]?.assets?.map((asset) => asset.serialNumber),
      ).toEqual(["D-1", "D-2"]);

      expect(() => detail(posted.id, scopedAuth([BASE_B]))).toThrowError(
        NotFoundError,
      );
      expect(() => detail("01930000-0000-7000-8000-00000000dead")).toThrowError(
        NotFoundError,
      );
    });
  });

  describe("request schemas", () => {
    const validLine = { equipmentTypeId: TYPE_Q, quantity: 1 };

    it("accepts a valid purchase payload", () => {
      expect(() => createPurchaseSchema.parse(purchaseInput())).not.toThrow();
    });

    it.each([
      [
        "both line modes",
        {
          items: [
            { equipmentTypeId: TYPE_Q, quantity: 1, assetSerialNumbers: ["A"] },
          ],
        },
      ],
      ["neither line mode", { items: [{ equipmentTypeId: TYPE_Q }] }],
      ["duplicate type lines", { items: [validLine, validLine] }],
      ["unknown field", { items: [validLine], extra: true }],
      ["impossible day", { purchaseDate: "2026-02-31" }],
      ["future day", { purchaseDate: "2999-01-01" }],
      ["zero quantity", { items: [{ equipmentTypeId: TYPE_Q, quantity: 0 }] }],
      [
        "quantity above max",
        { items: [{ equipmentTypeId: TYPE_Q, quantity: 1_000_001 }] },
      ],
      [
        "serial above 64 chars",
        {
          items: [
            { equipmentTypeId: TYPE_S, assetSerialNumbers: ["x".repeat(65)] },
          ],
        },
      ],
      [
        "duplicate serials",
        {
          items: [{ equipmentTypeId: TYPE_S, assetSerialNumbers: ["A", "A"] }],
        },
      ],
      ["empty items", { items: [] }],
    ])("rejects %s", (_label, overrides) => {
      expect(() =>
        createPurchaseSchema.parse(
          purchaseInput(overrides as Partial<CreatePurchaseInput>),
        ),
      ).toThrow();
    });

    it("rejects more than 500 serials in one line", () => {
      const serials = Array.from({ length: 501 }, (_, index) => `S-${index}`);
      expect(() =>
        createPurchaseSchema.parse(
          purchaseInput({
            items: [{ equipmentTypeId: TYPE_S, assetSerialNumbers: serials }],
          }),
        ),
      ).toThrow();
    });

    it("validates list query ranges, whitelists and defaults", () => {
      expect(purchasesQuerySchema.parse({})).toMatchObject({
        page: 1,
        pageSize: 25,
        sort: "purchaseDate",
        order: "desc",
      });
      expect(() =>
        purchasesQuerySchema.parse({ from: "2026-12-10", to: "2026-12-10" }),
      ).toThrow();
      expect(() => purchasesQuerySchema.parse({ sort: "baseCode" })).toThrow();
      expect(() =>
        purchasesQuerySchema.parse({ q: "x".repeat(101) }),
      ).toThrow();
      expect(() => purchasesQuerySchema.parse({ unknown: "1" })).toThrow();
    });
  });
});
