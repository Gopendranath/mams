import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { AppTopBar } from "@/components/shell/app-top-bar";
import { getSession } from "@/server/session";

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
  const session = await getSession();
  if (!session) redirect("/sign-in");

  const { name, email, role } = session.user;

  return (
    <div className="min-h-svh bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:text-ink focus:shadow-overlay-low focus:ring-2 focus:ring-ring focus:outline-none"
      >
        Skip to content
      </a>
      <AppTopBar user={{ name, email, role }} />
      <div className="flex">
        <AppSidebar />
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 px-4 py-6 focus:outline-none md:px-6 md:py-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
