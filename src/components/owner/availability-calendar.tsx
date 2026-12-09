"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Lock, LockOpen, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/cn";
import { cellPrice, formatMonthYear } from "@/lib/calendar/format";
import { setClosedDays } from "@/app/owner/(manage)/actions";
import type { CalendarDay } from "@/lib/owner/current-property.server";

const WEEK = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];

export function AvailabilityCalendar({ propertyId, ym, prev, next, grid, today, days, workingDays, query }: {
  propertyId: string; ym: string; prev: string; next: string; grid: (string | null)[][]; today: string;
  days: CalendarDay[]; workingDays: number[]; query: string;
}) {
  const router = useRouter();
  const byDay = new Map(days.map((d) => [d.day, d]));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const weekdayOff = (iso: string) => !workingDays.includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
  const selectable = (iso: string) => iso >= today && !byDay.get(iso)?.booked && !weekdayOff(iso);
  const toggle = (iso: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(iso)) n.delete(iso); else n.add(iso);
    return n;
  });
  const picked = [...selected];
  const toClose = picked.filter((d) => !byDay.get(d)?.closed);
  const toOpen = picked.filter((d) => byDay.get(d)?.closed);

  function apply(list: string[], closed: boolean) {
    start(async () => {
      const r = await setClosedDays(propertyId, list, closed);
      if (!r.ok) setError(r.errors?.form);
      else {
        setError(undefined);
        setSelected(new Set());
        toast.success(closed ? "أُغلقت الأيام المحددة" : "فُتحت الأيام المحددة");
      }
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="cal-h" className="rounded-card border border-line/70 bg-white p-4 shadow-soft sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <Link href={`?${query}m=${prev}`} aria-label="الشهر السابق" className={buttonVariants({ variant: "ghost", size: "icon" })}><ChevronRight aria-hidden /></Link>
        <h2 id="cal-h" className="text-lg font-bold text-ink">{formatMonthYear(ym)}</h2>
        <Link href={`?${query}m=${next}`} aria-label="الشهر التالي" className={buttonVariants({ variant: "ghost", size: "icon" })}><ChevronLeft aria-hidden /></Link>
      </div>

      <div role="grid" aria-labelledby="cal-h" className="space-y-1">
        <div role="row" className="grid grid-cols-7 gap-1">
          {WEEK.map((w) => <span key={w} role="columnheader" className="py-1 text-center text-[11px] font-medium text-muted">{w}</span>)}
        </div>
        {grid.map((week, wi) => (
          <div role="row" key={wi} className="grid grid-cols-7 gap-1">
            {week.map((iso, di) => {
              if (!iso) return <span key={di} role="gridcell" />;
              const d = byDay.get(iso);
              const past = iso < today;
              const off = weekdayOff(iso);
              const closed = !!d?.closed;
              const booked = !!d?.booked;
              const isSel = selected.has(iso);
              const state = booked ? "محجوز" : off ? "عطلة أسبوعية" : closed ? "مغلق" : d?.price != null ? `${cellPrice(d.price)} ر.س` : "بلا سعر";
              return (
                <button
                  key={iso} type="button" role="gridcell" aria-selected={isSel} disabled={!selectable(iso) || pending}
                  aria-label={`${Number(iso.slice(8))} — ${state}`} onClick={() => toggle(iso)} data-day={iso}
                  className={cn(
                    "relative flex aspect-square min-w-0 flex-col items-center justify-center rounded-[10px] border text-center transition-colors",
                    "border-line bg-white enabled:hover:border-jolt",
                    closed && "bg-[repeating-linear-gradient(135deg,var(--color-canvas)_0_6px,#fff_6px_12px)] text-muted",
                    booked && "border-navy/30 bg-navy/5",
                    past && "opacity-45",
                    isSel && "border-jolt bg-jolt-50 ring-2 ring-jolt/40",
                    iso === today && "font-bold",
                  )}
                >
                  <span className="text-sm leading-none">{Number(iso.slice(8))}</span>
                  <span className="mt-1 max-w-full truncate px-0.5 text-[10px] leading-none sm:text-[11px]">
                    {booked ? "محجوز" : closed ? "مغلق" : d?.price != null ? cellPrice(d.price) : "—"}
                  </span>
                  {booked && <span className="absolute top-1 size-1.5 rounded-full bg-navy" aria-hidden />}
                  {d?.source === "season" || d?.source === "date" ? <span className="absolute bottom-1 size-1 rounded-full bg-gold" aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <li>الأسعار بالريال السعودي (ر.س)</li>
        <li className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-gold" aria-hidden /> سعر موسم أو يوم خاص</li>
        <li className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-navy" aria-hidden /> محجوز</li>
        <li>اضغط على الأيام لتحديدها ثم أغلقها أو افتحها</li>
      </ul>
      {error && <div className="mt-3"><FieldError>{error}</FieldError></div>}

      {picked.length > 0 && (
        <div className="sticky bottom-20 z-30 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-white/95 p-3 shadow-lift backdrop-blur lg:bottom-4">
          <span className="text-sm font-medium text-ink">{picked.length} يوم محدد</span>
          <div className="flex flex-wrap gap-2">
            {toClose.length > 0 && <Button size="sm" loading={pending} onClick={() => apply(toClose, true)}><Lock aria-hidden /> إغلاق ({toClose.length})</Button>}
            {toOpen.length > 0 && <Button size="sm" variant="outline" loading={pending} onClick={() => apply(toOpen, false)}><LockOpen aria-hidden /> فتح ({toOpen.length})</Button>}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} aria-label="إلغاء التحديد"><X aria-hidden /></Button>
          </div>
        </div>
      )}
    </section>
  );
}
