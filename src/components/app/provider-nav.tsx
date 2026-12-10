"use client";
import { usePathname } from "next/navigation";
import { ClipboardList, Home, LifeBuoy, ListChecks, Settings, Sparkles, Wallet } from "lucide-react";
import { AreaNav, type NavItem } from "@/components/app/area-nav";

const ITEMS: { label: string; icon: NavItem["icon"]; href?: string; prefix?: string }[] = [
  { label: "الرئيسية", icon: Home, href: "/provider" },
  { label: "الخدمات", icon: Sparkles, href: "/provider/services", prefix: "/provider/services" },
  { label: "الإعداد", icon: ListChecks, href: "/provider/onboarding/business", prefix: "/provider/onboarding" },
  { label: "الطلبات", icon: ClipboardList, href: "/provider/orders", prefix: "/provider/orders" },
  { label: "الأرباح", icon: Wallet, href: "/provider/earnings", prefix: "/provider/earnings" },
  { label: "الدعم", icon: LifeBuoy, href: "/provider/support" },
  { label: "الإعدادات", icon: Settings, href: "/provider/settings" },
];
const MOBILE = ["الرئيسية", "الخدمات", "الطلبات", "الإعدادات"];

export function ProviderNav() {
  const path = usePathname();
  const items: NavItem[] = ITEMS.map((it) => ({
    label: it.label, icon: it.icon, link: it.href,
    active: !!it.href && (path === it.href || (!!it.prefix && path.startsWith(it.prefix))),
  }));
  return <AreaNav label="قائمة مقدم الخدمة" items={items} mobile={MOBILE} />;
}
