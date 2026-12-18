"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { isNavItemActive, navGroupsFor } from "./nav-items";

type NavListProps = {
  role?: string | null;
  onNavigate?: () => void;
  showGroupLabels?: boolean;
  className?: string;
};

export function NavList({
  role,
  onNavigate,
  showGroupLabels = true,
  className,
}: NavListProps) {
  const pathname = usePathname();
  const groups = navGroupsFor(role);

  return (
    <nav aria-label="Primary" className={cn("flex flex-col gap-6", className)}>
      {groups.map((group) => (
        <div key={group.label}>
          <p
            className={cn(
              "mb-2 px-3 text-label font-semibold uppercase text-ink-muted",
              !showGroupLabels && "sr-only",
            )}
          >
            {group.label}
          </p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isNavItemActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex min-h-11 items-center gap-2.5 rounded-md px-3 py-2 text-sm text-ink-secondary transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface md:min-h-10",
                      active &&
                        "bg-field-soft font-medium text-ink before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-field hover:bg-field-soft hover:text-ink",
                    )}
                  >
                    <item.icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
