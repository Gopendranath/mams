// Consistent online SQLite backup using the driver's backup API.
// Usage: node scripts/backup-db.mjs <source.db> <destination.db>
// Safe while the application is running: it reads a consistent snapshot and
// includes committed WAL content. The destination must not be in use.
import Database from "better-sqlite3";

const [source, destination] = process.argv.slice(2);
if (!source || !destination) {
  console.error(
    "Usage: node scripts/backup-db.mjs <source.db> <destination.db>",
  );
  process.exit(64);
}

const db = new Database(source, { readonly: true });
try {
  await db.backup(destination);
  console.log(`Backed up ${source} to ${destination}`);
} finally {
  db.close();
}
