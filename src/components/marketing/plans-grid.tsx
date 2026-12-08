import Link from "next/link";
import { Check, Minus, Tags } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import { cn } from "@/lib/cn";
import type { Plan } from "@/lib/marketing-data";

const FEATURES: { label: string; included: (p: Plan) => boolean }[] = [
  { label: "صفحة حجز خاصة برابط لواتساب", included: () => true },
  { label: "تقويم ذكي يمنع الحجز المزدوج", included: () => true },
  { label: "إدخال الحجوزات يدوياً وتقارير الدخل", included: () => true },
  { label: "سوق الخدمات الإضافية والعمولات", included: (p) => p.features.services_marketplace === true },
  { label: "رمز QR داخل الشاليه لطلب الخدمات", included: (p) => p.features.services_marketplace === true },
];

export function PlansGrid({ plans, cta }: { plans: Plan[]; cta: { label: string; href: string } }) {
  if (plans.length === 0) {
    return <EmptyState icon={Tags} title="الخطط قيد التحديث" description="تواصل معنا لمعرفة الأسعار الحالية." />;
  }
  return (
    <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
      {plans.map((plan) => {
        const featured = plan.features.services_marketplace === true;
        return (
          <article
            key={plan.key}
            data-plan={plan.key}
            className={cn(
              "relative flex flex-col rounded-card border bg-white p-7 shadow-soft",
              featured ? "border-gold/60 ring-1 ring-gold/30" : "border-line",
            )}
          >
            {featured && <Badge tone="gold" className="absolute -top-3 start-6">الأكثر طلباً</Badge>}
            <h3 className="text-xl font-bold text-ink">{plan.name}</h3>
            {plan.description && <p className="mt-1 text-sm leading-6 text-muted">{plan.description}</p>}
            <p className="mt-6 flex items-baseline gap-2">
              <span className="text-4xl font-bold tracking-tight text-ink">{formatSAR(plan.price_monthly)}</span>
              <span className="text-sm text-muted">/ شهرياً</span>
            </p>
            <ul className="mt-6 flex-1 space-y-3 text-[15px]">
              {FEATURES.map((f) => {
                const on = f.included(plan);
                return (
                  <li key={f.label} data-included={String(on)} className={cn("flex items-start gap-3", !on && "text-muted/70")}>
                    {on ? (
                      <Check className="mt-0.5 size-5 shrink-0 text-success" aria-label="مشمول" />
                    ) : (
                      <Minus className="mt-0.5 size-5 shrink-0" aria-label="غير مشمول" />
                    )}
                    <span>{f.label}</span>
                  </li>
                );
              })}
            </ul>
            <Link
              href={cta.href}
              className={buttonVariants({ variant: featured ? "primary" : "outline", size: "lg", className: "mt-8 w-full" })}
            >
              {cta.label}
            </Link>
          </article>
        );
      })}
    </div>
  );
}
