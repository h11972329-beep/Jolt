import Link from "next/link";
import { cn } from "@/lib/cn";
import type { OrderFilter } from "@/lib/purchases/orders.server";

const TABS: { key: OrderFilter; label: string }[] = [{ key: "active", label: "الجارية" }, { key: "done", label: "المنتهية" }, { key: "all", label: "الكل" }];

export function OrderTabs({ base, current }: { base: string; current: OrderFilter }) {
  return (
    <nav aria-label="تصفية الطلبات" className="flex flex-wrap gap-2">
      {TABS.map((t) => (
        <Link key={t.key} href={`${base}?filter=${t.key}`} aria-current={t.key === current ? "page" : undefined}
          className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", t.key === current ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink hover:bg-jolt-50")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export const parseFilter = (v: string | undefined): OrderFilter => (v === "done" || v === "all" ? v : "active");
