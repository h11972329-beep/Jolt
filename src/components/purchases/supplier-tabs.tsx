import Link from "next/link";
import { cn } from "@/lib/cn";

/** «مركز العملاء والطلبات»: inquiries, negotiations and purchase orders side by side. */
export function SupplierCentreTabs({ current, myTurn = 0 }: { current: "inquiries" | "negotiations" | "orders"; myTurn?: number }) {
  const tabs = [
    { key: "inquiries", label: "الاستفسارات", href: "/supplier/inbox" },
    { key: "negotiations", label: "التفاوض", href: "/supplier/negotiations" },
    { key: "orders", label: "طلبات الشراء", href: "/supplier/orders" },
  ] as const;
  return (
    <nav aria-label="الأقسام" className="flex gap-2 border-b border-line">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined}
          className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-semibold", t.key === current ? "border-jolt text-jolt" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
          {t.key === "negotiations" && myTurn > 0 && (
            <span className="ms-1.5 rounded-full bg-jolt px-1.5 py-0.5 text-xs text-white" aria-label={`${myTurn} بانتظار ردك`}>{myTurn}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
