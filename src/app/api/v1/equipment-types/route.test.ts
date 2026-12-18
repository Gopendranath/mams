import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  setupTestDatabase,
  teardownTestDatabase,
} from "../../../../../tests/helpers/db";
import * as collectionRoute from "./route";
import * as idRoute from "./[id]/route";

const TYPE_ID = "01930f80-0000-7000-8000-000000000001";

function request(
  path = "",
  init: ConstructorParameters<typeof NextRequest>[1] = {},
): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/v1/equipment-types${path}`,
    init,
  );
}

async function errorCode(response: Response): Promise<string | undefined> {
  const payload = (await response.json()) as {
    error?: { code?: string };
    requestId?: string;
  };
  expect(payload.requestId).toBeTruthy();
  return payload.error?.code;
}

describe("/api/v1/equipment-types routes", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  it("rejects an unauthenticated GET with 401", async () => {
    const response = await collectionRoute.GET(request());
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await errorCode(response)).toBe("UNAUTHENTICATED");
  });

  it("rejects an unauthenticated POST with 401 before parsing the body", async () => {
    const response = await collectionRoute.POST(
      request("", { method: "POST" }),
    );
    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("UNAUTHENTICATED");
  });

  it("rejects an unauthenticated PATCH with 401", async () => {
    const response = await idRoute.PATCH(
      request(`/${TYPE_ID}`, { method: "PATCH" }),
      { params: Promise.resolve({ id: TYPE_ID }) },
    );
    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("UNAUTHENTICATED");
  });

  it("exposes no DELETE handler: master data is deactivated, never deleted", () => {
    for (const method of ["DELETE", "PUT"]) {
      expect(method in collectionRoute, method).toBe(false);
      expect(method in idRoute, method).toBe(false);
    }
  });
});
