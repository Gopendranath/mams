import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { ProductMark } from "@/components/shell/product-mark";
import { Button } from "@/components/ui/button";

/**
 * Root 404. Renders inside the root layout for unmatched URLs and for
 * `notFound()` calls that have no closer not-found boundary.
 */
export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-8 bg-background px-6 py-12">
      <ProductMark href="/" />
      <div className="w-full max-w-md rounded-xl bg-card p-8 text-center shadow-card">
        <span className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-md bg-surface-sunken text-ink-muted">
          <FileQuestion className="size-6" aria-hidden="true" />
        </span>
        <p className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted">
          Error 404
        </p>
        <h1 className="mt-2 font-heading text-headline text-ink">
          This page does not exist
        </h1>
        <p className="mt-2 text-body text-ink-muted">
          The address may be wrong, or the record may have been removed.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
