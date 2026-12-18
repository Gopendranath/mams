import { systemClock } from "@/lib/clock";
import { auditService } from "@/server/modules/audit/audit.service";
import { createInventoryService } from "@/server/modules/inventory/service";
import { catalogReader } from "./catalog";
import { createPurchaseService } from "./service";
import type { PurchaseService } from "./types";

/**
 * Composition root for route handlers: wires the purchases service to the
 * merged audit, inventory and catalog adapters. Tests build the service with
 * their own doubles instead.
 */
export function createRuntimePurchaseService(): PurchaseService {
  return createPurchaseService({
    clock: systemClock,
    audit: auditService,
    catalog: catalogReader,
    inventory: createInventoryService({
      clock: systemClock,
      audit: auditService,
    }),
  });
}
