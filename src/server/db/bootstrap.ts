import { accessSync, constants, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

function isWritable(directory: string): boolean {
  try {
    accessSync(directory, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Serverless hosts ship a read-only bundle and only /tmp is writable, but
 * SQLite needs a writable file even for reads (WAL mode). Copy the seeded
 * database once per instance and point DATABASE_PATH at the copy.
 *
 * Writes are per-instance and ephemeral: sessions and new documents live as
 * long as the instance. Local and long-lived servers keep their file.
 */
export function prepareWritableDatabase(): void {
  const configured = resolve(
    /* turbopackIgnore: true */
    process.env.DATABASE_PATH ?? join(process.cwd(), "data", "dev.db"),
  );
  if (!existsSync(/* turbopackIgnore: true */ configured)) return;
  if (isWritable(dirname(configured))) return;

  const target = join(tmpdir(), "mams.db");
  if (!existsSync(target)) {
    copyFileSync(configured, target);
  }
  process.env.DATABASE_PATH = target;
}
