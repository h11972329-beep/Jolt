import "server-only";
import type { ReachRow } from "@/components/provider/service-reach";
import { createServerSupabase } from "@/lib/supabase/server";
import { storagePublicBase } from "@/lib/supabase/public";
import type { BankAccount } from "@/lib/onboarding/data.server";
import type { AvailabilityData, CoverageRow, DistrictRate } from "@/lib/provider/schemas";
import { EMPTY_COMPLETION, type ProviderCompletion, type ProviderStatus } from "@/lib/provider/steps";

export type ServiceStatus = "pending_review" | "active" | "inactive";

export type ProviderRecord = {
  id: string; businessName: string; crNumber: string | null; contactPhone: string; cityId: number | null; description: string | null;
  acceptsCash: boolean; acceptsOnline: boolean; depositRequired: boolean; status: ProviderStatus; submittedAt: string | null; reviewNote: string | null;
  coverage: CoverageRow[]; districtRates: DistrictRate[]; completion: ProviderCompletion; bank: BankAccount | null;
};

/** The signed-in provider's own row (null before the business step is saved). */
export async function loadMyProvider(): Promise<ProviderRecord | null> {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return null;
  const { data: p } = await sb.from("service_providers")
    .select("id, business_name, cr_number, contact_phone, base_city_id, description, accepts_cash, accepts_online, deposit_required, status, submitted_at, review_note, provider_coverage(city_id, delivery_fee, travel_minutes), provider_district_rates(district_id, delivery_fee, travel_minutes)")
    .eq("user_id", auth.user.id).maybeSingle();
  if (!p) return null;
  const [{ data: completion }, { data: bank }] = await Promise.all([
    sb.rpc("provider_completion", { p: p.id }),
    sb.from("bank_accounts").select("bank_name, iban, beneficiary_name, national_id_last4, verification_status")
      .eq("holder_type", "provider").eq("holder_id", p.id).order("created_at").limit(1).maybeSingle(),
  ]);
  return {
    id: p.id, businessName: p.business_name, crNumber: p.cr_number, contactPhone: p.contact_phone, cityId: p.base_city_id,
    description: p.description, acceptsCash: p.accepts_cash, acceptsOnline: p.accepts_online, depositRequired: p.deposit_required === true, status: p.status,
    submittedAt: p.submitted_at, reviewNote: p.review_note,
    coverage: ((p.provider_coverage ?? []) as { city_id: number; delivery_fee: number; travel_minutes: number }[])
      .map((c) => ({ cityId: c.city_id, deliveryFee: Number(c.delivery_fee), travelMinutes: c.travel_minutes }))
      .sort((a, b) => a.cityId - b.cityId),
    districtRates: ((p.provider_district_rates ?? []) as { district_id: number; delivery_fee: number; travel_minutes: number }[])
      .map((r) => ({ districtId: r.district_id, deliveryFee: Number(r.delivery_fee), travelMinutes: r.travel_minutes })),
    completion: (completion as ProviderCompletion | null) ?? EMPTY_COMPLETION,
    bank: bank ? { bankName: bank.bank_name, iban: bank.iban, beneficiaryName: bank.beneficiary_name, nationalIdLast4: bank.national_id_last4 ?? "", status: bank.verification_status } : null,
  };
}

export type ServiceRow = {
  id: string; name: string; categoryId: number; price: number; status: ServiceStatus; active: boolean; reviewNote: string | null;
  coverUrl: string | null; imageCount: number;
};
export type ServiceImage = { id: string; path: string; url: string; sortOrder: number };
export type ServiceDetail = ServiceRow & {
  description: string | null; durationMinutes: number | null; deliveryTerms: string | null; setupTerms: string | null;
  images: ServiceImage[]; availability: AvailabilityData | null;
};

type RawService = {
  id: string; name: string; category_id: number; price: number; status: ServiceStatus; active: boolean; review_note: string | null;
  description: string | null; rental_duration_minutes: number | null; delivery_terms: string | null; setup_terms: string | null;
  service_images: { id: string; path: string; sort_order: number }[] | null;
  service_availability: { weekdays: number[]; start_time: string; end_time: string; exception_date: string | null }[] | null;
};
const COLUMNS = `id, name, category_id, price, status, active, review_note, description, rental_duration_minutes, delivery_terms, setup_terms,
  service_images(id, path, sort_order), service_availability(weekdays, start_time, end_time, exception_date)`;

function toDetail(s: RawService): ServiceDetail {
  const base = storagePublicBase();
  const images = (s.service_images ?? []).slice().sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
    .map((i) => ({ id: i.id, path: i.path, url: `${base}/service-images/${i.path}`, sortOrder: i.sort_order }));
  const weekly = (s.service_availability ?? []).find((a) => a.exception_date === null);
  return {
    id: s.id, name: s.name, categoryId: s.category_id, price: Number(s.price), status: s.status, active: s.active, reviewNote: s.review_note,
    coverUrl: images[0]?.url ?? null, imageCount: images.length, description: s.description, durationMinutes: s.rental_duration_minutes,
    deliveryTerms: s.delivery_terms, setupTerms: s.setup_terms, images,
    availability: weekly ? { weekdays: [...weekly.weekdays].sort(), start: weekly.start_time.slice(0, 5), end: weekly.end_time.slice(0, 5) } : null,
  };
}

export async function listMyServices(providerId: string): Promise<ServiceRow[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("services").select(COLUMNS).eq("provider_id", providerId).order("created_at");
  return ((data ?? []) as unknown as RawService[]).map(toDetail);
}

export async function loadMyService(id: string): Promise<ServiceDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.from("services").select(COLUMNS).eq("id", id).maybeSingle();
  return data ? toDetail(data as unknown as RawService) : null;
}

export type Category = { id: number; name: string };
export async function loadCategories(): Promise<Category[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("service_categories").select("id, name_ar").order("sort_order");
  return (data ?? []).map((c) => ({ id: c.id, name: c.name_ar }));
}

/** Per service: the chalets that show it or ordered it, with order counts (my_service_reach, 0035). */
export async function myServiceReach(): Promise<Map<string, ReachRow[]>> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("my_service_reach");
  if (error) console.error("my_service_reach", error.message);
  const out = new Map<string, ReachRow[]>();
  for (const r of (data ?? []) as { service_id: string; property_id: string; property_name: string; city: string; slug: string | null;
                                    shown: boolean; orders: number; completed: number }[]) {
    const list = out.get(r.service_id) ?? [];
    list.push({ propertyId: r.property_id, propertyName: r.property_name, city: r.city, slug: r.slug, shown: r.shown,
      orders: Number(r.orders), completed: Number(r.completed) });
    out.set(r.service_id, list);
  }
  return out;
}
