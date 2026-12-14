import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { supplierMediaUrl } from "@/lib/supplier/data.server";
import type { Benefit, Offer, ProductStatus, Variant } from "@/lib/supplier/products.server";
import type { PriceType, Spec, StockStatus } from "@/lib/supplier/product-schemas";
import type { SupplierStatus } from "@/lib/supplier/steps";

export const SUPPLIER_TABS = ["pending_review", "approved", "returned", "suspended", "draft"] as const;
export type SupplierTab = (typeof SUPPLIER_TABS)[number];
export const PRODUCT_TABS = ["pending_review", "published", "suspended"] as const;
export type ProductTab = (typeof PRODUCT_TABS)[number];

export type AdminSupplierRow = {
  id: string; tradeName: string; legalName: string; city: string | null; status: SupplierStatus; submittedAt: string | null; products: number;
};
export type AdminSupplier = AdminSupplierRow & {
  crNumber: string; vatNumber: string | null; contactPhone: string; email: string; about: string | null; logoUrl: string | null;
  reviewNote: string | null; approvedAt: string | null; agreementVersion: string | null; agreementAcceptedAt: string | null;
  warranty: string | null; saleTerms: string | null; returnPolicy: string | null;
  areas: { city: string; delivery: boolean; deliveryFee: number; installation: boolean; installationFee: number; leadDaysMin: number; leadDaysMax: number }[];
};
export type AdminProduct = {
  id: string; name: string; supplierId: string; supplierName: string; category: string | null; status: ProductStatus;
  basePrice: number | null; partnerPrice: number | null; priceType: PriceType; description: string | null; specs: Spec[];
  images: string[]; warranty: string | null; saleTerms: string | null; returnPolicy: string | null;
  stockStatus: StockStatus | null; quantity: number | null; cities: string[];
  badgeBlocked: boolean; badgeNote: string | null; reviewNote: string | null; submittedAt: string | null;
  benefit: Benefit | null; offers: Offer[]; variants: Variant[];
};

const one = <T,>(v: unknown): T | null => (Array.isArray(v) ? (v[0] as T) ?? null : (v as T) ?? null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Suppliers by status (pending first by default), oldest submission first. */
export async function listAdminSuppliers(tab: SupplierTab): Promise<AdminSupplierRow[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("suppliers")
    .select("id, trade_name, legal_name, status, submitted_at, created_at, cities!suppliers_main_city_id_fkey(name_ar), supplier_products(count)")
    .eq("status", tab).order("submitted_at", { ascending: true, nullsFirst: false }).order("created_at").limit(200);
  return (data ?? []).map((s) => ({
    id: s.id, tradeName: s.trade_name, legalName: s.legal_name, city: one<{ name_ar: string }>(s.cities)?.name_ar ?? null,
    status: s.status, submittedAt: s.submitted_at, products: Number(one<{ count: number }>(s.supplier_products)?.count ?? 0),
  }));
}

export async function countAdminSuppliers(): Promise<Record<SupplierTab, number>> {
  const sb = await createServerSupabase();
  const counts = await Promise.all(SUPPLIER_TABS.map((t) => sb.from("suppliers").select("id", { count: "exact", head: true }).eq("status", t)));
  return Object.fromEntries(SUPPLIER_TABS.map((t, i) => [t, counts[i].count ?? 0])) as Record<SupplierTab, number>;
}

export async function loadAdminSupplier(id: string): Promise<AdminSupplier | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createServerSupabase();
  const { data: s } = await sb.from("suppliers").select(`*, cities!suppliers_main_city_id_fkey(name_ar), supplier_products(count),
      supplier_service_areas(delivery_available, delivery_fee, installation_available, installation_fee, lead_days_min, lead_days_max, city_id, cities(name_ar))`)
    .eq("id", id).maybeSingle();
  if (!s) return null;
  type Area = { city_id: number; delivery_available: boolean; delivery_fee: number; installation_available: boolean; installation_fee: number;
    lead_days_min: number; lead_days_max: number; cities: { name_ar: string } | { name_ar: string }[] | null };
  return {
    id: s.id, tradeName: s.trade_name, legalName: s.legal_name, city: one<{ name_ar: string }>(s.cities)?.name_ar ?? null, status: s.status,
    submittedAt: s.submitted_at, products: Number(one<{ count: number }>(s.supplier_products)?.count ?? 0),
    crNumber: s.cr_number, vatNumber: s.vat_number, contactPhone: s.contact_phone, email: s.email, about: s.about,
    logoUrl: s.logo_path ? supplierMediaUrl(s.logo_path) : null, reviewNote: s.review_note, approvedAt: s.approved_at,
    agreementVersion: s.agreement_version, agreementAcceptedAt: s.agreement_accepted_at,
    warranty: s.default_warranty, saleTerms: s.default_sale_terms, returnPolicy: s.default_return_policy,
    areas: ((s.supplier_service_areas ?? []) as Area[]).sort((a, b) => a.city_id - b.city_id).map((a) => ({
      city: one<{ name_ar: string }>(a.cities)?.name_ar ?? String(a.city_id), delivery: a.delivery_available, deliveryFee: Number(a.delivery_fee),
      installation: a.installation_available, installationFee: Number(a.installation_fee), leadDaysMin: a.lead_days_min, leadDaysMax: a.lead_days_max,
    })),
  };
}

