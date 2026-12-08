import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { buttonVariants } from "@/components/ui/button";
import { NAV_LINKS } from "./nav";
import { MobileNav } from "./mobile-nav";

export function SiteHeader({ cta }: { cta: { label: string; href: string } }) {
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="Jolt — الرئيسية" className="shrink-0">
          <Logo className="h-8 w-auto" />
        </Link>
        <nav className="hidden items-center gap-1 lg:flex" aria-label="التنقل الرئيسي">
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-control px-3 py-2 text-[15px] font-medium text-ink/80 hover:text-jolt">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm", className: "hidden sm:inline-flex" })}>
            تسجيل الدخول
          </Link>
          <Link href={cta.href} className={buttonVariants({ size: "sm", className: "hidden sm:inline-flex" })}>
            {cta.label}
          </Link>
          <MobileNav cta={cta} />
        </div>
      </div>
    </header>
  );
}
