import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { storagePublicBase } from "@/lib/supabase/public";
import type { ServiceArea } from "@/lib/supplier/schemas";
import type { SupplierStatus } from "@/lib/supplier/steps";

export type MySupplier = {
  id: string; tradeName: string; legalName: string; crNumber: string; vatNumber: string | null; contactPhone: string; email: string;
  mainCityId: number; about: string; logoUrl: string | null; logoPath: string | null;
  defaultWarranty: string | null; defaultSaleTerms: string | null; defaultReturnPolicy: string | null;
  status: SupplierStatus; reviewNote: string | null; identityLocked: boolean; areas: ServiceArea[]; missing: string[];
};

export const supplierMediaUrl = (path: string) => `${storagePublicBase()}/supplier-media/${path}`;

/** The signed-in supplier's store (null before the profile is first saved). */
export async function loadMySupplier(): Promise<MySupplier | null> {
  const sb = await createServerSupabase();
  const { data: sid } = await sb.rpc("my_supplier_id");
  if (!sid) return null;
  const [{ data: s }, { data: missing }] = await Promise.all([
    sb.from("suppliers").select(`id, trade_name, legal_name, cr_number, vat_number, contact_phone, email, main_city_id, about, logo_path,
      default_warranty, default_sale_terms, default_return_policy, status, review_note, approved_at,
      supplier_service_areas(city_id, delivery_available, delivery_fee, installation_available, installation_fee, lead_days_min, lead_days_max)`)
      .eq("id", sid).maybeSingle(),
    sb.rpc("supplier_missing"),
  ]);
  if (!s) return null;
  type Area = { city_id: number; delivery_available: boolean; delivery_fee: number; installation_available: boolean; installation_fee: number; lead_days_min: number; lead_days_max: number };
  return {
    id: s.id, tradeName: s.trade_name, legalName: s.legal_name, crNumber: s.cr_number, vatNumber: s.vat_number, contactPhone: s.contact_phone,
    email: s.email, mainCityId: s.main_city_id, about: s.about, logoPath: s.logo_path, logoUrl: s.logo_path ? supplierMediaUrl(s.logo_path) : null,
    defaultWarranty: s.default_warranty, defaultSaleTerms: s.default_sale_terms, defaultReturnPolicy: s.default_return_policy,
    status: s.status, reviewNote: s.review_note, identityLocked: !!s.approved_at,
    areas: ((s.supplier_service_areas ?? []) as Area[]).map((a) => ({
      cityId: a.city_id, deliveryAvailable: a.delivery_available, deliveryFee: Number(a.delivery_fee), installationAvailable: a.installation_available,
      installationFee: Number(a.installation_fee), leadDaysMin: a.lead_days_min, leadDaysMax: a.lead_days_max,
    })).sort((a, b) => a.cityId - b.cityId),
    missing: (missing as string[] | null) ?? [],
  };
}

export type ProductCounts = { total: number; published: number; unpublished: number; review: number };
/** Counts of the supplier's products by state, for the home page. */
export async function myProductCounts(supplierId: string): Promise<ProductCounts> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("supplier_products").select("status").eq("supplier_id", supplierId);
  const rows = (data ?? []) as { status: string }[];
  const n = (...s: string[]) => rows.filter((r) => s.includes(r.status)).length;
  return { total: rows.length, published: n("published"), unpublished: n("draft", "hidden", "rejected"), review: n("pending_review") };
}

export type SupplierCategory = { id: number; name: string };
export async function supplierCategories(): Promise<SupplierCategory[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("supplier_categories").select("id, name").eq("active", true).order("sort_order");
  return (data ?? []).map((c) => ({ id: c.id, name: c.name }));
}

/** Views in the last 30 days and the inquiry counts for the supplier home. */
export async function myEngagement(): Promise<{ views30: number; open: number; waiting: number }> {
  const sb = await createServerSupabase();
  const [views, counts] = await Promise.all([sb.rpc("supplier_view_counts", { p_days: 30 }), sb.rpc("supplier_inquiry_counts")]);
  const c = (counts.data ?? {}) as { open?: number; waiting?: number };
  return {
    views30: ((views.data ?? []) as { views: number }[]).reduce((n, r) => n + Number(r.views), 0),
    open: Number(c.open ?? 0), waiting: Number(c.waiting ?? 0),
  };
}

/** Each product's views in the last 30 days. */
export async function myProductViews(): Promise<Map<string, number>> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("supplier_view_counts", { p_days: 30 });
  return new Map(((data ?? []) as { product_id: string; views: number }[]).map((r) => [r.product_id, Number(r.views)]));
}
