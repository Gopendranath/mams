import { getAuditSink } from "@/server/audit/audit-sink";
import { createUserAdminService } from "./service";
import type { UserAdminService } from "./types";

let service: UserAdminService | undefined;

/**
 * Process-wide service for route handlers. The audit sink is the LLD 09
 * bridge: until that module merges it refuses to commit unaudited changes.
 */
export function getUserAdminService(): UserAdminService {
  service ??= createUserAdminService({ audit: getAuditSink() });
  return service;
}

export { createUserAdminService } from "./service";
export type {
  CreateUserInput,
  ListUsersQuery,
  ReplaceBaseAccessInput,
  UpdateUserInput,
  UserAdminService,
  UserSummary,
} from "./types";
