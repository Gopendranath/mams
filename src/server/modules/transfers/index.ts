import { systemClock } from "@/lib/clock";
import type { AuthContext } from "@/server/authorization/types";
import { auditService } from "@/server/modules/audit/audit.service";
import { createInventoryService } from "@/server/modules/inventory/service";
import { createTransferService } from "./service";
import type { TransferContext, TransferService } from "./types";

/**
 * Route-facing entry points. The inventory and audit services are the merged
 * owners of stock and audit effects; this module never reaches their tables.
 */

export function transferContextFrom(ctx: AuthContext): TransferContext {
  return {
    ...ctx,
    ipAddress: ctx.ipAddress ?? null,
    userAgent: ctx.userAgent ?? null,
  };
}

export function getTransferService(): TransferService {
  return createTransferService({
    clock: systemClock,
    inventory: createInventoryService({
      clock: systemClock,
      audit: auditService,
    }),
    audit: auditService,
  });
}

export { createTransferService } from "./service";
export type { TransferServiceDeps } from "./service";
export type {
  AllowedAction,
  CreateTransferInput,
  ListTransfersInput,
  TransferContext,
  TransferDetailDto,
  TransferItemDto,
  TransferItemInput,
  TransferService,
  TransferStatus,
  TransferSummaryDto,
  TransferSummaryPage,
  UpdateDraftInput,
} from "./types";
