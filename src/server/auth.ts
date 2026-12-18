import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { getDb } from "@/server/db";
import * as schema from "@/server/db/schema";

const env = getEnv();

/** 8 h absolute session lifetime, also used as the cookie-cache ceiling. */
const SESSION_SECONDS = 60 * 60 * 8;

/**
 * Netlify functions run from a read-only bundle and each instance keeps its
 * own SQLite copy in /tmp, so a session written by one instance is invisible
 * to the next one: users had to sign in twice and were signed out while
 * navigating. A signed session cookie cache lets every instance validate the
 * session without a database read, which removes that dependency.
 *
 * Trade-off: while the cached cookie is valid (up to the session lifetime),
 * a role change or deactivation is not seen until the cache expires. Locally
 * the cache stays off and revocation is immediate.
 *
 * NETLIFY_BLOBS_CONTEXT is injected into the function runtime by Netlify and
 * is the reliable signal; NETLIFY itself is a build-time variable.
 */
const SERVERLESS = Boolean(process.env.NETLIFY_BLOBS_CONTEXT);

export const auth = betterAuth({
  appName: "Military Asset Management System",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: [
    ...new Set(
      [
        env.BETTER_AUTH_URL,
        process.env.URL,
        process.env.DEPLOY_PRIME_URL,
        process.env.DEPLOY_URL,
      ].filter((value): value is string => Boolean(value)),
    ),
  ],
  database: drizzleAdapter(getDb(), {
    provider: "sqlite",
    schema,
  }),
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
    expiresIn: SESSION_SECONDS,
    updateAge: 60 * 15, // 15 min sliding
    cookieCache: {
      enabled: SERVERLESS,
      maxAge: SESSION_SECONDS,
    },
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
