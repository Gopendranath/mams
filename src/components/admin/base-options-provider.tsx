"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { BaseOption } from "./types";

const BaseOptionsContext = createContext<readonly BaseOption[]>([]);

/**
 * Holds the base list once for a screen so each row dialog reads it from
 * context instead of receiving its own serialized copy.
 */
export function BaseOptionsProvider({
  bases,
  children,
}: {
  bases: readonly BaseOption[];
  children: ReactNode;
}) {
  return (
    <BaseOptionsContext.Provider value={bases}>
      {children}
    </BaseOptionsContext.Provider>
  );
}

export function useBaseOptions(): readonly BaseOption[] {
  return useContext(BaseOptionsContext);
}
