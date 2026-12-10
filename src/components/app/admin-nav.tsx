"use client";
import { usePathname } from "next/navigation";
import { Building2, Flag, Home, LifeBuoy, Map, ScrollText, Users, Wallet } from "lucide-react";
import { AreaNav, type NavItem } from "@/components/app/area-nav";

export const ADMIN_LINKS: { label: string; href: string; icon: NavItem["icon"] }[] = [
  { label: "الرئيسية", href: "/admin", icon: Home },
  { label: "الشاليهات", href: "/admin/properties", icon: Building2 },
  { label: "المستخدمون", href: "/admin/users", icon: Users },
  { label: "الخريطة", href: "/admin/map", icon: Map },
  { label: "الدعم", href: "/admin/support", icon: LifeBuoy },
  { label: "المالية", href: "/admin/finance", icon: Wallet },
  { label: "المفاتيح", href: "/admin/flags", icon: Flag },
  { label: "السجل", href: "/admin/audit", icon: ScrollText },
];
const MOBILE = ["الرئيسية", "الشاليهات", "الدعم", "المالية"];

export function AdminNav() {
  const path = usePathname();
  const items: NavItem[] = ADMIN_LINKS.map((it) => ({
    label: it.label, icon: it.icon, link: it.href,
    active: it.href === "/admin" ? path === "/admin" : path === it.href || path.startsWith(`${it.href}/`),
  }));
  return <AreaNav label="قائمة الإدارة" items={items} mobile={MOBILE} />;
}
