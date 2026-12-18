import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs before any test module is imported, so getEnv() sees this per worker.
const root = join(tmpdir(), "opencode");
mkdirSync(root, { recursive: true });
const directory = mkdtempSync(join(root, "mams-test-"));

const env = process.env as Record<string, string | undefined>;
env.NODE_ENV = "test";
env.DATABASE_PATH = join(directory, "test.db");
env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
env.BETTER_AUTH_URL = "http://localhost:3000";
env.LOG_LEVEL = "silent";
