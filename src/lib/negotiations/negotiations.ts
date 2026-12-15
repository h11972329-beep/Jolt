// Shapes of the negotiation RPCs (0046) and what each side may do next. Pure: no server or browser APIs.
import { z } from "zod";

export const NEGOTIATION_STATUSES = ["open", "agreed", "declined", "withdrawn", "expired", "ordered", "quote_expired"] as const;
export type NegotiationStatus = (typeof NEGOTIATION_STATUSES)[number];
export type Side = "owner" | "supplier";

export const NEGOTIATION_STATUS_LABEL: Record<NegotiationStatus, string> = {
  open: "قيد التفاوض", agreed: "تم الاتفاق", declined: "مرفوض", withdrawn: "انسحب أحد الطرفين", expired: "انتهت المهلة",
  ordered: "تم الشراء", quote_expired: "انتهت صلاحية العرض",
};
export const NEGOTIATION_STATUS_TONE: Record<NegotiationStatus, "blue" | "amber" | "green" | "gray" | "red"> = {
  open: "amber", agreed: "green", declined: "red", withdrawn: "gray", expired: "gray", ordered: "green", quote_expired: "gray",
};

export type Offer = {
  actor: Side; quantity: number; unitPrice: number; deliveryFee: number | null; installationFee: number | null;
  leadMin: number | null; leadMax: number | null; validDays: number | null; note: string | null; at: string;
};
export type Quote = {
  id: string; status: "active" | "ordered" | "expired"; validUntil: string; quantity: number; unitPrice: number; itemsTotal: number;
  discountTotal: number; deliveryFee: number; installationFee: number; vatRate: number; vatAmount: number; total: number;
  leadMin: number; leadMax: number; warranty: string | null; saleTerms: string | null; returnPolicy: string | null; orderId: string | null;
};
export type NegotiationRow = {
  id: string; reference: string; productId: string; productName: string; status: NegotiationStatus; turn: Side; role: Side;
  quantity: number; unitPrice: number; lastOfferAt: string; supplierName: string; ownerName: string; city: string; coverUrl: string | null;
};
export type NegotiationView = Omit<NegotiationRow, "role" | "unitPrice"> & {
  role: Side | "admin"; variantName: string | null; withDelivery: boolean; withInstallation: boolean; minQty: number;
  inquiryId: string | null; endReason: string | null; orderId: string | null; offers: Offer[]; quote: Quote | null;
  base: { deliveryFee: number | null; installationFee: number | null; leadMin: number | null; leadMax: number | null };
};

export type NegotiationFilter = "all" | "my_turn" | "their_turn" | "ended";
export type QuoteTerms = {
  total: number; depositPct: number | null; depositAmount: number | null; dueOnDelivery: number; methods: string[];
  etaFrom: string; etaTo: string; validUntil: string;
};
export type QuoteTermsResult = { ok: true; terms: QuoteTerms } | { ok: false; message: string };

type Raw = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
const n = (v: unknown) => Number(v ?? 0);
const opt = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function toNegotiationRow(raw: unknown, url: (p: string) => string): NegotiationRow {
  const r = raw as Raw;
  return {
    id: String(r.id), reference: String(r.reference ?? ""), productId: String(r.product_id ?? ""), productName: String(r.product_name ?? ""),
    status: r.status as NegotiationStatus, turn: r.turn as Side, role: (r.role === "supplier" ? "supplier" : "owner"),
    quantity: n(r.quantity), unitPrice: n(r.unit_price), lastOfferAt: String(r.last_offer_at ?? ""),
    supplierName: String(r.supplier_name ?? ""), ownerName: String(r.owner_name ?? ""), city: String(r.city ?? ""),
    coverUrl: s(r.cover_path) ? url(String(r.cover_path)) : null,
  };
}

const toQuote = (q: Raw): Quote => ({
  id: String(q.id), status: q.status as Quote["status"], validUntil: String(q.valid_until), quantity: n(q.quantity), unitPrice: n(q.unit_price),
  itemsTotal: n(q.items_total), discountTotal: n(q.discount_total), deliveryFee: n(q.delivery_fee), installationFee: n(q.installation_fee),
  vatRate: n(q.vat_rate), vatAmount: n(q.vat_amount), total: n(q.total), leadMin: n(q.lead_days_min), leadMax: n(q.lead_days_max),
  warranty: s(q.warranty), saleTerms: s(q.sale_terms), returnPolicy: s(q.return_policy), orderId: s(q.order_id),
});

