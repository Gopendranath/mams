"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type RouteErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

/** Segment error boundary body: honest, keeps the last good state. */
export function RouteError({ error, reset }: RouteErrorProps) {
  return (
    <div className="rounded-xl bg-card p-6 shadow-card">
      <div className="flex flex-col items-center gap-4 py-10 text-center">
        <span className="grid size-10 place-items-center rounded-md bg-danger-soft text-danger">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </span>
        <div className="max-w-md space-y-1.5">
          <h1 className="font-heading text-headline text-ink">
            Something went wrong
          </h1>
          <p className="text-body text-ink-muted">
            The page could not load its data. Nothing was changed. Try again, or
            go back to the overview.
          </p>
          {error.digest ? (
            <p className="font-mono text-xs text-ink-muted">
              Reference: {error.digest}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={reset}>
            Try again
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Back to overview</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
