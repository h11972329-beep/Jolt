import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireOwnerProperty } from "@/lib/owner/current-property.server";
import { FILTERS, isMonthly, listOwnerBookings, type BookingFilter } from "@/lib/owner/bookings.server";
import { addMonths, isYearMonth, todayRiyadh } from "@/lib/calendar/month";
import { formatMonthYear } from "@/lib/calendar/format";
import { createServerSupabase } from "@/lib/supabase/server";
import { ManageHeader } from "@/components/owner/manage-header";
import { BookingsList } from "@/components/owner/bookings-list";
import { ManualBookingForm } from "@/components/owner/manual-booking-form";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "الحجوزات" };

type SP = { p?: string; m?: string; f?: BookingFilter };

export default async function BookingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { property: p, all } = await requireOwnerProperty(sp.p);
  const today = todayRiyadh();
  const ym = isYearMonth(sp.m) ? sp.m : today.slice(0, 7);
  const filter: BookingFilter = FILTERS.some((f) => f.key === sp.f) ? (sp.f as BookingFilter) : "all";
  const sb = await createServerSupabase();
  const [rows, periods] = await Promise.all([
    listOwnerBookings(p.id, filter, ym),
    sb.from("property_periods").select("id, name, start_time, end_time").eq("property_id", p.id).order("sort_order"),
  ]);
  const href = (o: Partial<SP>) => {
    const q = new URLSearchParams();
    if (all.length > 1) q.set("p", p.id);
    const f = o.f ?? filter;
    const m = o.m ?? ym;
    if (isMonthly(f) && m !== today.slice(0, 7)) q.set("m", m);
    if (f !== "all") q.set("f", f);
    const s = q.toString();
    return `/owner/bookings${s ? `?${s}` : ""}`;
  };
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <ManageHeader title="الحجوزات" hint="ردّ على الطلبات خلال 24 ساعة، وإلا انتهت تلقائياً" property={p} all={all} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="تصفية الحجوزات" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link key={f.key} href={href({ f: f.key })} aria-current={f.key === filter ? "page" : undefined}
              className={cn("rounded-full border px-3 py-1.5 text-sm", f.key === filter ? "border-jolt bg-jolt-50 font-semibold text-jolt" : "border-line bg-white text-ink")}>
              {f.label}
            </Link>
          ))}
        </nav>
        <ManualBookingForm propertyId={p.id} unit={p.bookingUnit} maxGuests={p.maxGuests ?? 1} today={today}
          periods={(periods.data ?? []).map((x) => ({ id: x.id, name: x.name, start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) }))} />
      </div>
      {isMonthly(filter) && <div className="flex items-center justify-between rounded-card border border-line/70 bg-white px-3 py-2">
        <Link href={href({ m: addMonths(ym, -1) })} aria-label="الشهر السابق" className="rounded-full p-2 hover:bg-ink/5"><ChevronRight className="size-5" aria-hidden /></Link>
        <h2 className="font-bold text-ink">{formatMonthYear(ym)}</h2>
        <Link href={href({ m: addMonths(ym, 1) })} aria-label="الشهر التالي" className="rounded-full p-2 hover:bg-ink/5"><ChevronLeft className="size-5" aria-hidden /></Link>
      </div>}
      <BookingsList rows={rows} query={all.length > 1 ? `p=${p.id}` : ""}
        empty={isMonthly(filter) ? undefined : "لا طلبات بانتظار ردك"} />
    </div>
  );
}
