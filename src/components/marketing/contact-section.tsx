import { Mail, MessageCircle } from "lucide-react";
import { ContactForm } from "./contact-form";
import { SectionHeading } from "./section-heading";

export function ContactSection({ asPage = false }: { asPage?: boolean }) {
  return (
    <section id="contact" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[1fr_1.3fr]">
        <div>
          {asPage ? (
            <h1 className="text-balance text-4xl font-bold text-ink">تواصل معنا</h1>
          ) : (
            <SectionHeading className="mx-0 text-start" eyebrow="تواصل معنا" title="سجّل اهتمامك أو اسألنا" />
          )}
          <p className="mt-4 max-w-md text-base leading-8 text-muted">
            اترك بياناتك وسيتواصل معك فريق Jolt لتجهيز صفحة شاليهك والإجابة عن أسئلتك.
          </p>
          <ul className="mt-8 space-y-4 text-[15px] text-ink">
            <li className="flex items-center gap-3"><MessageCircle className="size-5 text-jolt" aria-hidden /> نرد عادة خلال يوم عمل</li>
            <li className="flex items-center gap-3"><Mail className="size-5 text-jolt" aria-hidden /> بياناتك تُستخدم للتواصل معك فقط</li>
          </ul>
        </div>
        <div className="relative rounded-card border border-line bg-white p-6 shadow-soft sm:p-8">
          <ContactForm />
        </div>
      </div>
    </section>
  );
}
