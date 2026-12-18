import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NotFoundError } from "@/lib/errors";
import type { AuthContext } from "@/server/authorization/types";
import type { DashboardService, SummaryResponse } from "./types";
import type { Logger } from "@/lib/logger";
import { dashboardQuerySchema } from "./schema";
import { createDashboardService, resolveDashboardScope } from "./service";
import {
  BASE_A,
  BASE_B,
  TYPE_E1,
  TYPE_E2,
  TYPE_E3,
  createAssignmentReadModel,
  createTestInventory,
  fixedClock,
  resetDashboardDb,
  seedAssignment,
  seedBase,
  seedEquipmentType,
  seedExpenditureFromAssignment,
  seedF1,
  seedMovement,
} from "../../../../tests/helpers/dashboard";
import { teardownTestDatabase } from "../../../../tests/helpers/db";

const UNKNOWN_EQUIPMENT = "01930000-0000-7000-8000-0000000000ee";
const PERIOD = { from: "2026-12-01", to: "2027-01-01" };
const scopeAll = { mode: "ALL" as const, baseIds: [] };
const scopeFor = (baseId: string) => ({
  mode: "SINGLE" as const,
  baseIds: [baseId],
});
const emptyScope = { mode: "ACCESSIBLE" as const, baseIds: [] };

function dashboardService(logger?: Logger): DashboardService {
  return createDashboardService({
    clock: fixedClock(),
    assignment: createAssignmentReadModel(),
    inventory: createTestInventory(),
    ...(logger ? { logger } : {}),
  });
}

function spyLogger(): { logger: Logger; events: string[] } {
  const events: string[] = [];
  const logger = ((_level, _bindings, message) => {
    events.push(message);
  }) as Logger;
  logger.child = () => logger;
  return { logger, events };
}

function summary(
  service: DashboardService,
  query: Record<string, string> = PERIOD,
  scope?: { mode: "ALL" | "SINGLE" | "ACCESSIBLE"; baseIds: string[] },
): SummaryResponse {
  // Mirrors the route: a named base resolves to SINGLE unless a test passes
  // an explicit scope to exercise the out-of-scope path.
  const resolvedScope =
    scope ?? (query.baseId ? scopeFor(query.baseId) : scopeAll);
  return service.getSummary(dashboardQuerySchema.parse(query), resolvedScope);
}

beforeEach(() => {
  resetDashboardDb();
  seedF1();
});

afterAll(() => {
  teardownTestDatabase();
});