/** Products by status for review; the pending queue is oldest first. `supplier` narrows to one store. */
export async function listAdminProducts(tab: ProductTab, supplier?: string): Promise<AdminProduct[]> {
  const sb = await createServerSupabase();
  let q = sb.from("supplier_products").select(`id, name, supplier_id, status, base_price, partner_price, price_type, description, specs, warranty,
      sale_terms, return_policy, badge_blocked, badge_note, review_note, updated_at, excluded_city_ids,
      suppliers(trade_name, supplier_service_areas(city_id, cities(name_ar))), supplier_categories(name), product_images(path, sort_order),
      product_inventory(variant_id, quantity, stock_status), product_variants(id, name, sku, base_price, partner_price, sort_order),
      partner_offers(id, kind, value, value_kind, min_qty, starts_at, ends_at, active, admin_flag, admin_note, created_at)`)
    .eq("status", tab).limit(100);
  q = tab === "pending_review" ? q.order("updated_at", { ascending: true }) : q.order("updated_at", { ascending: false });
  if (supplier && /^[0-9a-f-]{36}$/i.test(supplier)) q = q.eq("supplier_id", supplier);
  const { data } = await q;
  const rows = data ?? [];
  const benefits = await Promise.all(rows.map((r) => sb.rpc("product_partner_benefit", { p_product: r.id })));
  type RawOffer = { id: string; kind: Offer["kind"]; value: number | null; value_kind: "percent" | "amount" | null; min_qty: number | null;
    starts_at: string; ends_at: string | null; active: boolean; admin_flag: boolean; admin_note: string | null; created_at: string };
  return rows.map((p, i) => {
    const sup = one<{ trade_name: string; supplier_service_areas: { city_id: number; cities: { name_ar: string } | null }[] }>(p.suppliers);
    const excluded = new Set<number>(p.excluded_city_ids ?? []);
    const stock = (p.product_inventory ?? []) as { variant_id: string | null; quantity: number | null; stock_status: StockStatus | null }[];
    const inv = stock.find((x) => x.variant_id === null);
    type RawVariant = { id: string; name: string; sku: string | null; base_price: number | null; partner_price: number | null; sort_order: number };
    return {
      id: p.id, name: p.name, supplierId: p.supplier_id, supplierName: sup?.trade_name ?? "", category: one<{ name: string }>(p.supplier_categories)?.name ?? null,
      status: p.status, basePrice: num(p.base_price), partnerPrice: num(p.partner_price), priceType: p.price_type, description: p.description,
      specs: (p.specs ?? []) as Spec[], warranty: p.warranty, saleTerms: p.sale_terms, returnPolicy: p.return_policy,
      images: ((p.product_images ?? []) as { path: string; sort_order: number }[]).sort((a, b) => a.sort_order - b.sort_order).map((x) => supplierMediaUrl(x.path)),
      stockStatus: inv?.stock_status ?? null, quantity: inv?.quantity ?? null,
      cities: (sup?.supplier_service_areas ?? []).filter((a) => !excluded.has(a.city_id)).map((a) => one<{ name_ar: string }>(a.cities)?.name_ar ?? String(a.city_id)),
      badgeBlocked: p.badge_blocked, badgeNote: p.badge_note, reviewNote: p.review_note, submittedAt: p.updated_at,
      benefit: (benefits[i].data as Benefit | null) ?? null,
      variants: ((p.product_variants ?? []) as RawVariant[]).sort((a, b) => a.sort_order - b.sort_order).map((v) => {
        const st = stock.find((x) => x.variant_id === v.id);
        return { id: v.id, name: v.name, sku: v.sku, basePrice: num(v.base_price), partnerPrice: num(v.partner_price),
          quantity: st?.quantity ?? null, stockStatus: st?.stock_status ?? null };
      }),
      offers: ((p.partner_offers ?? []) as RawOffer[]).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((o) => ({
        id: o.id, kind: o.kind, value: num(o.value), valueKind: o.value_kind, minQty: o.min_qty, startsAt: o.starts_at, endsAt: o.ends_at,
        active: o.active, adminFlag: o.admin_flag, adminNote: o.admin_note,
      })),
    };
  });
}

export async function countAdminProducts(): Promise<Record<ProductTab, number>> {
  const sb = await createServerSupabase();
  const counts = await Promise.all(PRODUCT_TABS.map((t) => sb.from("supplier_products").select("id", { count: "exact", head: true }).eq("status", t)));
  return Object.fromEntries(PRODUCT_TABS.map((t, i) => [t, counts[i].count ?? 0])) as Record<ProductTab, number>;
}

export type AdminCategory = { id: number; name: string; sortOrder: number; active: boolean; products: number };
export async function listAdminCategories(): Promise<AdminCategory[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("supplier_categories").select("id, name, sort_order, active, supplier_products(count)").order("sort_order").order("id");
  return (data ?? []).map((c) => ({ id: c.id, name: c.name, sortOrder: c.sort_order, active: c.active,
    products: Number(one<{ count: number }>(c.supplier_products)?.count ?? 0) }));
}
