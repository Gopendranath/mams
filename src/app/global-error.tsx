"use client";

import { useEffect } from "react";
import "./globals.css";

/**
 * Last-resort boundary: catches errors thrown by the root layout itself, so
 * it must render its own html/body. Keep it dependency-light - the normal
 * shell is not available here.
 */
export default function GlobalError({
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
    <html lang="en">
      <body className="min-h-svh antialiased">
        <main className="flex min-h-svh items-center justify-center bg-background px-6 py-12">
          <div className="w-full max-w-md rounded-xl bg-card p-8 text-center shadow-card">
            <h1 className="font-heading text-headline text-ink">
              The application could not start
            </h1>
            <p className="mt-2 text-body text-ink-muted">
              An unexpected error stopped the page from loading.
            </p>
            {error.digest ? (
              <p className="mt-3 font-mono text-xs text-ink-muted">
                Reference: {error.digest}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => retry()}
              className="mt-6 inline-flex h-11 items-center justify-center rounded-md bg-field px-4 text-sm font-medium text-surface transition-colors hover:bg-field-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