describe("GET /api/v1/dashboard/summary", () => {
  it("computes the F1 decomposition (case 1)", () => {
    const { data } = summary(dashboardService());
    expect(data).toEqual({
      period: { ...PERIOD, exclusiveEnd: true },
      openingBalance: 145,
      closingBalance: 171,
      netMovement: 31,
      purchases: 37,
      transfersIn: 10,
      transfersOut: 16,
      expended: 4,
      adjustments: -1,
      assignedAssets: 9,
      availableAssets: 162,
      inTransit: 6,
      reconciliationDifference: 0,
    });
  });

  it("filters by base (cases 2 and 3)", () => {
    const service = dashboardService();
    const baseA = summary(service, { ...PERIOD, baseId: BASE_A }).data;
    expect(baseA).toMatchObject({
      openingBalance: 125,
      purchases: 30,
      transfersIn: 0,
      transfersOut: 16,
      netMovement: 14,
      expended: 4,
      adjustments: -1,
      closingBalance: 134,
      assignedAssets: 9,
      inTransit: 6,
      availableAssets: 125,
    });

    const baseB = summary(service, { ...PERIOD, baseId: BASE_B }).data;
    expect(baseB).toMatchObject({
      openingBalance: 20,
      purchases: 7,
      transfersIn: 10,
      transfersOut: 0,
      netMovement: 17,
      closingBalance: 37,
      assignedAssets: 0,
      inTransit: 0,
    });
  });

  it("filters by equipment type (case 4)", () => {
    const { data } = summary(dashboardService(), {
      ...PERIOD,
      equipmentTypeId: TYPE_E1,
    });
    expect(data).toMatchObject({
      openingBalance: 95,
      purchases: 30,
      transfersIn: 10,
      transfersOut: 16,
      netMovement: 24,
      expended: 4,
      adjustments: -1,
      closingBalance: 114,
      assignedAssets: 9,
      inTransit: 6,
      availableAssets: 105,
    });
  });

  it("reports a period after all movements without period components (case 5)", () => {
    const { data } = summary(dashboardService(), {
      from: "2027-02-01",
      to: "2027-03-01",
    });
    expect(data).toMatchObject({
      openingBalance: 1170,
      closingBalance: 1170,
      purchases: 0,
      transfersIn: 0,
      transfersOut: 0,
      netMovement: 0,
      expended: 0,
      adjustments: 0,
      assignedAssets: 104,
      inTransit: 6,
      availableAssets: 1066,
      reconciliationDifference: 0,
    });
  });

  it("excludes a movement on the exclusive end (case 7)", () => {
    const { data } = summary(dashboardService(), {
      from: "2026-12-01",
      to: "2027-01-02",
    });
    expect(data.openingBalance).toBe(145);
    expect(data.purchases).toBe(1036);
    expect(data.closingBalance).toBe(1170);
  });

  it("includes a movement on the inclusive start (case 8)", () => {
    const { data } = summary(dashboardService(), {
      from: "2027-01-01",
      to: "2027-02-01",
    });
    expect(data).toMatchObject({
      openingBalance: 171,
      purchases: 999,
      closingBalance: 1170,
      assignedAssets: 104,
    });
  });

  it("cuts mid-period at the half-open end (case 9, base A)", () => {
    const service = dashboardService();
    // LLD case 9's numbers hold for base A: m08 is a base-B purchase.
    const baseA = summary(service, {
      from: "2026-12-01",
      to: "2026-12-15",
      baseId: BASE_A,
    }).data;
    expect(baseA).toMatchObject({
      openingBalance: 125,
      purchases: 30,
      transfersOut: 10,
      expended: 0,
      assignedAssets: 5,
      inTransit: 10,
    });

    const allBases = summary(service, {
      from: "2026-12-01",
      to: "2026-12-15",
    }).data;
    expect(allBases.purchases).toBe(37);
    expect(allBases.expended).toBe(0);
  });

  it("recomputes history as of now for a backdated movement (case 10)", () => {
    const service = dashboardService();
    const before = summary(service).data;
    seedMovement({
      id: "backdated",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      kind: "PURCHASE",
      quantityDelta: 100,
      occurredAt: "2026-12-15",
    });
    const after = summary(service).data;
    expect(after.openingBalance).toBe(before.openingBalance);
    expect(after.purchases).toBe(137);
    expect(after.netMovement).toBe(131);
    expect(after.closingBalance).toBe(271);
    expect(after.reconciliationDifference).toBe(0);
  });

  it("nets partial returns (case 11)", () => {
    const { data } = summary(dashboardService(), {
      from: "2026-12-01",
      to: "2026-12-10",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
    });
    expect(data.assignedAssets).toBe(5);
  });

  it("nets full returns to zero (case 12)", () => {
    const { data } = summary(dashboardService(), {
      ...PERIOD,
      equipmentTypeId: TYPE_E2,
    });
    expect(data.assignedAssets).toBe(0);
  });

  it("counts a return after the period end in a later period (case 13)", () => {
    const { data } = summary(dashboardService(), {
      from: "2026-12-01",
      to: "2027-02-01",
    });
    expect(data.assignedAssets).toBe(104);
  });

  it("counts an assignment dated exactly on the start boundary (case 15)", () => {
    seedAssignment({
      id: "as5",
      baseId: BASE_A,
      equipmentTypeId: TYPE_E1,
      quantity: 1,
      assignedAt: "2026-12-01",
    });
    expect(summary(dashboardService()).data.assignedAssets).toBe(10);
  });

  it("keeps the reconciliation identity for every filter combination (case 17)", () => {
    const service = dashboardService();
    for (const baseId of [undefined, BASE_A, BASE_B]) {
      for (const equipmentTypeId of [undefined, TYPE_E1, TYPE_E2]) {
        const query: Record<string, string> = { ...PERIOD };
        if (baseId) query.baseId = baseId;
        if (equipmentTypeId) query.equipmentTypeId = equipmentTypeId;
        const { data } = summary(service, query);
        expect(
          data.closingBalance - data.openingBalance,
          `base=${baseId ?? "all"} equipment=${equipmentTypeId ?? "all"}`,
        ).toBe(data.netMovement - data.expended + data.adjustments);
        expect(data.reconciliationDifference).toBe(0);
      }
    }
  });

  it("warns instead of clamping a negative available figure (case 19)", () => {
    seedAssignment({
      id: "as9",
      baseId: BASE_B,
      equipmentTypeId: TYPE_E1,
      quantity: 50,
      assignedAt: "2026-12-20",
    });
    const { logger, events } = spyLogger();
    const { data } = summary(
      dashboardService(logger),
      { ...PERIOD, baseId: BASE_B },
      scopeFor(BASE_B),
    );
    expect(data.availableAssets).toBe(-13);
    expect(events).toContain("dashboard.negative_available");
  });

  it("defaults the period to month-to-date (case 20)", () => {
    const { data } = summary(dashboardService(), {});
    expect(data.period).toEqual({
      from: "2026-12-01",
      to: "2026-12-19",
      exclusiveEnd: true,
    });
    expect(data.closingBalance).toBe(168);
  });

  it("applies one supplied date and defaults the other (case 21)", () => {
    const { data } = summary(dashboardService(), { from: "2026-12-01" });
    expect(data.period).toEqual({
      from: "2026-12-01",
      to: "2026-12-19",
      exclusiveEnd: true,
    });
  });

  it("returns zeros for an empty accessible scope (case 27)", () => {
    const { data, meta } = summary(dashboardService(), PERIOD, emptyScope);
    expect(meta.resolvedBaseCount).toBe(0);
    expect(data).toMatchObject({
      openingBalance: 0,
      closingBalance: 0,
      purchases: 0,
      assignedAssets: 0,
      inTransit: 0,
      availableAssets: 0,
      reconciliationDifference: 0,
    });
  });

  it("aggregates over the caller's scope when baseId is omitted (case 28)", () => {
    const service = dashboardService();
    const scoped = summary(service, PERIOD, {
      mode: "ACCESSIBLE",
      baseIds: [BASE_A],
    }).data;
    const named = summary(service, { ...PERIOD, baseId: BASE_A }).data;
    expect(scoped).toEqual(named);
  });

  it("rejects a base outside the caller's scope (case 25)", () => {
    expect(() =>
      summary(
        dashboardService(),
        { ...PERIOD, baseId: BASE_B },
        scopeFor(BASE_A),
      ),
    ).toThrow(NotFoundError);
  });

  it("rejects a missing or inactive explicitly named base", () => {
    seedBase("01930000-0000-7000-8000-0000000000c9", "CHARLIE", false);
    const service = dashboardService();
    expect(() =>
      summary(service, {
        ...PERIOD,
        baseId: "01930000-0000-7000-8000-0000000000c9",
      }),
    ).toThrow(NotFoundError);
    expect(() =>
      summary(service, {
        ...PERIOD,
        baseId: "01930000-0000-7000-8000-0000000000dd",
      }),
    ).toThrow(NotFoundError);
  });

  it("rejects an unknown equipment type (case 26)", () => {
    expect(() =>
      summary(dashboardService(), {
        ...PERIOD,
        equipmentTypeId: UNKNOWN_EQUIPMENT,
      }),
    ).toThrow(NotFoundError);
  });

  it("counts serialized movements one per asset movement (case 29)", () => {
    seedEquipmentType({
      id: TYPE_E3,
      name: "Rifle",
      category: "WEAPON",
      unitOfMeasure: "UNIT",
      trackingMode: "SERIALIZED",
    });
    for (const id of ["s1", "s2", "s3"]) {
      seedMovement({
        id,
        baseId: BASE_A,
        equipmentTypeId: TYPE_E3,
        kind: "PURCHASE",
        quantityDelta: 1,
        occurredAt: "2026-12-06",
      });
    }
    const { data } = summary(dashboardService(), {
      ...PERIOD,
      equipmentTypeId: TYPE_E3,
    });
    expect(data).toMatchObject({
      openingBalance: 0,
      purchases: 3,
      netMovement: 3,
      closingBalance: 3,
      assignedAssets: 0,
      inTransit: 0,
    });
  });

  it("nets an expenditure taken from assigned stock (case 31)", () => {
    seedExpenditureFromAssignment({
      assignment: {
        id: "as2",
        baseId: BASE_A,
        equipmentTypeId: TYPE_E1,
        quantity: 4,
        assignedAt: "2026-12-20",
      },
      quantity: 2,
      expendedAt: "2026-12-22",
      movementId: "m-exp-as2",
    });
    const { data } = summary(dashboardService());
    expect(data).toMatchObject({
      assignedAssets: 7,
      closingBalance: 169,
      expended: 6,
      availableAssets: 162,
    });
  });
});

