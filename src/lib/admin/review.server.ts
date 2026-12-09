import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { storagePublicBase } from "@/lib/supabase/public";

export type ProviderQueueRow = {
  id: string; businessName: string; crNumber: string | null; phone: string; city: string | null;
  coverageCities: string[]; serviceCount: number; submittedAt: string; description: string | null;
};
export type ServiceQueueRow = {
  id: string; name: string; category: string; price: number; providerName: string; imageUrls: string[]; description: string | null;
};

type RawProvider = {
  id: string; business_name: string; cr_number: string | null; contact_phone: string; submitted_at: string; description: string | null;
  city: { name_ar: string } | null; provider_coverage: { cities: { name_ar: string } | null }[]; services: { count: number }[];
};
type RawService = {
  id: string; name: string; price: number; description: string | null; category: { name_ar: string } | null;
  provider: { business_name: string; status: string } | null; service_images: { path: string; sort_order: number }[];
};

/** Submitted providers and the services of approved providers that wait for review, oldest first (RLS: admins only). */
export async function loadReviewQueues(): Promise<{ providers: ProviderQueueRow[]; services: ServiceQueueRow[] }> {
  const sb = await createServerSupabase();
  const [p, s] = await Promise.all([
    sb.from("service_providers")
      .select("id, business_name, cr_number, contact_phone, submitted_at, description, city:cities!service_providers_base_city_id_fkey(name_ar), provider_coverage(cities(name_ar)), services(count)")
      .eq("status", "pending").not("submitted_at", "is", null).order("submitted_at").limit(100),
    sb.from("services")
      .select("id, name, price, description, category:service_categories(name_ar), provider:service_providers!inner(business_name, status), service_images(path, sort_order)")
      .eq("status", "pending_review").eq("provider.status", "approved").order("updated_at").limit(100),
  ]);
  // An admin must never read a failed query as "nothing to review".
  if (p.error) throw new Error(`review queue (providers): ${p.error.code ?? ""} ${p.error.message}`);
  if (s.error) throw new Error(`review queue (services): ${s.error.code ?? ""} ${s.error.message}`);
  const base = storagePublicBase();
  return {
    providers: ((p.data ?? []) as unknown as RawProvider[]).map((r) => ({
      id: r.id, businessName: r.business_name, crNumber: r.cr_number, phone: r.contact_phone, city: r.city?.name_ar ?? null,
      coverageCities: r.provider_coverage.map((c) => c.cities?.name_ar ?? "").filter(Boolean), serviceCount: r.services[0]?.count ?? 0,
      submittedAt: r.submitted_at, description: r.description,
    })),
    services: ((s.data ?? []) as unknown as RawService[]).map((r) => ({
      id: r.id, name: r.name, category: r.category?.name_ar ?? "", price: Number(r.price), providerName: r.provider?.business_name ?? "",
      description: r.description,
      imageUrls: r.service_images.slice().sort((a, b) => a.sort_order - b.sort_order).map((i) => `${base}/service-images/${i.path}`),
    })),
  };
}
