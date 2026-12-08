import Link from "next/link";
import { cn } from "@/lib/cn";
import { HexCheck } from "./hex-check";

export interface StepperProps {
  steps: { key: string; label: string }[];
  current: number;
  completed: string[];
  /** Overrides the completed/steps percentage (e.g. when some steps are optional). */
  progress?: number;
  /** Makes each step a link. */
  hrefs?: string[];
  className?: string;
}

export function Stepper({ steps, current, completed, progress, hrefs, className }: StepperProps) {
  const pct = progress ?? (steps.length ? Math.round((completed.length / steps.length) * 100) : 0);
  return (
    <div className={cn("w-full", className)}>
      <div className="mb-3 flex items-center justify-between text-sm">
        <span className="font-semibold text-ink">اكتمال الملف</span>
        <span className="font-bold text-jolt">٪{pct}</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-ink/[0.06]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="نسبة اكتمال الملف"
      >
        <div className="h-full rounded-full bg-gradient-to-l from-jolt to-success transition-all" style={{ width: `${pct}%` }} />
      </div>
      <ol className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {steps.map((s, i) => {
          const done = completed.includes(s.key);
          const active = i === current;
          const chip = cn(
            "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium",
            active ? "border-jolt bg-jolt-50 text-jolt" : "border-line bg-white text-muted",
            hrefs && !active && "hover:border-jolt hover:text-jolt",
          );
          const body = (
            <>
              {done ? <HexCheck className="size-4" /> : <span className="grid size-4 place-items-center text-[10px]">{i + 1}</span>}
              {s.label}
            </>
          );
          return (
            <li key={s.key} aria-current={active ? "step" : undefined}>
              {hrefs?.[i] ? <Link href={hrefs[i]} className={chip}>{body}</Link> : <span className={chip}>{body}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
