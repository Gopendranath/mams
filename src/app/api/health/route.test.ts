import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getSqlite } from "@/server/db";
import { expectedMigrationCount } from "@/server/db/migrations";
import {
  setupTestDatabase,
  teardownTestDatabase,
} from "../../../../tests/helpers/db";
import { GET } from "./route";

const EXPECTED = expectedMigrationCount();

describe("GET /api/health", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  it("reports ok with current migrations", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      status: "ok",
      db: "ok",
      migrations: { applied: EXPECTED, expected: EXPECTED },
    });
    expect(typeof body.uptimeSeconds).toBe("number");
    expect(typeof body.timestamp).toBe("string");
    expect(JSON.stringify(body)).not.toContain(
      process.env.DATABASE_PATH as string,
    );
  });

  it("reports degraded without leaking internals when migrations are pending", async () => {
    getSqlite().exec("DELETE FROM __drizzle_migrations");

    const response = await GET();
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      status: "degraded",
      db: "ok",
      migrations: { applied: 0, expected: EXPECTED },
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain(process.env.DATABASE_PATH as string);
    expect(text).not.toContain("SQL");
    expect(text).not.toContain("stack");
  });
});
