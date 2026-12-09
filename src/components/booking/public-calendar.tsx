"use client";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMonthYear } from "@/lib/calendar/format";

export type PublicDay = { price: number | null; available: boolean; minNights: number };
export type Picked = { checkIn: string | null; checkOut: string | null };

const WEEK = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
const MONTH = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { month: "long", timeZone: "UTC" });
const riyals = (h: number) => (h / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });

/** Tap logic: first tap is the check-in; a later tap is the checkout; anything else starts over. */
export function nextSelection(cur: Picked, day: string, unit: "night" | "period"): Picked {
  if (unit === "period" || !cur.checkIn || cur.checkOut || day <= cur.checkIn) return { checkIn: day, checkOut: null };
  return { checkIn: cur.checkIn, checkOut: day };
}

/** The guest's calendar: price on open days, «غير متاح» otherwise (never why). */
export function PublicCalendar({ ym, grid, days, unit, value, onSelect, prevHref, nextHref }: {
  ym: string; grid: (string | null)[][]; days: Record<string, PublicDay>; unit: "night" | "period";
  value: Picked; onSelect: (p: Picked) => void; prevHref: string | null; nextHref: string | null;
}) {
  const pickingCheckout = unit === "night" && !!value.checkIn && !value.checkOut;
  const inRange = (d: string) => !!value.checkIn && !!value.checkOut && d > value.checkIn && d < value.checkOut;
  return (
    <section aria-labelledby="cal-h" className="rounded-card border border-line/70 bg-white p-4 shadow-soft sm:p-5">
      <div className="flex items-center justify-between">
        {prevHref ? (
          <Link href={prevHref} scroll={false} aria-label="الشهر السابق" className="rounded-full p-2 hover:bg-ink/5"><ChevronRight className="size-5" aria-hidden /></Link>
        ) : <span className="size-9" aria-hidden />}
        <h2 id="cal-h" className="font-bold text-ink">{formatMonthYear(ym)}</h2>
        {nextHref ? (
          <Link href={nextHref} scroll={false} aria-label="الشهر التالي" className="rounded-full p-2 hover:bg-ink/5"><ChevronLeft className="size-5" aria-hidden /></Link>
        ) : <span className="size-9" aria-hidden />}
      </div>
      <p className="mt-1 text-center text-xs text-muted">
        {unit === "period" ? "اختر يوم الحجز" : pickingCheckout ? "اختر يوم المغادرة" : "اختر يوم الوصول"} · الأسعار بالريال لكل ليلة
      </p>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center">
        {WEEK.map((w) => <div key={w} aria-hidden className="py-1 text-[11px] font-medium text-muted">{w}</div>)}
        {grid.flat().map((d, i) => {
          if (!d) return <div key={`x${i}`} aria-hidden />;
          const info = days[d];
          const open = !!info?.available;
          const canPick = open || (pickingCheckout && d > value.checkIn!);
          const chosen = d === value.checkIn || d === value.checkOut;
          const n = Number(d.slice(8));
          const label = `${n} ${MONTH.format(new Date(`${d}T00:00:00Z`))} — ${open && info.price !== null ? `${riyals(info.price)} ر.س` : "غير متاح"}`;
          return (
            <button key={d} type="button" data-day={d} aria-label={label} aria-pressed={chosen}
              disabled={!canPick} onClick={() => onSelect(nextSelection(value, d, unit))}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center rounded-control text-sm transition",
                chosen ? "bg-jolt text-white" : inRange(d) ? "bg-jolt-50 text-jolt" : open ? "text-ink hover:bg-jolt-50" : "text-muted/60",
                !canPick && "cursor-not-allowed",
              )}>
              <span className={cn("font-semibold", !open && "line-through")}>{n}</span>
              {open && info.price !== null && <span className={cn("text-[10px]", chosen ? "text-white/85" : "text-muted")}>{riyals(info.price)}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
