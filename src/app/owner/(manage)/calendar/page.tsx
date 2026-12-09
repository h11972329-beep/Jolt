import type { Metadata } from "next";
import { requireOwnerProperty, loadCalendar } from "@/lib/owner/current-property.server";
import { addMonths, isYearMonth, monthGrid, todayRiyadh } from "@/lib/calendar/month";
import { ManageHeader } from "@/components/owner/manage-header";
import { AvailabilityCalendar } from "@/components/owner/availability-calendar";
import { RulesPanel } from "@/components/owner/rules-panel";

export const metadata: Metadata = { title: "التقويم والأسعار" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ p?: string; m?: string }> }) {
  const sp = await searchParams;
  const { property: p, all } = await requireOwnerProperty(sp.p);
  const today = todayRiyadh();
  const ym = isYearMonth(sp.m) ? sp.m : today.slice(0, 7);
  const grid = monthGrid(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)));
  const cells = grid.flat().filter((d): d is string => !!d);
  const { days, rules } = await loadCalendar(p.id, cells[0], cells.at(-1)!);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <ManageHeader title="التقويم والأسعار" hint="أغلق الأيام وحدد أسعار المواسم" property={p} all={all} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <AvailabilityCalendar
          propertyId={p.id} ym={ym} prev={addMonths(ym, -1)} next={addMonths(ym, 1)} grid={grid} today={today}
          days={days} workingDays={p.workingDays} query={all.length > 1 ? `p=${p.id}&` : ""}
        />
        <RulesPanel propertyId={p.id} basePrice={p.basePrice} weekendPrice={p.weekendPrice} minNights={p.minNights}
          bookingUnit={p.bookingUnit} rules={rules} today={today} />
      </div>
    </div>
  );
}
