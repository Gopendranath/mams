import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: cookie ? { cookie } : {},
  });
}

const FORGED = "better-auth.session_token=forged-but-present";

describe("proxy (optimistic route protection)", () => {
  it("redirects an anonymous protected page to sign-in, preserving next", () => {
    const response = proxy(request("/dashboard"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("next")).toBe("/dashboard");
  });

  it("protects nested and admin paths", () => {
    for (const path of ["/admin/users", "/inventory/balances", "/audit"]) {
      const response = proxy(request(path));
      expect(response.headers.get("location")).toContain("/sign-in");
    }
  });

  it("leaves public pages alone", () => {
    const response = proxy(request("/"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets a forged cookie through: authority stays in the guards", () => {
    const response = proxy(request("/dashboard", FORGED));
    expect(response.headers.get("location")).toBeNull();
  });

  it("never bounces a cookie-bearing visitor off sign-in", () => {
    // A stale cookie would otherwise loop /dashboard -> /sign-in -> /dashboard.
    // The sign-in page validates the session and redirects on its own.
    const response = proxy(request("/sign-in", FORGED));
    expect(response.headers.get("location")).toBeNull();
  });

  it("matches pages but never /api routes", () => {
    const pattern = new RegExp(`^${config.matcher[0] as string}$`);
    expect(pattern.test("/dashboard")).toBe(true);
    expect(pattern.test("/admin/users")).toBe(true);
    expect(pattern.test("/api/v1/users")).toBe(false);
    expect(pattern.test("/api/auth/get-session")).toBe(false);
  });
});
