"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { BadgePercent, Building2, CalendarDays, Crown, Home, Images, LifeBuoy, PlusCircle, Settings, Share2, Sparkles, Ticket, Wallet, type LucideIcon } from "lucide-react";
import { AreaNav } from "@/components/app/area-nav";

type Item = { label: string; icon: LucideIcon; href?: string; perProperty?: boolean; prefix?: string };
const ITEMS: Item[] = [
  { label: "الرئيسية", icon: Home, href: "/owner" },
  { label: "بيانات العقار", icon: Building2, href: "/owner/property", perProperty: true },
  { label: "التقويم", icon: CalendarDays, href: "/owner/calendar", perProperty: true },
  { label: "الصور", icon: Images, href: "/owner/photos", perProperty: true },
  { label: "المشاركة", icon: Share2, href: "/owner/share", perProperty: true },
  { label: "الخدمات", icon: Sparkles, href: "/owner/services", perProperty: true },
  { label: "إضافة شاليه", icon: PlusCircle, href: "/owner/onboarding/new" },
  { label: "الحجوزات", icon: Ticket, href: "/owner/bookings", perProperty: true },
  { label: "الأرباح", icon: Wallet, href: "/owner/earnings" },
  { label: "أسعار شركاء Jolt", icon: BadgePercent, href: "/owner/partners", prefix: "/owner/partners" },
  { label: "اشتراكي", icon: Crown, href: "/owner/subscription" },
  { label: "الدعم", icon: LifeBuoy, href: "/owner/support" },
  { label: "الإعدادات", icon: Settings },
];

const MOBILE = ["الرئيسية", "الحجوزات", "التقويم", "الخدمات", "المشاركة"];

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
  const items = ITEMS.map((it) => ({
    label: it.label, icon: it.icon, active: !!it.href && (isActive(path, it.href) || (!!it.prefix && path.startsWith(`${it.prefix}/`))),
    link: it.href && it.perProperty && property ? `${it.href}?p=${encodeURIComponent(property)}` : it.href,
  }));
  return <AreaNav label="قائمة المالك" items={items} mobile={MOBILE} />;
}
