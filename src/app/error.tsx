"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/**
 * Root error boundary: catches uncaught render errors outside the per-module
 * boundaries. `retry()` re-fetches and re-renders the failed segment.
 */
export default function AppError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md rounded-xl bg-card p-8 text-center shadow-card">
        <span className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-md bg-danger-soft text-danger">
          <TriangleAlert className="size-6" aria-hidden="true" />
        </span>
        <h1 className="font-heading text-headline text-ink">
          Something went wrong
        </h1>
        <p className="mt-2 text-body text-ink-muted">
          The page failed to render. No stock record was changed by this
          request.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs text-ink-muted">
            Reference: {error.digest}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={() => retry()}>Try again</Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
