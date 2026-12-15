// The checkout's shapes: the database quote (quote_order) in camelCase. Pure: no server or browser APIs.
import { z } from "zod";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/purchases/payments";

export type Reason = "price_from" | "stock" | "terms_expired" | "cash_on_delivery";
export const REASON_LABEL: Record<Reason, string> = {
  price_from: "السعر يبدأ من، ويحدد المورد السعر النهائي",
  stock: "التوفر أو الكمية تحتاج تأكيد المورد",
  terms_expired: "انتهت مدة أسعار الشريك، والسعر المعروض هو السعر العادي",
  cash_on_delivery: "الدفع عند الاستلام يحتاج موافقة المورد",
};

export type Quote = {
  unitPrice: number; itemsTotal: number; discountTotal: number; deliveryFee: number; installationFee: number; vatRate: number; vatAmount: number;
  total: number; depositPct: number | null; depositAmount: number | null; dueOnDelivery: number; etaFrom: string; etaTo: string;
  needsConfirmation: boolean; reasons: Reason[]; methods: PaymentMethod[];
};

type Raw = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
const opt = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function toQuote(raw: unknown): Quote {
  const r = raw as Raw;
  return {
    unitPrice: n(r.unit_price), itemsTotal: n(r.items_total), discountTotal: n(r.discount_total), deliveryFee: n(r.delivery_fee),
    installationFee: n(r.installation_fee), vatRate: n(r.vat_rate), vatAmount: n(r.vat_amount), total: n(r.total),
    depositPct: opt(r.deposit_pct), depositAmount: opt(r.deposit_amount), dueOnDelivery: n(r.due_on_delivery),
    etaFrom: String(r.eta_from ?? ""), etaTo: String(r.eta_to ?? ""), needsConfirmation: !!r.needs_confirmation,
    reasons: ((r.reasons ?? []) as Reason[]), methods: ((r.methods ?? []) as PaymentMethod[]),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const quoteArgsSchema = z.object({
  product: z.string().regex(UUID), city: z.number().int().positive(), variant: z.string().regex(UUID).nullable(),
  quantity: z.number().int(), delivery: z.boolean(), installation: z.boolean(), method: z.enum(PAYMENT_METHODS),
});
export type QuoteArgs = z.infer<typeof quoteArgsSchema>;
export type QuoteResult = { ok: true; quote: Quote } | { ok: false; message: string };
export type PlaceState = { ok: boolean; message?: string; quote?: Quote };