describe("GET /api/v1/dashboard/net-movement", () => {
  it("breaks net movement down per equipment type (case 16)", () => {
    const service = dashboardService();
    const navigation = service.getNetMovement(
      dashboardQuerySchema.parse(PERIOD),
      scopeAll,
    );
    expect(navigation.data.rows).toEqual([
      {
        equipmentTypeId: TYPE_E1,
        equipmentTypeName: "5.56 mm Ammunition",
        category: "AMMUNITION",
        unitOfMeasure: "ROUND",
        purchases: 30,
        transfersIn: 10,
        transfersOut: 16,
        netMovement: 24,
      },
      {
        equipmentTypeId: TYPE_E2,
        equipmentTypeName: "Field Radio",
        category: "OTHER",
        unitOfMeasure: "UNIT",
        purchases: 7,
        transfersIn: 0,
        transfersOut: 0,
        netMovement: 7,
      },
    ]);
    expect(navigation.data.totals).toEqual({
      purchases: 37,
      transfersIn: 10,
      transfersOut: 16,
      netMovement: 31,
    });

    const totals = summary(service).data;
    expect(navigation.data.totals).toEqual({
      purchases: totals.purchases,
      transfersIn: totals.transfersIn,
      transfersOut: totals.transfersOut,
      netMovement: totals.netMovement,
    });
  });

  it("returns no rows for a period without movements", () => {
    const navigation = dashboardService().getNetMovement(
      dashboardQuerySchema.parse({ from: "2027-02-01", to: "2027-03-01" }),
      scopeAll,
    );
    expect(navigation.data.rows).toEqual([]);
    expect(navigation.data.totals).toEqual({
      purchases: 0,
      transfersIn: 0,
      transfersOut: 0,
      netMovement: 0,
    });
  });

  it("honours the equipment filter", () => {
    const navigation = dashboardService().getNetMovement(
      dashboardQuerySchema.parse({ ...PERIOD, equipmentTypeId: TYPE_E2 }),
      scopeAll,
    );
    expect(navigation.data.rows.map((row) => row.equipmentTypeId)).toEqual([
      TYPE_E2,
    ]);
  });

  it("returns an empty breakdown for an empty scope", () => {
    const navigation = dashboardService().getNetMovement(
      dashboardQuerySchema.parse(PERIOD),
      emptyScope,
    );
    expect(navigation.data.rows).toEqual([]);
    expect(navigation.meta.resolvedBaseCount).toBe(0);
  });
});

