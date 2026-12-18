"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

function ErrorSummary({
  title,
  message,
  digest,
}: {
  title: string;
  message: string;
  digest?: string;
}) {
  return (
    <div className="max-w-xl space-y-3">
      <span className="inline-flex size-10 items-center justify-center rounded-md bg-danger-soft text-danger">
        <TriangleAlert className="size-5" aria-hidden="true" />
      </span>
      <h1 className="font-heading text-headline text-ink">{title}</h1>
      <p className="text-body text-ink-muted">{message}</p>
      {digest ? (
        <p className="font-mono text-xs text-ink-muted">Reference: {digest}</p>
      ) : null}
    </div>
  );
}

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex flex-col gap-6 py-10">
      <ErrorSummary
        title="The dashboard could not load"
        message="Something failed while reading your data. No stock record was changed by this request."
        digest={error.digest}
      />
      <div className="flex flex-wrap gap-2">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="outline">
          <Link href="/dashboard">Reload the page</Link>
        </Button>
      </div>
    </div>
  );
}
