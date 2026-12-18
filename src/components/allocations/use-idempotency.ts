"use client";

import { useCallback, useRef } from "react";
import { newIdempotencyKey } from "./api-client";

/**
 * Keeps one `Idempotency-Key` per logical operation. A retry of the exact
 * same payload reuses the key (the API replays the stored response); an
 * edited payload gets a fresh key, because the API rejects key reuse with a
 * different body as `IDEMPOTENCY_CONFLICT`.
 */
export function useIdempotencyKey() {
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);

  const keyFor = useCallback((fingerprint: string) => {
    if (attempt.current?.fingerprint !== fingerprint) {
      attempt.current = { fingerprint, key: newIdempotencyKey() };
    }
    return attempt.current.key;
  }, []);

  const reset = useCallback(() => {
    attempt.current = null;
  }, []);

  return { keyFor, reset };
}
