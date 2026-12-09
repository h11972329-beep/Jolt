import "server-only";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { listOwnerProperties, loadProperty, loadReference, type OnboardingProperty, type OwnerPropertyRow } from "@/lib/onboarding/data.server";
import { pickProperty } from "./pick-property";

/** The owner's property chosen by `?p=` (default: the newest), plus their full list for the switcher. */
export async function requireOwnerProperty(requested?: string): Promise<{
  user: Awaited<ReturnType<typeof requireRole>>; property: OnboardingProperty; all: OwnerPropertyRow[];
}> {
  const user = await requireRole("owner");
  const all = await listOwnerProperties(user.id);
  const row = pickProperty(all, requested);
  if (!row) redirect("/owner/onboarding/new");
  const property = await loadProperty(row.id);
  if (!property) redirect("/owner/onboarding/new");
  return { user, property, all };
}

export type CalendarDay = { day: string; price: number | null; source: string | null; closed: boolean; booked: boolean; minNights: number };
export type DatedRule = { id: string; kind: "season" | "date"; from: string; to: string; price: number; minNights: number | null };

/** Daily prices and states for [from, to], and the property's season and special-date rules. */
export async function loadCalendar(id: string, from: string, to: string): Promise<{ days: CalendarDay[]; rules: DatedRule[] }> {
  const sb = await createServerSupabase();
  const [cal, rules] = await Promise.all([
    sb.rpc("price_calendar", { p_property: id, p_from: from, p_to: to }),
    sb.from("pricing_rules").select("id, kind, date_from, date_to, price, min_nights").eq("property_id", id)
      .in("kind", ["season", "date"]).order("date_from"),
  ]);
  const days = ((cal.data ?? []) as { day: string; price: number | null; source: string | null; closed: boolean; booked: boolean; min_nights: number }[])
    .map((d) => ({ day: d.day, price: d.price === null ? null : Number(d.price), source: d.source, closed: d.closed, booked: d.booked, minNights: d.min_nights }));
  return {
    days,
    rules: (rules.data ?? []).map((r) => ({
      id: r.id, kind: r.kind as "season" | "date", from: r.date_from, to: r.date_to, price: Number(r.price), minNights: r.min_nights,
    })),
  };
}

export type ShareInfo = { slug: string; name: string; status: OnboardingProperty["status"]; bookingsEnabled: boolean; marketplace: boolean };

export async function loadShare(p: OnboardingProperty): Promise<ShareInfo> {
  const sb = await createServerSupabase();
  const [{ data: row }, ref] = await Promise.all([
    sb.from("properties").select("bookings_enabled").eq("id", p.id).maybeSingle(),
    loadReference(),
  ]);
  const plan = ref.plans.find((x) => x.id === p.selectedPlanId);
  return { slug: p.slug, name: p.name, status: p.status, bookingsEnabled: !!row?.bookings_enabled, marketplace: !!plan?.marketplace };
}
