import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createServerSupabase } from "@/lib/supabase/server";
import { createPublicSupabase, storagePublicBase } from "@/lib/supabase/public";
import { firstIncompleteStep, progressFor, type PropertySnapshot, type StepKey } from "@/lib/onboarding/steps";
import type { Period } from "@/lib/onboarding/schemas";

export type PropertyImage = { id: string; path: string; url: string; isCover: boolean; sortOrder: number; caption: string | null };
export type BankAccount = { bankName: string; iban: string; beneficiaryName: string; nationalIdLast4: string; status: string };

export type OnboardingProperty = {
  id: string;
  slug: string;
  name: string;
  type: "chalet" | "rest_house" | "villa";
  cityId: number;
  districtId: number | null;
  address: string | null;
  description: string | null;
  lat: number | null;
  lng: number | null;
  roomsCount: number | null;
  facilitiesCount: number | null;
  maxGuests: number | null;
  checkIn: string;
  checkOut: string;
  bookingMode: "instant" | "request";
  bookingUnit: "night" | "period";
  minNights: number;
  workingDays: number[];
  cancellationPolicyId: string | null;
  licenseNumber: string | null;
  status: "draft" | "pending_review" | "active" | "suspended";
  onboardingStep: string | null;
  updatedAt: string;
  images: PropertyImage[];
  amenityIds: number[];
  basePrice: number | null;
  weekendPrice: number | null;
  periods: Period[];
  selectedPlanId: string | null;
  bank: BankAccount | null;
  snapshot: PropertySnapshot;
};

const WEEKEND = [4, 5];
const sameDays = (a: number[] | null) => !!a && a.length === WEEKEND.length && WEEKEND.every((d) => a.includes(d));
const hhmm = (t: string | null, fallback: string) => (t ?? fallback).slice(0, 5);

/** The signed-in owner's property with everything the wizard shows, or null if it is not theirs (RLS). */
export async function loadProperty(id: string): Promise<OnboardingProperty | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createServerSupabase();
  const { data: p } = await sb
    .from("properties")
    .select(`id, owner_id, slug, name, type, city_id, district_id, address, description, lat, lng, rooms_count, facilities_count, max_guests,
      check_in_time, check_out_time, booking_mode, booking_unit, min_nights, working_days, cancellation_policy_id,
      license_number, status, onboarding_step, updated_at,
      property_images(id, path, is_cover, sort_order, caption), property_amenities(amenity_id),
      pricing_rules(kind, weekdays, price), property_periods(name, start_time, end_time, price, sort_order)`)
    .eq("id", id)
    .maybeSingle();
  if (!p) return null;
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user || p.owner_id !== auth.user.id) return null;

  const [{ data: me }, { data: bank }] = await Promise.all([
    sb.from("users").select("selected_plan_id").eq("id", auth.user.id).maybeSingle(),
    sb.from("bank_accounts").select("bank_name, iban, beneficiary_name, national_id_last4, verification_status")
      .eq("holder_type", "owner").eq("holder_id", auth.user.id).order("created_at").limit(1).maybeSingle(),
  ]);

  const base = storagePublicBase();
  const images = ((p.property_images ?? []) as { id: string; path: string; is_cover: boolean; sort_order: number; caption: string | null }[])
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((i) => ({ id: i.id, path: i.path, url: `${base}/property-images/${i.path}`, isCover: i.is_cover, sortOrder: i.sort_order, caption: i.caption }));
  const rules = (p.pricing_rules ?? []) as { kind: string; weekdays: number[] | null; price: number }[];
  const periods = ((p.property_periods ?? []) as { name: string; start_time: string; end_time: string; price: number; sort_order: number }[])
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((x) => ({ name: x.name, start: hhmm(x.start_time, "08:00"), end: hhmm(x.end_time, "16:00"), price: Number(x.price) }));
  const basePrice = rules.find((r) => r.kind === "base")?.price ?? null;
  const weekendPrice = rules.find((r) => r.kind === "weekday" && sameDays(r.weekdays))?.price ?? null;

  const property: Omit<OnboardingProperty, "snapshot"> = {
    id: p.id, slug: p.slug, name: p.name, type: p.type, cityId: p.city_id, districtId: p.district_id ?? null, address: p.address, description: p.description,
    lat: p.lat, lng: p.lng, roomsCount: p.rooms_count, facilitiesCount: p.facilities_count, maxGuests: p.max_guests,
    checkIn: hhmm(p.check_in_time, "16:00"), checkOut: hhmm(p.check_out_time, "12:00"), bookingMode: p.booking_mode,
    bookingUnit: p.booking_unit, minNights: p.min_nights, workingDays: p.working_days ?? [],
    cancellationPolicyId: p.cancellation_policy_id, licenseNumber: p.license_number, status: p.status,
    onboardingStep: p.onboarding_step, updatedAt: p.updated_at, images,
    amenityIds: ((p.property_amenities ?? []) as { amenity_id: number }[]).map((a) => a.amenity_id),
    basePrice: basePrice === null ? null : Number(basePrice), weekendPrice: weekendPrice === null ? null : Number(weekendPrice),
    periods, selectedPlanId: me?.selected_plan_id ?? null,
    bank: bank ? { bankName: bank.bank_name, iban: bank.iban, beneficiaryName: bank.beneficiary_name, nationalIdLast4: bank.national_id_last4 ?? "", status: bank.verification_status } : null,
  };
  return { ...property, snapshot: snapshotOf(property) };
}

