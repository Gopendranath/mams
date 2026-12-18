import { z } from "zod";

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
}

/** The only list payload type used by the API. */
export interface Paged<T> {
  items: T[];
  meta: PageMeta;
}

/** `page` is 1-based; `pageSize` defaults to 25 and is capped at 100. */
export const pageQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type PageQuery = z.output<typeof pageQuerySchema>;

export function pageMeta(total: number, query: PageQuery): PageMeta {
  return { page: query.page, pageSize: query.pageSize, total };
}
