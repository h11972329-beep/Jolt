import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { storagePublicBase } from "@/lib/supabase/public";
import type { PublicDay } from "@/components/booking/public-calendar";
import type { RefundRule } from "@/lib/booking/stay";

export type PublicPeriod = { id: string; name: string; start: string; end: string; price: number };
export type PublicProperty = {
  id: string; slug: string; name: string; type: "chalet" | "rest_house" | "villa"; city: string | null;
  address: string | null; description: string | null; lat: number | null; lng: number | null;
  roomsCount: number | null; facilitiesCount: number | null; maxGuests: number;
  checkIn: string; checkOut: string; bookingUnit: "night" | "period"; bookingMode: "instant" | "request"; minNights: number;
  status: string; bookingsEnabled: boolean; isOwner: boolean;
  images: { url: string; caption: string | null }[];
  amenities: string[];
  basePrice: number | null; weekendPrice: number | null; periods: PublicPeriod[];
  policy: { name: string; description: string | null; rules: RefundRule[] } | null;
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const hhmm = (t: string | null, d: string) => (t ?? d).slice(0, 5);

/**
 * The chalet behind a public link. Uses the visitor's own session, so RLS shows active chalets to everyone and a
 * draft only to its owner (preview). Null when the visitor may not see it.
 */
export async function loadPublicProperty(slug: string): Promise<PublicProperty | null> {
  if (slug.length < 3 || slug.length > 60 || !SLUG.test(slug)) return null;
  const sb = await createServerSupabase();
  const { data: p } = await sb
    .from("properties")
    .select(`id, owner_id, slug, name, type, address, description, lat, lng, rooms_count, facilities_count, max_guests,
      check_in_time, check_out_time, booking_unit, booking_mode, min_nights, status, bookings_enabled,
      city:cities(name_ar), policy:cancellation_policies(name, description, rules),
      property_images(path, caption, sort_order), property_amenities(amenity:amenities(name_ar)),
      pricing_rules(kind, weekdays, price), property_periods(id, name, start_time, end_time, price, sort_order)`)
    .eq("slug", slug)
    .maybeSingle();
  if (!p) return null;
  const { data: auth } = await sb.auth.getUser();
  const base = storagePublicBase();
  const rules = (p.pricing_rules ?? []) as { kind: string; weekdays: number[] | null; price: number }[];
  const weekend = rules.find((r) => r.kind === "weekday" && r.weekdays?.length === 2 && r.weekdays.includes(4) && r.weekdays.includes(5));
  const base_ = rules.find((r) => r.kind === "base");
  const city = p.city as unknown as { name_ar: string } | null;
  const policy = p.policy as unknown as { name: string; description: string | null; rules: RefundRule[] } | null;
  return {
    id: p.id, slug: p.slug, name: p.name, type: p.type, city: city?.name_ar ?? null,
    address: p.address, description: p.description, lat: p.lat, lng: p.lng,
    roomsCount: p.rooms_count, facilitiesCount: p.facilities_count, maxGuests: p.max_guests ?? 1,
    checkIn: hhmm(p.check_in_time, "16:00"), checkOut: hhmm(p.check_out_time, "12:00"),
    bookingUnit: p.booking_unit, bookingMode: p.booking_mode, minNights: p.min_nights ?? 1,
    status: p.status, bookingsEnabled: !!p.bookings_enabled, isOwner: !!auth.user && auth.user.id === p.owner_id,
    images: ((p.property_images ?? []) as { path: string; caption: string | null; sort_order: number }[])
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((i) => ({ url: `${base}/property-images/${i.path}`, caption: i.caption })),
    amenities: ((p.property_amenities ?? []) as unknown as { amenity: { name_ar: string } | null }[])
      .map((a) => a.amenity?.name_ar).filter((x): x is string => !!x),
    basePrice: base_ ? Number(base_.price) : null,
    weekendPrice: weekend ? Number(weekend.price) : null,
    periods: ((p.property_periods ?? []) as { id: string; name: string; start_time: string; end_time: string; price: number; sort_order: number }[])
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((x) => ({ id: x.id, name: x.name, start: hhmm(x.start_time, "08:00"), end: hhmm(x.end_time, "16:00"), price: Number(x.price) })),
    policy,
  };
}

/** Price and availability per day (never closed vs booked). Empty when the chalet is not visible. */
export async function loadPublicCalendar(propertyId: string, from: string, to: string): Promise<Record<string, PublicDay>> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("public_calendar", { p_property: propertyId, p_from: from, p_to: to });
  const out: Record<string, PublicDay> = {};
  for (const d of (data ?? []) as { day: string; price: number | null; available: boolean; min_nights: number }[]) {
    out[d.day] = { price: d.price === null ? null : Number(d.price), available: d.available, minNights: d.min_nights };
  }
  return out;
}

/** The lowest nightly or period price, for «ابتداءً من». */
export function fromPrice(p: PublicProperty): number | null {
  const all = p.bookingUnit === "period" ? p.periods.map((x) => x.price) : [p.basePrice, p.weekendPrice].filter((x): x is number => x !== null);
  return all.length ? Math.min(...all) : null;
}
