import { getEnv, type LogLevel } from "./env";

export interface Logger {
  (level: LogLevel, bindings: Record<string, unknown>, msg: string): void;
  child(bindings: Record<string, unknown>): Logger;
}

const LEVEL_RANK: Record<Exclude<LogLevel, "silent">, number> = {
  fatal: 60,
  error: 50,
  warn: 40,
  info: 30,
  debug: 20,
  trace: 10,
};

const REDACTED = "[REDACTED]";

const REDACTED_KEYS = new Set([
  "cookie",
  "set-cookie",
  "authorization",
  "password",
  "token",
  "secret",
]);

function shouldRedact(key: string): boolean {
  const normalized = key.toLowerCase();
  return (
    REDACTED_KEYS.has(normalized) ||
    normalized.endsWith(".password") ||
    normalized.endsWith(".token")
  );
}

function redactValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item, seen));
    }
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = shouldRedact(key) ? REDACTED : redactValue(entry, seen);
    }
    return output;
  } finally {
    seen.delete(value);
  }
}

function redactBindings(
  bindings: Record<string, unknown>,
): Record<string, unknown> {
  return redactValue(bindings, new WeakSet()) as Record<string, unknown>;
}

function isEnabled(level: LogLevel, configured: LogLevel): boolean {
  if (configured === "silent") return false;
  if (level === "silent") return false;
  return LEVEL_RANK[level] >= LEVEL_RANK[configured];
}

/**
 * Minimal structured JSON logger: one line per event on stdout, matching the
 * pino field shape (`level`, `time`, `msg` plus bindings) without the pino
 * dependency. Unknown values are redacted defensively; callers still must not
 * pass bodies, query strings or credentials.
 */
export function createLogger(bindings: Record<string, unknown> = {}): Logger {
  const logger = ((
    level: LogLevel,
    extra: Record<string, unknown>,
    msg: string,
  ): void => {
    const configured = getEnv().LOG_LEVEL;
    if (!isEnabled(level, configured)) return;
    const line = {
      ...redactBindings({ ...bindings, ...extra }),
      level,
      time: new Date().toISOString(),
      msg,
    };
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }) as Logger;

  logger.child = (childBindings: Record<string, unknown>): Logger =>
    createLogger({ ...bindings, ...childBindings });

  return logger;
}