export function snapshotOf(p: Omit<OnboardingProperty, "snapshot">): PropertySnapshot {
  return {
    name: p.name, cityId: p.cityId, address: p.address, description: p.description, maxGuests: p.maxGuests,
    imageCount: p.images.length, hasCover: p.images.some((i) => i.isCover), bookingUnit: p.bookingUnit,
    hasBasePrice: p.basePrice !== null, periodCount: p.periods.length, cancellationPolicyId: p.cancellationPolicyId,
    licenseNumber: p.licenseNumber, selectedPlanId: p.selectedPlanId, hasBankAccount: p.bank !== null,
  };
}

export type OwnerPropertyRow = {
  id: string; name: string; status: OnboardingProperty["status"]; progress: number; resumeStep: StepKey | null; coverUrl: string | null;
  reviewNote: string | null;
};

/** The signed-in owner's properties, newest first, with their wizard progress. */
export async function listOwnerProperties(ownerId: string): Promise<OwnerPropertyRow[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("properties").select("id, review_note").eq("owner_id", ownerId).order("created_at", { ascending: false });
  const notes = new Map((data ?? []).map((r) => [r.id as string, (r.review_note as string | null) ?? null]));
  const loaded = await Promise.all((data ?? []).map((r) => loadProperty(r.id)));
  return loaded.filter((p): p is OnboardingProperty => p !== null).map((p) => ({
    id: p.id, name: p.name, status: p.status, progress: progressFor(p.snapshot), resumeStep: firstIncompleteStep(p.snapshot),
    coverUrl: p.images.find((i) => i.isCover)?.url ?? null, reviewNote: notes.get(p.id) ?? null,
  }));
}

export type Reference = {
  cities: { id: number; name: string }[];
  /** Active districts of every city; a chalet may name one, and providers may price delivery per district. */
  districts: { id: number; cityId: number; name: string }[];
  amenities: { id: number; name: string; icon: string | null }[];
  policies: { id: string; name: string; description: string | null }[];
  plans: { id: string; key: string; name: string; description: string | null; price: number; marketplace: boolean }[];
};

/** Public reference data for the wizard's choices. */
export async function loadReference(): Promise<Reference> {
  "use cache";
  cacheLife("hours");
  cacheTag("onboarding_reference");
  const sb = createPublicSupabase();
  if (!sb) return { cities: [], districts: [], amenities: [], policies: [], plans: [] };
  const [cities, districts, amenities, policies, plans] = await Promise.all([
    sb.from("cities").select("id, name_ar").eq("active", true).order("id"),
    sb.from("districts").select("id, city_id, name_ar").eq("active", true).order("name_ar"),
    sb.from("amenities").select("id, name_ar, icon").order("id"),
    sb.from("cancellation_policies").select("id, name, description, created_at").is("owner_id", null).order("created_at"),
    sb.from("plans").select("id, key, name, description, price_monthly, features, sort_order").eq("audience", "owner").eq("active", true).order("sort_order"),
  ]);
  return {
    cities: (cities.data ?? []).map((c) => ({ id: c.id, name: c.name_ar })),
    districts: (districts.data ?? []).map((d) => ({ id: d.id, cityId: d.city_id, name: d.name_ar })),
    amenities: (amenities.data ?? []).map((a) => ({ id: a.id, name: a.name_ar, icon: a.icon })),
    policies: (policies.data ?? []).map((p) => ({ id: p.id, name: p.name, description: p.description })),
    plans: (plans.data ?? []).map((p) => ({
      id: p.id, key: p.key, name: p.name, description: p.description, price: Number(p.price_monthly),
      marketplace: !!(p.features as Record<string, unknown> | null)?.services_marketplace,
    })),
  };
}
