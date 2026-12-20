import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BedDouble, Clock, MapPin, ShieldCheck, Users } from "lucide-react";
import { getFlags } from "@/lib/flags.server";
import { bookingMode, previewReason } from "@/lib/booking/gate";
import { fromPrice, loadPublicCalendar, loadPublicProperty } from "@/lib/booking/public.server";
import { formatClock, policyLines } from "@/lib/booking/stay";
import { addMonths, isYearMonth, monthGrid, todayRiyadh } from "@/lib/calendar/month";
import { formatSAR } from "@/lib/money";
import { Gallery } from "@/components/booking/gallery";
import { PreviewBanner } from "@/components/booking/preview-banner";
import { BookingPanel } from "@/components/booking/booking-panel";
import { bookingPayModeFor } from "@/lib/payments/available";
import { env } from "@/lib/env";
import { loadGuestServices } from "@/lib/orders/data.server";
import { ChaletServices } from "@/components/booking/chalet-services";
import { loadPayOptions } from "@/lib/payments/deposit.server";
import { availableMethods } from "@/lib/payments/deposit";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ m?: string }> };

const TYPE = { chalet: "شاليه", rest_house: "استراحة", villa: "فيلا" } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = await loadPublicProperty(slug);
  if (!p) return { title: "الشاليه غير موجود", robots: { index: false, follow: false } };
  const description = (p.description ?? `${TYPE[p.type]} في ${p.city ?? "السعودية"} — احجز مباشرة`).slice(0, 160);
  return {
    title: p.name,
    description,
    openGraph: { title: p.name, description, images: p.images[0] ? [{ url: p.images[0].url }] : [] },
    robots: p.status === "active" ? undefined : { index: false, follow: false },
  };
}

export default async function ChaletPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const p = await loadPublicProperty(slug);
  if (!p) notFound();
  const flags = await getFlags();
  const mode = bookingMode(flags, { status: p.status, bookings_enabled: p.bookingsEnabled });
  const payMode = mode === "live" ? bookingPayModeFor(flags.online_payments, env()) : null;
  const payOptions = await loadPayOptions(p.id);
  const methods = availableMethods(payOptions, payMode !== null);
  const payOnline = methods[0] === "platform";

  const today = todayRiyadh();
  const first = today.slice(0, 7);
  const last = addMonths(first, 12);
  const ym = isYearMonth(sp.m) && sp.m >= first && sp.m <= last ? sp.m : first;
  const grid = monthGrid(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)));
  const cells = grid.flat().filter((d): d is string => !!d);
  const [days, services] = await Promise.all([loadPublicCalendar(p.id, cells[0], cells.at(-1)!),
    mode === "live" ? loadGuestServices(p.id).catch(() => []) : Promise.resolve([])]);
  const from = fromPrice(p);
  const policy = policyLines(p.policy?.rules);

  return (
    <>
      {mode === "preview" && <PreviewBanner reason={p.isOwner ? previewReason(flags, { status: p.status, bookings_enabled: p.bookingsEnabled }) : null} />}
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-5 sm:py-8">
        <Gallery name={p.name} images={p.images} />

        <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
          <div className="min-w-0 space-y-6">
            <header>
              <p className="text-sm text-muted">{TYPE[p.type]}{p.city ? ` · ${p.city}` : ""}</p>
              <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">{p.name}</h1>
              {from !== null && (
                <p className="mt-2 text-ink">
                  ابتداءً من <strong className="text-lg">{formatSAR(from)}</strong>
                  <span className="text-sm text-muted"> / {p.bookingUnit === "period" ? "الفترة" : "الليلة"}</span>
                </p>
              )}
            </header>

            <ul className="flex flex-wrap gap-2 text-sm">
              <li className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 shadow-soft"><Users className="size-4 text-jolt" aria-hidden /> حتى {p.maxGuests} ضيف</li>
              {p.roomsCount !== null && <li className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 shadow-soft"><BedDouble className="size-4 text-jolt" aria-hidden /> {p.roomsCount} غرف</li>}
              <li className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 shadow-soft"><Clock className="size-4 text-jolt" aria-hidden /> الدخول {formatClock(p.checkIn)} · الخروج {formatClock(p.checkOut)}</li>
            </ul>

            {p.description && (
              <section aria-labelledby="about-h">
                <h2 id="about-h" className="font-bold text-ink">عن المكان</h2>
                <p className="mt-2 whitespace-pre-line leading-7 text-ink/90">{p.description}</p>
              </section>
            )}

            {p.amenities.length > 0 && (
              <section aria-labelledby="amen-h">
                <h2 id="amen-h" className="font-bold text-ink">المرافق</h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {p.amenities.map((a) => <li key={a} className="rounded-full border border-line bg-white px-3 py-1 text-sm text-ink">{a}</li>)}
                </ul>
              </section>
            )}

            <ChaletServices slug={slug} services={services} />

            {(p.address || (p.lat !== null && p.lng !== null)) && (
              <section aria-labelledby="loc-h">
                <h2 id="loc-h" className="font-bold text-ink">الموقع</h2>
                {p.address && <p className="mt-2 text-ink/90">{p.address}</p>}
                {p.lat !== null && p.lng !== null && (
                  <a href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-jolt hover:underline">
                    <MapPin className="size-4" aria-hidden /> فتح في خرائط Google
                  </a>
                )}
              </section>
            )}

            {p.policy && (
              <section aria-labelledby="pol-h">
                <h2 id="pol-h" className="flex items-center gap-1.5 font-bold text-ink"><ShieldCheck className="size-4 text-jolt" aria-hidden /> سياسة الإلغاء: {p.policy.name}</h2>
                {p.policy.description && <p className="mt-2 text-sm text-ink/90">{p.policy.description}</p>}
                {policy.length > 0 && <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-ink/90">{policy.map((l) => <li key={l}>{l}</li>)}</ul>}
              </section>
            )}
          </div>

          <aside className="lg:sticky lg:top-6 lg:self-start" aria-label="الحجز">
            <BookingPanel propertyId={p.id} mode={mode} unit={p.bookingUnit} maxGuests={p.maxGuests} periods={p.periods}
              payOnline={payOnline} bankTransfer={payMode === "bank_transfer"} bookingMode={p.bookingMode}
              methods={mode === "live" ? methods : undefined} depositPercent={payOptions.depositPercent}
              ym={ym} grid={grid} days={days}
              prevHref={ym > first ? `?m=${addMonths(ym, -1)}` : null} nextHref={ym < last ? `?m=${addMonths(ym, 1)}` : null} />
          </aside>
        </div>
      </main>
    </>
  );
}
