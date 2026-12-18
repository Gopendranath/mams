import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { getEnv } from "@/lib/env";
import { closeDb } from "@/server/db";
import { BootstrapAdminError, seedAdmin } from "./seed-admin";
import { seedReferenceData } from "./seed";

/**
 * Single seed entry point (`pnpm seed`):
 * - reference data is always seeded (idempotent, never updates or deletes);
 * - the first Admin is seeded only when ADMIN_EMAIL and ADMIN_PASSWORD are
 *   set, and an existing account is reported as skipped instead of failing.
 */
export async function seedAll(): Promise<void> {
  const reference = seedReferenceData();
  console.log(
    `Reference data: ${reference.basesInserted} base(s), ${reference.equipmentTypesInserted} equipment type(s) inserted.`,
  );

  const env = getEnv();
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    console.log(
      "Admin seed skipped: set ADMIN_EMAIL and ADMIN_PASSWORD (or run pnpm seed:admin).",
    );
    return;
  }

  try {
    const admin = await seedAdmin(env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
    console.log(
      `Bootstrap admin created: ${admin.email}. Remove ADMIN_EMAIL/ADMIN_PASSWORD from the environment after seeding.`,
    );
  } catch (error) {
    if (
      error instanceof BootstrapAdminError &&
      error.message.startsWith("Refusing to seed admin")
    ) {
      console.log(`Admin seed skipped: ${error.message}`);
      return;
    }
    throw error;
  }
}

function isMain(): boolean {
  const entry = process.argv[1];
  return (
    entry !== undefined &&
    import.meta.url === pathToFileURL(resolve(entry)).href
  );
}

if (isMain()) {
  seedAll()
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "Seed failed.");
      process.exitCode = 1;
    })
    .finally(() => {
      closeDb();
    });
}
