import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BellRing, MapPin, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ServiceCategories } from "@/components/marketing/service-categories";
import { getSiteMedia } from "@/lib/site-media.server";
import { getCategories } from "@/lib/marketing-data.server";
import { getFlags } from "@/lib/flags.server";

export const metadata: Metadata = {
  title: "مقدمو الخدمات",
  description: "انضم إلى Jolt كمقدم خدمة واستقبل طلبات من ضيوف الشاليهات في مدينتك: ترفيه، مناسبات، مشروبات، وحلويات.",
};

const BENEFITS = [
  { icon: BellRing, title: "طلبات تصلك فوراً", body: "تنبيه صوتي لكل طلب جديد، وتقبله أو ترفضه بضغطة." },
  { icon: MapPin, title: "في المدن التي تغطيها", body: "تحدد مدنك ورسوم التوصيل والوقت المتوقع للوصول." },
  { icon: Wallet, title: "مستحقات واضحة", body: "كل طلب مسجل بدقة، وتصلك مستحقاتك بتحويل بنكي." },
];

export default async function ProvidersPage() {
  const [media, categories, flags] = await Promise.all([getSiteMedia(), getCategories(), getFlags()]);
  const hero = media["providers.hero"];
  return (
    <>
      <section className="relative isolate overflow-hidden bg-navy">
        <Image src={hero.src} alt={hero.alt} fill priority sizes="100vw" className="-z-10 object-cover" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-l from-navy/95 via-navy/80 to-navy/40" aria-hidden />
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
          <div className="max-w-2xl">
            <h1 className="text-balance text-4xl font-bold leading-tight text-white sm:text-5xl">قدّم خدماتك لضيوف الشاليهات في مدينتك</h1>
            <p className="mt-5 text-lg leading-8 text-white/85">
              أجهزة ترفيه، تجهيز حفلات، عربات مشروبات أو آلات حلويات؟ Jolt يوصلك بضيوف يطلبون خدمتك أثناء إقامتهم.
            </p>
            <div className="mt-8">
              {flags.provider_signup ? (
                <Link href="/signup/provider" className={buttonVariants({ size: "lg" })}>سجّل كمقدم خدمة</Link>
              ) : (
                <Badge tone="gold">قريباً</Badge>
              )}
            </div>
          </div>
        </div>
      </section>
      <section className="py-20">
        <div className="mx-auto grid max-w-6xl gap-5 px-4 sm:grid-cols-3 sm:px-6">
          {BENEFITS.map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-card border border-line bg-white p-6 shadow-soft">
              <Icon className="size-7 text-jolt" strokeWidth={1.75} aria-hidden />
              <h2 className="mt-4 text-lg font-semibold text-ink">{title}</h2>
              <p className="mt-2 text-[15px] leading-7 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>
      <ServiceCategories categories={categories} media={media} />
    </>
  );
}
