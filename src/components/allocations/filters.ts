import { businessDateSchema } from "@/lib/validation";
import { ASSIGNMENT_STATUSES, type AssignmentStatusValue } from "./types";

export type SearchParams = Record<string, string | string[] | undefined>;

export function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function trimmed(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const result = value.trim();
  return result.length > 0 ? result : undefined;
}

function businessDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return businessDateSchema.safeParse(value).success ? value : undefined;
}

/**
 * The API's `to` is exclusive (half-open range); the filter's "To" is an
 * inclusive calendar day, so the query sends the following day.
 */
function dayAfter(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function positiveInt(value: string | undefined): number {
  if (!value) return 1;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, 100_000) : 1;
}

export interface AssignmentFilters {
  /** Raw strings for the filter controls, so what the user typed stays visible. */
  values: {
    baseId: string;
    status: string;
    from: string;
    to: string;
    q: string;
  };
  /** Validated values for the service call. */
  query: {
    baseId?: string;
    status?: AssignmentStatusValue;
    from?: string;
    to?: string;
    q?: string;
    page: number;
  };
  /** `to` was dropped because it is not after `from`. */
  rangeInvalid: boolean;
  active: boolean;
}

export function parseAssignmentFilters(
  params: SearchParams,
  allowedBaseIds: ReadonlySet<string>,
): AssignmentFilters {
  const rawBaseId = trimmed(firstParam(params.baseId));
  const baseId =
    rawBaseId && allowedBaseIds.has(rawBaseId) ? rawBaseId : undefined;
  const rawStatus = trimmed(firstParam(params.status));
  const status =
    rawStatus &&
    ASSIGNMENT_STATUSES.includes(rawStatus as AssignmentStatusValue)
      ? (rawStatus as AssignmentStatusValue)
      : undefined;
  const from = businessDate(trimmed(firstParam(params.from)));
  const to = businessDate(trimmed(firstParam(params.to)));
  const q = trimmed(firstParam(params.q));
  const rangeInvalid = Boolean(from && to && from > to);

  const values = {
    baseId: baseId ?? "",
    status: status ?? "",
    from: firstParam(params.from) ?? "",
    to: firstParam(params.to) ?? "",
    q: firstParam(params.q) ?? "",
  };

  return {
    values,
    query: {
      ...(baseId ? { baseId } : {}),
      ...(status ? { status } : {}),
      ...(from ? { from } : {}),
      ...(to && !rangeInvalid ? { to: dayAfter(to) } : {}),
      ...(q ? { q } : {}),
      page: positiveInt(firstParam(params.page)),
    },
    rangeInvalid,
    active: Boolean(
      values.baseId || values.status || values.from || values.to || values.q,
    ),
  };
}

export interface ExpenditureFilters {
  values: {
    baseId: string;
    equipmentTypeId: string;
    from: string;
    to: string;
    q: string;
  };
  query: {
    baseId?: string;
    equipmentTypeId?: string;
    from?: string;
    to?: string;
    q?: string;
    page: number;
  };
  rangeInvalid: boolean;
  active: boolean;
}

export function parseExpenditureFilters(
  params: SearchParams,
  allowedBaseIds: ReadonlySet<string>,
  allowedEquipmentTypeIds: ReadonlySet<string>,
): ExpenditureFilters {
  const rawBaseId = trimmed(firstParam(params.baseId));
  const baseId =
    rawBaseId && allowedBaseIds.has(rawBaseId) ? rawBaseId : undefined;
  const rawEquipmentTypeId = trimmed(firstParam(params.equipmentTypeId));
  const equipmentTypeId =
    rawEquipmentTypeId && allowedEquipmentTypeIds.has(rawEquipmentTypeId)
      ? rawEquipmentTypeId
      : undefined;
  const from = businessDate(trimmed(firstParam(params.from)));
  const to = businessDate(trimmed(firstParam(params.to)));
  const q = trimmed(firstParam(params.q));
  const rangeInvalid = Boolean(from && to && from > to);

  const values = {
    baseId: baseId ?? "",
    equipmentTypeId: equipmentTypeId ?? "",
    from: firstParam(params.from) ?? "",
    to: firstParam(params.to) ?? "",
    q: firstParam(params.q) ?? "",
  };

  return {
    values,
    query: {
      ...(baseId ? { baseId } : {}),
      ...(equipmentTypeId ? { equipmentTypeId } : {}),
      ...(from ? { from } : {}),
      ...(to && !rangeInvalid ? { to: dayAfter(to) } : {}),
      ...(q ? { q } : {}),
      page: positiveInt(firstParam(params.page)),
    },
    rangeInvalid,
    active: Boolean(
      values.baseId ||
        values.equipmentTypeId ||
        values.from ||
        values.to ||
        values.q,
    ),
  };
}

/** Path plus only the non-empty parameters, for links and pagination. */
export function hrefWithParams(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}
