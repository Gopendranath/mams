"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type AllocationsErrorProps = {
  title: string;
  reset: () => void;
  backHref: string;
  backLabel: string;
};

/** Segment error boundary body: plain language, a retry and a way out. */
export function AllocationsError({
  title,
  reset,
  backHref,
  backLabel,
}: AllocationsErrorProps) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl bg-card px-4 py-12 text-center shadow-card">
      <span className="grid size-10 place-items-center rounded-md bg-danger-soft text-danger">
        <AlertTriangle aria-hidden="true" className="size-5" />
      </span>
      <div className="max-w-md space-y-1.5">
        <h1 className="font-heading text-headline text-ink">{title}</h1>
        <p className="text-body text-ink-muted">
          The record could not be loaded. Nothing was changed. Try again, or go
          back to the list.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" onClick={reset} className="min-h-11 md:min-h-9">
          Try again
        </Button>
        <Button asChild variant="outline" className="min-h-11 md:min-h-9">
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      </div>
    </div>
  );
}
