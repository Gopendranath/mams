import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EnvValidationError, loadEnv } from "./env";

const secret = "a".repeat(32);
const base = { BETTER_AUTH_SECRET: secret };

describe("loadEnv", () => {
  it("applies documented defaults", () => {
    const env = loadEnv({ ...base });
    expect(env.NODE_ENV).toBe("development");
    expect(env.DATABASE_PATH).toBe(resolve("./data/dev.db"));
    expect(env.BETTER_AUTH_URL).toBe("http://localhost:3000");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.IDEMPOTENCY_TTL_DAYS).toBe(30);
    expect(env.ADMIN_EMAIL).toBeUndefined();
  });

  it("defaults LOG_LEVEL to silent in test", () => {
    expect(loadEnv({ ...base, NODE_ENV: "test" }).LOG_LEVEL).toBe("silent");
  });

  it("names a missing variable without echoing values", () => {
    expect(() => loadEnv({})).toThrowError(EnvValidationError);
    try {
      loadEnv({});
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain("BETTER_AUTH_SECRET");
      expect(message).not.toContain(secret);
    }
  });

  it("rejects a too-short auth secret", () => {
    expect(() => loadEnv({ BETTER_AUTH_SECRET: "short" })).toThrowError(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("resolves a relative DATABASE_PATH identically in dev and production", () => {
    expect(
      loadEnv({
        ...base,
        NODE_ENV: "production",
        DATABASE_PATH: "relative.db",
      }).DATABASE_PATH,
    ).toBe(resolve("relative.db"));
    expect(loadEnv({ ...base, NODE_ENV: "production" }).DATABASE_PATH).toBe(
      resolve("./data/dev.db"),
    );
  });

  it("normalizes a trailing slash on BETTER_AUTH_URL", () => {
    expect(
      loadEnv({ ...base, BETTER_AUTH_URL: "http://localhost:3000/" })
        .BETTER_AUTH_URL,
    ).toBe("http://localhost:3000");
  });

  it("rejects a non-http(s) BETTER_AUTH_URL", () => {
    expect(() =>
      loadEnv({ ...base, BETTER_AUTH_URL: "ftp://example.test" }),
    ).toThrowError(/BETTER_AUTH_URL: Must be an absolute http\(s\) URL/);
  });

  it("enforces the admin credential pair and password length", () => {
    expect(() =>
      loadEnv({ ...base, ADMIN_EMAIL: "admin@example.test" }),
    ).toThrowError(/ADMIN_EMAIL and ADMIN_PASSWORD/);
    expect(() =>
      loadEnv({
        ...base,
        ADMIN_EMAIL: "admin@example.test",
        ADMIN_PASSWORD: "short",
      }),
    ).toThrowError(/ADMIN_PASSWORD/);
    const env = loadEnv({
      ...base,
      ADMIN_EMAIL: "admin@example.test",
      ADMIN_PASSWORD: "a-long-password",
    });
    expect(env.ADMIN_EMAIL).toBe("admin@example.test");
  });

  it("bounds IDEMPOTENCY_TTL_DAYS", () => {
    expect(() => loadEnv({ ...base, IDEMPOTENCY_TTL_DAYS: "0" })).toThrowError(
      /IDEMPOTENCY_TTL_DAYS/,
    );
    expect(() =>
      loadEnv({ ...base, IDEMPOTENCY_TTL_DAYS: "366" }),
    ).toThrowError(/IDEMPOTENCY_TTL_DAYS/);
    expect(
      loadEnv({ ...base, IDEMPOTENCY_TTL_DAYS: "7" }).IDEMPOTENCY_TTL_DAYS,
    ).toBe(7);
  });
});
