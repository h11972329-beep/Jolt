"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Building2, CalendarDays, CreditCard, Crown, Home, Images, LifeBuoy, Package, PlusCircle, Settings, Ticket, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { AreaNav } from "@/components/app/area-nav";

type Item = { label: string; icon: LucideIcon; href?: string; perProperty?: boolean; prefix?: string; also?: string[] };
const ITEMS: Item[] = [
  { label: "الرئيسية", icon: Home, href: "/owner" },
  { label: "بيانات العقار", icon: Building2, href: "/owner/property", perProperty: true },
  { label: "التقويم", icon: CalendarDays, href: "/owner/calendar", perProperty: true },
  { label: "الصور", icon: Images, href: "/owner/photos", perProperty: true },
  // Extra services and sharing (links, QR) both grow the owner's income: one section with two tabs.
  { label: "زد أرباحك", icon: TrendingUp, href: "/owner/services", perProperty: true, also: ["/owner/share"] },
  { label: "إضافة شاليه", icon: PlusCircle, href: "/owner/onboarding/new" },
  { label: "الحجوزات", icon: Ticket, href: "/owner/bookings", perProperty: true },
  { label: "طرق الدفع", icon: CreditCard, href: "/owner/payments", perProperty: true },
  { label: "الأرباح", icon: Wallet, href: "/owner/earnings" },
  { label: "مستلزماتك", icon: Package, href: "/owner/partners", prefix: "/owner/partners" },
  { label: "اشتراكي", icon: Crown, href: "/owner/subscription" },
  { label: "الدعم", icon: LifeBuoy, href: "/owner/support" },
  { label: "الإعدادات", icon: Settings },
];

const MOBILE = ["الرئيسية", "الحجوزات", "التقويم", "زد أرباحك", "مستلزماتك"];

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
    label: it.label, icon: it.icon, active: !!it.href && (isActive(path, it.href) || !!it.also?.includes(path) || (!!it.prefix && path.startsWith(`${it.prefix}/`))),
    link: it.href && it.perProperty && property ? `${it.href}?p=${encodeURIComponent(property)}` : it.href,
  }));
  return <AreaNav label="قائمة المالك" items={items} mobile={MOBILE} />;
}
