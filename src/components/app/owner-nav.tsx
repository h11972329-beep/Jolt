"use client";
import Link from "next/link";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Building2, CalendarDays, Home, Images, PlusCircle, Settings, Share2, Ticket, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

type Item = { label: string; icon: LucideIcon; href?: string; perProperty?: boolean };
const ITEMS: Item[] = [
  { label: "الرئيسية", icon: Home, href: "/owner" },
  { label: "بيانات العقار", icon: Building2, href: "/owner/property", perProperty: true },
  { label: "التقويم", icon: CalendarDays, href: "/owner/calendar", perProperty: true },
  { label: "الصور", icon: Images, href: "/owner/photos", perProperty: true },
  { label: "المشاركة", icon: Share2, href: "/owner/share", perProperty: true },
  { label: "إضافة شاليه", icon: PlusCircle, href: "/owner/onboarding/new" },
  { label: "الحجوزات", icon: Ticket, href: "/owner/bookings", perProperty: true },
  { label: "الأرباح", icon: Wallet },
  { label: "الإعدادات", icon: Settings },
];

const MOBILE = ["الرئيسية", "الحجوزات", "التقويم", "المشاركة"];

const isActive = (path: string, href: string) => path === href;

/** Sidebar on wide screens, bottom bar on phones. Sections not built yet show as disabled with «قريباً».
 *  Management links carry `?p=` so an owner with several chalets stays on the one they are working on. */
export function OwnerNav() {
  return (
    <Suspense fallback={<NavLinks property={null} />}>
      <WithProperty />
    </Suspense>
  );
}

function WithProperty() {
  return <NavLinks property={useSearchParams().get("p")} />;
}

function NavLinks({ property }: { property: string | null }) {
  const path = usePathname();
  const items = ITEMS.map((it) =>
    it.href && it.perProperty && property ? { ...it, link: `${it.href}?p=${encodeURIComponent(property)}` } : { ...it, link: it.href });
  return (
    <>
      <nav aria-label="قائمة المالك" className="hidden w-56 shrink-0 lg:block">
        <ul className="sticky top-24 space-y-1">
          {items.map((it) => (
            <li key={it.label}>
              {it.href ? (
                <Link href={it.link!} aria-current={isActive(path, it.href) ? "page" : undefined}
                  className={cn("flex items-center gap-3 rounded-control px-3 py-2.5 text-sm font-medium",
                    isActive(path, it.href) ? "bg-jolt-50 text-jolt" : "text-ink hover:bg-ink/5")}>
                  <it.icon className="size-4" aria-hidden /> {it.label}
                </Link>
              ) : (
                <span aria-disabled="true" className="flex items-center gap-3 rounded-control px-3 py-2.5 text-sm text-muted/70">
                  <it.icon className="size-4" aria-hidden /> {it.label}
                  <span className="ms-auto rounded-full bg-ink/5 px-2 py-0.5 text-[10px] font-semibold text-muted">قريباً</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="قائمة المالك" className="fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-white/95 backdrop-blur-md lg:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-4">
          {items.filter((it) => MOBILE.includes(it.label)).map((it) => (
            <li key={it.label}>
              {it.href ? (
                <Link href={it.link!} aria-current={isActive(path, it.href) ? "page" : undefined}
                  className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", isActive(path, it.href) ? "text-jolt" : "text-ink")}>
                  <it.icon className="size-5" aria-hidden /> {it.label}
                </Link>
              ) : (
                <span aria-disabled="true" className="flex flex-col items-center gap-1 py-2.5 text-[11px] text-muted/70">
                  <it.icon className="size-5" aria-hidden /> {it.label} <span className="sr-only">(قريباً)</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
