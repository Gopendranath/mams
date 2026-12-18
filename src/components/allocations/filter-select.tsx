"use client";

import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Radix Select reserves the empty string, so "All" is a sentinel mapped back. */
const ALL_VALUE = "all";

type FilterSelectOption = { value: string; label: string };

type FilterSelectProps = {
  id: string;
  name: string;
  defaultValue: string;
  allLabel: string;
  options: readonly FilterSelectOption[];
};

/**
 * A Radix select inside a plain GET filter form. The submitted control is a
 * hidden input holding the real value, so choosing "All" omits the parameter
 * exactly like the native select did.
 */
export function FilterSelect({
  id,
  name,
  defaultValue,
  allLabel,
  options,
}: FilterSelectProps) {
  const [value, setValue] = useState(defaultValue || ALL_VALUE);
  const submitted = value === ALL_VALUE ? "" : value;

  return (
    <>
      {submitted ? <input type="hidden" name={name} value={submitted} /> : null}
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger id={id} className="h-11 w-full md:h-9">
          <SelectValue placeholder={allLabel}>
            {value === ALL_VALUE
              ? allLabel
              : (options.find((option) => option.value === value)?.label ??
                value)}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_VALUE}>{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}
