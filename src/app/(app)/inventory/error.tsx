"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function InventoryError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex flex-col gap-6 py-10">
      <div className="max-w-xl space-y-3">
        <span className="inline-flex size-10 items-center justify-center rounded-md bg-danger-soft text-danger">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </span>
        <h1 className="font-heading text-headline text-ink">
          Inventory could not load
        </h1>
        <p className="text-body text-ink-muted">
          Something failed while reading balances or the ledger. No stock record
          was changed by this request.
        </p>
        {error.digest ? (
          <p className="font-mono text-xs text-ink-muted">
            Reference: {error.digest}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="outline">
          <Link href="/inventory">Reload the page</Link>
        </Button>
      </div>
    </div>
  );
}
