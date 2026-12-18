import { ZodError } from "zod";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_TRANSITION"
  | "INSUFFICIENT_STOCK"
  | "CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  INSUFFICIENT_STOCK: 409,
  CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.httpStatus = ERROR_HTTP_STATUS[code];
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Invalid request.", details?: Record<string, unknown>) {
    super("VALIDATION_ERROR", message, details);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Authentication is required.") {
    super("UNAUTHENTICATED", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "You do not have permission to perform this action.",
    details?: Record<string, unknown>,
  ) {
    super("FORBIDDEN", message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(
    message = "Resource not found.",
    details?: Record<string, unknown>,
  ) {
    super("NOT_FOUND", message, details);
  }
}

export class InvalidTransitionError extends AppError {
  constructor(
    message = "The resource is not in a state that allows this action.",
    details?: Record<string, unknown>,
  ) {
    super("INVALID_TRANSITION", message, details);
  }
}

export class InsufficientStockError extends AppError {
  constructor(
    message = "Insufficient stock for this operation.",
    details?: Record<string, unknown>,
  ) {
    super("INSUFFICIENT_STOCK", message, details);
  }
}

export class ConflictError extends AppError {
  constructor(
    message = "The request conflicts with the current state.",
    details?: Record<string, unknown>,
  ) {
    super("CONFLICT", message, details);
  }
}

export class IdempotencyConflictError extends AppError {
  constructor(
    message = "Idempotency-Key was reused with a different request payload.",
    details?: Record<string, unknown>,
  ) {
    super("IDEMPOTENCY_CONFLICT", message, details);
  }
}

export class RateLimitedError extends AppError {
  constructor(message = "Too many requests. Retry later.") {
    super("RATE_LIMITED", message);
  }
}

export class InternalError extends AppError {
  constructor(message = "An unexpected error occurred.") {
    super("INTERNAL_ERROR", message);
  }
}

/**
 * Contract breach by application code (nested transaction, async callback).
 * Not a domain error: it maps to INTERNAL_ERROR and is logged with its stack.
 */
export class ProgrammerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProgrammerError";
  }
}

interface SqliteLikeError {
  code: string;
  message: string;
}

function asSqliteError(error: unknown): SqliteLikeError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code !== "string" || !code.startsWith("SQLITE_")) return undefined;
  return { code, message: typeof message === "string" ? message : "" };
}

export function flattenZodError(error: ZodError): {
  formErrors: string[];
  fieldErrors: Record<string, string[]>;
} {
  const formErrors: string[] = [];
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".");
    if (key.length === 0) {
      formErrors.push(issue.message);
      continue;
    }
    const existing = fieldErrors[key];
    if (existing) {
      existing.push(issue.message);
    } else {
      fieldErrors[key] = [issue.message];
    }
  }
  return { formErrors, fieldErrors };
}

/**
 * Maps any thrown value to the canonical error taxonomy. Runs once, at the API
 * boundary; services only throw. Never leaks the original message for unknown
 * failures.
 */
export function mapUnknownError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (error instanceof ZodError) {
    return new ValidationError("Invalid request.", flattenZodError(error));
  }

  if (error instanceof SyntaxError) {
    return new ValidationError("Malformed JSON body.");
  }

  const sqliteError = asSqliteError(error);
  if (sqliteError) {
    switch (sqliteError.code) {
      case "SQLITE_CONSTRAINT_UNIQUE":
      case "SQLITE_CONSTRAINT_PRIMARYKEY":
      case "SQLITE_CONSTRAINT_CHECK":
      case "SQLITE_CONSTRAINT_FOREIGNKEY":
      case "SQLITE_CONSTRAINT_NOTNULL":
        return new ConflictError();
      case "SQLITE_BUSY":
      case "SQLITE_BUSY_SNAPSHOT":
      case "SQLITE_LOCKED":
        return new ConflictError("The database is busy. Retry the request.", {
          retryable: true,
        });
      case "SQLITE_FULL":
      case "SQLITE_IOERR":
      case "SQLITE_CORRUPT":
        return new InternalError();
      default:
        return new InternalError();
    }
  }

  return new InternalError();
}
