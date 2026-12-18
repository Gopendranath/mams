"use client";

import { cn } from "@/lib/utils";
import type { BaseOption } from "./types";

type BaseGrantListProps = {
  bases: readonly BaseOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  hint?: string;
};

/**
 * Checkbox fieldset for base grants. Inactive bases stay listed because
 * existing grants survive deactivation (LLD 02 §4.2).
 */
export function BaseGrantList({
  bases,
  selected,
  onChange,
  disabled = false,
  hint,
}: BaseGrantListProps) {
  const selectedSet = new Set(selected);

  function toggle(baseId: string, checked: boolean) {
    const next = new Set(selectedSet);
    if (checked) next.add(baseId);
    else next.delete(baseId);
    onChange([...next].sort());
  }

  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-label font-semibold text-ink-secondary">
        Base access
      </legend>
      {hint ? <p className="text-xs text-ink-muted">{hint}</p> : null}
      {bases.length === 0 ? (
        <p className="rounded-md border border-line bg-surface-sunken/60 px-3 py-2 text-xs text-ink-muted">
          No bases exist yet. Create a base first to grant access.
        </p>
      ) : (
        <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-md border border-line p-2">
          {bases.map((base) => {
            const id = `base-grant-${base.id}`;
            return (
              <label
                key={base.id}
                htmlFor={id}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-field-soft/50",
                  disabled && "cursor-not-allowed opacity-60",
                )}
              >
                <input
                  id={id}
                  type="checkbox"
                  checked={selectedSet.has(base.id)}
                  onChange={(event) => toggle(base.id, event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-field"
                />
                <span className="min-w-0">
                  <span className="font-medium text-ink">{base.name}</span>{" "}
                  <span className="font-mono text-xs text-ink-muted">
                    {base.code}
                  </span>
                  {!base.isActive ? (
                    <span className="ml-2 rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] text-ink-muted">
                      Inactive
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
