import { describe, expect, it } from "vitest";
import { collection, empty, errorResponse, metric, resource } from "./api";
import { NotFoundError } from "./errors";
import { pageMeta } from "./pagination";

describe("response helpers", () => {
  it("returns a resource with 200 or 201", async () => {
    const ok = resource({ id: "1" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ id: "1" });

    const created = resource({ id: "2" }, 201);
    expect(created.status).toBe(201);
  });

  it("wraps collections as { data, meta } and is safe when empty", async () => {
    const response = collection([], pageMeta(0, { page: 1, pageSize: 25 }));
    expect(await response.json()).toEqual({
      data: [],
      meta: { page: 1, pageSize: 25, total: 0 },
    });
  });

  it("wraps metrics with optional meta", async () => {
    expect(await metric({ total: 0 }).json()).toEqual({ data: { total: 0 } });
    expect(
      await metric({ total: 4 }, { period: { from: "2026-01-01" } }).json(),
    ).toEqual({
      data: { total: 4 },
      meta: { period: { from: "2026-01-01" } },
    });
  });

  it("returns 204 with no body", async () => {
    const response = empty();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  it("serializes the canonical error envelope without empty details", async () => {
    const response = errorResponse(
      new NotFoundError("Base not found."),
      "req_1",
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("X-Request-Id")).toBe("req_1");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Base not found." },
      requestId: "req_1",
    });
  });

  it("includes non-empty details", async () => {
    const response = errorResponse(
      new NotFoundError("Base not found.", { baseId: "b1" }),
      "req_2",
    );
    expect(await response.json()).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Base not found.",
        details: { baseId: "b1" },
      },
      requestId: "req_2",
    });
  });
});
