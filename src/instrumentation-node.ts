import { getEnv } from "@/lib/env";
import { prepareWritableDatabase } from "@/server/db/bootstrap";
import { installShutdownHandlers } from "@/lib/shutdown";

/** Runs only in the Node.js runtime (see `instrumentation.ts`). */
export async function registerNode(): Promise<void> {
  // On serverless hosts the seeded database is copied to a writable path
  // before anything reads DATABASE_PATH.
  prepareWritableDatabase();
  try {
    getEnv();
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        level: "fatal",
        time: new Date().toISOString(),
        msg: "env.validation_failed",
        error: error instanceof Error ? error.message : "Unknown error",
      })}\n`,
    );
    throw error;
  }
  installShutdownHandlers();
}
