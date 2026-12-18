import { getBaseService } from "@/server/modules/bases";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";
import { createCatalogReader } from "./reader";
import type { CatalogReader } from "./reader";

let reader: CatalogReader | undefined;

/** Process-wide reader used by inventory, purchases and transfers. */
export function getCatalogReader(): CatalogReader {
  reader ??= createCatalogReader({
    bases: getBaseService(),
    equipment: getEquipmentTypeService(),
  });
  return reader;
}

export { createCatalogReader } from "./reader";
export type { CatalogReader, CatalogReaderDeps } from "./reader";
