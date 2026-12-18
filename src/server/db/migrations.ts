import journal from "../../../drizzle/meta/_journal.json";

/**
 * Number of migrations this build knows about, from the committed Drizzle
 * journal. Bundled at build time so a running binary is compared against its
 * own migration set, not whatever happens to be on disk.
 */
export function expectedMigrationCount(): number {
  return journal.entries.length;
}
