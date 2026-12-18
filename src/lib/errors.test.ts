import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type AppError,
  ConflictError,
  ForbiddenError,
  IdempotencyConflictError,
  InsufficientStockError,
  InternalError,
  InvalidTransitionError,
  NotFoundError,
  RateLimitedError,
  UnauthenticatedError,
  ValidationError,
  flattenZodError,
  mapUnknownError,
} from "./errors";

const taxonomy: Array<[AppError, string, number]> = [
  [new ValidationError(), "VALIDATION_ERROR", 400],
  [new UnauthenticatedError(), "UNAUTHENTICATED", 401],
  [new ForbiddenError(), "FORBIDDEN", 403],
  [new NotFoundError(), "NOT_FOUND", 404],
  [new InvalidTransitionError(), "INVALID_TRANSITION", 409],
  [new InsufficientStockError(), "INSUFFICIENT_STOCK", 409],
  [new ConflictError(), "CONFLICT", 409],
  [new IdempotencyConflictError(), "IDEMPOTENCY_CONFLICT", 422],
  [new RateLimitedError(), "RATE_LIMITED", 429],
  [new InternalError(), "INTERNAL_ERROR", 500],
];

describe("error taxonomy", () => {
  it.each(taxonomy)("maps %s to its code and status", (error, code, status) => {
    expect(error.code).toBe(code);
    expect(error.httpStatus).toBe(status);
  });

  it("keeps AppError instances unchanged", () => {
    const error = new NotFoundError("Missing base.");
    expect(mapUnknownError(error)).toBe(error);
  });
});

describe("mapUnknownError", () => {
  it("flattens Zod errors with dotted paths", () => {
    const schema = z.strictObject({
      items: z.array(z.strictObject({ quantity: z.number().int().positive() })),
    });
    const parsed = schema.safeParse({ items: [{ quantity: -1 }] });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const flattened = flattenZodError(parsed.error);
    expect(flattened.fieldErrors["items.0.quantity"]).toHaveLength(1);

    const mapped = mapUnknownError(parsed.error);
    expect(mapped).toBeInstanceOf(ValidationError);
    expect(mapped.httpStatus).toBe(400);
    expect(mapped.details?.fieldErrors).toMatchObject({
      "items.0.quantity": [expect.any(String)],
    });
  });

  it("maps malformed JSON SyntaxError to a validation error", () => {
    const mapped = mapUnknownError(new SyntaxError("Unexpected token"));
    expect(mapped).toBeInstanceOf(ValidationError);
    expect(mapped.message).toBe("Malformed JSON body.");
  });

  it("maps SQLite constraint errors to CONFLICT", () => {
    const mapped = mapUnknownError(
      Object.assign(new Error("UNIQUE constraint failed"), {
        code: "SQLITE_CONSTRAINT_UNIQUE",
      }),
    );
    expect(mapped).toBeInstanceOf(ConflictError);
    expect(mapped.httpStatus).toBe(409);
  });

  it("marks SQLITE_BUSY as retryable CONFLICT", () => {
    const mapped = mapUnknownError(
      Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" }),
    );
    expect(mapped).toBeInstanceOf(ConflictError);
    expect(mapped.details).toEqual({ retryable: true });
  });

  it("maps disk and corruption failures to INTERNAL_ERROR", () => {
    for (const code of ["SQLITE_FULL", "SQLITE_IOERR", "SQLITE_CORRUPT"]) {
      const mapped = mapUnknownError(Object.assign(new Error(code), { code }));
      expect(mapped).toBeInstanceOf(InternalError);
    }
  });

  it("hides the original message of unknown errors", () => {
    const mapped = mapUnknownError(
      new Error("SQL select password from user where id = 1"),
    );
    expect(mapped).toBeInstanceOf(InternalError);
    expect(mapped.message).toBe("An unexpected error occurred.");
    expect(mapped.message).not.toContain("password");
  });
});
