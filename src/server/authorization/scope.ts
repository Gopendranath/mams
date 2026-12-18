import { type Column, type SQL, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { userBaseAccess } from "@/server/db/schema";
import type { AuthContext, BaseScope, SessionUser } from "./types";

/**
 * Portable form of a base scope for list queries. `in` with an empty
 * `baseIds` array MUST compile to `WHERE 1 = 0`; use `baseScopeCondition`
 * instead of hand-writing `IN (...)`.
 */
export type BaseScopeFilter =
  { kind: "all" } | { kind: "in"; baseIds: string[] };

/**
 * Resolves the effective base scope (LLD 02 §9.2): Admin is global; every
 * other role gets exactly its `user_base_access` grants, possibly none.
 * One query per request, no cross-request cache, so revocations apply on the
 * next request.
 */
export async function resolveBaseScope(user: SessionUser): Promise<BaseScope> {
  if (user.role === "ADMIN") return { kind: "all" };
  const rows = getDb()
    .select({ baseId: userBaseAccess.baseId })
    .from(userBaseAccess)
    .where(eq(userBaseAccess.userId, user.id))
    .all();
  return { kind: "bases", baseIds: new Set(rows.map((row) => row.baseId)) };
}

/** Converts a request scope into the list-query filter. */
export function baseScopeFilter(ctx: AuthContext): BaseScopeFilter {
  if (ctx.scope.kind === "all") return { kind: "all" };
  return { kind: "in", baseIds: [...ctx.scope.baseIds].sort() };
}

/**
 * Compiles a scope filter into a SQL predicate for one base column.
 * Admin yields `undefined` (no predicate); an empty scoped set yields
 * `1 = 0`, never an unfiltered list.
 */
export function baseScopeCondition(
  column: Column,
  filter: BaseScopeFilter,
): SQL | undefined {
  if (filter.kind === "all") return undefined;
  if (filter.baseIds.length === 0) return sql`1 = 0`;
  return inArray(column, filter.baseIds);
}

/** Membership check used by guards and by non-SQL code paths. */
export function inBaseScope(scope: BaseScope, baseId: string): boolean {
  return scope.kind === "all" || scope.baseIds.has(baseId);
}
