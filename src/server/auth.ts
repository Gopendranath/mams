import { getStore, type Store } from "@netlify/blobs";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { getDb } from "@/server/db";
import * as schema from "@/server/db/schema";

const env = getEnv();

/** Compare-and-swap retries before a counter write degrades to best effort. */
const INCREMENT_ATTEMPTS = 8;

/** Matches Better Auth's own revoked-session marker TTL (at least one day). */
const REVOKED_SESSION_MARKER_TTL_SECONDS = 24 * 60 * 60;

type BlobMetadata = Record<string, unknown>;

function expiresAt(metadata: BlobMetadata): number | undefined {
  const value = metadata.expiresAt;
  return typeof value === "number" ? value : undefined;
}

function isExpired(metadata: BlobMetadata, now: number): boolean {
  const expiry = expiresAt(metadata);
  return expiry !== undefined && expiry <= now;
}

/**
 * Better Auth secondary storage backed by Netlify Blobs.
 *
 * Netlify functions run from a read-only bundle, so `bootstrap.ts` unpacks the
 * seeded SQLite copy into /tmp once per instance. Session rows written there
 * are invisible to the next instance, which is why users had to sign in twice
 * and were signed out while navigating. Blobs is shared and durable, so a
 * session written by one instance is readable by every other one.
 *
 * Assumptions, verified against @netlify/blobs 11:
 * - `getStore` gets site and token from the function environment. It is only
 *   called on Netlify (`NETLIFY=true`), so local runs never need them.
 * - Blobs has no TTL. Expiry is kept in blob metadata and enforced on read;
 *   expired entries are deleted lazily. Set/get still receive the TTL that
 *   Better Auth passes and derive the absolute expiry from it.
 * - Blobs has no atomic increment or get-and-delete. `increment` retries a
 *   conditional-write compare-and-swap (last attempt is best effort, so a lost
 *   count can only weaken rate limiting). `getAndDelete` is read-then-delete,
 *   which leaves a tiny double-consume window for verification tokens.
 * - Strong consistency is required: eventual reads of a just-revoked session
 *   could keep it valid for up to 60 seconds.
 */
function netlifyBlobSecondaryStorage() {
  // Created on first use, not at module load: `next build` also runs with
  // NETLIFY=true, and only the function runtime provides the Blobs context.
  let store: Store | undefined;
  function blobs(): Store {
    store ??= getStore({ name: "mams-auth", consistency: "strong" });
    return store;
  }

  async function get(key: string): Promise<string | null> {
    const entry = await blobs().getWithMetadata(key);
    if (!entry) return null;
    if (isExpired(entry.metadata, Date.now())) {
      await blobs().delete(key);
      return null;
    }
    return entry.data;
  }

  return {
    get,
    async getAndDelete(key: string): Promise<string | null> {
      const value = await get(key);
      if (value !== null) await blobs().delete(key);
      return value;
    },
    async increment(key: string, ttl: number): Promise<number> {
      if (!Number.isFinite(ttl) || ttl <= 0) {
        throw new TypeError("Secondary storage TTL must be a positive number");
      }
      for (let attempt = 0; ; attempt += 1) {
        const entry = await blobs().getWithMetadata(key);
        const now = Date.now();
        const active =
          entry !== null && !isExpired(entry.metadata, now) ? entry : null;
        const current = active ? Number(active.data) : 0;
        const next = (Number.isFinite(current) ? current : 0) + 1;
        // Keep the window's original expiry while it is live: like Redis
        // EXPIRE NX, increments must not extend the window.
        const metadata =
          active && expiresAt(active.metadata) !== undefined
            ? active.metadata
            : { expiresAt: now + ttl * 1000 };

        if (attempt >= INCREMENT_ATTEMPTS) {
          await blobs().set(key, String(next), { metadata });
          return next;
        }
        if (entry === null) {
          const created = await blobs().set(key, String(next), {
            onlyIfNew: true,
            metadata,
          });
          if (created.modified) return next;
        } else if (entry.etag) {
          const updated = await blobs().set(key, String(next), {
            onlyIfMatch: entry.etag,
            metadata,
          });
          if (updated.modified) return next;
        } else {
          await blobs().set(key, String(next), { metadata });
          return next;
        }
      }
    },
    async set(key: string, value: string, ttl?: number): Promise<void> {
      await blobs().set(
        key,
        value,
        ttl !== undefined && ttl > 0
          ? { metadata: { expiresAt: Date.now() + ttl * 1000 } }
          : undefined,
      );
    },
    async delete(key: string): Promise<void> {
      await blobs().delete(key);
    },
  };
}

/**
 * Netlify injects the Blobs context into functions as NETLIFY_BLOBS_CONTEXT
 * (see @netlify/blobs). `NETLIFY=true` is a build-time variable only, so it
 * cannot gate runtime storage.
 */
const secondaryStorage = process.env.NETLIFY_BLOBS_CONTEXT
  ? netlifyBlobSecondaryStorage()
  : undefined;

/**
 * Revokes every cached session of a user in shared storage. The SQLite session
 * rows are deleted in the same transaction as the role/access change, but on
 * Netlify the live sessions are Blobs entries; Better Auth rejects them when
 * this marker is newer than the session. Must run after the transaction
 * commits (no external I/O inside it).
 */
export async function revokeCachedSessions(userId: string): Promise<void> {
  if (!secondaryStorage) return;
  const key = `revoked-sessions-before-${userId}`;
  const previous = Number(await secondaryStorage.get(key)) || 0;
  await secondaryStorage.set(
    key,
    String(Math.max(Date.now(), previous)),
    REVOKED_SESSION_MARKER_TTL_SECONDS,
  );
}

function trustedOrigins(): string[] {
  // Preview and branch deploys get their own origins; Better Auth rejects a
  // sign-in whose Origin is not listed.
  return [
    ...new Set(
      [
        env.BETTER_AUTH_URL,
        process.env.URL,
        process.env.DEPLOY_PRIME_URL,
        process.env.DEPLOY_URL,
      ].filter((value): value is string => Boolean(value)),
    ),
  ];
}

export const auth = betterAuth({
  appName: "Military Asset Management System",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: trustedOrigins(),
  database: drizzleAdapter(getDb(), {
    provider: "sqlite",
    schema,
  }),
  // Netlify functions each get their own SQLite copy, so sessions must live
  // in shared storage there. Locally SQLite stays authoritative.
  secondaryStorage,
  emailAndPassword: {
    enabled: true,
    // Accounts are Admin-provisioned (HLD A10); no public registration.
    disableSignUp: true,
    minPasswordLength: 12,
    requireEmailVerification: false,
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "LOGISTICS_OFFICER",
        // Server-owned: never accepted from /api/auth self-service input.
        input: false,
      },
      isActive: {
        type: "boolean",
        required: false,
        defaultValue: true,
        input: false,
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 8, // 8 h absolute
    updateAge: 60 * 15, // 15 min sliding
    // Revocation must be immediate: never serve a cached session.
    cookieCache: { enabled: false },
  },
  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
  },
  databaseHooks: {
    session: {
      create: {
        // An inactive account cannot obtain a session. The error matches a
        // wrong password so the response reveals no account state.
        before: async (session) => {
          const row = getDb()
            .select({ isActive: schema.user.isActive })
            .from(schema.user)
            .where(eq(schema.user.id, session.userId))
            .get();
          if (row?.isActive === false) {
            throw new APIError("UNAUTHORIZED", {
              message: "Invalid email or password.",
            });
          }
        },
      },
    },
  },
});

export type Auth = typeof auth;
