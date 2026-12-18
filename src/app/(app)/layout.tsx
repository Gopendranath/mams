import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { AppTopBar } from "@/components/shell/app-top-bar";
import { MobileBottomNav } from "@/components/shell/mobile-bottom-nav";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// The authenticated shell reads the session on every request; never prerender it.
export const dynamic = "force-dynamic";

/**
 * Authenticated shell. The session check here is a rendering/UX redirect
 * only; /api/v1 handlers remain the authorization boundary (HLD 6.5).
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await requirePageAuth();

  return (
    <div className="min-h-svh bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:text-ink focus:shadow-overlay-low focus:ring-2 focus:ring-ring focus:outline-none"
      >
        Skip to content
      </a>
      <AppTopBar
        user={{ name: user.name, email: user.email, role: user.role }}
      />
      <div className="flex">
        <AppSidebar role={user.role} />
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 px-4 pb-24 pt-6 focus:outline-none md:px-6 md:py-8"
        >
          {children}
        </main>
      </div>
      <MobileBottomNav role={user.role} />
    </div>
  );
}
