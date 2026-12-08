import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { LEGAL_LINKS, NAV_LINKS } from "./nav";

export function SiteFooter() {
  return (
    <footer className="bg-navy text-white/80">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo variant="white" className="h-9 w-auto" />
          <p className="mt-4 max-w-sm text-sm leading-7">
            منصة سعودية لأصحاب الشاليهات والاستراحات والفلل: صفحة حجز خاصة، وخدمات إضافية تزيد دخلك مع كل حجز.
          </p>
        </div>
        <nav aria-label="روابط الموقع">
          <h2 className="text-sm font-semibold text-white">المنصة</h2>
          <ul className="mt-4 space-y-2 text-sm">
            {NAV_LINKS.map((l) => (
              <li key={l.href}><Link href={l.href} className="hover:text-white">{l.label}</Link></li>
            ))}
          </ul>
        </nav>
        <nav aria-label="روابط قانونية">
          <h2 className="text-sm font-semibold text-white">قانوني</h2>
          <ul className="mt-4 space-y-2 text-sm">
            {LEGAL_LINKS.map((l) => (
              <li key={l.href}><Link href={l.href} className="hover:text-white">{l.label}</Link></li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-white/60 sm:px-6">© Jolt. جميع الحقوق محفوظة.</p>
      </div>
    </footer>
  );
}
