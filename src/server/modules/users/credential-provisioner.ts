import { newId } from "@/lib/ids";
import { account } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";

export interface CredentialUserInput {
  userId: string;
  passwordHash: string;
}

/**
 * Creates the `credential` account row that lets Better Auth sign a
 * provisioned user in (LLD 02 §6.4). The password hash is produced by Better
 * Auth's own hasher *before* the transaction opens.
 *
 * This adapter isolates Better Auth's credential schema: if a pinned version
 * exposes a public admin user-creation API, only this function changes.
 */
export function createCredentialUser(tx: Tx, input: CredentialUserInput): void {
  tx.insert(account)
    .values({
      id: newId(),
      accountId: input.userId,
      providerId: "credential",
      userId: input.userId,
      password: input.passwordHash,
    })
    .run();
}
