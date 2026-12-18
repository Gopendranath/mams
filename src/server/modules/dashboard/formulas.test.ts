import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import {
  deriveSummary,
  reconciliationDifference,
  resolvePeriod,
  summaryWarnings,
  zeroMovementAggregate,
} from "./formulas";
import type { MovementAggregate } from "./types";

const TODAY = "2026-12-18";

function aggregate(
  overrides: Partial<MovementAggregate> = {},
): MovementAggregate {
  return {
    opening: 0,
    purchases: 0,
    transfersIn: 0,
    transfersOut: 0,
    expended: 0,
    adjustments: 0,
    closingByLedger: 0,
    ...overrides,
  };
}

const F1_AGGREGATE = aggregate({
  opening: 145,
  purchases: 37,
  transfersIn: 10,
  transfersOut: 16,
  expended: 4,
  adjustments: -1,
  closingByLedger: 171,
});

const F1_PERIOD = {
  from: "2026-12-01",
  to: "2027-01-01",
  exclusiveEnd: true as const,
};

describe("resolvePeriod", () => {
  it("defaults to the current UTC month-to-date", () => {
    expect(resolvePeriod({}, TODAY)).toEqual({
      from: "2026-12-01",
      to: "2026-12-19",
      exclusiveEnd: true,
    });
  });

  it("applies each default independently when one date is supplied", () => {
    expect(resolvePeriod({ from: "2026-11-15" }, TODAY)).toEqual({
      from: "2026-11-15",
      to: "2026-12-19",
      exclusiveEnd: true,
    });
    expect(resolvePeriod({ to: "2027-02-01" }, TODAY)).toEqual({
      from: "2026-12-01",
      to: "2027-02-01",
      exclusiveEnd: true,
    });
  });

  it("keeps explicit half-open bounds", () => {
    expect(
      resolvePeriod({ from: "2026-01-01", to: "2026-02-01" }, TODAY),
    ).toEqual({
      from: "2026-01-01",
      to: "2026-02-01",
      exclusiveEnd: true,
    });
  });

  it("rejects a resolved range that is empty or reversed", () => {
    expect(() => resolvePeriod({ from: "2026-12-19" }, TODAY)).toThrow(
      ValidationError,
    );
    expect(() =>
      resolvePeriod({ from: "2026-12-10", to: "2026-12-10" }, TODAY),
    ).toThrow(ValidationError);
    expect(() =>
      resolvePeriod({ from: "2026-12-11", to: "2026-12-10" }, TODAY),
    ).toThrow(ValidationError);
  });
});

describe("deriveSummary", () => {
  it("derives the F1 decomposition", () => {
    const metrics = deriveSummary(F1_AGGREGATE, 9, 6, F1_PERIOD);
    expect(metrics).toEqual({
      period: F1_PERIOD,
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

  it("returns zeros for an empty scope or ledger", () => {
    const metrics = deriveSummary(zeroMovementAggregate, 0, 0, F1_PERIOD);
    expect(metrics.openingBalance).toBe(0);
    expect(metrics.closingBalance).toBe(0);
    expect(metrics.netMovement).toBe(0);
    expect(metrics.availableAssets).toBe(0);
    expect(metrics.reconciliationDifference).toBe(0);
  });

  it("does not clamp a negative available figure", () => {
    const metrics = deriveSummary(aggregate({ opening: 8 }), 10, 0, F1_PERIOD);
    expect(metrics.closingBalance).toBe(8);
    expect(metrics.availableAssets).toBe(-2);
  });
});

describe("reconciliationDifference", () => {
  it("is zero for a well-formed aggregate", () => {
    const metrics = deriveSummary(F1_AGGREGATE, 9, 6, F1_PERIOD);
    expect(reconciliationDifference(F1_AGGREGATE, metrics.closingBalance)).toBe(
      0,
    );
    expect(metrics.closingBalance - metrics.openingBalance).toBe(
      metrics.netMovement - metrics.expended + metrics.adjustments,
    );
  });

  it("flags a sign anomaly instead of hiding it", () => {
    // A TRANSFER_OUT stored as +5 contributes 5 to transfersOut (abs) but +5
    // to the ledger prefix, so the decomposition is 10 short of the ledger.
    const malformed = aggregate({ transfersOut: 5, closingByLedger: 5 });
    const metrics = deriveSummary(malformed, 0, 0, F1_PERIOD);
    expect(metrics.closingBalance).toBe(-5);
    expect(metrics.reconciliationDifference).toBe(10);
  });
});

describe("summaryWarnings", () => {
  it("stays quiet for consistent metrics", () => {
    expect(
      summaryWarnings(deriveSummary(F1_AGGREGATE, 9, 6, F1_PERIOD)),
    ).toEqual([]);
  });

  it("reports a reconciliation mismatch", () => {
    const metrics = deriveSummary(
      aggregate({ transfersOut: 5, closingByLedger: 5 }),
      0,
      0,
      F1_PERIOD,
    );
    expect(summaryWarnings(metrics)).toContainEqual({
      event: "dashboard.reconciliation_mismatch",
      details: { difference: 10 },
    });
  });

  it("reports negative available stock", () => {
    const metrics = deriveSummary(aggregate({ opening: 8 }), 10, 0, F1_PERIOD);
    expect(summaryWarnings(metrics)).toContainEqual({
      event: "dashboard.negative_available",
      details: { availableAssets: -2 },
    });
  });
});
