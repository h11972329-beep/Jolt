import { Hero } from "@/components/marketing/hero";
import { IncomeExample } from "@/components/marketing/income-example";
import { Features } from "@/components/marketing/features";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { Gallery } from "@/components/marketing/gallery";
import { PlansGrid } from "@/components/marketing/plans-grid";
import { ServiceCategories } from "@/components/marketing/service-categories";
import { Faq } from "@/components/marketing/faq";
import { CtaBand } from "@/components/marketing/cta-band";
import { ContactSection } from "@/components/marketing/contact-section";
import { SectionHeading } from "@/components/marketing/section-heading";
import { getFlags } from "@/lib/flags.server";
import { primaryCta } from "@/lib/flags";
import { getSiteMedia } from "@/lib/site-media.server";
import { getCategories, getPlans } from "@/lib/marketing-data.server";

export default async function HomePage() {
  const [flags, media, plans, categories] = await Promise.all([getFlags(), getSiteMedia(), getPlans(), getCategories()]);
  const cta = primaryCta(flags);
  return (
    <>
      <Hero image={media["home.hero"]} cta={cta} comingSoon={!flags.public_marketing} />
      <IncomeExample image={media["home.income"]} />
      <Features />
      <HowItWorks image={media["home.steps"]} />
      <Gallery images={[media["home.gallery.1"], media["home.gallery.2"], media["home.gallery.3"]]} />
      <section id="pricing" className="scroll-mt-20 bg-white py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading eyebrow="الخطط" title="اختر الخطة التي تناسبك" lead="اشتراك شهري بلا عقود طويلة، ويمكنك الترقية في أي وقت." />
          <div className="mt-14"><PlansGrid plans={plans} cta={cta} /></div>
        </div>
      </section>
      <ServiceCategories categories={categories} media={media} />
      <Faq />
      <ContactSection />
      <CtaBand image={media["home.cta"]} cta={cta} />
    </>
  );
}
