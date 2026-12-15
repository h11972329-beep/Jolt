import "server-only";
import { purchaseOptions } from "@/lib/purchases/checkout.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { supplierMediaUrl } from "@/lib/supplier/data.server";
import { toCard, toPartnerProduct, type CatalogueCard, type PartnerProduct } from "./catalogue";

export const PAGE_SIZE = 24;
export type CatalogueFilter = { city: number; category?: number; q?: string; sort: "newest" | "price"; page: number };

/** Whether the signed-in owner's subscription and plan include «أسعار شركاء Jolt». */
export async function hasPartnerAccess(): Promise<boolean> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("has_partner_pricing");
  return !error && data === true;
}

export async function loadCatalogue(f: CatalogueFilter): Promise<{ cards: CatalogueCard[]; more: boolean }> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("partner_catalogue", {
    p_city: f.city, p_category: f.category ?? null, p_q: f.q ?? null, p_sort: f.sort, p_limit: PAGE_SIZE + 1, p_offset: f.page * PAGE_SIZE,
  });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown[];
  return { cards: rows.slice(0, PAGE_SIZE).map((r) => toCard(r, supplierMediaUrl)), more: rows.length > PAGE_SIZE };
}

/** One visible product for the chosen city, or null when it is not (or no longer) visible to owners. */
export async function loadPartnerProduct(id: string, city: number): Promise<PartnerProduct | null> {
  const sb = await createServerSupabase();
  const [{ data, error }, options] = await Promise.all([
    sb.rpc("partner_product", { p_product: id, p_city: city }), purchaseOptions(id, city),
  ]);
  if (error || !data) return null;
  return { ...toPartnerProduct(data, city, supplierMediaUrl), ...options };
}

export async function recordView(id: string): Promise<void> {
  const sb = await createServerSupabase();
  await sb.rpc("record_product_view", { p_product: id });
}

export async function catalogueCities(): Promise<{ id: number; name: string }[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("cities").select("id, name_ar").eq("active", true).order("name_ar");
  return (data ?? []).map((c) => ({ id: c.id, name: c.name_ar }));
}

/** The city of the owner's newest chalet, the catalogue's default. */
export async function defaultCity(ownerId: string): Promise<number | null> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("properties").select("city_id").eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(1);
  return data?.[0]?.city_id ?? null;
}
