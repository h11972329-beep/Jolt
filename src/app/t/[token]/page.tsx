import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, MessageCircle, Phone } from "lucide-react";
import { loadTracking } from "@/lib/booking/tracking.server";
import { formatClock, formatStayRange, nightsLabel, policyLines } from "@/lib/booking/stay";
import { formatDateAr } from "@/lib/dates";
import { formatSAR } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CopyReference } from "@/components/booking/copy-reference";
import { loadPublicProperty } from "@/lib/booking/public.server";
import { loadBookingOrders, loadGuestServices } from "@/lib/orders/data.server";
import { todayRiyadh } from "@/lib/calendar/month";
import { orderWindow } from "@/lib/orders/time";
import { ServiceMenu } from "@/components/orders/service-menu";
import { placeBookingOrder } from "./actions";

export const metadata: Metadata = { title: "متابعة الحجز", robots: { index: false, follow: false }, referrer: "no-referrer" };

const NEXT: Partial<Record<string, string>> = {
  pending_approval: "أرسلنا طلبك للمالك، ويصلك رده خلال 24 ساعة. الدفع يتم بالاتفاق معه.",
  confirmed: "حجزك مؤكد. تواصل مع المالك لترتيب الدفع وتفاصيل الوصول.",
  rejected: "اعتذر المالك عن هذا الطلب. يمكنك اختيار تواريخ أخرى.",
  cancelled: "أُلغي هذا الحجز.",
  expired: "انتهت مهلة رد المالك على الطلب، وتحررت التواريخ.",
  completed: "نتمنى أنك استمتعت بإقامتك.",
};

export default async function TrackingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await loadTracking(token);
  if (!t) notFound();
  const p = t.property;
  const isPeriod = t.nights === 0;
  const stay = isPeriod
    ? `${formatDateAr(t.check_in.slice(0, 10))} · ${formatClock(t.check_in.slice(11))} – ${formatClock(t.check_out.slice(11))}`
    : `${formatStayRange(t.check_in.slice(0, 10), t.check_out.slice(0, 10))} · ${nightsLabel(t.nights)}`;
  const rules = policyLines(t.cancellation_rules);
  const extras = t.status === "confirmed" ? await loadExtras(token, p.slug, t.check_in.slice(0, 10), t.check_out.slice(0, 10)) : null;
  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 py-6">
      <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-ink">متابعة الحجز</h1>
          {t.status === "pending_approval" ? <Badge tone="amber">بانتظار موافقة المالك</Badge> : <StatusBadge kind="booking" status={t.status} />}
        </div>
        <p className="mt-3 text-sm text-ink/90">{NEXT[t.status]}</p>
        {t.owner_note && <p className="mt-2 rounded-control bg-canvas px-3 py-2 text-sm text-ink">ملاحظة المالك: {t.owner_note}</p>}
        <CopyReference reference={t.reference} />
      </section>

      <section aria-labelledby="stay-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <h2 id="stay-h" className="font-bold text-ink"><Link href={`/c/${p.slug}`} className="hover:underline">{p.name}</Link></h2>
        <dl className="mt-3 divide-y divide-line/70 text-sm">
          <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">الإقامة</dt><dd className="text-end text-ink">{stay}</dd></div>
          {!isPeriod && <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">الدخول · الخروج</dt><dd className="text-ink">{formatClock(t.check_in.slice(11))} · {formatClock(t.check_out.slice(11))}</dd></div>}
          {t.guest_name && <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">باسم</dt><dd className="text-ink">{t.guest_name}{t.guests_count ? ` · ${t.guests_count} ضيوف` : ""}</dd></div>}
          <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">المبلغ</dt><dd className="font-bold text-ink">{formatSAR(Number(t.total))}</dd></div>
        </dl>
        <p className="mt-2 text-xs text-muted">المبلغ المتفق عليه يُدفع للمالك مباشرة.</p>
        {p.lat !== null && p.lng !== null && (
          <a href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-jolt hover:underline">
            <MapPin className="size-4" aria-hidden /> {p.address ?? "الموقع على الخريطة"}
          </a>
        )}
      </section>

      {extras && (extras.orders.length > 0 || extras.services.length > 0) && (
        <section aria-labelledby="extras-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
          <h2 id="extras-h" className="font-bold text-ink">الخدمات الإضافية</h2>
          {extras.orders.length > 0 && (
            <ul className="mt-3 divide-y divide-line/70 text-sm">
              {extras.orders.map((o) => (
                <li key={o.reference}>
                  <Link href={`/o/${o.tracking_token}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-canvas">
                    <span className="min-w-0"><span className="block font-semibold text-ink">{o.service_name}</span>
                      <span className="text-xs text-muted">{formatSAR(Number(o.total))}</span></span>
                    <StatusBadge kind="order" status={o.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {extras.services.length > 0 && (
            <div className="mt-4">
              <ServiceMenu services={extras.services} mode="booking" today={extras.today} dateMin={extras.dateMin} dateMax={extras.dateMax}
                place={placeBookingOrder.bind(null, token)} />
            </div>
          )}
        </section>
      )}

      {t.owner_phone && (
        <section aria-labelledby="contact-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
          <h2 id="contact-h" className="font-bold text-ink">تواصل مع المالك</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={`tel:${t.owner_phone}`} className={buttonVariants({ variant: "outline" })}><Phone aria-hidden /> اتصل بالمالك</a>
            <a href={`https://wa.me/966${t.owner_phone.slice(1)}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "success" })}>
              <MessageCircle aria-hidden /> واتساب
            </a>
          </div>
        </section>
      )}

      {rules.length > 0 && (
        <section aria-labelledby="pol-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
          <h2 id="pol-h" className="font-bold text-ink">سياسة الإلغاء</h2>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-ink/90">{rules.map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      )}
      <p className="text-center text-xs text-muted">احفظ هذا الرابط لمتابعة حجزك.</p>
    </main>
  );
}

/** The booking's orders and what can still be ordered during the stay (from today until check-out). */
async function loadExtras(token: string, slug: string, checkIn: string, checkOut: string) {
  const prop = await loadPublicProperty(slug);
  const [orders, services] = await Promise.all([loadBookingOrders(token), prop ? loadGuestServices(prop.id) : Promise.resolve([])]);
  const today = todayRiyadh();
  const window = orderWindow(today, checkIn, checkOut);
  return { orders, services: window ? services : [], today, dateMin: window?.dateMin ?? today, dateMax: window?.dateMax ?? today };
}
