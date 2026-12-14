import { z } from "zod";
import { toHalalas } from "@/lib/money";
import { digits, run, str, type Parsed } from "@/lib/onboarding/schemas";

const trimmed = (v: unknown) => str(v).trim();
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v !== "" ? [v] : []);
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const validDate = (v: string) => DATE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
export const PARTNER_BELOW = "سعر المشترك يجب أن يكون أقل من السعر الأساسي";
export const PRICE_MSG = "أدخل السعر بالريال، مثل 4500";
export const STOCK = ["in_stock", "low", "out", "on_order"] as const;
export type StockStatus = (typeof STOCK)[number];
export const STOCK_LABEL: Record<StockStatus, string> = { in_stock: "متوفر", low: "كمية محدودة", out: "غير متوفر", on_order: "حسب الطلب" };
export const PRICE_TYPES = ["fixed", "from", "negotiable"] as const;
export type PriceType = (typeof PRICE_TYPES)[number];
export const PRICE_TYPE_LABEL: Record<PriceType, string> = { fixed: "ثابت", from: "يبدأ من", negotiable: "قابل للتفاوض" };

/** Riyals → halalas; "" → null; undefined on a bad amount. */
function priceOf(v: unknown): number | null | undefined {
  const raw = digits(v);
  if (raw === "") return null;
  try {
    const h = toHalalas(raw);
    return h > 0 && h <= 1000000000 ? h : undefined;
  } catch {
    return undefined;
  }
}
const price = z.unknown().transform((v, ctx) => {
  const p = priceOf(v);
  if (p === undefined) {
    ctx.addIssue({ code: "custom", message: PRICE_MSG });
    return z.NEVER;
  }
  return p;
});
/** "" is allowed (a draft); otherwise min–max characters. */
const optLen = (min: number, max: number, msg: string) =>
  z.preprocess(trimmed, z.string().refine((v) => v === "" || (v.length >= min && v.length <= max), msg)).transform((v) => (v === "" ? null : v));
const optInt = (min: number, msg: string) =>
  z.preprocess(digits, z.string().refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= 10000000), msg))
    .transform((v) => (v === "" ? null : Number(v)));

export type Spec = { label: string; value: string };
export type ProductData = {
  name: string; categoryId: number | null; brand: string | null; description: string | null; specs: Spec[]; videoUrl: string | null;
  basePrice: number | null; partnerPrice: number | null; priceType: PriceType; showNegotiable: boolean; pricesIncludeVat: boolean;
  minOrderQty: number; quantity: number | null; stockStatus: StockStatus | null; offerValidUntil: string | null;
  installationAvailable: boolean; excludedCityIds: number[]; warranty: string | null; saleTerms: string | null; returnPolicy: string | null;
};
type ProductField = "name" | "category" | "brand" | "description" | "specs" | "video_url" | "base_price" | "partner_price" | "price_type"
  | "min_order_qty" | "quantity" | "stock_status" | "offer_valid_until" | "warranty" | "sale_terms" | "return_policy";

/**
 * The product form. A draft needs only a name; every other field is checked for shape when given, and completeness is
 * the database's publish check (product_missing, 0039). Cities: hidden `area` lists the store's cities, ticked `serve` keeps them.
 */
