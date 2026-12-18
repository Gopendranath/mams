import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ProductMark } from "@/components/shell/product-mark";

export const metadata: Metadata = { title: "Sign in" };

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center px-4 md:px-6">
        <ProductMark href="/" />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-8">
        {children}
      </main>
      <footer className="px-4 pb-6 text-center">
        <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
          Access is restricted to authorized accounts
        </p>
      </footer>
    </div>
  );
}
