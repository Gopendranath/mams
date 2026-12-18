import {
  ArrowLeftRight,
  Building2,
  ClipboardList,
  LayoutDashboard,
  MinusCircle,
  Package,
  ScrollText,
  ShoppingCart,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  hasPermission,
  isRole,
  type Permission,
} from "@/server/authorization/permissions";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** The read/manage permission that makes this module reachable. */
  permission: Permission;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operations",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        permission: "dashboard:read",
      },
      {
        label: "Inventory",
        href: "/inventory",
        icon: Package,
        permission: "inventory:read",
      },
      {
        label: "Purchases",
        href: "/purchases",
        icon: ShoppingCart,
        permission: "purchase:read",
      },
      {
        label: "Transfers",
        href: "/transfers",
        icon: ArrowLeftRight,
        permission: "transfer:read",
      },
      {
        label: "Assignments",
        href: "/assignments",
        icon: ClipboardList,
        permission: "assignment:read",
      },
      {
        label: "Expenditures",
        href: "/expenditures",
        icon: MinusCircle,
        permission: "expenditure:read",
      },
      {
        label: "Audit",
        href: "/audit",
        icon: ScrollText,
        permission: "audit:read",
      },
    ],
  },
  {
    label: "Admin",
    items: [
      {
        label: "Users",
        href: "/admin/users",
        icon: Users,
        permission: "user:manage",
      },
      {
        label: "Bases",
        href: "/admin/bases",
        icon: Building2,
        permission: "base:read",
      },
      {
        label: "Equipment",
        href: "/admin/equipment",
        icon: Wrench,
        permission: "equipment:read",
      },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

/**
 * Nav groups this role can actually reach. Items the role has no permission
 * for are omitted, and a group with no items left is dropped entirely, so the
 * sidebar never advertises a module that answers "not permitted".
 */
export function navGroupsFor(role: string | null | undefined): NavGroup[] {
  if (!isRole(role)) return [];
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasPermission(role, item.permission)),
  })).filter((group) => group.items.length > 0);
}

export function isNavItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
