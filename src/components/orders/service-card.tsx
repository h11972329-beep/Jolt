import { ConciergeBell, Clock, Truck } from "lucide-react";
import { formatSAR } from "@/lib/money";
import type { GuestService } from "@/lib/orders/data.server";

const duration = (m: number) => (m % 60 === 0 ? `${m / 60} ساعة` : `${m} دقيقة`);

/** One orderable service: photo, name, price, delivery fee and rental time. No provider identity. */
export function ServiceCard({ service, children }: { service: GuestService; children?: React.ReactNode }) {
  return (
    <article className="overflow-hidden rounded-card border border-line/70 bg-white shadow-soft" aria-label={service.name}>
      <div className="flex gap-3 p-3">
        {service.images[0]
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized
          ? <img src={service.images[0]} alt="" className="size-24 shrink-0 rounded-control object-cover" loading="lazy" />
          : <span className="grid size-24 shrink-0 place-items-center rounded-control bg-canvas"><ConciergeBell className="size-8 text-muted" aria-hidden /></span>}
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-ink">{service.name}</h3>
          {service.description && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{service.description}</p>}
          <p className="mt-1.5 text-base font-bold text-ink">{formatSAR(service.price)}</p>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1"><Truck className="size-3.5" aria-hidden /> التوصيل {formatSAR(service.delivery_fee)}</span>
            {service.rental_duration_minutes && <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden /> {duration(service.rental_duration_minutes)}</span>}
          </p>
        </div>
      </div>
      {children}
    </article>
  );
}
