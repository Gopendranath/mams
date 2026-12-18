"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function PurchasesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-heading text-headline text-ink">
        Something went wrong
      </h1>
      <div
        role="alert"
        className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 p-4 text-sm text-danger"
      >
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">Purchases could not be loaded.</p>
          <p className="text-xs">
            Try again. If it keeps failing, contact an administrator
            {error.digest ? ` and mention reference ${error.digest}` : ""}.
          </p>
        </div>
      </div>
      <div>
        <Button onClick={reset} className="h-11 md:h-9">
          Try again
        </Button>
      </div>
    </div>
  );
}
