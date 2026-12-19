import { LoadingIndicator } from "@/components/domain/loading-indicator";

/**
 * Loading fallback inside the authenticated shell: the sidebar and top bar
 * stay in place while the next module streams in.
 */
export default function AppLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[50svh] items-center justify-center"
    >
      <LoadingIndicator />
    </div>
  );
}
