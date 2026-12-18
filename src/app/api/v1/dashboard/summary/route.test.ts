import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

function request(): NextRequest {
  return new NextRequest(
    "http://localhost:3000/api/v1/dashboard/summary?from=2026-12-01&to=2027-01-01",
    { headers: { "x-request-id": "req_dashboard_test_0001" } },
  );
}

describe("GET /api/v1/dashboard/summary", () => {
  it("rejects a request without a session (case 24)", async () => {
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body = (await response.json()) as {
      error: { code: string };
      requestId: string;
    };
    expect(body.error.code).toBe("UNAUTHENTICATED");
    expect(body.requestId).toBe("req_dashboard_test_0001");
  });
});
