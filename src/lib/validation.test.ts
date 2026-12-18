import { describe, expect, it } from "vitest";
import { z } from "zod";
import { newId } from "./ids";
import { ValidationError } from "./errors";
import {
  MAX_JSON_BODY_BYTES,
  businessDateSchema,
  idSchema,
  parseBody,
  parseParams,
  parseQuery,
} from "./validation";

function jsonRequest(body: string, contentType = "application/json") {
  return new Request("http://localhost/api/v1/test", {
    method: "POST",
    headers: { "content-type": contentType },
    body,
  });
}

describe("parseBody", () => {
  const schema = z.strictObject({ name: z.string() });

  it("parses a valid JSON body", async () => {
    await expect(
      parseBody(jsonRequest(JSON.stringify({ name: "base" })), schema),
    ).resolves.toEqual({ name: "base" });
  });

  it("rejects a non-JSON content type", async () => {
    await expect(
      parseBody(jsonRequest("name=base", "text/plain"), schema),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects malformed JSON", async () => {
    await expect(parseBody(jsonRequest("{oops"), schema)).rejects.toThrowError(
      "Malformed JSON body.",
    );
  });

  it("rejects a body above the 1 MiB limit", async () => {
    const oversized = JSON.stringify({
      name: "x".repeat(MAX_JSON_BODY_BYTES + 1),
    });
    await expect(
      parseBody(jsonRequest(oversized), schema),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      details: { limitBytes: MAX_JSON_BODY_BYTES },
    });
  });

  it("surfaces schema failures as ZodError", async () => {
    await expect(
      parseBody(jsonRequest(JSON.stringify({ extra: true })), schema),
    ).rejects.toMatchObject({ name: "ZodError" });
  });
});

describe("parseQuery", () => {
  const schema = z.strictObject({ page: z.string() });

  it("parses known parameters", () => {
    expect(parseQuery(new URL("http://localhost/x?page=2"), schema)).toEqual({
      page: "2",
    });
  });

  it("rejects unknown parameters", () => {
    expect(() =>
      parseQuery(new URL("http://localhost/x?page=2&evil=1"), schema),
    ).toThrowError();
  });

  it("rejects repeated parameters instead of silently picking one", () => {
    expect(() =>
      parseQuery(new URL("http://localhost/x?page=1&page=2"), schema),
    ).toThrowError();
  });
});

describe("parseParams", () => {
  it("parses route params", () => {
    expect(parseParams({ id: "abc" }, z.object({ id: z.string() }))).toEqual({
      id: "abc",
    });
  });
});

describe("idSchema and businessDateSchema", () => {
  it("accepts generated UUIDv7 ids and rejects junk", () => {
    expect(idSchema.safeParse(newId()).success).toBe(true);
    expect(idSchema.safeParse("not-an-id").success).toBe(false);
  });

  it("accepts real calendar days only", () => {
    expect(businessDateSchema.safeParse("2026-02-28").success).toBe(true);
    expect(businessDateSchema.safeParse("2026-02-30").success).toBe(false);
    expect(businessDateSchema.safeParse("2026-2-3").success).toBe(false);
  });
});
