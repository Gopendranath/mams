import { describe, expect, it } from "vitest";
import { baseFilterSchema, dateRangeSchema, sortSchema } from "./filters";
import { newId } from "./ids";

describe("dateRangeSchema", () => {
  it("accepts an empty range", () => {
    expect(dateRangeSchema().parse({})).toEqual({});
  });

  it("accepts a half-open range", () => {
    expect(
      dateRangeSchema().parse({ from: "2026-01-01", to: "2026-02-01" }),
    ).toEqual({ from: "2026-01-01", to: "2026-02-01" });
  });

  it("rejects from >= to", () => {
    expect(
      dateRangeSchema().safeParse({ from: "2026-02-01", to: "2026-01-01" })
        .success,
    ).toBe(false);
    expect(
      dateRangeSchema().safeParse({ from: "2026-02-01", to: "2026-02-01" })
        .success,
    ).toBe(false);
  });
});

describe("sortSchema", () => {
  it("defaults to the first whitelisted field, ascending", () => {
    expect(sortSchema(["createdAt", "name"] as const).parse({})).toEqual({
      sort: "createdAt",
      order: "asc",
    });
  });

  it("accepts a whitelisted field and direction", () => {
    expect(
      sortSchema(["createdAt", "name"] as const).parse({
        sort: "name",
        order: "desc",
      }),
    ).toEqual({ sort: "name", order: "desc" });
  });

  it("rejects a field outside the whitelist", () => {
    expect(
      sortSchema(["createdAt"] as const).safeParse({ sort: "password" })
        .success,
    ).toBe(false);
  });

  it("refuses an empty whitelist at construction", () => {
    expect(() => sortSchema([])).toThrowError(/at least one/);
  });
});

describe("baseFilterSchema", () => {
  it("accepts an empty scope", () => {
    expect(baseFilterSchema().parse({})).toEqual({});
  });

  it("accepts known filters and trims q", () => {
    const baseId = newId();
    expect(
      baseFilterSchema().parse({ baseId, status: "OPEN", q: "  rifle  " }),
    ).toEqual({ baseId, status: "OPEN", q: "rifle" });
  });

  it("rejects unknown parameters and malformed ids", () => {
    expect(baseFilterSchema().safeParse({ evil: "1" }).success).toBe(false);
    expect(baseFilterSchema().safeParse({ baseId: "nope" }).success).toBe(
      false,
    );
  });
});
