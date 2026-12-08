import Image from "next/image";
import { formatSAR } from "@/lib/money";
import { incomeExample } from "@/lib/marketing-data";
import type { MediaImage } from "@/lib/site-media";
import { SectionHeading } from "./section-heading";

export function IncomeExample({ image }: { image: MediaImage }) {
  const ex = incomeExample();
  const ownerPct = Math.round((ex.owner / ex.total) * 100);
  return (
    <section className="py-20 sm:py-28">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
        <div>
          <SectionHeading
            className="text-start mx-0"
            eyebrow="دخل إضافي"
            title="كل خدمة يطلبها ضيفك تزيد دخلك"
            lead="اربط شاليهك بخدمات إضافية ينفذها مقدمو خدمات معتمدون: آلة آيسكريم، زحاليق هوائية، عربة قهوة وغيرها. الضيف يطلب، المورد ينفّذ، وأنت تحصل على عمولتك تلقائياً."
          />
          <div className="mt-8 rounded-card border border-line bg-white p-6 shadow-soft">
            <p className="text-sm text-muted">طلب خدمة بقيمة</p>
            <p className="mt-1 text-3xl font-bold text-ink">{formatSAR(ex.total)}</p>
            <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-canvas" aria-hidden>
              <div className="bg-jolt" style={{ width: `${100 - ownerPct}%` }} />
              <div className="bg-success" style={{ width: `${ownerPct}%` }} />
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="flex items-center gap-2 text-muted"><span className="size-2.5 rounded-full bg-jolt" aria-hidden /> مقدم الخدمة</dt>
                <dd className="mt-1 text-xl font-semibold text-ink">{formatSAR(ex.provider)}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-2 text-muted"><span className="size-2.5 rounded-full bg-success" aria-hidden /> أنت (صاحب الشاليه)</dt>
                <dd className="mt-1 text-xl font-semibold text-success">{formatSAR(ex.owner)}</dd>
              </div>
            </dl>
            <p className="mt-5 border-t border-line pt-4 text-xs text-muted">مثال توضيحي — النسب يحددها Jolt وقد تختلف حسب الخدمة.</p>
          </div>
        </div>
        <div className="relative aspect-[4/5] overflow-hidden rounded-card shadow-lift sm:aspect-[4/3] lg:aspect-[4/5]">
          <Image src={image.src} alt={image.alt} fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
        </div>
      </div>
    </section>
  );
}
