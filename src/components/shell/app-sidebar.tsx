import { NavList } from "./nav-list";
import { NavRail } from "./nav-rail";

/**
 * 248px sidebar on desktop, 72px icon rail on tablet, hidden on mobile
 * (the mobile sheet lives in the top bar).
 */
export function AppSidebar({ role }: { role?: string | null }) {
  return (
    <aside className="sticky top-16 hidden h-[calc(100svh-4rem)] shrink-0 overflow-y-auto border-r border-line bg-surface md:flex md:w-[72px] md:flex-col lg:w-[248px]">
      <div className="hidden w-full lg:block">
        <NavList role={role} className="px-3 py-4" />
      </div>
      <div className="w-full lg:hidden">
        <NavRail role={role} />
      </div>
    </aside>
  );
}
