import { Skeleton } from "@/components/ui/skeleton";

const CHIP_SKELETONS = ["one", "two", "three", "four", "five", "six"] as const;
const ROW_SKELETONS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
] as const;

export default function InventoryLedgerLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex flex-col gap-8"
    >
      <span className="sr-only">Loading the inventory ledger…</span>
      <div className="space-y-3">
        <Skeleton className="h-10 w-64 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="flex flex-wrap gap-2">
        {CHIP_SKELETONS.map((chip) => (
          <Skeleton key={chip} className="h-8 w-24 rounded-full" />
        ))}
      </div>
      <div className="overflow-hidden rounded-xl bg-card shadow-card">
        {ROW_SKELETONS.map((row) => (
          <div
            key={row}
            className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-b-0"
          >
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-36" />
            <Skeleton className="ml-auto h-4 w-12" />
          </div>
        ))}
      </div>
    </div>
  );
}
