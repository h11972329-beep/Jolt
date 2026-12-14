import type { Metadata } from "next";
import Link from "next/link";
import { BadgePercent, Building2, MapPinned, PackageCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getFlags } from "@/lib/flags.server";

export const metadata: Metadata = {
  title: "الموردون — أسعار شركاء Jolt",
  description: "انضم كمورد لشركاء Jolt واعرض منتجاتك لأصحاب الشاليهات المشتركين بأسعار خاصة.",
};

const BENEFITS = [
  { icon: Building2, title: "متجرك داخل Jolt", body: "صفحة لمنشأتك ومنتجاتك بصورها ومواصفاتها وأسعارها." },
  { icon: BadgePercent, title: "سعر خاص للمشتركين", body: "حدد سعراً لمشتركي Jolt وعروضاً لفترة محدودة أو للكميات." },
  { icon: MapPinned, title: "مدنك ورسومك", body: "تختار المدن التي تخدمها ورسوم التوصيل والتركيب ومددها." },
  { icon: PackageCheck, title: "بلا عمولة الآن", body: "لا رسوم ولا عمولة على الموردين في هذه النسخة." },
];

export default async function SuppliersPage() {
  const flags = await getFlags();
  return (
    <>
      <section className="bg-navy">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <h1 className="text-balance text-4xl font-bold leading-tight text-white sm:text-5xl">انضم كمورد لشركاء Jolt</h1>
            <p className="mt-5 text-lg leading-8 text-white/85">
              مصنع أو شركة أثاث وأجهزة وتجهيزات؟ اعرض منتجاتك لأصحاب الشاليهات المشتركين في Jolt واستقبل استفساراتهم وطلباتهم.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              {flags.supplier_signup ? (
                <Link href="/signup/supplier" className={buttonVariants({ size: "lg" })}>سجّل كمورد</Link>
              ) : (
                <Badge tone="gold">قريباً</Badge>
              )}
              <Link href="/suppliers/terms" className="text-sm font-medium text-white underline underline-offset-4">شروط الموردين</Link>
            </div>
          </div>
        </div>
      </section>
      <section className="py-20">
        <div className="mx-auto grid max-w-6xl gap-5 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {BENEFITS.map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-card border border-line bg-white p-6 shadow-soft">
              <Icon className="size-7 text-jolt" strokeWidth={1.75} aria-hidden />
              <h2 className="mt-4 text-lg font-semibold text-ink">{title}</h2>
              <p className="mt-2 text-[15px] leading-7 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
