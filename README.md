# MAMS

Military Asset Management System: a Next.js (App Router) application for auditable, multi-base inventory and logistics, backed by SQLite and Better Auth.

**Live demo:** https://mams-demo-gopendranath.netlify.app - sign in with a demo account below (password `DevPassword!2026`).

> The demo runs on Netlify with an ephemeral SQLite copy: documents and sessions created there live only as long as the server instance. The seeded dataset is restored on every deploy.

## Requirements

- Node.js 26 (LTS)
- pnpm 12

## Setup

```bash
pnpm install
cp .env.example .env
# set BETTER_AUTH_SECRET (at least 32 chars):
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
pnpm db:migrate
pnpm seed
pnpm dev
```

Open http://localhost:3000 and sign in with one of the demo accounts below.

For a step-by-step, non-programmer walkthrough (setup, demo logins, test checklist and troubleshooting), see [`REVIEWER_GUIDE.md`](./REVIEWER_GUIDE.md).

The local database lives at `./data/dev.db` (gitignored, WAL mode). `pnpm seed`
is the supported way to get a working development database. Public sign-up is
disabled (see `LLD/02`): accounts come from the seed or from an Admin.

## Scripts

| Script | Purpose |
|---|---|
| `pnpm dev` | Development server (Turbopack) |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm typecheck` | Generate route types, then `tsc --noEmit` |
| `pnpm lint` | Biome check (lint + format) |
| `pnpm lint:fix` | Biome check with safe fixes |
| `pnpm format` | Biome format |
| `pnpm auth:generate` | Regenerate Better Auth's Drizzle schema after auth config changes |
| `pnpm db:generate` | Generate a Drizzle migration from the schema |
| `pnpm db:generate:custom --name <name>` | Write an empty migration for hand-written SQL (triggers, indexes) |
| `pnpm db:migrate` | Apply pending migrations to `DATABASE_PATH` |
| `pnpm db:check` | Validate migration history |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm seed` | Development seed: master data, demo accounts and a transactional dataset. Refuses production; idempotent |

## Demo data (development only)

`pnpm seed` creates two bases (`ALPHA`, `BRAVO`), four equipment types, one
account per role and a representative dataset.

> **Development only.** These credentials are well-known values, not secrets.
> `pnpm seed` refuses to run when `NODE_ENV=production`. Never reuse this
> password or these accounts outside local development.

| Role | Email | Shared password | Base access |
|---|---|---|---|
| Admin | `admin@mams.local` | `DevPassword!2026` | All bases (global scope) |
| Base Commander | `commander@mams.local` | `DevPassword!2026` | `ALPHA` |
| Logistics Officer | `logistics@mams.local` | `DevPassword!2026` | `ALPHA`, `BRAVO` |

A rerun never modifies an existing account, so changing the password above
does not reset one. The seeded dataset has purchases at both bases
(serialized and quantity lines), one transfer in each status (`DRAFT`,
`DISPATCHED`, `RECEIVED`, `CANCELLED`, `REVERSED`), one assignment in each
status (`OPEN`, `PARTIALLY_RETURNED`, `RETURNED`), expenditures from available
and assigned stock, and one Admin adjustment.

## Using the app

Sign in at http://localhost:3000/sign-in with an email and password. The
session identifies you; your role and base scope are re-read from the database
on every request. A non-Admin only sees and acts on the bases granted above;
anything out of scope behaves as if it does not exist.

| Module | Admin | Base Commander | Logistics Officer |
|---|---|---|---|
| Dashboard | read | read | read |
| Inventory | read, adjust, reconcile | read | read |
| Purchases | read, create | read, create | read, create |
| Transfers | full lifecycle, including reverse | create, edit, dispatch, receive, cancel | create, edit, dispatch, receive, cancel |
| Assignments | read, create, return | read, create, return | read |
| Expenditures | read, create | read, create | read |
| Equipment and bases | read, manage | read | read |
| Users | manage | - | - |
| Audit log | read | read | - |

### Typical workflows

- **Purchase**: Purchases → New purchase. Choose an in-scope base, a business
  date and lines: a quantity for QUANTITY-tracked types or serial numbers for
  SERIALIZED types. Posting writes the purchase, ledger movements, balances
  (and one asset per serial number) and an audit row in one transaction.
- **Transfer dispatch and receive**: Transfers → New transfer with a source
  base in scope, a destination and lines. It starts `DRAFT` and can be edited
  or cancelled. Dispatch at the source posts `TRANSFER_OUT`: stock leaves
  source on-hand and becomes in-transit. Sign in as a destination-scoped user
  (Admin, or the Logistics Officer for `BRAVO`) and Receive to post
  `TRANSFER_IN` into the destination. An Admin can reverse a dispatched
  transfer instead of receiving it.
- **Assignment and return**: Assignments → New assignment with assignee
  details and items. Creating it allocates stock: on-hand is unchanged,
  assigned rises and available falls. Return all or part of an item to move
  the status `OPEN` → `PARTIALLY_RETURNED` → `RETURNED`.
- **Expenditure**: Expenditures → New expenditure. Consume available stock
  (on-hand falls) or an outstanding assignment item (on-hand and assigned
  fall). An expenditure is terminal: it cannot be edited or deleted.
- **Dashboard**: stock totals and per-base balances derived from the ledger,
  including the in-transit figure.
- **Audit log**: every mutation with actor, action, entity and before/after
  snapshots. Admin and Base Commander can read it.

## Structure

```text
src/
  app/                 # App Router pages and route handlers
    api/auth/[...all]/ # Better Auth handler
    api/health/        # Liveness endpoint
    (auth)/sign-in/    # Sign-in screen
    dashboard/         # Authenticated placeholder
  components/ui/       # shadcn/ui primitives
  lib/                 # env, auth client, utils
  server/              # auth, session, database (Drizzle + SQLite)
drizzle/               # generated SQL migrations
data/                  # local SQLite files (gitignored)
```

## Documentation

- `docs/database.md` - migrations, append-only triggers, seeds, backup/restore
- `HLD.md` - high-level architecture (full version: `HLD.full.md`)
- `DESIGN.md` - design system and design-engineering parameters
- `AGENTS.md` - repository rules for coding agents
- `LLD/` - low-level design set (`00` contract, `01`-`09` modules)
