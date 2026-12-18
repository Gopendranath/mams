import type Database from "better-sqlite3";
import { getShutdown } from "@/lib/shutdown";
import { getSqlite } from "@/server/db";
import { expectedMigrationCount } from "@/server/db/migrations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXPECTED_MIGRATIONS = expectedMigrationCount();

function appliedMigrationCount(sqlite: Database.Database): number {
  const table = sqlite
    .prepare(
      "select name from sqlite_master where type = 'table' and name = '__drizzle_migrations'",
    )
    .get() as { name?: string } | undefined;
  if (!table) return 0;
  const row = sqlite
    .prepare("select count(*) as count from __drizzle_migrations")
    .get() as { count: number };
  return row.count;
}

export async function GET(): Promise<Response> {
  let dbOk = false;
  let applied = 0;

  try {
    const sqlite = getSqlite();
    sqlite.prepare("select 1").get();
    dbOk = true;
    applied = appliedMigrationCount(sqlite);
  } catch {
    dbOk = false;
  }

  const healthy =
    dbOk && applied === EXPECTED_MIGRATIONS && !getShutdown().draining;

  return Response.json(
    {
      status: healthy ? "ok" : "degraded",
      db: dbOk ? "ok" : "error",
      migrations: { applied, expected: EXPECTED_MIGRATIONS },
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
