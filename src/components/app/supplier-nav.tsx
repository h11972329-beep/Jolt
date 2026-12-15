"use client";
import { usePathname } from "next/navigation";
import { Home, Inbox, LifeBuoy, ListChecks, Package, PackagePlus, Settings } from "lucide-react";
import { AreaNav, type NavItem } from "@/components/app/area-nav";

const ITEMS: { label: string; icon: NavItem["icon"]; href: string; prefix?: string; also?: string[]; exact?: boolean }[] = [
  { label: "الرئيسية", icon: Home, href: "/supplier", exact: true },
  { label: "المنتجات", icon: Package, href: "/supplier/products", prefix: "/supplier/products" },
  { label: "مركز العملاء والطلبات", icon: Inbox, href: "/supplier/inbox", prefix: "/supplier/inbox", also: ["/supplier/orders", "/supplier/negotiations"] },
  { label: "إضافة منتج", icon: PackagePlus, href: "/supplier/products/new", exact: true },
  { label: "إعداد المتجر", icon: ListChecks, href: "/supplier/onboarding/profile", prefix: "/supplier/onboarding" },
  { label: "إعدادات المتجر", icon: Settings, href: "/supplier/settings" },
  { label: "الدعم", icon: LifeBuoy, href: "/supplier/support" },
];
const MOBILE = ["الرئيسية", "المنتجات", "إضافة منتج", "إعدادات المتجر"];

export function SupplierNav() {
  const path = usePathname();
  const newPage = path === "/supplier/products/new";
  const items: NavItem[] = ITEMS.map((it) => ({
    label: it.label, icon: it.icon, link: it.href,
    active: it.exact ? path === it.href : path === it.href || (!!it.also && it.also.some((a) => path.startsWith(a)))
      || (!!it.prefix && path.startsWith(it.prefix) && !(newPage && it.href === "/supplier/products")),
  }));
  return <AreaNav label="قائمة المورد" items={items} mobile={MOBILE} />;
}
