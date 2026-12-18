"use client";

import { useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type SuggestionComboboxProps = {
  id: string;
  value: string;
  suggestions: readonly string[];
  onChange: (value: string) => void;
  className?: string;
  autoComplete?: string;
  spellCheck?: boolean;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
};

/**
 * A free-text input with a styled suggestion list, replacing the browser's
 * native datalist popup. Any value stays allowed; the list only proposes.
 */
export function SuggestionCombobox({
  id,
  value,
  suggestions,
  onChange,
  className,
  autoComplete,
  spellCheck,
  "aria-invalid": ariaInvalid,
  "aria-describedby": describedBy,
}: SuggestionComboboxProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const query = value.trim().toLowerCase();
  const filtered = query
    ? suggestions.filter((suggestion) =>
        suggestion.toLowerCase().includes(query),
      )
    : suggestions;
  const active = activeIndex < filtered.length ? activeIndex : -1;
  const listId = `${id}-suggestions`;

  function choose(suggestion: string) {
    onChange(suggestion);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && active >= 0) {
      event.preventDefault();
      const chosen = filtered[active];
      if (chosen) choose(chosen);
    } else if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          open && active >= 0 ? `${id}-option-${active}` : undefined
        }
        aria-invalid={ariaInvalid}
        aria-describedby={describedBy}
        autoComplete={autoComplete}
        spellCheck={spellCheck}
        className={className}
      />
      {open && filtered.length > 0 ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-56 overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
        >
          {filtered.map((suggestion, index) => (
            <div
              key={suggestion}
              id={`${id}-option-${index}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              className={cn(
                "cursor-default rounded-md px-2 py-1.5 text-sm",
                index === active && "bg-accent text-accent-foreground",
              )}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(suggestion)}
              onKeyDown={(event) => {
                if (event.key === "Enter") choose(suggestion);
              }}
            >
              {suggestion}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
