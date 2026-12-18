import { auditService } from "@/server/modules/audit/audit.service";
import { createBaseService } from "./service";
import type { BaseService } from "./types";

let service: BaseService | undefined;

/** Process-wide base service for route handlers and the catalog reader. */
export function getBaseService(): BaseService {
  service ??= createBaseService({ audit: auditService });
  return service;
}

export { createBaseService } from "./service";
export type { BaseServiceDeps } from "./service";
export type {
  ActiveBase,
  BaseDto,
  BaseListQuery,
  BaseRow,
  BaseService,
} from "./types";
