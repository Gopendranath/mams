import type { z } from "zod";
import { listTransfersQuerySchema } from "@/server/modules/transfers/schema";
import type { RawSearchParams } from "@/components/transfers/types";

/**
 * URL <-> validated list filter for the transfers page. The URL is the
 * source of truth for filters, sorting and pagination (DESIGN.md §11).
 */

export type TransferListQuery = z.output<typeof listTransfersQuerySchema>;

export const DEFAULT_TRANSFER_LIST_QUERY: TransferListQuery =
  listTransfersQuerySchema.parse({});

const QUERY_KEYS = [
  "page",
  "pageSize",
  "status",
  "baseId",
  "equipmentTypeId",
  "direction",
  "from",
  "to",
  "dateField",
  "sort",
  "order",
] as const;

/**
 * Parses search params leniently: valid keys are kept, an invalid value (a
 * hand-edited URL, a stale link) falls back to its default instead of
 * rendering an error page.
 */
export function parseTransferListQuery(
  raw: RawSearchParams,
): TransferListQuery {
  const picked: Record<string, string> = {};
  for (const key of QUERY_KEYS) {
    const value = raw[key];
    if (typeof value === "string" && value.length > 0) picked[key] = value;
  }

  const parsed = listTransfersQuerySchema.safeParse(picked);
  if (parsed.success) return parsed.data;

  // Salvage each key independently so one bad parameter does not reset the rest.
  const salvaged: Record<string, unknown> = {};
  for (const key of QUERY_KEYS) {
    const value = picked[key];
    if (value === undefined) continue;
    const attempt = listTransfersQuerySchema.safeParse({ [key]: value });
    if (attempt.success) salvaged[key] = attempt.data[key];
  }
  const final = listTransfersQuerySchema.safeParse(salvaged);
  return final.success ? final.data : DEFAULT_TRANSFER_LIST_QUERY;
}

/** Canonical link for a filter set; defaults are omitted to keep URLs short. */
export function transferListHref(query: Partial<TransferListQuery>): string {
  const params = new URLSearchParams();
  if (query.page !== undefined && query.page > 1) {
    params.set("page", String(query.page));
  }
  if (query.pageSize !== undefined && query.pageSize !== 25) {
    params.set("pageSize", String(query.pageSize));
  }
  if (query.status) params.set("status", query.status);
  if (query.baseId) params.set("baseId", query.baseId);
  if (query.equipmentTypeId) {
    params.set("equipmentTypeId", query.equipmentTypeId);
  }
  if (query.direction && query.direction !== "any") {
    params.set("direction", query.direction);
  }
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.dateField && query.dateField !== "created") {
    params.set("dateField", query.dateField);
  }
  if (query.sort && query.sort !== "createdAt") params.set("sort", query.sort);
  if (query.order && query.order !== "desc") params.set("order", query.order);
  const search = params.toString();
  return search ? `/transfers?${search}` : "/transfers";
}

export function hasActiveTransferFilters(query: TransferListQuery): boolean {
  return (
    query.status !== undefined ||
    query.baseId !== undefined ||
    query.equipmentTypeId !== undefined ||
    query.direction !== "any" ||
    query.from !== undefined ||
    query.to !== undefined ||
    query.dateField !== "created"
  );
}
