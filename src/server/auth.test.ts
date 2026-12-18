import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

interface BlobEntry {
  value: string;
  metadata: Record<string, unknown>;
  etag: string;
}

const { blobs, fakeStore } = vi.hoisted(() => {
  const blobs = new Map<string, BlobEntry>();
  let sequence = 0;

  const fakeStore = {
    async getWithMetadata(key: string) {
      const entry = blobs.get(key);
      if (!entry) return null;
      return { data: entry.value, etag: entry.etag, metadata: entry.metadata };
    },
    async set(
      key: string,
      value: string,
      options?: {
        metadata?: Record<string, unknown>;
        onlyIfNew?: boolean;
        onlyIfMatch?: string;
      },
    ) {
      const existing = blobs.get(key);
      if (options?.onlyIfNew && existing) return { modified: false };
      if (options?.onlyIfMatch && existing?.etag !== options.onlyIfMatch) {
        return { modified: false };
      }
      sequence += 1;
      const etag = `etag-${sequence}`;
      blobs.set(key, {
        value,
        metadata: options?.metadata ?? {},
        etag,
      });
      return { modified: true, etag };
    },
    async delete(key: string) {
      blobs.delete(key);
    },
  };

  return { blobs, fakeStore };
});

vi.mock("@netlify/blobs", () => ({
  getStore: () => fakeStore,
}));

type AuthModule = typeof import("@/server/auth");
type SecondaryStorage = NonNullable<
  AuthModule["auth"]["options"]["secondaryStorage"]
>;

let auth: AuthModule["auth"];
let storage: SecondaryStorage;

describe("Better Auth secondary storage on Netlify Blobs", () => {
  const originalBlobsContext = process.env.NETLIFY_BLOBS_CONTEXT;

  beforeAll(async () => {
    process.env.NETLIFY_BLOBS_CONTEXT = "test-context";
    vi.resetModules();
    ({ auth } = await import("@/server/auth"));
    const configured = auth.options.secondaryStorage;
    if (!configured) throw new Error("secondary storage not configured");
    storage = configured;
  });

  afterAll(() => {
    if (originalBlobsContext === undefined) {
      delete process.env.NETLIFY_BLOBS_CONTEXT;
    } else {
      process.env.NETLIFY_BLOBS_CONTEXT = originalBlobsContext;
    }
    vi.useRealTimers();
  });

  beforeEach(() => {
    blobs.clear();
    vi.useRealTimers();
  });

  it("round-trips values", async () => {
    await storage.set("session-token", '{"session":"data"}', 60);
    expect(await storage.get("session-token")).toBe('{"session":"data"}');
  });

  it("expires values when their TTL ends", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    await storage.set("session-token", "value", 60);
    expect(await storage.get("session-token")).toBe("value");

    vi.setSystemTime(new Date("2026-01-01T00:01:01Z"));
    expect(await storage.get("session-token")).toBeNull();
    expect(blobs.has("session-token")).toBe(false);
  });

  it("increments counters and resets them after the TTL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    expect(await storage.increment("127.0.0.1|/sign-in", 10)).toBe(1);
    expect(await storage.increment("127.0.0.1|/sign-in", 10)).toBe(2);

    // Increments keep the window's original expiry (Redis EXPIRE NX).
    const expiry = blobs.get("127.0.0.1|/sign-in")?.metadata.expiresAt;
    expect(expiry).toBe(Date.now() + 10_000);

    vi.setSystemTime(new Date("2026-01-01T00:00:11Z"));
    expect(await storage.increment("127.0.0.1|/sign-in", 10)).toBe(1);
  });

  it("deletes values on getAndDelete", async () => {
    await storage.set("verification", "code", 60);
    expect(await storage.getAndDelete("verification")).toBe("code");
    expect(await storage.get("verification")).toBeNull();
  });
});
