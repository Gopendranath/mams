# MAMS

Military Asset Management System: a Next.js (App Router) application for auditable, multi-base inventory and logistics, backed by SQLite and Better Auth.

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
pnpm dev
```

Open http://localhost:3000.

The local database lives at `./data/dev.db` (gitignored, WAL mode). Create a first user through `/api/auth/sign-up/email` or the sign-in page flow while public sign-up is enabled in development; production disables self-registration (see `LLD/02`).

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
| `pnpm db:migrate` | Apply pending migrations to `DATABASE_PATH` |
| `pnpm db:check` | Validate migration history |
| `pnpm db:studio` | Drizzle Studio |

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

- `HLD.md` - high-level architecture (full version: `HLD.full.md`)
- `DESIGN.md` - design system and design-engineering parameters
- `AGENTS.md` - repository rules for coding agents
- `LLD/` - low-level design set (`00` contract, `01`-`09` modules)
