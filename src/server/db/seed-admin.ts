import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { newId } from "@/lib/ids";
import { closeDb, getDb } from "@/server/db";
import { user } from "@/server/db/schema";
import { withTransaction } from "@/server/db/tx";
import { createCredentialUser } from "@/server/modules/users/credential-provisioner";

/**
 * Bootstrap Admin seed (LLD 02 §5.2, HLD 11.3). Reads ADMIN_EMAIL and
 * ADMIN_PASSWORD, creates one active Admin through the same credential
 * provisioning path as user administration, and refuses to touch an existing
 * account. It never resets a password and never logs one.
 */

export interface BootstrapAdminResult {
  userId: string;
  email: string;
}

export class BootstrapAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BootstrapAdminError";
  }
}

function findUserIdByEmail(
  executor: Pick<ReturnType<typeof getDb>, "select">,
  email: string,
): string | undefined {
  return executor
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .get()?.id;
}

export async function seedAdmin(
  email: string,
  password: string,
): Promise<BootstrapAdminResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (password.length < 12 || password.length > 128) {
    throw new BootstrapAdminError(
      "ADMIN_PASSWORD must be between 12 and 128 characters.",
    );
  }

  if (findUserIdByEmail(getDb(), normalizedEmail)) {
    throw new BootstrapAdminError(
      `Refusing to seed admin: an account with ${normalizedEmail} already exists.`,
    );
  }

  // scrypt is CPU-bound: hash before the transaction opens (contract §10).
  const passwordHash = await hashPassword(password);
  const userId = newId();
  const now = new Date();

  withTransaction((tx) => {
    // Re-check under the write lock in case another process raced the seed.
    if (findUserIdByEmail(tx, normalizedEmail)) {
      throw new BootstrapAdminError(
        `Refusing to seed admin: an account with ${normalizedEmail} already exists.`,
      );
    }

    tx.insert(user)
      .values({
        id: userId,
        name: "Administrator",
        email: normalizedEmail,
        emailVerified: true,
        role: "ADMIN",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    createCredentialUser(tx, { userId, passwordHash });
  });

  return { userId, email: normalizedEmail };
}

function isMain(): boolean {
  const entry = process.argv[1];
  return (
    entry !== undefined &&
    import.meta.url === pathToFileURL(resolve(entry)).href
  );
}

if (isMain()) {
  const run = async (): Promise<void> => {
    const env = getEnv();
    if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
      throw new BootstrapAdminError(
        "ADMIN_EMAIL and ADMIN_PASSWORD must both be set to seed the first Admin.",
      );
    }
    const result = await seedAdmin(env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
    console.log(
      `Bootstrap admin created: ${result.email} (id ${result.userId}). Remove ADMIN_EMAIL/ADMIN_PASSWORD from the environment after seeding.`,
    );
  };

  run()
    .catch((error: unknown) => {
      console.error(
        error instanceof Error ? error.message : "Bootstrap admin seed failed.",
      );
      process.exitCode = 1;
    })
    .finally(() => {
      closeDb();
    });
}