export function parseProduct(raw: Record<string, unknown>): Parsed<ProductField, ProductData> {
  const schema = z.object({
    name: z.preprocess(trimmed, z.string().min(3, "اكتب اسم المنتج (3–120 حرفاً)").max(120, "اكتب اسم المنتج (3–120 حرفاً)")),
    category: z.preprocess(digits, z.string().refine((v) => v === "" || /^[1-9]\d*$/.test(v), "اختر القسم")).transform((v) => (v === "" ? null : Number(v))),
    brand: optLen(1, 60, "العلامة التجارية 60 حرفاً كحد أقصى"),
    description: optLen(20, 4000, "الوصف من 20 إلى 4000 حرف"),
    specs: z.preprocess(str, z.string()).transform((v, ctx) => {
      const lines = v.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length > 30) {
        ctx.addIssue({ code: "custom", message: "المواصفات 30 سطراً كحد أقصى" });
        return z.NEVER;
      }
      const out: Spec[] = [];
      for (const l of lines) {
        const i = l.search(/[:：]/);
        const label = i > 0 ? l.slice(0, i).trim() : "", value = i > 0 ? l.slice(i + 1).trim() : "";
        if (!label || !value || label.length > 60 || value.length > 200) {
          ctx.addIssue({ code: "custom", message: "اكتب كل مواصفة بالشكل «الاسم: القيمة»" });
          return z.NEVER;
        }
        out.push({ label, value });
      }
      return out;
    }),
    video_url: z.preprocess(trimmed, z.string().refine((v) => v === "" || (v.length <= 300 && /^https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\//.test(v)),
      "رابط الفيديو من YouTube أو Vimeo ويبدأ بـ https")).transform((v) => (v === "" ? null : v)),
    base_price: price,
    partner_price: price,
    price_type: z.preprocess((v) => str(v) || "fixed", z.enum(PRICE_TYPES, { message: "اختر نوع السعر" })),
    min_order_qty: z.preprocess((v) => digits(v) || "1", z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 100000, "أقل كمية للطلب 1 أو أكثر")).transform(Number),
    quantity: optInt(0, "الكمية رقم صحيح 0 أو أكثر"),
    stock_status: z.preprocess(str, z.string().refine((v) => v === "" || (STOCK as readonly string[]).includes(v), "اختر حالة المخزون"))
      .transform((v) => (v === "" ? null : (v as StockStatus))),
    offer_valid_until: z.preprocess(digits, z.string().refine((v) => v === "" || validDate(v), "اختر تاريخاً صحيحاً")).transform((v) => (v === "" ? null : v)),
    warranty: optLen(2, 500, "اكتب الضمان، أو «بدون ضمان»"),
    sale_terms: optLen(10, 3000, "اكتب شروط البيع (10–3000 حرف)"),
    return_policy: optLen(10, 3000, "اكتب سياسة الاسترجاع والاستبدال (10–3000 حرف)"),
  }).superRefine((d, ctx) => {
    if (d.partner_price !== null && d.base_price !== null && d.partner_price >= d.base_price) {
      ctx.addIssue({ code: "custom", path: ["partner_price"], message: PARTNER_BELOW });
    }
  });
  const r = run<ProductField, z.infer<typeof schema>>(schema, raw);
  if (!r.ok) return r;
  const d = r.data;
  const serve = new Set(list(raw.serve));
  return { ok: true, data: {
    name: d.name, categoryId: d.category, brand: d.brand, description: d.description, specs: d.specs, videoUrl: d.video_url,
    basePrice: d.base_price, partnerPrice: d.partner_price, priceType: d.price_type,
    showNegotiable: d.price_type === "negotiable" || !!raw.show_negotiable, pricesIncludeVat: !!raw.prices_include_vat,
    minOrderQty: d.min_order_qty, quantity: d.quantity, stockStatus: d.stock_status, offerValidUntil: d.offer_valid_until,
    installationAvailable: !!raw.installation_available,
    excludedCityIds: list(raw.area).filter((a) => !serve.has(a)).map(Number).filter((n) => Number.isInteger(n) && n > 0),
    warranty: d.warranty, saleTerms: d.sale_terms, returnPolicy: d.return_policy,
  } };
}

