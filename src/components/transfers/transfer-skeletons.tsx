import { Skeleton } from "@/components/ui/skeleton";

/**
 * Loading placeholders that reserve the final geometry so navigation never
 * shifts the layout (DESIGN.md §8: skeletons match the content they replace).
 */

const LIST_ROWS = ["r1", "r2", "r3", "r4", "r5", "r6"];
const FORM_FIELDS = ["f1", "f2", "f3"];

export function TransferListSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-9 w-44" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-36 w-full rounded-xl" />
      <div className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-card">
        <Skeleton className="h-10 w-full" />
        {LIST_ROWS.map((row) => (
          <Skeleton key={row} className="h-12 w-full" />
        ))}
      </div>
    </div>
  );
}

export function TransferDetailSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function TransferFormSkeleton() {
  return (
    <div className="flex max-w-[760px] flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-9 w-52" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      {FORM_FIELDS.map((field) => (
        <div
          key={field}
          className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-card"
        >
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-11 w-full md:h-8" />
          <Skeleton className="h-11 w-full md:h-8" />
        </div>
      ))}
    </div>
  );
}
