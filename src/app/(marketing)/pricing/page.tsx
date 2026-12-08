import type { Metadata } from "next";
import { PlansGrid } from "@/components/marketing/plans-grid";
import { getPlans } from "@/lib/marketing-data.server";
import { getFlags } from "@/lib/flags.server";
import { primaryCta } from "@/lib/flags";

export const metadata: Metadata = {
  title: "الأسعار",
  description: "خطط اشتراك Jolt الشهرية لأصحاب الشاليهات والاستراحات: الأساسية وبريميوم مع سوق الخدمات والعمولات.",
};

export default async function PricingPage() {
  const [plans, flags] = await Promise.all([getPlans(), getFlags()]);
  return (
    <section className="py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-balance text-4xl font-bold text-ink sm:text-5xl">أسعار واضحة بلا مفاجآت</h1>
          <p className="mt-4 text-lg leading-8 text-muted">اشتراك شهري، وبإمكانك الترقية أو الإلغاء في أي وقت.</p>
        </div>
        <div className="mt-14"><PlansGrid plans={plans} cta={primaryCta(flags)} /></div>
        <p className="mt-8 text-center text-sm text-muted">الأسعار لا تشمل ضريبة القيمة المضافة.</p>
      </div>
    </section>
  );
}
