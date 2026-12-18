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

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operations",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { label: "Inventory", href: "/inventory", icon: Package },
      { label: "Purchases", href: "/purchases", icon: ShoppingCart },
      { label: "Transfers", href: "/transfers", icon: ArrowLeftRight },
      { label: "Assignments", href: "/assignments", icon: ClipboardList },
      { label: "Expenditures", href: "/expenditures", icon: MinusCircle },
      { label: "Audit", href: "/audit", icon: ScrollText },
    ],
  },
  {
    label: "Admin",
    items: [
      { label: "Users", href: "/admin/users", icon: Users },
      { label: "Bases", href: "/admin/bases", icon: Building2 },
      { label: "Equipment", href: "/admin/equipment", icon: Wrench },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

export function isNavItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
