# Database operations

SQLite (WAL) through `better-sqlite3` and Drizzle ORM. The database file is
`DATABASE_PATH` (`./data/dev.db` by default, absolute in production).

## Migrations

| Command | Purpose |
|---|---|
| `pnpm db:generate` | Diff `src/server/db/schema.ts` against the snapshots and write a SQL migration. |
| `pnpm db:generate:custom --name <name>` | Write an empty migration for SQL Drizzle Kit cannot model (triggers, indexes on Better Auth tables, data fixes). |
| `pnpm db:migrate` | Apply pending migrations to `DATABASE_PATH`. |
| `pnpm db:check` | Validate journal and snapshot consistency. |
| `pnpm db:studio` | Inspect the database in Drizzle Studio. |

Workflow: edit the schema, run `pnpm db:generate`, review the SQL, run
`pnpm db:migrate` on a scratch copy first, then on the real database. Custom
migrations are ordinary SQL files in `drizzle/`; they are reviewed like code and
must be safe to replay on an empty database (CI migrates an empty temp DB).

Never edit an applied migration. Add a new one.

## Append-only triggers

`drizzle/0002_append_only.sql` installs `BEFORE UPDATE`/`BEFORE DELETE` triggers
that abort with `RAISE(ABORT, ...)`. They protect the ledger and audit trail even
from ad-hoc SQL; application code is not the only line of defence.

| Table | Triggers | Rejects |
|---|---|---|
| `stock_movements` | `trg_stock_movements_no_update`, `trg_stock_movements_no_delete` | every UPDATE and DELETE |
| `adjustments` | `trg_adjustments_no_update`, `trg_adjustments_no_delete` | every UPDATE and DELETE |
| `assets` | `trg_assets_identity_immutable` | UPDATE of `serial_number`, `equipment_type_id`, `created_at` |
| `audit_logs` | `audit_logs_no_update`, `audit_logs_no_delete` | every UPDATE and DELETE |
| `assignment_returns` | `trg_assignment_returns_no_update`, `trg_assignment_returns_no_delete` | every UPDATE and DELETE |
| `expenditures` | `trg_expenditures_no_update`, `trg_expenditures_no_delete` | every UPDATE and DELETE |
| `expenditure_items` | `trg_expenditure_items_no_update`, `trg_expenditure_items_no_delete` | every UPDATE and DELETE |

INSERT stays allowed. `inventory_balances` is intentionally mutable: it is a
projection rebuilt from the ledger. `assets` stays mutable for `status`,
`base_id` and `updated_at`; `assignments`, `assignment_items`, `transfers` and
the other document tables keep their documented state transitions.

Because append-only rows cannot be deleted, tests use a fresh database file per
file and assert on the IDs they created. Do not try to truncate these tables.

`drizzle/0003_user_role_active_index.sql` adds `ix_user_role_is_active` on
`user (role, is_active)` for the last-admin count. It is a plain `CREATE INDEX`,
so no table rebuild. No CHECK constraints are added to Better Auth's `user`
table: SQLite would require a full rebuild of an auth-owned table, and the
values are already validated by Zod and the service layer.

## Seeds

| Command | Behavior |
|---|---|
| `pnpm seed` | Single entry point: always seeds reference data, then creates the first Admin only when `ADMIN_EMAIL`/`ADMIN_PASSWORD` are set. An existing Admin account is reported as skipped, not an error. |
| `pnpm db:seed` | Inserts two example bases (`ALPHA`, `BRAVO`) and three equipment types with fixed IDs. Idempotent: existing rows are left untouched (`ON CONFLICT DO NOTHING`). Never updates or deletes. |
| `pnpm seed:admin` | Creates the first Admin from `ADMIN_EMAIL`/`ADMIN_PASSWORD` using the same credential provisioning path as user administration. Refuses to run when an account with that email exists; it never resets a password. The password is hashed before the transaction and is never logged. |

`seed:admin` needs `DATABASE_PATH`, `BETTER_AUTH_SECRET` and both admin
variables. Remove `ADMIN_EMAIL`/`ADMIN_PASSWORD` from the environment after
seeding (LLD 02 §5.2). All three commands load `.env` when present
(`--env-file-if-exists`), so explicit environment variables still win.

## Backup and restore

Backups are the only protection for append-only rows: triggers prevent
deletion, not disk loss, corruption or ransomware.

Consistent online backup (WAL-aware, no downtime):

```powershell
New-Item -ItemType Directory -Force ./data/backups | Out-Null
node scripts/backup-db.mjs ./data/dev.db ./data/backups/dev-2026-12-18.db
```

`scripts/backup-db.mjs` uses `better-sqlite3`'s backup API: a consistent
snapshot that includes committed WAL content. On a stopped database you may
copy the file directly instead.

Restore:

1. Stop the application (one writer per database file).
2. Keep the current file, `-wal` and `-shm` as an emergency copy.
3. Copy the backup over `DATABASE_PATH`.
4. Delete stale `<DATABASE_PATH>-wal` and `<DATABASE_PATH>-shm` files.
5. Start the application; run `pnpm db:migrate` if the backup predates the
   current code.

Never restore only the main file while a stale WAL is present: SQLite may
replay it over the restored data. Verify a restore with `pnpm db:check`, a row
count on `audit_logs`/`stock_movements`, and a read-only sign-in. Run restore
drills against a copy, not the live database.
