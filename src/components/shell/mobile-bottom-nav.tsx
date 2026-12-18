"use client";

import { Check, MoreHorizontal, Plus, Settings2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { isNavItemActive, type NavItem, navGroupsFor } from "./nav-items";

/** Dashboard is the home slot and cannot be unpinned. */
const FIXED_HREF = "/dashboard";
/** Customizable quick slots beside the fixed one (bar stays 4 links + More). */
const SLOT_COUNT = 3;
const DEFAULT_PINNED: readonly string[] = [
  "/inventory",
  "/purchases",
  "/transfers",
];
const STORAGE_KEY = "mams-bottom-nav";
/** Pointer travel before a drag counts as a swipe instead of a tap. */
const DRAG_START_SLOP = 8;
/** Downward travel that dismisses the drawer on release. */
const DISMISS_DISTANCE = 72;

function itemClasses(active: boolean): string {
  return cn(
    "flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-medium leading-none text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active &&
      "bg-field-soft text-field-deep hover:bg-field-soft hover:text-field-deep",
  );
}

function readPinned(): string[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((value): value is string => typeof value === "string");
  } catch {
    return null;
  }
}

/**
 * Stored pins may belong to another account or a removed module: drop those.
 * No top-up here - once the user removes an item it must stay removed, so
 * defaults only apply when nothing has been stored yet.
 */
function resolveSlots(
  pinned: readonly string[],
  itemByHref: Map<string, NavItem>,
): string[] {
  const chosen = new Set<string>();
  for (const href of pinned) {
    if (chosen.size >= SLOT_COUNT) break;
    if (href === FIXED_HREF || chosen.has(href) || !itemByHref.has(href)) {
      continue;
    }
    chosen.add(href);
  }
  return [...chosen];
}

type BottomNavMoreProps = {
  pathname: string;
  items: NavItem[];
  slots: string[];
  onTogglePin: (href: string) => void;
};

/**
 * The More sheet: the modules that are not in the bar, plus the editor for
 * which modules the bar shows. Dashboard stays fixed; up to SLOT_COUNT others
 * can be pinned.
 */
