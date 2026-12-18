import { Skeleton } from "@/components/ui/skeleton";

export default function NewPurchaseLoading() {
  return (
    <div
      className="mx-auto flex w-full max-w-[760px] flex-col gap-6"
      aria-busy="true"
    >
      <Skeleton className="h-8 w-28" />
      <div className="space-y-2">
        <Skeleton className="h-9 w-60" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6">
        <Skeleton className="h-5 w-24" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full sm:col-span-2" />
        </div>
      </div>
      <div className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-40 w-full" />
      </div>
      <span className="sr-only">Loading the purchase form…</span>
    </div>
  );
}
