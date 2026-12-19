import { LoadingIndicator } from "@/components/domain/loading-indicator";

/**
 * Root loading fallback for segments without their own `loading.tsx`.
 * Kept intentionally plain: no layout shift.
 */
export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-svh items-center justify-center bg-background"
    >
      <LoadingIndicator />
    </div>
  );
}
