import Link from "next/link";
import { cn } from "@/lib/cn";
import type { NegotiationFilter } from "@/lib/negotiations/negotiations";

const TABS: { key: NegotiationFilter; label: string }[] = [
  { key: "my_turn", label: "دورك للرد" }, { key: "their_turn", label: "بانتظار الطرف الآخر" }, { key: "ended", label: "المنتهية" }, { key: "all", label: "الكل" },
];

export function NegotiationTabs({ base, current }: { base: string; current: NegotiationFilter }) {
  return (
    <nav aria-label="تصفية المفاوضات" className="flex flex-wrap gap-2">
      {TABS.map((t) => (
        <Link key={t.key} href={`${base}?filter=${t.key}`} aria-current={t.key === current ? "page" : undefined}
          className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", t.key === current ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink hover:bg-jolt-50")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export const parseNegotiationFilter = (v: string | undefined): NegotiationFilter =>
  v === "my_turn" || v === "their_turn" || v === "ended" ? v : "all";
