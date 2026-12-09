"use client";
import { useState } from "react";
import { PublicCalendar, type Picked, type PublicDay } from "@/components/booking/public-calendar";
import type { PublicPeriod } from "@/lib/booking/public.server";
import { formatStayRange, nightsLabel } from "@/lib/booking/stay";
import { nightsBetween } from "@/lib/dates";

export type PanelProps = {
  propertyId: string; mode: "live" | "preview"; unit: "night" | "period"; maxGuests: number; periods: PublicPeriod[];
  ym: string; grid: (string | null)[][]; days: Record<string, PublicDay>; prevHref: string | null; nextHref: string | null;
};

/** Date choice and (Task 4) price, phone check and request. */
export function BookingPanel(props: PanelProps) {
  const [picked, setPicked] = useState<Picked>({ checkIn: null, checkOut: null });
  return (
    <div className="space-y-4">
      <PublicCalendar ym={props.ym} grid={props.grid} days={props.days} unit={props.unit} value={picked} onSelect={setPicked}
        prevHref={props.prevHref} nextHref={props.nextHref} />
      {picked.checkIn && picked.checkOut && (
        <p className="text-sm text-ink">{formatStayRange(picked.checkIn, picked.checkOut)} · {nightsLabel(nightsBetween(picked.checkIn, picked.checkOut))}</p>
      )}
    </div>
  );
}
