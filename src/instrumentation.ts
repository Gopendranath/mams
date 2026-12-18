/**
 * Node-only startup hook: validate the environment once (fail fast) and
 * install graceful-shutdown handlers. Skipped during `next build` so the build
 * never opens the database or requires runtime secrets.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { registerNode } = await import("./instrumentation-node");
  await registerNode();
}
