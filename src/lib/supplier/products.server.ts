import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { supplierMediaUrl } from "@/lib/supplier/data.server";
import type { OfferKind, PriceType, Spec, StockStatus } from "@/lib/supplier/product-schemas";

export type ProductStatus = "draft" | "pending_review" | "published" | "hidden" | "rejected" | "suspended";
export type Benefit = {
  badge: boolean; saving_amount: number | null; saving_pct: number | null; up_to: boolean; labels: string[];
  quantity: { min_qty: number; saving_amount: number } | null; blocked: boolean; expired: boolean;
};
export type ProductRow = {
  id: string; name: string; categoryId: number | null; status: ProductStatus; basePrice: number | null; partnerPrice: number | null;
  priceType: PriceType; coverUrl: string | null; benefit: Benefit | null; badgeNote: string | null; updatedAt: string;
};
export type ProductImage = { path: string; url: string };
export type Variant = { id: string; name: string; sku: string | null; basePrice: number | null; partnerPrice: number | null; quantity: number | null; stockStatus: StockStatus | null };
export type Offer = {
  id: string; kind: OfferKind; value: number | null; valueKind: "percent" | "amount" | null; minQty: number | null;
  startsAt: string; endsAt: string | null; active: boolean; adminFlag: boolean; adminNote: string | null;
};
export type ProductCity = {
  cityId: number; name: string; deliveryAvailable: boolean; deliveryFee: number; installationAvailable: boolean; installationFee: number;
  leadDaysMin: number; leadDaysMax: number;
};
export type ProductDetail = ProductRow & {
  supplierId: string; brand: string | null; description: string | null; specs: Spec[]; videoUrl: string | null; showNegotiable: boolean;
  pricesIncludeVat: boolean; minOrderQty: number; quantity: number | null; stockStatus: StockStatus | null; offerValidUntil: string | null;
  installationAvailable: boolean; excludedCityIds: number[]; warranty: string | null; saleTerms: string | null; returnPolicy: string | null;
  reviewNote: string | null; images: ProductImage[]; variants: Variant[]; offers: Offer[]; missing: string[];
  /** The store's cities with this product's overrides applied. */
  areas: ProductCity[];
  shipping: { cityId: number; fee: number; leadDaysMin: number; leadDaysMax: number }[];
  installation: { cityId: number; available: boolean; fee: number }[];
};

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
type RawImage = { path: string; sort_order: number };

export type ProductFilter = { q?: string; status?: string; category?: number };

