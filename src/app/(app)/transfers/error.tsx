"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/domain/empty-state";
import { Button } from "@/components/ui/button";

/**
 * Route error boundary for the transfers module. It never renders internal
 * error text; the digest is the only reference shown, matching the server's
 * request-ID discipline.
 */
export default function TransfersError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="rounded-xl bg-card p-6 shadow-card">
      <EmptyState
        icon={AlertTriangle}
        title="Transfers could not be loaded"
        description="Something went wrong on the server. Try again; if it keeps failing, give the reference below to an administrator."
        action={
          <>
            <Button type="button" onClick={reset}>
              Try again
            </Button>
            <Button asChild variant="outline">
              <Link href="/dashboard">Back to overview</Link>
            </Button>
          </>
        }
      />
      {error.digest ? (
        <p className="mt-2 text-center font-mono text-xs text-ink-muted">
          Reference: {error.digest}
        </p>
      ) : null}
    </div>
  );
}
