"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FilterPanel } from "@/components/domain/filter-panel";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Radix Select reserves the empty string, so "All" is a sentinel mapped back. */
const ALL_VALUE = "all";

export type FilterOption = { value: string; label: string };

export type FilterControl =
  | { kind: "text"; name: string; label: string; placeholder?: string }
  | {
      kind: "select";
      name: string;
      label: string;
      allLabel: string;
      options: readonly FilterOption[];
    }
  | { kind: "date"; name: string; label: string };

type FilterValues = Record<string, string | undefined>;

type FilterBarProps = {
  basePath: string;
  values: FilterValues;
  controls: readonly FilterControl[];
  className?: string;
};

type TextFilterProps = {
  name: string;
  label: string;
  placeholder?: string;
  value: string;
  onCommit: (value: string) => void;
};

function TextFilter({
  name,
  label,
  placeholder,
  value,
  onCommit,
}: TextFilterProps) {
  const id = `filter-${name}`;
  const [local, setLocal] = useState(value);
  const [previousValue, setPreviousValue] = useState(value);

  // Reset the draft when the committed value changes, without an effect.
  if (value !== previousValue) {
    setPreviousValue(value);
    setLocal(value);
  }

  const commit = useEffectEvent((next: string) => onCommit(next));

  useEffect(() => {
    if (local === value) return;
    const timer = setTimeout(() => commit(local), 300);
    return () => clearTimeout(timer);
  }, [local, value]);

  return (
    <div className="min-w-44 space-y-1">
      <label
        htmlFor={id}
        className="block text-label font-semibold uppercase text-ink-muted"
      >
        {label}
      </label>
      <Input
        id={id}
        value={local}
        placeholder={placeholder}
        onChange={(event) => setLocal(event.target.value)}
        className="h-8"
      />
    </div>
  );
}

/**
 * URL-driven list filters: every change resets pagination and replaces the
 * current history entry, so back returns to the previous screen, not through
 * every keystroke. The server page owns parsing and defaults.
 */
export function FilterBar({
  basePath,
  values,
  controls,
  className,
}: FilterBarProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function navigate(changes: Record<string, string>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
      if (!value || key === "page" || key in changes) continue;
      params.set(key, value);
    }
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
    }
    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${basePath}?${query}` : basePath);
    });
  }

  const hasActiveFilter = controls.some((control) =>
    Boolean(values[control.name]),
  );

  const activeCount = controls.filter((control) =>
    Boolean(values[control.name]),
  ).length;

  return (
    <FilterPanel activeCount={activeCount} className={className}>
      <div className="flex flex-wrap items-end gap-3">
        {controls.map((control) => {
          const value = values[control.name] ?? "";
          const id = `filter-${control.name}`;

          if (control.kind === "text") {
            return (
              <TextFilter
                key={control.name}
                name={control.name}
                label={control.label}
                placeholder={control.placeholder}
                value={value}
                onCommit={(next) => navigate({ [control.name]: next })}
              />
            );
          }

          if (control.kind === "date") {
            return (
              <div key={control.name} className="space-y-1">
                <label
                  htmlFor={id}
                  className="block text-label font-semibold uppercase text-ink-muted"
                >
                  {control.label}
                </label>
                <Input
                  id={id}
                  type="date"
                  value={value}
                  onChange={(event) =>
                    navigate({ [control.name]: event.target.value })
                  }
                  className="h-8 w-36"
                />
              </div>
            );
          }

          return (
            <div key={control.name} className="min-w-36 space-y-1">
              <label
                htmlFor={id}
                className="block text-label font-semibold uppercase text-ink-muted"
              >
                {control.label}
              </label>
              <Select
                value={value || ALL_VALUE}
                onValueChange={(next) =>
                  navigate({
                    [control.name]: next === ALL_VALUE ? "" : next,
                  })
                }
              >
                <SelectTrigger id={id} className="h-8 w-full">
                  {/*
                  Radix only shows the placeholder for an empty value, and the
                  trigger is always the "all" sentinel here, so the label is
                  resolved from our own data instead of mounted items. Without
                  this every select renders blank until it is opened once.
                */}
                  <SelectValue placeholder={control.allLabel}>
                    {value
                      ? (control.options.find(
                          (option) => option.value === value,
                        )?.label ?? value)
                      : control.allLabel}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>{control.allLabel}</SelectItem>
                  {control.options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}

        {hasActiveFilter ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => startTransition(() => router.replace(basePath))}
          >
            <RotateCcw aria-hidden="true" />
            Reset
          </Button>
        ) : null}

        <span
          role="status"
          aria-live="polite"
          className="pb-1 text-xs text-ink-muted"
        >
          {isPending ? "Updating…" : ""}
        </span>
      </div>
    </FilterPanel>
  );
}
