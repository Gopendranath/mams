import type { AuthContext } from "@/server/authorization/types";
import { getBaseService } from "@/server/modules/bases";
import type { BaseOption } from "./types";

const PAGE_SIZE = 100;
const MAX_PAGES = 10;

/**
 * Server-only helper: every base the caller can read, paged past the API's
 * 100-row cap. Used by pickers that must not silently drop bases. Base scope
 * is applied by the service (Admin: all, others: grants).
 */
export function listBaseOptions(
  ctx: AuthContext,
  filter?: { isActive?: boolean },
): BaseOption[] {
  const service = getBaseService();
  const options: BaseOption[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = service.list(ctx, {
      page,
      pageSize: PAGE_SIZE,
      sortBy: "name",
      sortDir: "asc",
      ...filter,
    });
    options.push(
      ...result.items.map(({ id, code, name, isActive }) => ({
        id,
        code,
        name,
        isActive,
      })),
    );
    if (options.length >= result.meta.total || result.items.length === 0) {
      break;
    }
  }

  return options;
}