function BottomNavMore({
  pathname,
  items,
  slots,
  onTogglePin,
}: BottomNavMoreProps) {
  const [open, setOpen] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const dragStartY = useRef<number | null>(null);
  const dragOffsetRef = useRef(0);
  const draggedRef = useRef(false);
  const slotSet = new Set(slots);
  const moreItems = items.filter(
    (item) => item.href !== FIXED_HREF && !slotSet.has(item.href),
  );
  const moreActive = moreItems.some((item) =>
    isNavItemActive(pathname, item.href),
  );
  const customizableItems = items.filter((item) => item.href !== FIXED_HREF);

  function handleDragStart(event: ReactPointerEvent<HTMLButtonElement>) {
    dragStartY.current = event.clientY;
    draggedRef.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleDragMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (dragStartY.current === null) return;
    const offset = Math.max(0, event.clientY - dragStartY.current);
    if (offset > DRAG_START_SLOP) draggedRef.current = true;
    // A fast swipe can release before React re-renders: the ref is the truth
    // read on pointerup, the state only drives the visual offset.
    dragOffsetRef.current = offset;
    setDragOffset(offset);
  }

  function handleDragEnd() {
    if (dragStartY.current === null) return;
    const shouldClose = dragOffsetRef.current > DISMISS_DISTANCE;
    dragStartY.current = null;
    dragOffsetRef.current = 0;
    setDragging(false);
    // Continue the gesture: slide from the held offset fully off-screen, then
    // unmount. Resetting to 0 here would snap the sheet back up first.
    if (shouldClose) {
      setDismissing(true);
      setDragOffset(window.innerHeight);
    } else {
      setDragOffset(0);
    }
  }

  // A swipe releases into a click; only a real tap should close the drawer.
  function handleHandleClick() {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    setOpen(false);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setCustomizing(false);
        if (next) {
          setDismissing(false);
          setDragOffset(0);
        }
      }}
    >
      <SheetTrigger asChild>
        <button
          type="button"
          aria-haspopup="dialog"
          className={itemClasses(moreActive)}
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
          <span className="max-w-full truncate">More</span>
        </button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        style={
          dragOffset > 0
            ? { transform: `translateY(${dragOffset}px)` }
            : undefined
        }
        className={cn(
          "max-h-[70svh] gap-0 pb-[env(safe-area-inset-bottom)]",
          dragging && "transition-none",
          // After a drag-dismiss the content is already off-screen; Radix's
          // exit animation would replay it from the origin, so disable it.
          dismissing && "[animation:none!important]",
        )}
        onTransitionEnd={(event) => {
          if (!dismissing || event.propertyName !== "transform") return;
          setOpen(false);
        }}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={handleHandleClick}
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          className="mx-auto flex h-6 w-full shrink-0 touch-none items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className="h-1.5 w-12 rounded-full bg-line-strong"
            aria-hidden="true"
          />
        </button>
        <SheetHeader className="border-b border-line px-4 pt-0 pb-4">
          <div className="flex items-center justify-between gap-3">
            <SheetTitle className="font-heading text-2xl font-normal">
              {customizing ? "Customize" : "More"}
            </SheetTitle>
            <button
              type="button"
              onClick={() => setCustomizing((current) => !current)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Settings2 className="size-4" aria-hidden="true" />
              {customizing ? "Done" : "Customize"}
            </button>
          </div>
          <SheetDescription className="sr-only">
            {customizing
              ? "Choose which modules appear in the bottom bar."
              : "The rest of the navigation available to your account."}
          </SheetDescription>
        </SheetHeader>

        {customizing ? (
          <div className="flex-1 overflow-y-auto p-2">
            <p className="px-3 py-2 text-xs text-ink-muted">
              Dashboard is always shown. Choose up to {SLOT_COUNT} more for the
              bottom bar.
            </p>
            <ul>
              {customizableItems.map((item) => {
                const checked = slotSet.has(item.href);
                const disabled = !checked && slots.length >= SLOT_COUNT;
                return (
                  <li key={item.href}>
                    <button
                      type="button"
                      aria-pressed={checked}
                      disabled={disabled}
                      onClick={() => onTogglePin(item.href)}
                      className={cn(
                        "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-sm text-ink-secondary transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
                        checked && "bg-field-soft font-medium text-ink",
                      )}
                    >
                      <item.icon className="size-5" aria-hidden="true" />
                      <span className="flex-1 text-left">{item.label}</span>
                      {checked ? (
                        <Check
                          className="size-4 text-field-deep"
                          aria-hidden="true"
                        />
                      ) : (
                        <Plus
                          className="size-4 text-ink-muted"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <ul className="flex-1 overflow-y-auto p-2">
            {moreItems.length === 0 ? (
              <li className="px-3 py-4 text-sm text-ink-muted">
                Every module is in the bottom bar.
              </li>
            ) : null}
            {moreItems.map((item) => {
              const active = isNavItemActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm text-ink-secondary transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active && "bg-field-soft font-medium text-ink",
                    )}
                  >
                    <item.icon className="size-5" aria-hidden="true" />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Floating bottom nav for mobile only; hidden from md upward. */
export function MobileBottomNav({ role }: { role?: string | null }) {
  const pathname = usePathname();
  const [pinned, setPinned] = useState<string[]>([...DEFAULT_PINNED]);

  // localStorage is client-only: read it after mount, keep defaults for SSR.
  useEffect(() => {
    const stored = readPinned();
    if (stored) setPinned(stored);
  }, []);

  const allItems = navGroupsFor(role).flatMap((group) => group.items);
  const itemByHref = new Map(allItems.map((item) => [item.href, item]));
  const slots = resolveSlots(pinned, itemByHref);
  const slotSet = new Set(slots);

  const quickItems = [FIXED_HREF, ...slots]
    .map((href) => itemByHref.get(href))
    .filter((item): item is NavItem => Boolean(item));

  function savePinned(next: string[]) {
    setPinned(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // A blocked storage quota must not break navigation.
    }
  }

  function togglePin(href: string) {
    if (slotSet.has(href)) {
      savePinned(slots.filter((value) => value !== href));
    } else if (slots.length < SLOT_COUNT) {
      savePinned([...slots, href]);
    }
  }

  if (quickItems.length === 0) return null;

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed inset-x-3 bottom-3 z-40 mb-[env(safe-area-inset-bottom)] rounded-xl border border-line bg-surface/95 shadow-overlay-low backdrop-blur md:hidden"
    >
      <ul className="flex items-stretch justify-around gap-1 p-1.5">
        {quickItems.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          return (
            <li key={item.href} className="min-w-0 flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={itemClasses(active)}
              >
                <item.icon className="size-5" aria-hidden="true" />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <BottomNavMore
            pathname={pathname}
            items={allItems}
            slots={slots}
            onTogglePin={togglePin}
          />
        </li>
      </ul>
    </nav>
  );
}
