import { BadgeCheck } from "lucide-react";

/** Shown beside an approved supplier's name: only approved suppliers reach owners' catalogue. */
export function OfficialBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-jolt-50 px-2 py-0.5 text-[11px] font-semibold text-jolt">
      <BadgeCheck className="size-3.5" aria-hidden />مورد رسمي
    </span>
  );
}
