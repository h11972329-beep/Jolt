import * as React from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "blue" | "green" | "gold" | "red" | "amber" | "gray";

const tones: Record<BadgeTone, string> = {
  blue: "bg-jolt-50 text-jolt",
  green: "bg-success-50 text-success",
  gold: "bg-gold-50 text-[#9A7A2E]",
  red: "bg-danger-50 text-danger",
  amber: "bg-warning-50 text-[#B06C00]",
  gray: "bg-ink/[0.06] text-muted",
};

export function Badge({ tone = "gray", className, children, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", tones[tone], className)} {...props}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}
