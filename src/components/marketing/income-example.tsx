import Image from "next/image";
import { incomeExample } from "@/lib/marketing-data";
import type { MediaImage } from "@/lib/site-media";
import { SectionHeading } from "./section-heading";
import { EarningsVisual } from "./earnings-visual";

export function IncomeExample({ image }: { image: MediaImage }) {
  const ex = incomeExample();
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
          <EarningsVisual example={ex} />
        </div>
        <div className="relative aspect-[4/5] overflow-hidden rounded-card shadow-lift sm:aspect-[4/3] lg:aspect-[4/5]">
          <Image src={image.src} alt={image.alt} fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
        </div>
      </div>
    </section>
  );
}
