import { BarChart3, CalendarCheck2, Link2, QrCode, ShoppingBag, Smartphone } from "lucide-react";
import { SectionHeading } from "./section-heading";

const FEATURES = [
  { icon: Link2, title: "صفحة حجز برابطك الخاص", body: "ضع الرابط في وصف واتساب، ويحجز ضيوفك الأيام المتاحة دون تدخل منك." },
  { icon: QrCode, title: "رمز QR داخل الشاليه", body: "اطبعه وضعه في المكان؛ يمسحه الضيف ويطلب الخدمات أثناء إقامته." },
  { icon: CalendarCheck2, title: "تقويم ذكي بلا تداخل", body: "يستحيل تأكيد حجزين لنفس الفترة، مع أسعار للأيام والمواسم والفترات." },
  { icon: ShoppingBag, title: "خدمات إضافية مربوطة", body: "اختر الخدمات المتاحة في مدينتك واعرضها لضيوفك بضغطة زر." },
  { icon: BarChart3, title: "تقارير دخلك أولاً بأول", body: "الحجوزات والعمولات والمستحقات في مكان واحد، بدقة إلى الهللة." },
  { icon: Smartphone, title: "عربي ومصمم للجوال", body: "لوحة تحكم سريعة تُثبت على جوالك مثل التطبيق، على أندرويد وآيفون." },
];

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="المميزات" title="كل ما يحتاجه شاليهك في منصة واحدة" />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-card border border-line bg-canvas/60 p-6 transition-shadow hover:shadow-soft">
              <span className="grid size-12 place-items-center rounded-control bg-jolt-50 text-jolt">
                <Icon className="size-6" strokeWidth={1.75} aria-hidden />
              </span>
              <h3 className="mt-5 text-lg font-semibold text-ink">{title}</h3>
              <p className="mt-2 text-[15px] leading-7 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