/** The signed-in supplier's products, newest first, with their badge state. */
export async function listMyProducts(supplierId: string, f: ProductFilter = {}): Promise<ProductRow[]> {
  const sb = await createServerSupabase();
  let q = sb.from("supplier_products")
    .select("id, name, category_id, status, base_price, partner_price, price_type, badge_note, updated_at, product_images(path, sort_order)")
    .eq("supplier_id", supplierId).order("updated_at", { ascending: false }).limit(200);
  if (f.q) q = q.ilike("name", `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  if (f.status) q = q.eq("status", f.status);
  if (f.category) q = q.eq("category_id", f.category);
  const { data } = await q;
  const rows = data ?? [];
  const benefits = await Promise.all(rows.map((r) => sb.rpc("product_partner_benefit", { p_product: r.id })));
  return rows.map((r, i) => {
    const imgs = ((r.product_images ?? []) as RawImage[]).sort((a, b) => a.sort_order - b.sort_order);
    return {
      id: r.id, name: r.name, categoryId: r.category_id, status: r.status, basePrice: num(r.base_price), partnerPrice: num(r.partner_price),
      priceType: r.price_type, coverUrl: imgs[0] ? supplierMediaUrl(imgs[0].path) : null, benefit: (benefits[i].data as Benefit | null) ?? null,
      badgeNote: r.badge_note, updatedAt: r.updated_at,
    };
  });
}

/** One of the supplier's own products with everything the edit page shows; null when it is not theirs. */
export async function loadMyProduct(id: string): Promise<ProductDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createServerSupabase();
  const { data: sid } = await sb.rpc("my_supplier_id");
  if (!sid) return null;
  const { data: p } = await sb.from("supplier_products").select(`*, product_images(path, sort_order),
      product_variants(id, name, sku, base_price, partner_price, sort_order), product_inventory(variant_id, quantity, stock_status),
      partner_offers(id, kind, value, value_kind, min_qty, starts_at, ends_at, active, admin_flag, admin_note, created_at),
      supplier_shipping_rates(city_id, fee, lead_days_min, lead_days_max), supplier_installation_rates(city_id, available, fee)`)
    .eq("id", id).eq("supplier_id", sid).maybeSingle();
  if (!p) return null;
  const [{ data: missing }, { data: benefit }, { data: areas }] = await Promise.all([
    sb.rpc("product_missing", { p_product: id }),
    sb.rpc("product_partner_benefit", { p_product: id }),
    sb.from("supplier_service_areas").select("city_id, delivery_available, delivery_fee, installation_available, installation_fee, lead_days_min, lead_days_max, cities(name_ar)")
      .eq("supplier_id", sid).order("city_id"),
  ]);
  type Inv = { variant_id: string | null; quantity: number | null; stock_status: StockStatus | null };
  const inv = (p.product_inventory ?? []) as Inv[];
  const own = inv.find((i) => i.variant_id === null);
  const imgs = ((p.product_images ?? []) as RawImage[]).sort((a, b) => a.sort_order - b.sort_order);
  type RawVariant = { id: string; name: string; sku: string | null; base_price: number | null; partner_price: number | null; sort_order: number };
  type RawOffer = { id: string; kind: OfferKind; value: number | null; value_kind: "percent" | "amount" | null; min_qty: number | null;
    starts_at: string; ends_at: string | null; active: boolean; admin_flag: boolean; admin_note: string | null; created_at: string };
  const shipping = ((p.supplier_shipping_rates ?? []) as { city_id: number; fee: number; lead_days_min: number; lead_days_max: number }[])
    .map((s) => ({ cityId: s.city_id, fee: Number(s.fee), leadDaysMin: s.lead_days_min, leadDaysMax: s.lead_days_max }));
  const installation = ((p.supplier_installation_rates ?? []) as { city_id: number; available: boolean; fee: number }[])
    .map((s) => ({ cityId: s.city_id, available: s.available, fee: Number(s.fee) }));
  type RawArea = { city_id: number; delivery_available: boolean; delivery_fee: number; installation_available: boolean; installation_fee: number;
    lead_days_min: number; lead_days_max: number; cities: { name_ar: string } | { name_ar: string }[] | null };
  return {
    id: p.id, supplierId: p.supplier_id, name: p.name, categoryId: p.category_id, status: p.status, basePrice: num(p.base_price),
    partnerPrice: num(p.partner_price), priceType: p.price_type, coverUrl: imgs[0] ? supplierMediaUrl(imgs[0].path) : null,
    benefit: (benefit as Benefit | null) ?? null, badgeNote: p.badge_note, updatedAt: p.updated_at,
    brand: p.brand, description: p.description, specs: (p.specs ?? []) as Spec[], videoUrl: p.video_url, showNegotiable: p.show_negotiable,
    pricesIncludeVat: p.prices_include_vat, minOrderQty: p.min_order_qty, quantity: own?.quantity ?? null, stockStatus: own?.stock_status ?? null,
    offerValidUntil: p.offer_valid_until, installationAvailable: p.installation_available, excludedCityIds: p.excluded_city_ids ?? [],
    warranty: p.warranty, saleTerms: p.sale_terms, returnPolicy: p.return_policy, reviewNote: p.review_note,
    images: imgs.map((i) => ({ path: i.path, url: supplierMediaUrl(i.path) })),
    variants: ((p.product_variants ?? []) as RawVariant[]).sort((a, b) => a.sort_order - b.sort_order).map((v) => {
      const s = inv.find((i) => i.variant_id === v.id);
      return { id: v.id, name: v.name, sku: v.sku, basePrice: num(v.base_price), partnerPrice: num(v.partner_price),
        quantity: s?.quantity ?? null, stockStatus: s?.stock_status ?? null };
    }),
    offers: ((p.partner_offers ?? []) as RawOffer[]).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((o) => ({
      id: o.id, kind: o.kind, value: num(o.value), valueKind: o.value_kind, minQty: o.min_qty, startsAt: o.starts_at, endsAt: o.ends_at,
      active: o.active, adminFlag: o.admin_flag, adminNote: o.admin_note,
    })),
    missing: (missing as string[] | null) ?? [],
    areas: ((areas ?? []) as RawArea[]).map((a) => {
      const c = Array.isArray(a.cities) ? a.cities[0] : a.cities;
      const sr = shipping.find((s) => s.cityId === a.city_id), ir = installation.find((s) => s.cityId === a.city_id);
      return {
        cityId: a.city_id, name: c?.name_ar ?? String(a.city_id), deliveryAvailable: a.delivery_available, deliveryFee: sr?.fee ?? Number(a.delivery_fee),
        installationAvailable: a.installation_available && (ir?.available ?? true), installationFee: ir?.fee ?? Number(a.installation_fee),
        leadDaysMin: sr?.leadDaysMin ?? a.lead_days_min, leadDaysMax: sr?.leadDaysMax ?? a.lead_days_max,
      };
    }),
    shipping, installation,
  };
}
