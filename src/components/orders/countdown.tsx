"use client";
import { useEffect, useState } from "react";
import { formatRemaining, remainingMs } from "@/lib/orders/time";
import { formatDuration } from "@/lib/duration";

/** A live mm:ss countdown to `until`; shows `expiredLabel` once it reaches zero. Screen readers get minutes only. */
export function Countdown({ until, expiredLabel, className }: { until: string; expiredLabel: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  const left = remainingMs(until, now);
  useEffect(() => {
    if (left <= 0) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [left]);
  if (left <= 0) return <span className={className}>{expiredLabel}</span>;
  return (
    <span className={className}>
      <span aria-hidden dir="ltr" className="tabular-nums">{formatRemaining(left)}</span>
      <span className="sr-only">متبقي {formatDuration(Math.ceil(left / 60e3))}</span>
    </span>
  );
}
