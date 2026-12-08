import Image from "next/image";
import { HexCheck } from "@/components/ui/hex-check";
import type { MediaImage } from "@/lib/site-media";
import { SectionHeading } from "./section-heading";

const STEPS = [
  { title: "اشترك وأكمل ملف شاليهك", body: "أضف الصور والأسعار والأيام المتاحة وسياسة الإلغاء في دقائق." },
  { title: "شارك رابطك واطبع رمز QR", body: "ضع الرابط في واتساب، والرمز داخل الشاليه لطلب الخدمات." },
  { title: "استقبل الحجوزات والطلبات", body: "تصلك الحجوزات مؤكدة، وتُسجل عمولتك من كل خدمة تلقائياً." },
];

export function HowItWorks({ image }: { image: MediaImage }) {
  return (
    <section id="how" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
        <div className="relative order-last aspect-[4/3] overflow-hidden rounded-card shadow-lift lg:order-first">
          <Image src={image.src} alt={image.alt} fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
        </div>
        <div>
          <SectionHeading className="mx-0 text-start" eyebrow="طريقة العمل" title="ثلاث خطوات وتبدأ" />
          <ol className="mt-10 space-y-8">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <HexCheck className="size-11 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-jolt">الخطوة {i + 1}</p>
                  <h3 className="mt-1 text-lg font-semibold text-ink">{s.title}</h3>
                  <p className="mt-1 text-[15px] leading-7 text-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
