# Database operations

SQLite (WAL) through `better-sqlite3` and Drizzle ORM. The database file is
`DATABASE_PATH` (default `./data/dev.db`; relative values resolve from the working directory in every environment).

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
| `pnpm seed` | The one development seed: master data (bases, equipment types), one account per role and a representative transactional dataset. It refuses to run when `NODE_ENV=production`, and a second run inserts nothing. |

`pnpm seed` loads `.env` when present (`--env-file-if-exists`), so explicit
environment variables still win. It needs `DATABASE_PATH` and a migrated
database: run `pnpm db:migrate` first.

The seed is idempotent by construction. Reference rows use fixed IDs with
`ON CONFLICT DO NOTHING`; users are matched by email and an existing account is
never modified (its password is never reset); every dataset action carries a
unique marker on its document (purchase reference, transfer/assignment notes,
expenditure/adjustment reason) and is skipped when that marker exists. After a
partial failure, a rerun finishes only the missing actions.

The transactional dataset is posted through the real module services, so
`stock_movements`, `inventory_balances`, `assets`, `audit_logs`, `purchases`,
`transfers`, `assignments`, `expenditures` and `adjustments` all stay
consistent. It covers purchases at both bases, every transfer status, every
assignment status, expenditures from available and assigned stock, and one
Admin adjustment.

The three demo accounts share the development password documented in
`README.md`. They are development-only; the password is hashed with Better
Auth's hasher and is never logged or stored in plaintext.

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
