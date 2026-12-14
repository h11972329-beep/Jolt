import Link from "next/link";
import { BadgePercent } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/** Shown instead of the catalogue to an owner whose plan or subscription does not include the section. No product data. */
export function PartnersLocked() {
  return (
    <section className="mx-auto max-w-xl rounded-card border border-line bg-white p-6 text-center shadow-soft">
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-jolt-50 text-jolt"><BadgePercent className="size-6" aria-hidden /></span>
      <h1 className="mt-4 text-xl font-bold text-ink">أسعار شركاء Jolt</h1>
      <p className="mt-2 text-sm leading-7 text-muted">
        أسعار خاصة لمشتركي Jolt على الأثاث والأجهزة وتجهيزات الشاليهات من موردين معتمدين. القسم متاح خلال التجربة المجانية
        أو الاشتراك في باقة تشمله.
      </p>
      <Link href="/owner/subscription" className={`${buttonVariants()} mt-5`}>فعّل اشتراكك من «اشتراكي»</Link>
    </section>
  );
}
