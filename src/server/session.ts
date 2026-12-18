import { headers } from "next/headers";

/**
 * Reads the Better Auth session on the server.
 * The auth module is imported lazily so builds never open the database.
 */
export async function getSession() {
  const { auth } = await import("@/server/auth");
  return auth.api.getSession({ headers: await headers() });
}
