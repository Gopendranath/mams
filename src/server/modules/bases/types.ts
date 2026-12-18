import type { Paged } from "@/lib/pagination";
import type { AuthContext } from "@/server/authorization/types";
import type { Tx } from "@/server/db/tx";
import type { BaseRow as BaseSchemaRow } from "@/server/db/schema";

/** One `bases` row as stored (LLD 03 §6.1). */
export type BaseRow = BaseSchemaRow;

/** Active projection handed to transactional modules. */
export type ActiveBase = Pick<BaseRow, "id" | "code" | "name">;

/** API JSON shape (camelCase, LLD 03 §4.3). */
export interface BaseDto {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Validated `GET /api/v1/bases` query. */
export interface BaseListQuery {
  page: number;
  pageSize: number;
  q?: string;
  isActive?: boolean;
  sortBy: "name" | "code" | "createdAt";
  sortDir: "asc" | "desc";
}

/**
 * Service seam of LLD 03 §6.1. Command methods take the request context and
 * open exactly one transaction; read methods take the caller's `Tx` and never
 * open one.
 */
export interface BaseService {
  create(ctx: AuthContext, input: unknown): BaseDto;
  update(ctx: AuthContext, id: string, input: unknown): BaseDto;
  list(ctx: AuthContext, query: unknown): Paged<BaseDto>;
  getById(tx: Tx, id: string): BaseRow | null;
  getMany(tx: Tx, ids: readonly string[]): Map<string, BaseRow>;
  requireActiveBase(tx: Tx, id: string): ActiveBase;
}
