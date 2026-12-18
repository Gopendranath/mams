import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { getDb } from "@/server/db";
import * as schema from "@/server/db/schema";

const env = getEnv();

export const auth = betterAuth({
  appName: "Military Asset Management System",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: [env.BETTER_AUTH_URL],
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
