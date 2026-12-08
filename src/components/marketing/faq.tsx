import { ChevronDown } from "lucide-react";
import { SectionHeading } from "./section-heading";

const FAQ = [
  { q: "ما هي Jolt؟", a: "منصة سعودية تمنح صاحب الشاليه أو الاستراحة أو الفيلا صفحة حجز خاصة، وتقويماً يمنع الحجز المزدوج، وخدمات إضافية يطلبها الضيف فتحصل على عمولة منها." },
  { q: "هل يحتاج ضيفي إلى إنشاء حساب؟", a: "لا. يحجز الضيف برقم جواله ورمز تحقق، ثم يصله رابط لمتابعة حجزه." },
  { q: "كيف يتم الدفع حالياً؟", a: "حالياً بالتحويل البنكي إلى حساب Jolt برقم الآيبان، ويرفع الضيف إيصال التحويل ليُراجع ويؤكد الحجز. الدفع الإلكتروني قادم قريباً." },
  { q: "كيف تُحسب عمولتي من الخدمات؟", a: "يحدد Jolt نسبة كل طرف لكل خدمة، وتُسجل حصتك تلقائياً عند اكتمال الخدمة وتظهر في تقاريرك." },
  { q: "هل أستطيع إلغاء الاشتراك؟", a: "نعم، في أي وقت. تبقى الحجوزات المؤكدة سابقاً سارية حتى بعد انتهاء الاشتراك." },
  { q: "هل يلزم ترخيص للوحدة؟", a: "نعم، لا تُفعّل الحجوزات العامة إلا بعد إدخال رقم ترخيص وزارة السياحة ومراجعته من فريق Jolt." },
];

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <SectionHeading eyebrow="الأسئلة الشائعة" title="أسئلة تتكرر علينا" />
        <div className="mt-12 divide-y divide-line rounded-card border border-line bg-white">
          {FAQ.map((f) => (
            <details key={f.q} className="group px-6 py-5 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-ink">
                {f.q}
                <ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-3 text-[15px] leading-7 text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
