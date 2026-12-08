import { cn } from "@/lib/cn";

/** The Jolt hexagon-check motif, used for "done/confirmed" markers. */
export function HexCheck({ className, done = true }: { className?: string; done?: boolean }) {
  return (
    <svg viewBox="0 0 316 340" className={cn("size-6", className)} aria-hidden>
      <polygon
        points="158,24 294,98 294,242 158,316 22,242 22,98"
        className={done ? "fill-jolt stroke-jolt" : "fill-white stroke-line"}
        strokeWidth={44}
        strokeLinejoin="round"
      />
      {done && <path d="M 86 165 L 161 219 L 236 165" fill="none" stroke="#fff" strokeWidth={46} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
