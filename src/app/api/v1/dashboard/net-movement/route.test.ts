import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

function request(): NextRequest {
  return new NextRequest(
    "http://localhost:3000/api/v1/dashboard/net-movement?from=2026-12-01&to=2027-01-01",
    { headers: { "x-request-id": "req_dashboard_test_0002" } },
  );
}

describe("GET /api/v1/dashboard/net-movement", () => {
  it("rejects a request without a session", async () => {
    const response = await GET(request());
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHENTICATED");
  });
});
