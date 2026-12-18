import { eq } from "drizzle-orm";
import { session } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";

/**
 * The single adapter that deletes session rows (LLD 02 §8.5). Called inside
 * the same transaction as the role/access change, so revocation commits or
 * rolls back with it. Returns the number of revoked sessions.
 */
export function revokeAllForUser(tx: Tx, userId: string): number {
  return tx.delete(session).where(eq(session.userId, userId)).run().changes;
}
