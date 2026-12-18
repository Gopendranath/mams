import type { Role } from "@/lib/roles";

/**
 * The 24 permission codes fixed by contract §8 and mapped to roles in
 * HLD 6.4. `<module>:<action>`, never widened ad hoc.
 */
export const PERMISSIONS = [
  "dashboard:read",
  "inventory:read",
  "inventory:adjust",
  "inventory:reconcile",
  "purchase:read",
  "purchase:create",
  "transfer:read",
  "transfer:create",
  "transfer:update",
  "transfer:dispatch",
  "transfer:receive",
  "transfer:cancel",
  "transfer:reverse",
  "assignment:read",
  "assignment:create",
  "assignment:return",
  "expenditure:read",
  "expenditure:create",
  "equipment:read",
  "equipment:manage",
  "base:read",
  "base:manage",
  "user:manage",
  "audit:read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Role-to-permission encoding of HLD 6.4 (LLD 02 §9.1). Permission is a
 * role-level fact; base scope narrows it separately.
 */
export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  ADMIN: new Set(PERMISSIONS),
  BASE_COMMANDER: new Set<Permission>([
    "dashboard:read",
    "inventory:read",
    "purchase:read",
    "purchase:create",
    "transfer:read",
    "transfer:create",
    "transfer:update",
    "transfer:dispatch",
    "transfer:receive",
    "transfer:cancel",
    "assignment:read",
    "assignment:create",
    "assignment:return",
    "expenditure:read",
    "expenditure:create",
    "equipment:read",
    "base:read",
    "audit:read",
  ]),
  LOGISTICS_OFFICER: new Set<Permission>([
    "dashboard:read",
    "inventory:read",
    "purchase:read",
    "purchase:create",
    "transfer:read",
    "transfer:create",
    "transfer:update",
    "transfer:dispatch",
    "transfer:receive",
    "transfer:cancel",
    "assignment:read",
    "expenditure:read",
    "equipment:read",
    "base:read",
  ]),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/** Narrows an untrusted string (session or database value) to a canonical role. */
export function isRole(value: unknown): value is Role {
  return typeof value === "string" && Object.hasOwn(ROLE_PERMISSIONS, value);
}