describe("empty ledger", () => {
  beforeEach(() => {
    resetDashboardDb();
  });

  it("returns all zeros without an IN () query (case 6)", () => {
    const { data } = summary(dashboardService(), PERIOD, {
      mode: "ALL",
      baseIds: [],
    });
    expect(data).toMatchObject({
      openingBalance: 0,
      closingBalance: 0,
      purchases: 0,
      transfersIn: 0,
      transfersOut: 0,
      netMovement: 0,
      expended: 0,
      adjustments: 0,
      assignedAssets: 0,
      availableAssets: 0,
      inTransit: 0,
      reconciliationDifference: 0,
    });
  });
});

describe("resolveDashboardScope", () => {
  function authContext(scope: AuthContext["scope"]): AuthContext {
    return {
      user: {
        id: "user_scope",
        email: "scope@example.test",
        name: "Scope User",
        role: scope.kind === "all" ? "ADMIN" : "LOGISTICS_OFFICER",
        isActive: true,
      },
      scope,
      requestId: "req_scope_test_0001",
    };
  }

  it("marks Admin as ALL and keeps scoped sets sorted", () => {
    expect(resolveDashboardScope(authContext({ kind: "all" }))).toEqual({
      mode: "ALL",
      baseIds: [],
    });
    expect(
      resolveDashboardScope(
        authContext({ kind: "bases", baseIds: new Set([BASE_B, BASE_A]) }),
      ),
    ).toEqual({ mode: "ACCESSIBLE", baseIds: [BASE_A, BASE_B] });
  });

  it("narrows to a single named base", () => {
    expect(resolveDashboardScope(authContext({ kind: "all" }), BASE_A)).toEqual(
      { mode: "SINGLE", baseIds: [BASE_A] },
    );
  });
});
