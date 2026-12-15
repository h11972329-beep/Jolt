// Owner-facing shapes of the catalogue RPCs (0041). Pure: no server or browser APIs.
import { formatSAR } from "@/lib/money";
import { offerText } from "@/lib/supplier/offer-text";
import type { Benefit } from "@/lib/supplier/products.server";
import type { OfferKind, PriceType, StockStatus } from "@/lib/supplier/product-schemas";

export type { Benefit };
type Url = (path: string) => string;
type Raw = Record<string, unknown>;

export type CatalogueCard = {
  id: string; name: string; brand: string | null; supplierName: string; coverUrl: string | null; priceType: PriceType;
  negotiable: boolean; subPrice: number | null; basePrice: number | null; strike: boolean; stock: StockStatus | null;
  deliveryFee: number | null; freeDelivery: boolean; badge: boolean; savingText: string | null;
};

export type PartnerCity = {
  id: number; name: string; deliveryAvailable: boolean; deliveryFee: number; installationAvailable: boolean; installationFee: number;
  leadMin: number; leadMax: number;
};

export type PartnerProduct = {
  id: string; name: string; brand: string | null; category: string | null; description: string | null; specs: { label: string; value: string }[];
  videoUrl: string | null; basePrice: number | null; partnerPrice: number | null; priceType: PriceType; negotiable: boolean; minQty: number;
  warranty: string | null; saleTerms: string | null; returnPolicy: string | null; validUntil: string | null; images: string[];
  variants: { id: string; name: string; basePrice: number | null; partnerPrice: number | null; stock: StockStatus | null; quantity: number | null }[];
  stock: { status: StockStatus | null; quantity: number | null } | null; offers: string[]; city: PartnerCity | null;
  freeDelivery: boolean; freeInstallation: boolean; vatNote: string;
  supplier: { tradeName: string; logoUrl: string | null; mainCity: string | null; about: string | null };
  benefit: Benefit | null; buyable: boolean; methods: string[]; canNegotiate: boolean; negotiationId: string | null; raw: Raw;
};

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** «وفّر 800 ر.س (16%)», «وفّر حتى …», or the free-delivery labels; null when there is nothing real to say. */
export function savingText(b: Benefit | null): string | null {
  if (!b || !b.badge || b.blocked || b.expired) return null;
  if (b.saving_amount) return `${b.up_to ? "وفّر حتى" : "وفّر"} ${formatSAR(b.saving_amount)}${b.saving_pct ? ` (${b.saving_pct}%)` : ""}`;
  if (b.quantity) return `وفّر ${formatSAR(b.quantity.saving_amount)} للقطعة عند شراء ${b.quantity.min_qty} فأكثر`;
  return b.labels.length ? b.labels.join(" · ") : null;
}

export function toCard(row: unknown, url: Url): CatalogueCard {
  const r = row as Raw;
  const benefit = (r.benefit ?? null) as Benefit | null;
  const subPrice = num(r.sub_price);
  const basePrice = num(r.base_price);
  const badge = !!benefit?.badge && !benefit.blocked && !benefit.expired;
  return {
    id: String(r.id), name: String(r.name), brand: str(r.brand), supplierName: String(r.supplier_name ?? ""),
    coverUrl: str(r.cover_path) ? url(String(r.cover_path)) : null, priceType: r.price_type as PriceType,
    negotiable: !!r.show_negotiable, subPrice, basePrice,
    strike: badge && (benefit?.saving_amount ?? 0) > 0 && basePrice !== null && subPrice !== null && basePrice > subPrice,
    stock: (r.stock_status ?? null) as StockStatus | null, deliveryFee: num(r.delivery_fee), freeDelivery: !!r.free_delivery,
    badge, savingText: savingText(benefit),
  };
}

const VAT = { included: "الأسعار شاملة ضريبة القيمة المضافة", added: "تُضاف ضريبة القيمة المضافة 15% عند الطلب", none: "المورد غير مسجّل في ضريبة القيمة المضافة" };

export function toPartnerProduct(raw: unknown, city: number, url: Url): PartnerProduct {
  const r = raw as Raw;
  const p = (r.product ?? {}) as Raw;
  const s = (r.supplier ?? {}) as Raw;
  const offers = ((r.offers ?? []) as Raw[]);
  const kinds = offers.map((o) => o.kind as OfferKind);
  const c = ((r.cities ?? []) as Raw[]).find((x) => Number(x.city_id) === city);
  return {
    id: String(p.id), name: String(p.name ?? ""), brand: str(p.brand), category: str(p.category), description: str(p.description),
    specs: ((p.specs ?? []) as { label: string; value: string }[]), videoUrl: str(p.video_url),
    basePrice: num(p.base_price), partnerPrice: num(p.partner_price), priceType: p.price_type as PriceType, negotiable: !!p.show_negotiable,
    minQty: Number(p.min_order_qty ?? 1), warranty: str(p.warranty), saleTerms: str(p.sale_terms), returnPolicy: str(p.return_policy),
    validUntil: str(p.offer_valid_until), images: ((r.images ?? []) as string[]).map(url),
    variants: ((r.variants ?? []) as Raw[]).map((v) => ({ id: String(v.id), name: String(v.name), basePrice: num(v.base_price),
      partnerPrice: num(v.partner_price), stock: (v.stock_status ?? null) as StockStatus | null, quantity: num(v.quantity) })),
    stock: r.stock ? { status: ((r.stock as Raw).status ?? null) as StockStatus | null, quantity: num((r.stock as Raw).quantity) } : null,
    offers: offers.map((o) => offerText({ kind: o.kind as OfferKind, value: num(o.value), valueKind: (o.value_kind ?? null) as "percent" | "amount" | null, minQty: num(o.min_qty) })),
    city: c ? { id: city, name: String(c.name_ar), deliveryAvailable: !!c.delivery_available, deliveryFee: Number(c.delivery_fee ?? 0),
      installationAvailable: !!c.installation_available, installationFee: Number(c.installation_fee ?? 0),
      leadMin: Number(c.lead_days_min ?? 0), leadMax: Number(c.lead_days_max ?? 0) } : null,
    freeDelivery: kinds.includes("free_delivery"), freeInstallation: kinds.includes("free_installation"),
    vatNote: !s.vat_registered ? VAT.none : p.prices_include_vat ? VAT.included : VAT.added,
    supplier: { tradeName: String(s.trade_name ?? ""), logoUrl: str(s.logo_path) ? url(String(s.logo_path)) : null,
      mainCity: str(s.main_city), about: str(s.about) },
    benefit: (r.benefit ?? null) as Benefit | null, buyable: false, methods: [], canNegotiate: false, negotiationId: null, raw: r,
  };
}
