"use client";
import { AlertTriangle, RotateCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";

export function ErrorState({
  title = "حدث خطأ غير متوقع",
  description,
  onRetry,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("flex flex-col items-center rounded-card border border-danger/20 bg-danger-50 px-6 py-10 text-center", className)}>
      <AlertTriangle className="size-8 text-danger" strokeWidth={1.75} aria-hidden />
      <h3 className="mt-3 font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          <RotateCw aria-hidden />
          إعادة المحاولة
        </Button>
      )}
    </div>
  );
}
