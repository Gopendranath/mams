"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "./loading-spinner";

const FRAMES = ["Loading", "Loading.", "Loading..", "Loading..."] as const;

/**
 * Spinner plus the cycling "Loading…" label. The visible text is decorative;
 * assistive tech hears one steady "Loading".
 */
export function LoadingIndicator({ className }: { className?: string }) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const timer = setInterval(
      () => setFrame((current) => (current + 1) % FRAMES.length),
      400,
    );
    return () => clearInterval(timer);
  }, []);

  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LoadingSpinner className="size-5 text-field" />
      <span
        aria-hidden="true"
        className="min-w-20 font-mono text-sm text-ink-muted tabular-nums"
      >
        {FRAMES[frame]}
      </span>
      <span className="sr-only">Loading</span>
    </span>
  );
}
