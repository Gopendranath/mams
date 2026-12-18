import { getStore } from "@netlify/blobs";
import { auth } from "@/server/auth";

export const dynamic = "force-dynamic";

function withTimeout<T>(promise: Promise<T>): Promise<T | "timeout"> {
  return Promise.race([
    promise,
    new Promise<"timeout">((resolve) =>
      setTimeout(() => resolve("timeout"), 4000),
    ),
  ]);
}

/** Temporary diagnostic route for Netlify Blobs; removed after debugging. */
export async function GET() {
  const result: Record<string, unknown> = {
    context: Boolean(process.env.NETLIFY_BLOBS_CONTEXT),
  };
  try {
    const store = getStore({ name: "mams-probe" });
    result.set = await withTimeout(store.set("k", "v").then(() => "ok"));
    result.get = await withTimeout(store.get("k"));
    const entry = await withTimeout(store.getWithMetadata("k"));
    result.getWithMetadata =
      entry === "timeout"
        ? entry
        : entry
          ? { data: entry.data, hasEtag: Boolean(entry.etag) }
          : null;
    result.setOnlyIfNew = await withTimeout(
      store.set("k2", "v", { onlyIfNew: true }).then((r) => r.modified),
    );
    result.setOnlyIfMatch = await withTimeout(
      store.set("k2", "w", { onlyIfMatch: "bogus" }).then((r) => r.modified),
    );
  } catch (error) {
    result.error =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error);
  }

  const storage = auth.options.secondaryStorage;
  if (storage) {
    try {
      result.storageIncrement = await withTimeout(
        storage.increment("probe-rate", 60),
      );
      result.storageIncrementFresh = await withTimeout(
        storage.increment(`probe-rate-${Date.now()}`, 60),
      );
      result.manualSequence = await withTimeout(
        (async () => {
          const probeStore = getStore({ name: "mams-probe" });
          const entry = await probeStore.getWithMetadata("probe-rate");
          await probeStore.set("probe-rate", "9", {
            metadata: { expiresAt: Date.now() + 60_000 },
          });
          return entry ? `existing:${entry.data}` : "created";
        })(),
      );
      result.storageSet = await withTimeout(
        storage.set("probe-session", '{"a":1}', 60).then(() => "ok"),
      );
      result.storageGet = await withTimeout(storage.get("probe-session"));
      result.storageGetAndDelete = await withTimeout(
        storage.getAndDelete("probe-session"),
      );
    } catch (error) {
      result.storageError =
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error);
    }
  } else {
    result.storage = "not configured";
  }

  result.signIn = await withTimeout(
    auth.api
      .signInEmail({
        body: { email: "admin@mams.local", password: "DevPassword!2026" },
      })
      .then((r) => ({ ok: true, hasToken: Boolean(r.token) }))
      .catch((error: unknown) => ({
        ok: false,
        error:
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : String(error),
      })),
  );

  return Response.json(result);
}
