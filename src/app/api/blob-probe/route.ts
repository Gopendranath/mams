import { getStore } from "@netlify/blobs";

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
  return Response.json(result);
}
