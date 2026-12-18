import { getEnv } from "@/lib/env";
import { installShutdownHandlers } from "@/lib/shutdown";

/** Runs only in the Node.js runtime (see `instrumentation.ts`). */
export async function registerNode(): Promise<void> {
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
