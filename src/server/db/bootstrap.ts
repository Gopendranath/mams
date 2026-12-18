import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { SEED_DB_GZIP_BASE64 } from "./seed-embedded";

function isWritable(directory: string): boolean {
  try {
    accessSync(directory, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function seedDatabase(target: string, configured: string): boolean {
  if (existsSync(target)) return true;
  if (existsSync(configured)) {
    copyFileSync(configured, target);
    return true;
  }
  // Serverless bundles are read-only and the seeded file may not be traced
  // into them; the Netlify build embeds a gzipped copy instead.
  if (SEED_DB_GZIP_BASE64) {
    writeFileSync(
      target,
      gunzipSync(Buffer.from(SEED_DB_GZIP_BASE64, "base64")),
    );
    return true;
  }
  return false;
}

/**
 * Serverless hosts ship a read-only bundle and only /tmp is writable, but
 * SQLite needs a writable file even for reads (WAL mode). Point
 * DATABASE_PATH at a per-instance copy of the seeded database.
 *
 * Writes are per-instance and ephemeral: sessions and new documents live as
 * long as the instance. Local and long-lived servers keep their file.
 */
export function prepareWritableDatabase(): void {
  const configured = resolve(
    /* turbopackIgnore: true */
    process.env.DATABASE_PATH ?? join(process.cwd(), "data", "dev.db"),
  );
  if (isWritable(dirname(configured))) return;

  const target = join(tmpdir(), "mams.db");
  if (!seedDatabase(target, configured)) return;
  process.env.DATABASE_PATH = target;
}
