import type { Role } from "@/lib/roles";

/** The authenticated identity of one request, as read from Better Auth. */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
}

/**
 * Authorized base set for one request. `all` is the Admin global scope;
 * `bases` is exactly the set granted in `user_base_access` (possibly empty).
 */
export type BaseScope =
  { kind: "all" } | { kind: "bases"; baseIds: ReadonlySet<string> };

/**
 * Request authorization context (LLD 02 §6.2). Scope is re-derived from the
 * database on every request, never cached across requests.
 */
export interface AuthContext {
  user: SessionUser;
  scope: BaseScope;
  requestId: string;
  /** Request metadata carried into audit rows; null when unavailable. */
  ipAddress?: string | null;
  userAgent?: string | null;
}
