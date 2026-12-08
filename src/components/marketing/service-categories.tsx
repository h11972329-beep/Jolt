import Image from "next/image";
import type { Category } from "@/lib/marketing-data";
import type { SiteMedia, SlotKey } from "@/lib/site-media";
import { SectionHeading } from "./section-heading";

const BLURB: Record<string, string> = {
  entertainment: "زحاليق هوائية، ألعاب أطفال، ومسابقات",
  events: "تنسيق الحفلات والمناسبات والتزيين",
  beverage_carts: "عربات قهوة مختصة وعصائر وشاي",
  sweets_machines: "آيسكريم، فشار، غزل البنات وضيافة",
};

export function ServiceCategories({ categories, media }: { categories: Category[]; media: SiteMedia }) {
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading
          eyebrow="الخدمات الإضافية"
          title="خدمات يطلبها ضيوفك من داخل الشاليه"
          lead="ينفذها مقدمو خدمات مستقلون معتمدون من Jolt، ويظهر للضيف السعر والوقت المتوقع فقط."
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((c) => {
            const img = media[`category.${c.key}` as SlotKey];
            return (
              <article key={c.key} className="group overflow-hidden rounded-card border border-line bg-white shadow-soft">
                <div className="relative aspect-[4/3] overflow-hidden">
                  {img && (
                    <Image
                      src={img.src}
                      alt={img.alt}
                      fill
                      sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  )}
                </div>
                <div className="p-5">
                  <h3 className="text-lg font-semibold text-ink">{c.name_ar}</h3>
                  {BLURB[c.key] && <p className="mt-1 text-sm leading-6 text-muted">{BLURB[c.key]}</p>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
