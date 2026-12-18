import { describe, expect, it } from "vitest";
import { pageMeta, pageQuerySchema } from "./pagination";

describe("pageQuerySchema", () => {
  it("defaults to page 1 and pageSize 25", () => {
    expect(pageQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it("coerces query strings", () => {
    expect(pageQuerySchema.parse({ page: "3", pageSize: "100" })).toEqual({
      page: 3,
      pageSize: 100,
    });
  });

  it("rejects page 0 and pageSize above 100", () => {
    expect(pageQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ pageSize: "101" }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ pageSize: "0" }).success).toBe(false);
  });

  it("rejects unknown parameters", () => {
    expect(pageQuerySchema.safeParse({ cursor: "abc" }).success).toBe(false);
  });
});

describe("pageMeta", () => {
  it("is safe for an empty result set", () => {
    expect(pageMeta(0, { page: 1, pageSize: 25 })).toEqual({
      page: 1,
      pageSize: 25,
      total: 0,
    });
  });
});
