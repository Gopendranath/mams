import { describe, expect, it } from "vitest";
import { dashboardQuerySchema } from "./schema";

const BASE_ID = "01930000-0000-7000-8000-0000000000a1";
const TYPE_ID = "01930000-0000-7000-8000-0000000000c1";

function parse(query: Record<string, string>) {
  return dashboardQuerySchema.parse(query);
}

describe("dashboardQuerySchema", () => {
  it("accepts the shared filters", () => {
    expect(
      parse({
        from: "2026-12-01",
        to: "2027-01-01",
        baseId: BASE_ID,
        equipmentTypeId: TYPE_ID,
      }),
    ).toEqual({
      from: "2026-12-01",
      to: "2027-01-01",
      baseId: BASE_ID,
      equipmentTypeId: TYPE_ID,
    });
  });

  it("accepts each date alone", () => {
    expect(parse({ from: "2026-12-01" })).toEqual({ from: "2026-12-01" });
    expect(parse({ to: "2027-01-01" })).toEqual({ to: "2027-01-01" });
    expect(parse({})).toEqual({});
  });

  it("rejects a non-existent calendar day", () => {
    expect(() => parse({ from: "2026-02-30" })).toThrow();
  });

  it("rejects an empty or reversed range", () => {
    expect(() => parse({ from: "2026-12-01", to: "2026-12-01" })).toThrow();
    expect(() => parse({ from: "2026-12-02", to: "2026-12-01" })).toThrow();
  });

  it("rejects unknown parameters", () => {
    expect(() => parse({ baseID: BASE_ID })).toThrow();
  });

  it("rejects malformed ids", () => {
    expect(() => parse({ baseId: "base_a" })).toThrow();
    expect(() => parse({ equipmentTypeId: "eq_ammo" })).toThrow();
  });
});
