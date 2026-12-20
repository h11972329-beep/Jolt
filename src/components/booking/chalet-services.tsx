import Link from "next/link";
import { ConciergeBell } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";

export type ChaletService = { service_id: string; name: string; description: string | null; price: number; images: string[]; rental_duration_minutes: number | null };

const hours = (m: number) => (m % 60 === 0 ? `${m / 60} ساعة` : `${m} دقيقة`);

/** The extra services the owner switched on for this chalet, shown to every visitor; ordering happens on the services page. */
export function ChaletServices({ slug, services }: { slug: string; services: ChaletService[] }) {
  if (services.length === 0) return null;
  return (
    <section aria-labelledby="svc-h" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="svc-h" className="flex items-center gap-1.5 font-bold text-ink"><ConciergeBell className="size-4 text-jolt" aria-hidden />خدمات إضافية لإقامتك</h2>
        <Link href={`/c/${encodeURIComponent(slug)}/services`} className={buttonVariants({ size: "sm" })}>اطلب خدمة</Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {services.map((s) => (
          <li key={s.service_id} className="flex gap-3 rounded-card border border-line/70 bg-white p-3 shadow-soft">
            {s.images[0] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.images[0]} alt="" className="size-16 shrink-0 rounded-control object-cover" loading="lazy" />
            )}
            <div className="min-w-0">
              <p className="font-semibold text-ink">{s.name}</p>
              {s.description && <p className="line-clamp-2 text-xs text-muted">{s.description}</p>}
              <p className="mt-1 text-sm text-ink">{formatSAR(s.price)}{s.rental_duration_minutes ? <span className="text-muted"> · {hours(s.rental_duration_minutes)}</span> : null}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
