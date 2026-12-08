"use client";
import Link from "next/link";
import { Menu } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { buttonVariants } from "@/components/ui/button";
import { NAV_LINKS } from "./nav";

export function MobileNav({ cta }: { cta: { label: string; href: string } }) {
  return (
    <Sheet>
      <SheetTrigger className="rounded-control p-2 text-ink hover:bg-ink/5 lg:hidden" aria-label="القائمة">
        <Menu className="size-6" />
      </SheetTrigger>
      <SheetContent>
        <SheetTitle>القائمة</SheetTitle>
        <nav className="mt-4 flex flex-col">
          {NAV_LINKS.map((l) => (
            <SheetClose asChild key={l.href}>
              <Link href={l.href} className="rounded-control px-3 py-3 text-base font-medium hover:bg-canvas">
                {l.label}
              </Link>
            </SheetClose>
          ))}
        </nav>
        <SheetClose asChild>
          <Link href="/login" className={buttonVariants({ variant: "outline", size: "lg", className: "mt-6 w-full" })}>
            تسجيل الدخول
          </Link>
        </SheetClose>
        <SheetClose asChild>
          <Link href={cta.href} className={buttonVariants({ size: "lg", className: "mt-3 w-full" })}>
            {cta.label}
          </Link>
        </SheetClose>
      </SheetContent>
    </Sheet>
  );
}
