import { closeDb, getSqlite } from "@/server/db";
import { createLogger } from "./logger";

export interface ShutdownCoordinator {
  readonly draining: boolean;
  /** Registers one in-flight unit of work; the returned release is idempotent. */
  track(): () => void;
  begin(reason: string): void;
}

let draining = false;
let inFlight = 0;

const coordinator: ShutdownCoordinator = {
  get draining() {
    return draining;
  },
  track() {
    inFlight += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      inFlight -= 1;
    };
  },
  begin(reason: string) {
    if (draining) return;
    draining = true;
    createLogger()("info", { reason }, "app.shutdown.begin");
  },
};

export function getShutdown(): ShutdownCoordinator {
  return coordinator;
}

/** Current in-flight request count; exposed for diagnostics and tests. */
export function inFlightCount(): number {
  return inFlight;
}

function checkpointAndClose(): void {
  try {
    getSqlite().pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // The database may never have been opened or may already be closed.
  }
  try {
    closeDb();
  } catch {
    // Idempotent best effort during shutdown.
  }
}

async function waitForDrain(graceMs: number): Promise<boolean> {
  const deadline = Date.now() + graceMs;
  while (inFlight > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return inFlight === 0;
}

let installed = false;

/**
 * Installs signal handlers once: the first signal drains in-flight requests
 * (bounded by `graceMs`, default 10 s), checkpoints WAL and closes the
 * database; a second signal forces exit 130.
 */
export function installShutdownHandlers(
  options: { graceMs?: number } = {},
): void {
  if (installed) return;
  installed = true;

  const graceMs = options.graceMs ?? 10_000;
  const logger = createLogger();
  let stopping = false;

  const handleSignal = (signal: NodeJS.Signals): void => {
    if (stopping) {
      logger("warn", { reason: signal }, "app.shutdown.forced");
      process.exit(130);
    }
    stopping = true;
    const startedAt = Date.now();
    coordinator.begin(signal);
    void (async () => {
      const drained = await waitForDrain(graceMs);
      if (!drained) {
        logger("warn", { reason: signal, inFlight }, "app.shutdown.timeout");
      }
      checkpointAndClose();
      logger(
        "info",
        { reason: signal, durationMs: Date.now() - startedAt },
        "app.shutdown.complete",
      );
      process.exit(0);
    })();
  };

  process.on("SIGTERM", handleSignal);
  process.on("SIGINT", handleSignal);
  if (process.platform === "win32") {
    process.on("SIGBREAK", handleSignal);
  }

  process.on("uncaughtException", (error) => {
    logger("fatal", { err: error }, "app.fatal");
    checkpointAndClose();
    process.exit(1);
  });
  process.on("unhandledRejection", (reason) => {
    logger("fatal", { err: reason }, "app.fatal");
    checkpointAndClose();
    process.exit(1);
  });
}
