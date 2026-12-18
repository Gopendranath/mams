import { isAbsolute } from "node:path";
import { z } from "zod";

export type NodeEnv = "development" | "test" | "production";

export type LogLevel =
  "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";

export interface Env {
  NODE_ENV: NodeEnv;
  DATABASE_PATH: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  LOG_LEVEL: LogLevel;
  IDEMPOTENCY_TTL_DAYS: number;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
}

/**
 * Startup configuration error. The message names variables and reasons only,
 * never their values.
 */
export class EnvValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvValidationError";
  }
}

const emptyToUndefined = (value: unknown): unknown =>
  value === "" ? undefined : value;

const nodeEnvSchema = z.enum(["development", "test", "production"]);
const logLevelSchema = z.enum([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

const envSchema = z.object({
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    nodeEnvSchema.default("development"),
  ),
  DATABASE_PATH: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
  BETTER_AUTH_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  LOG_LEVEL: z.preprocess(emptyToUndefined, logLevelSchema.optional()),
  IDEMPOTENCY_TTL_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(365).optional(),
  ),
  ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.email().optional()),
  ADMIN_PASSWORD: z.preprocess(
    emptyToUndefined,
    z.string().min(12, "must be at least 12 characters").optional(),
  ),
});

const DEFAULT_DATABASE_PATH = "./data/dev.db";
const DEFAULT_AUTH_URL = "http://localhost:3000";
const DEFAULT_IDEMPOTENCY_TTL_DAYS = 30;

function normalizeAuthUrl(raw: string): string {
  return raw.replace(/\/+$/, "");
}

/**
 * Pure environment loader: parses `source`, applies documented defaults and
 * throws `EnvValidationError` naming variables and reasons only.
 */
export function loadEnv(
  source: Record<string, string | undefined> = process.env,
): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new EnvValidationError(
      `Invalid environment configuration: ${details}`,
    );
  }

  const data = parsed.data;
  const nodeEnv = data.NODE_ENV;
  const problems: string[] = [];

  const databasePath = data.DATABASE_PATH ?? DEFAULT_DATABASE_PATH;
  if (nodeEnv === "production") {
    if (!data.DATABASE_PATH) {
      problems.push("DATABASE_PATH: Required in production");
    } else if (!isAbsolute(databasePath)) {
      problems.push("DATABASE_PATH: Must be an absolute path in production");
    }
  }

  const rawAuthUrl = data.BETTER_AUTH_URL ?? DEFAULT_AUTH_URL;
  let authUrl = rawAuthUrl;
  try {
    const parsedUrl = new URL(rawAuthUrl);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
    authUrl = normalizeAuthUrl(rawAuthUrl);
  } catch {
    problems.push("BETTER_AUTH_URL: Must be an absolute http(s) URL");
  }

  const hasAdminEmail = data.ADMIN_EMAIL !== undefined;
  const hasAdminPassword = data.ADMIN_PASSWORD !== undefined;
  if (hasAdminEmail !== hasAdminPassword) {
    problems.push(
      "ADMIN_EMAIL: ADMIN_EMAIL and ADMIN_PASSWORD must be provided together",
    );
  }

  if (problems.length > 0) {
    throw new EnvValidationError(
      `Invalid environment configuration: ${problems.join("; ")}`,
    );
  }

  return {
    NODE_ENV: nodeEnv,
    DATABASE_PATH: databasePath,
    BETTER_AUTH_SECRET: data.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: authUrl,
    LOG_LEVEL: data.LOG_LEVEL ?? (nodeEnv === "test" ? "silent" : "info"),
    IDEMPOTENCY_TTL_DAYS:
      data.IDEMPOTENCY_TTL_DAYS ?? DEFAULT_IDEMPOTENCY_TTL_DAYS,
    ADMIN_EMAIL: data.ADMIN_EMAIL,
    ADMIN_PASSWORD: data.ADMIN_PASSWORD,
  };
}

let cached: Env | undefined;

/** Process-wide environment singleton. The only reader of `process.env`. */
export function getEnv(): Env {
  cached ??= loadEnv();
  return cached;
}
