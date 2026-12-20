import Link from "next/link";
import { cn } from "@/lib/cn";

const TABS = [
  { key: "services", label: "الخدمات الإضافية", href: "/owner/services" },
  { key: "share", label: "المشاركة و QR", href: "/owner/share" },
] as const;

/** The two halves of «زد أرباحك»: services guests can order, and the links and QR codes that bring guests. */
export function GrowTabs({ current, property }: { current: (typeof TABS)[number]["key"]; property: string }) {
  return (
    <nav aria-label="زد أرباحك" className="flex gap-1 rounded-control border border-line/70 bg-white p-1 shadow-soft">
      {TABS.map((t) => (
        <Link key={t.key} href={`${t.href}?p=${encodeURIComponent(property)}`} aria-current={t.key === current ? "page" : undefined}
          className={cn("flex-1 rounded-control px-3 py-2 text-center text-sm font-semibold",
            t.key === current ? "bg-jolt text-white" : "text-ink hover:bg-ink/5")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
