import { describe, expect, it } from "vitest";
import type { Role } from "@/lib/roles";
import {
  PERMISSIONS,
  type Permission,
  ROLE_PERMISSIONS,
  hasPermission,
  isRole,
} from "./permissions";

/**
 * Independent transcription of HLD 6.4. Deliberately duplicates the mapping
 * instead of deriving it from ROLE_PERMISSIONS: a copy-paste error in the
 * implementation must disagree with this table.
 */
const HLD_6_4: Record<Role, readonly Permission[]> = {
  ADMIN: [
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
  ],
  BASE_COMMANDER: [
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
  ],
  LOGISTICS_OFFICER: [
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
  ],
};

describe("permission catalog", () => {
  it("has exactly the 24 contract permission codes, unique", () => {
    expect(PERMISSIONS).toHaveLength(24);
    expect(new Set(PERMISSIONS).size).toBe(24);
  });

  it("grants Admin every permission", () => {
    expect(ROLE_PERMISSIONS.ADMIN).toEqual(new Set(PERMISSIONS));
  });

  it.each(Object.keys(HLD_6_4) as Role[])(
    "matches HLD 6.4 exactly for %s",
    (role) => {
      expect(ROLE_PERMISSIONS[role]).toEqual(new Set(HLD_6_4[role]));
    },
  );

  it("has the documented role counts 24 / 18 / 14", () => {
    expect(ROLE_PERMISSIONS.ADMIN.size).toBe(24);
    expect(ROLE_PERMISSIONS.BASE_COMMANDER.size).toBe(18);
    expect(ROLE_PERMISSIONS.LOGISTICS_OFFICER.size).toBe(14);
  });

  it("keeps privileged actions admin-only or commander-only per HLD 6.4", () => {
    for (const permission of [
      "inventory:adjust",
      "inventory:reconcile",
      "transfer:reverse",
      "equipment:manage",
      "base:manage",
      "user:manage",
    ] satisfies Permission[]) {
      expect(ROLE_PERMISSIONS.BASE_COMMANDER.has(permission)).toBe(false);
      expect(ROLE_PERMISSIONS.LOGISTICS_OFFICER.has(permission)).toBe(false);
      expect(ROLE_PERMISSIONS.ADMIN.has(permission)).toBe(true);
    }
    for (const permission of [
      "assignment:create",
      "assignment:return",
      "expenditure:create",
      "audit:read",
    ] satisfies Permission[]) {
      expect(ROLE_PERMISSIONS.BASE_COMMANDER.has(permission)).toBe(true);
      expect(ROLE_PERMISSIONS.LOGISTICS_OFFICER.has(permission)).toBe(false);
    }
  });

  it("answers hasPermission from the mapping", () => {
    expect(hasPermission("ADMIN", "user:manage")).toBe(true);
    expect(hasPermission("BASE_COMMANDER", "assignment:create")).toBe(true);
    expect(hasPermission("LOGISTICS_OFFICER", "assignment:create")).toBe(false);
  });

  it("recognizes only the three canonical roles", () => {
    expect(isRole("ADMIN")).toBe(true);
    expect(isRole("BASE_COMMANDER")).toBe(true);
    expect(isRole("LOGISTICS_OFFICER")).toBe(true);
    expect(isRole("admin")).toBe(false);
    expect(isRole("SUPERVISOR")).toBe(false);
    expect(isRole(null)).toBe(false);
    expect(isRole("toString")).toBe(false);
  });
});
