import { Building2, Crown, ShieldCheck, Factory, Flag, Handshake, Home, LifeBuoy, Map, Megaphone, MapPin, ScrollText, Users, Wallet, type LucideIcon } from "lucide-react";

/** The admin sections. Plain data, so server pages (the admin home) can read it as well as the client nav. */
export const ADMIN_LINKS: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "الرئيسية", href: "/admin", icon: Home },
  { label: "الشاليهات", href: "/admin/properties", icon: Building2 },
  { label: "الموردون", href: "/admin/suppliers", icon: Factory },
  { label: "أسعار الشركاء", href: "/admin/partners", icon: Handshake },
  { label: "المدن", href: "/admin/cities", icon: MapPin },
  { label: "الباقات", href: "/admin/plans", icon: Crown },
  { label: "الرسائل", href: "/admin/messages", icon: Megaphone },
  { label: "المستخدمون", href: "/admin/users", icon: Users },
  { label: "الخريطة", href: "/admin/map", icon: Map },
  { label: "الدعم", href: "/admin/support", icon: LifeBuoy },
  { label: "المالية", href: "/admin/finance", icon: Wallet },
  { label: "عرابين الخدمات", href: "/admin/deposits", icon: ShieldCheck },
  { label: "المفاتيح", href: "/admin/flags", icon: Flag },
  { label: "السجل", href: "/admin/audit", icon: ScrollText },
];
