import { NotFoundError } from "@/lib/errors";
import { inBaseScope } from "@/server/authorization/scope";
import type { AuthContext } from "@/server/authorization/types";
import { withReadTransaction } from "@/server/db/tx";
import { getCatalogReader } from "@/server/modules/catalog";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";
import {
  getTransferService,
  transferContextFrom,
} from "@/server/modules/transfers";
import type {
  ListTransfersInput,
  TransferDetailDto,
  TransferSummaryPage,
} from "@/server/modules/transfers/types";
import type { BaseOption, EquipmentOption } from "@/components/transfers/types";

/**
 * Server-component reads for the transfers screens. They go through the same
 * authorization layer as the REST routes (HLD §3): the page session supplies
 * the base scope and the services apply it in SQL. Never imported by a
 * client component.
 */

const EQUIPMENT_PAGE_SIZE = 100;
const MAX_EQUIPMENT_PAGES = 50;

/** Active bases the caller may act on, for filter and form pickers. */
export function listScopedBases(ctx: AuthContext): BaseOption[] {
  return withReadTransaction((tx) =>
    getCatalogReader()
      .listActiveBases(tx, ctx.scope)
      .map((base) => ({ id: base.id, code: base.code, name: base.name })),
  );
}

/** Every active equipment type, paged to completion inside the service. */
export function listActiveEquipment(): EquipmentOption[] {
  const service = getEquipmentTypeService();
  const options: EquipmentOption[] = [];

  for (let page = 1; page <= MAX_EQUIPMENT_PAGES; page += 1) {
    const result = service.list({
      page,
      pageSize: EQUIPMENT_PAGE_SIZE,
      isActive: "true",
      sortBy: "name",
      sortDir: "asc",
    });
    for (const item of result.items) {
      options.push({
        id: item.id,
        name: item.name,
        category: item.category,
        trackingMode: item.trackingMode,
        unitOfMeasure: item.unitOfMeasure,
      });
    }
    if (page * EQUIPMENT_PAGE_SIZE >= result.meta.total) break;
  }

  return options;
}

/** One base by ID, including inactive, but only when it is in scope. */
export function loadScopedBase(
  ctx: AuthContext,
  id: string,
): BaseOption | null {
  if (!inBaseScope(ctx.scope, id)) return null;
  return withReadTransaction((tx) => {
    const row = getCatalogReader().getBase(tx, id);
    return row ? { id: row.id, code: row.code, name: row.name } : null;
  });
}

/** One filtered page; the service applies the caller's base scope in SQL. */
export function listTransfers(
  ctx: AuthContext,
  filter: ListTransfersInput,
): TransferSummaryPage {
  return withReadTransaction((tx) =>
    getTransferService().list(tx, filter, transferContextFrom(ctx)),
  );
}

/** Detail visible to the caller; null means missing or out of scope (404). */
export function loadTransferDetail(
  ctx: AuthContext,
  id: string,
): TransferDetailDto | null {
  return withReadTransaction((tx) => {
    try {
      return getTransferService().get(tx, id, transferContextFrom(ctx));
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  });
}
