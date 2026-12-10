"use client";
import { usePathname } from "next/navigation";
import { AreaNav, type NavItem } from "@/components/app/area-nav";
import { ADMIN_LINKS } from "@/lib/admin/links";

export { ADMIN_LINKS };
const MOBILE = ["الرئيسية", "الشاليهات", "الدعم", "المالية"];

export function AdminNav() {
  const path = usePathname();
  const items: NavItem[] = ADMIN_LINKS.map((it) => ({
    label: it.label, icon: it.icon, link: it.href,
    active: it.href === "/admin" ? path === "/admin" : path === it.href || path.startsWith(`${it.href}/`),
  }));
  return <AreaNav label="قائمة الإدارة" items={items} mobile={MOBILE} />;
}
