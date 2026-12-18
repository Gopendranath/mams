"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tooltip } from "radix-ui";
import { cn } from "@/lib/utils";
import { isNavItemActive, navGroupsFor } from "./nav-items";

/** Tablet rail: icon links with a hover/focus tooltip and a text name. */
export function NavRail({ role }: { role?: string | null }) {
  const pathname = usePathname();
  const groups = navGroupsFor(role);

  return (
    <Tooltip.Provider delayDuration={200}>
      <nav
        aria-label="Primary"
        className="flex flex-col items-center gap-1 py-4"
      >
        {groups.map((group, groupIndex) => (
          <div key={group.label} className="flex flex-col items-center gap-1">
            {groupIndex > 0 ? (
              <div aria-hidden="true" className="my-2 h-px w-8 bg-line" />
            ) : null}
            {group.items.map((item) => {
              const active = isNavItemActive(pathname, item.href);
              return (
                <Tooltip.Root key={item.href}>
                  <Tooltip.Trigger asChild>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "grid size-11 place-items-center rounded-md text-ink-secondary transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                        active &&
                          "bg-field-soft text-field-deep hover:bg-field-soft hover:text-field-deep",
                      )}
                    >
                      <item.icon className="size-5" aria-hidden="true" />
                      <span className="sr-only">{item.label}</span>
                    </Link>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      side="right"
                      sideOffset={10}
                      className="z-50 rounded-md bg-ink px-2.5 py-1.5 text-xs text-surface shadow-overlay-low"
                    >
                      {item.label}
                      <Tooltip.Arrow className="fill-ink" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              );
            })}
          </div>
        ))}
      </nav>
    </Tooltip.Provider>
  );
}
