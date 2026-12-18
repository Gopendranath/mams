import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/server/db";
import { bases, user, userBaseAccess } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type { ListUsersQuery } from "./types";

/** Both the singleton connection and an open transaction run queries. */
export type DbExecutor = Database | Tx;

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string | null;
  isActive: boolean | null;
  createdAt: Date;
  updatedAt: Date;
}

const userColumns = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  isActive: user.isActive,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
};

export function findUserById(
  executor: DbExecutor,
  id: string,
): UserRow | undefined {
  return executor.select(userColumns).from(user).where(eq(user.id, id)).get();
}

export function findUserByEmail(
  executor: DbExecutor,
  email: string,
): { id: string } | undefined {
  return executor
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .get();
}

export function insertUser(
  executor: DbExecutor,
  values: typeof user.$inferInsert,
): void {
  executor.insert(user).values(values).run();
}

export function updateUser(
  executor: DbExecutor,
  id: string,
  values: Partial<Pick<typeof user.$inferInsert, "name" | "role" | "isActive">>,
): void {
  executor.update(user).set(values).where(eq(user.id, id)).run();
}

export function listUsers(
  executor: DbExecutor,
  query: ListUsersQuery,
): { rows: UserRow[]; total: number } {
  const conditions = [];
  if (query.q) {
    const term = query.q.toLowerCase();
    conditions.push(
      sql`(instr(lower(${user.name}), ${term}) > 0 OR instr(lower(${user.email}), ${term}) > 0)`,
    );
  }
  if (query.role) conditions.push(eq(user.role, query.role));
  if (query.isActive !== undefined) {
    conditions.push(eq(user.isActive, query.isActive));
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const sortColumn = (() => {
    switch (query.sort ?? "name") {
      case "email":
        return sql`lower(${user.email})`;
      case "role":
        return sql`${user.role}`;
      case "createdAt":
        return sql`${user.createdAt}`;
      default:
        return sql`lower(${user.name})`;
    }
  })();
  const direction = (query.order ?? "asc") === "desc" ? desc : asc;

  const rows = executor
    .select(userColumns)
    .from(user)
    .where(where)
    .orderBy(direction(sortColumn), asc(user.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  const total =
    executor.select({ total: count() }).from(user).where(where).get()?.total ??
    0;

  return { rows, total };
}

/** One query for a whole page: avoids N+1 base lookups. */
export function listBaseIdsForUsers(
  executor: DbExecutor,
  userIds: string[],
): Array<{ userId: string; baseId: string }> {
  if (userIds.length === 0) return [];
  return executor
    .select({ userId: userBaseAccess.userId, baseId: userBaseAccess.baseId })
    .from(userBaseAccess)
    .where(inArray(userBaseAccess.userId, userIds))
    .orderBy(asc(userBaseAccess.baseId))
    .all();
}

export function listBaseIdsForUser(
  executor: DbExecutor,
  userId: string,
): string[] {
  return executor
    .select({ baseId: userBaseAccess.baseId })
    .from(userBaseAccess)
    .where(eq(userBaseAccess.userId, userId))
    .orderBy(asc(userBaseAccess.baseId))
    .all()
    .map((row) => row.baseId);
}

export function insertBaseAccess(
  executor: DbExecutor,
  rows: Array<typeof userBaseAccess.$inferInsert>,
): void {
  if (rows.length === 0) return;
  executor.insert(userBaseAccess).values(rows).run();
}

export function deleteBaseAccess(
  executor: DbExecutor,
  userId: string,
  baseIds: string[],
): void {
  if (baseIds.length === 0) return;
  executor
    .delete(userBaseAccess)
    .where(
      and(
        eq(userBaseAccess.userId, userId),
        inArray(userBaseAccess.baseId, baseIds),
      ),
    )
    .run();
}

/** The subset of `baseIds` that exists in `bases` (unknown IDs are the diff). */
export function existingBaseIds(
  executor: DbExecutor,
  baseIds: string[],
): string[] {
  if (baseIds.length === 0) return [];
  return executor
    .select({ id: bases.id })
    .from(bases)
    .where(inArray(bases.id, baseIds))
    .all()
    .map((row) => row.id);
}

export function countActiveAdmins(executor: DbExecutor): number {
  return (
    executor
      .select({ total: count() })
      .from(user)
      .where(and(eq(user.role, "ADMIN"), eq(user.isActive, true)))
      .get()?.total ?? 0
  );
}
