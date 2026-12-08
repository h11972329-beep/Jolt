import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { Skeleton } from "./skeleton";

export interface StatCardProps {
  label: string;
  value: string;
  icon?: LucideIcon;
  trend?: { value: string; direction: "up" | "down" };
  loading?: boolean;
  className?: string;
}

export function StatCard({ label, value, icon: Icon, trend, loading, className }: StatCardProps) {
  return (
    <div className={cn("rounded-card border border-line/70 bg-white p-5 shadow-soft", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted">{label}</p>
        {Icon && (
          <span className="grid size-10 place-items-center rounded-control bg-jolt-50 text-jolt">
            <Icon className="size-5" strokeWidth={1.75} aria-hidden />
          </span>
        )}
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-32" aria-label="جارٍ التحميل" role="status" />
      ) : (
        <p className="mt-2 text-2xl font-bold tracking-tight text-ink">{value}</p>
      )}
      {trend && !loading && (
        <p className={cn("mt-2 inline-flex items-center gap-1 text-xs font-medium", trend.direction === "up" ? "text-success" : "text-danger")}>
          {trend.direction === "up" ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
          {trend.value}
        </p>
      )}
    </div>
  );
}