export type VariantData = {
  id: string | null; name: string; sku: string | null; basePrice: number | null; partnerPrice: number | null;
  quantity: number | null; stockStatus: StockStatus | null;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `rows` is the variants editor's JSON. Each variant's effective prices (own, else the product's) keep partner < base. */
export function parseVariants(raw: Record<string, unknown>, productBase: number | null, productPartner: number | null = null): Parsed<"rows", VariantData[]> {
  const fail = (m: string) => ({ ok: false as const, errors: { rows: m } });
  let rows: unknown;
  try {
    rows = JSON.parse(str(raw.rows) || "[]");
  } catch {
    return fail("تعذر قراءة الخيارات");
  }
  if (!Array.isArray(rows)) return fail("تعذر قراءة الخيارات");
  if (rows.length > 30) return fail("الحد الأقصى 30 خياراً");
  const out: VariantData[] = [];
  for (const r of rows as Record<string, unknown>[]) {
    const name = trimmed(r.name);
    if (!name || name.length > 80) return fail("اكتب اسماً لكل خيار");
    const basePrice = priceOf(r.base_price), partnerPrice = priceOf(r.partner_price);
    if (basePrice === undefined || partnerPrice === undefined) return fail(`«${name}»: ${PRICE_MSG}`);
    const b = basePrice ?? productBase, p = partnerPrice ?? productPartner;
    if (b !== null && p !== null && p >= b) return fail(`«${name}»: ${PARTNER_BELOW}`);
    const q = digits(r.quantity);
    if (q !== "" && (!/^\d+$/.test(q) || Number(q) > 10000000)) return fail(`«${name}»: الكمية رقم صحيح 0 أو أكثر`);
    const s = str(r.stock_status);
    if (s !== "" && !(STOCK as readonly string[]).includes(s)) return fail(`«${name}»: اختر حالة المخزون`);
    const sku = trimmed(r.sku);
    out.push({ id: UUID.test(str(r.id)) ? str(r.id) : null, name, sku: sku ? sku.slice(0, 60) : null, basePrice, partnerPrice,
      quantity: q === "" ? null : Number(q), stockStatus: s === "" ? null : (s as StockStatus) });
  }
  return { ok: true, data: out };
}

export const OFFER_KINDS = ["percent", "amount", "special_price", "free_delivery", "free_installation", "quantity"] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];
export const OFFER_LABEL: Record<OfferKind, string> = {
  percent: "خصم بنسبة", amount: "خصم بمبلغ", special_price: "سعر خاص", free_delivery: "توصيل مجاني",
  free_installation: "تركيب مجاني", quantity: "خصم الكمية",
};
export type OfferData = {
  kind: OfferKind; value: number | null; valueKind: "percent" | "amount" | null; minQty: number | null;
  startsAt: string | null; endsAt: string | null;
};

/** Dates are Riyadh days: an offer starts at the start of its first day and ends at the end of its last. */
export function parseOffer(raw: Record<string, unknown>): Parsed<"kind" | "value" | "min_qty" | "starts_at" | "ends_at", OfferData> {
  const fail = (k: "kind" | "value" | "min_qty" | "starts_at" | "ends_at", m: string) => ({ ok: false as const, errors: { [k]: m } });
  const kind = str(raw.kind) as OfferKind;
  if (!OFFER_KINDS.includes(kind)) return fail("kind", "اختر نوع العرض");
  const starts = digits(raw.starts_at), ends = digits(raw.ends_at);
  if (starts !== "" && !validDate(starts)) return fail("starts_at", "اختر تاريخاً صحيحاً");
  if (ends !== "" && !validDate(ends)) return fail("ends_at", "اختر تاريخاً صحيحاً");
  const valueKind = kind === "quantity" ? (str(raw.value_kind) === "amount" ? "amount" : "percent") : null;
  const pct = kind === "percent" || valueKind === "percent";
  let value: number | null = null;
  if (kind !== "free_delivery" && kind !== "free_installation") {
    const v = digits(raw.value);
    if (pct) {
      if (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 90) return fail("value", "النسبة من 1 إلى 90");
      value = Number(v);
    } else {
      const p = priceOf(v);
      if (!p) return fail("value", PRICE_MSG);
      value = p;
    }
  }
  let minQty: number | null = null;
  if (kind === "quantity") {
    const m = digits(raw.min_qty);
    if (!/^\d+$/.test(m) || Number(m) < 2 || Number(m) > 100000) return fail("min_qty", "الكمية 2 أو أكثر");
    minQty = Number(m);
  }
  if ((kind === "percent" || kind === "amount" || kind === "special_price") && ends === "") return fail("ends_at", "حدد تاريخ انتهاء العرض");
  if (starts !== "" && ends !== "" && ends < starts) return fail("ends_at", "ينتهي العرض بعد بدايته");
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  if (ends !== "" && ends < today) return fail("ends_at", "اختر تاريخ انتهاء في المستقبل");
  return { ok: true, data: {
    kind, value, valueKind, minQty,
    startsAt: starts && starts > today ? `${starts}T00:00:00+03:00` : null,
    endsAt: ends ? `${ends}T23:59:59+03:00` : null,
  } };
}
