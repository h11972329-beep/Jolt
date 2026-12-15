import Link from "next/link";
import { cn } from "@/lib/cn";

const TABS = [
  { key: "monitor", label: "المتابعة", href: "/admin/partners" },
  { key: "complaints", label: "الشكاوى", href: "/admin/partners/complaints" },
  { key: "reports", label: "البلاغات", href: "/admin/partners/reports" },
  { key: "agreement", label: "اتفاقية الموردين", href: "/admin/partners/agreement" },
  { key: "commission", label: "العمولة", href: "/admin/partners/commission" },
] as const;
export type PartnersTab = (typeof TABS)[number]["key"];

/** The partner-pricing oversight section's own pages. */
export function PartnersTabs({ current }: { current: PartnersTab }) {
  return (
    <nav aria-label="أقسام أسعار الشركاء" className="flex flex-wrap gap-1 border-b border-line">
      {TABS.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined}
          className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-semibold", t.key === current ? "border-jolt text-jolt" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
