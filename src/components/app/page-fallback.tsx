import { Skeleton } from "@/components/ui/skeleton";

/** Shown instantly inside the area shell while the next page loads. */
export function PageFallback() {
  return (
    <div className="space-y-4" aria-busy aria-label="جارٍ التحميل">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
