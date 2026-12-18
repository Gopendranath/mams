import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRANSFER_LIST_QUERY,
  hasActiveTransferFilters,
  parseTransferListQuery,
  transferListHref,
} from "./search-params";

describe("parseTransferListQuery", () => {
  it("returns documented defaults for an empty query", () => {
    expect(parseTransferListQuery({})).toEqual(DEFAULT_TRANSFER_LIST_QUERY);
    expect(DEFAULT_TRANSFER_LIST_QUERY.page).toBe(1);
    expect(DEFAULT_TRANSFER_LIST_QUERY.pageSize).toBe(25);
    expect(DEFAULT_TRANSFER_LIST_QUERY.direction).toBe("any");
    expect(DEFAULT_TRANSFER_LIST_QUERY.dateField).toBe("created");
    expect(DEFAULT_TRANSFER_LIST_QUERY.order).toBe("desc");
  });

  it("keeps valid filters", () => {
    const query = parseTransferListQuery({
      status: "DISPATCHED",
      direction: "out",
      from: "2026-12-01",
      to: "2027-01-01",
      dateField: "dispatched",
      page: "2",
    });
    expect(query.status).toBe("DISPATCHED");
    expect(query.direction).toBe("out");
    expect(query.from).toBe("2026-12-01");
    expect(query.to).toBe("2027-01-01");
    expect(query.dateField).toBe("dispatched");
    expect(query.page).toBe(2);
  });

  it("drops an invalid value without discarding the valid ones", () => {
    const query = parseTransferListQuery({
      status: "NOT_A_STATUS",
      direction: "in",
      page: "3",
    });
    expect(query.status).toBeUndefined();
    expect(query.direction).toBe("in");
    expect(query.page).toBe(3);
  });

  it("ignores repeated parameters", () => {
    const query = parseTransferListQuery({ status: ["DRAFT", "RECEIVED"] });
    expect(query.status).toBeUndefined();
  });
});

describe("transferListHref", () => {
  it("omits defaults", () => {
    expect(transferListHref(DEFAULT_TRANSFER_LIST_QUERY)).toBe("/transfers");
  });

  it("round-trips a filter set", () => {
    const query = parseTransferListQuery({
      status: "DRAFT",
      baseId: "01930f6e-0000-7000-8000-000000000000",
      direction: "out",
      page: "2",
    });
    const href = transferListHref(query);
    expect(href).toContain("status=DRAFT");
    expect(href).toContain("direction=out");
    expect(href).toContain("page=2");
    expect(href.startsWith("/transfers?")).toBe(true);
  });
});

describe("hasActiveTransferFilters", () => {
  it("is false for defaults and true once a filter is set", () => {
    expect(hasActiveTransferFilters(DEFAULT_TRANSFER_LIST_QUERY)).toBe(false);
    expect(
      hasActiveTransferFilters(parseTransferListQuery({ direction: "in" })),
    ).toBe(true);
  });
});