export function toNegotiationView(raw: unknown, url: (p: string) => string): NegotiationView {
  const r = raw as Raw;
  const { role: _role, unitPrice: _unit, ...row } = toNegotiationRow(raw, url);
  void _role; void _unit;
  return {
    ...row, role: r.role as NegotiationView["role"], variantName: s(r.variant_name), withDelivery: !!r.with_delivery,
    withInstallation: !!r.with_installation, minQty: n(r.min_qty) || 1, inquiryId: s(r.inquiry_id), endReason: s(r.end_reason),
    orderId: s(r.order_id),
    offers: ((r.offers ?? []) as Raw[]).map((o) => ({
      actor: o.actor as Side, quantity: n(o.quantity), unitPrice: n(o.unit_price), deliveryFee: opt(o.delivery_fee),
      installationFee: opt(o.installation_fee), leadMin: opt(o.lead_days_min), leadMax: opt(o.lead_days_max), validDays: opt(o.valid_days),
      note: s(o.note), at: String(o.created_at ?? ""),
    })),
    quote: r.quote ? toQuote(r.quote as Raw) : null,
    base: { deliveryFee: opt(r.base_delivery_fee), installationFee: opt(r.base_installation_fee), leadMin: opt(r.base_lead_min), leadMax: opt(r.base_lead_max) },
  };
}

export const quoteUsable = (q: Quote | null, now = Date.now()) => !!q && q.status === "active" && new Date(q.validUntil).getTime() > now;

/** What the caller may do now: answer on their turn, withdraw while open, buy an agreed, live quote (owner). */
export function negotiationActions(v: NegotiationView, now = Date.now()) {
  const open = v.status === "open" && v.role !== "admin";
  const mine = open && v.turn === v.role;
  return { counter: mine, accept: mine, decline: mine, withdraw: open, buy: v.role === "owner" && v.status === "agreed" && quoteUsable(v.quote, now) };
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const riyalsIn = (v: string) => Math.round(Number(v.replace(/,/g, "")) * 100);
const RIYALS = /^\d{1,7}(\.\d{1,2})?$/;
const price = z.unknown().optional().transform(text)
  .refine((v) => RIYALS.test(v.replace(/,/g, "")) && riyalsIn(v) > 0, "PRICE_INVALID").transform(riyalsIn);
const fee = z.unknown().optional().transform(text).refine((v) => v === "" || RIYALS.test(v.replace(/,/g, "")), "AMOUNT_INVALID")
  .transform((v) => (v === "" ? null : riyalsIn(v)));
const int = (min: number, max: number, code: string) => z.unknown().optional().transform(text)
  .refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), code)
  .transform((v) => (v === "" ? null : Number(v)));
const quantity = z.unknown().optional().transform(text).refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10000, "QTY_INVALID")
  .transform(Number);
const note = z.unknown().optional().transform(text).refine((v) => v.length <= 500, "NOTE_TOO_LONG").transform((v) => v || null);
const clean = <T extends Record<string, unknown>>(v: T) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)) as { [K in keyof T]: Exclude<T[K], null> };

/** The owner's offer: a unit price in riyals (to halalas), the quantity and a note. */
export const ownerOfferSchema = z.object({ unit_price: price, quantity, note }).transform(clean);

/** The supplier's counter-offer: adds fees (riyals), delivery days and the quote's validity (default 3 days). */
export const supplierOfferSchema = z.object({
  unit_price: price, quantity, note, delivery_fee: fee, installation_fee: fee,
  lead_days_min: int(0, 120, "LEAD_DAYS_INVALID"), lead_days_max: int(0, 120, "LEAD_DAYS_INVALID"),
  valid_days: int(1, 30, "VALIDITY_INVALID").transform((v) => v ?? 3),
}).superRefine((v, ctx) => {
  if ((v.lead_days_min === null) !== (v.lead_days_max === null)
      || (v.lead_days_min !== null && v.lead_days_max !== null && v.lead_days_min > v.lead_days_max)) {
    ctx.addIssue({ code: "custom", path: ["lead_days_max"], message: "LEAD_DAYS_INVALID" });
  }
}).transform(clean);
