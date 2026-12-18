import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { resource } from "./api";
import { NotFoundError } from "./errors";
import { apiRoute } from "./http";
import { inFlightCount } from "./shutdown";

function get(path = "/api/v1/things", headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "GET",
    headers,
  });
}

function post(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api/v1/things", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ name: "x" }),
  });
}

describe("apiRoute", () => {
  it("adds the request id and no-store caching headers", async () => {
    const handler = apiRoute(async (_req, ctx) =>
      resource({ requestId: ctx.requestId }),
    );
    const response = await handler(
      get(undefined, { "x-request-id": "req_inbound_1" }),
    );
    expect(response.headers.get("X-Request-Id")).toBe("req_inbound_1");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ requestId: "req_inbound_1" });
  });

  it("generates a request id when absent or invalid", async () => {
    const handler = apiRoute(async (_req, ctx) =>
      resource({ id: ctx.requestId }),
    );
    const generated = (await (await handler(get())).json()) as { id: string };
    expect(generated.id).toMatch(/^req_[0-9a-f]{32}$/);

    const replaced = (await (
      await handler(get(undefined, { "x-request-id": "bad id!" }))
    ).json()) as { id: string };
    expect(replaced.id).toMatch(/^req_[0-9a-f]{32}$/);
    expect(replaced.id).not.toBe("bad id!");
  });

  it("passes awaited route params to the handler", async () => {
    const handler = apiRoute<{ id: string }>(async (_req, _ctx, params) =>
      resource(params),
    );
    const response = await handler(get(), {
      params: Promise.resolve({ id: "abc" }),
    });
    expect(await response.json()).toEqual({ id: "abc" });
  });

  it("maps domain errors into the canonical envelope", async () => {
    const handler = apiRoute(async () => {
      throw new NotFoundError("Base not found.");
    });
    const response = await handler(get());
    expect(response.status).toBe(404);
    const body = (await response.json()) as {
      error: { code: string };
      requestId: string;
    };
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.requestId).toBe(response.headers.get("X-Request-Id"));
  });

  it("hides unknown error messages and stacks from clients", async () => {
    const handler = apiRoute(async () => {
      throw new Error("SQL select password from user");
    });
    const response = await handler(get());
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("password");
    expect(text).not.toContain("SQL");
    expect(text).not.toContain("at ");
    expect(JSON.parse(text)).toMatchObject({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  });

  it("rejects a cross-origin mutation before running the handler", async () => {
    let ran = false;
    const handler = apiRoute(async () => {
      ran = true;
      return resource({ ok: true });
    });
    const response = await handler(
      post({ origin: "https://evil.example", "content-length": "8" }),
    );
    expect(response.status).toBe(403);
    expect(ran).toBe(false);
    expect((await response.json()).error.code).toBe("FORBIDDEN");
  });

  it("allows same-origin and origin-less mutations", async () => {
    const handler = apiRoute(async () => resource({ ok: true }, 201));
    expect(
      (
        await handler(
          post({ origin: "http://localhost:3000", "content-length": "8" }),
        )
      ).status,
    ).toBe(201);
    expect((await handler(post({ "content-length": "8" }))).status).toBe(201);
  });

  it("rejects a non-JSON mutation body", async () => {
    const handler = apiRoute(async () => resource({ ok: true }));
    const response = await handler(
      post({ "content-type": "text/plain", "content-length": "8" }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("releases the shutdown tracker on success and on error", async () => {
    const ok = apiRoute(async () => resource({ ok: true }));
    const fail = apiRoute(async () => {
      throw new NotFoundError();
    });
    await ok(get());
    expect(inFlightCount()).toBe(0);
    await fail(get());
    expect(inFlightCount()).toBe(0);
  });
});
