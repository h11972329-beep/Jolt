import Link from "next/link";
import { cn } from "@/lib/cn";

/** The suppliers section's own pages: stores, product review, payout review, categories. */
export function SuppliersTabs({ current }: { current: "stores" | "products" | "payouts" | "categories" }) {
  const tabs = [
    { key: "stores", label: "المتاجر", href: "/admin/suppliers" },
    { key: "products", label: "مراجعة المنتجات", href: "/admin/suppliers/products" },
    { key: "payouts", label: "بيانات الدفع للمراجعة", href: "/admin/suppliers/payouts" },
    { key: "categories", label: "الأقسام", href: "/admin/suppliers/categories" },
  ] as const;
  return (
    <nav aria-label="أقسام الموردين" className="flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined}
          className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-semibold", t.key === current ? "border-jolt text-jolt" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function StatusPills<T extends string>({ base, tabs, current, labels, counts, extra = "" }: {
  base: string; tabs: readonly T[]; current: T; labels: Record<T, string>; counts: Record<T, number>; extra?: string;
}) {
  return (
    <nav aria-label="الحالة" className="flex flex-wrap gap-2">
      {tabs.map((t) => (
        <Link key={t} href={`${base}?tab=${t}${extra}`} aria-current={t === current ? "page" : undefined}
          className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", t === current ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink hover:bg-jolt-50")}>
          {labels[t]} ({counts[t]})
        </Link>
      ))}
    </nav>
  );
}
