"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const MODES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

/**
 * Text segmented toggle - deliberately no sun/moon iconography. The server
 * renders the light state, so the first client paint matches the default.
 */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const active = mounted ? resolvedTheme : "light";

  return (
    <fieldset
      aria-label="Theme"
      className="flex h-9 items-center rounded-md border border-line bg-surface p-0.5 md:h-8"
    >
      <legend className="sr-only">Theme</legend>
      {MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          aria-pressed={active === mode.value}
          onClick={() => setTheme(mode.value)}
          className={cn(
            "h-full rounded-sm px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active === mode.value
              ? "bg-field text-surface"
              : "text-ink-muted hover:text-ink",
          )}
        >
          {mode.label}
        </button>
      ))}
    </fieldset>
  );
}
