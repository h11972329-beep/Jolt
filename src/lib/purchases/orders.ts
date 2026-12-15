// Shapes of the order RPCs (0044) and what each side may do next. Pure: no server or browser APIs.
import type { PaymentMethod } from "@/lib/purchases/payments";

export const ORDER_STATUSES = ["new", "awaiting_supplier", "confirmed", "awaiting_payment", "paid", "preparing", "shipped",
  "out_for_delivery", "delivered", "completed", "cancelled", "returned"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PaymentState = "unpaid" | "proof_sent" | "deposit_paid" | "paid";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: "جديد", awaiting_supplier: "بانتظار تأكيد المورد", confirmed: "مؤكد", awaiting_payment: "بانتظار الدفع", paid: "مدفوع",
  preparing: "قيد التجهيز", shipped: "تم الشحن", out_for_delivery: "في الطريق إليك", delivered: "تم التسليم", completed: "مكتمل",
  cancelled: "ملغي", returned: "مُرجع",
};
export const PAYMENT_STATE_LABEL: Record<PaymentState, string> = {
  unpaid: "غير مدفوع", proof_sent: "بانتظار تأكيد المورد للدفع", deposit_paid: "تم دفع العربون", paid: "مدفوع بالكامل",
};
export const STATUS_TONE: Record<OrderStatus, "blue" | "amber" | "green" | "gray" | "red"> = {
  new: "blue", awaiting_supplier: "amber", confirmed: "blue", awaiting_payment: "amber", paid: "green", preparing: "blue",
  shipped: "blue", out_for_delivery: "blue", delivered: "green", completed: "green", cancelled: "gray", returned: "red",
};

export type OrderRow = {
  id: string; reference: string; productName: string; variantName: string | null; quantity: number; total: number; status: OrderStatus;
  paymentState: PaymentState; paymentMethod: PaymentMethod; needsOwnerApproval: boolean; createdAt: string; supplierName: string;
  ownerName: string; city: string; coverUrl: string | null;
};
export type OrderEvent = { at: string; actor: "owner" | "supplier" | "system"; status: OrderStatus; paymentState: PaymentState; note: string | null };
export type OrderView = OrderRow & {
  role: "owner" | "supplier" | "admin"; productId: string; withDelivery: boolean; withInstallation: boolean; address: string; note: string | null;
  unitPrice: number; itemsTotal: number; discountTotal: number; deliveryFee: number; installationFee: number; vatRate: number; vatAmount: number;
  depositPct: number | null; depositAmount: number | null; dueOnDelivery: number; etaFrom: string | null; etaTo: string | null;
  warranty: string | null; saleTerms: string | null; returnPolicy: string | null; cancelReason: string | null; supplierPhone: string | null;
  inquiryId: string | null; quoteId: string | null; payout: { iban: string | null; beneficiary: string | null; bankName: string | null; paymentLink: string | null };
  receipts: { path: string; url: string | null }[]; events: OrderEvent[];
};

type Raw = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
const n = (v: unknown) => Number(v ?? 0);
const opt = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function toOrderRow(raw: unknown, url: (p: string) => string): OrderRow {
  const r = raw as Raw;
  return {
    id: String(r.id), reference: String(r.reference ?? ""), productName: String(r.product_name ?? ""), variantName: s(r.variant_name),
    quantity: n(r.quantity), total: n(r.total), status: r.status as OrderStatus, paymentState: r.payment_state as PaymentState,
    paymentMethod: r.payment_method as PaymentMethod, needsOwnerApproval: !!r.needs_owner_approval, createdAt: String(r.created_at ?? ""),
    supplierName: String(r.supplier_name ?? ""), ownerName: String(r.owner_name ?? ""), city: String(r.city ?? ""),
    coverUrl: s(r.cover_path) ? url(String(r.cover_path)) : null,
  };
}

export function toOrderView(raw: unknown, url: (p: string) => string, signed: Record<string, string>): OrderView {
  const r = raw as Raw;
  const p = (r.payout ?? {}) as Raw;
  return {
    ...toOrderRow(raw, url),
    role: r.role as OrderView["role"], productId: String(r.product_id ?? ""), withDelivery: !!r.with_delivery, withInstallation: !!r.with_installation,
    address: String(r.address ?? ""), note: s(r.note), unitPrice: n(r.unit_price), itemsTotal: n(r.items_total), discountTotal: n(r.discount_total),
    deliveryFee: n(r.delivery_fee), installationFee: n(r.installation_fee), vatRate: n(r.vat_rate), vatAmount: n(r.vat_amount),
    depositPct: opt(r.deposit_pct), depositAmount: opt(r.deposit_amount), dueOnDelivery: n(r.due_on_delivery),
    etaFrom: s(r.eta_from), etaTo: s(r.eta_to), warranty: s(r.warranty), saleTerms: s(r.sale_terms), returnPolicy: s(r.return_policy),
    cancelReason: s(r.cancel_reason), supplierPhone: s(r.supplier_phone), inquiryId: s(r.inquiry_id), quoteId: s(r.quote_id),
    payout: { iban: s(p.iban), beneficiary: s(p.beneficiary), bankName: s(p.bank_name), paymentLink: s(p.payment_link) },
    receipts: ((r.receipts ?? []) as string[]).map((path) => ({ path, url: signed[path] ?? null })),
    events: ((r.events ?? []) as Raw[]).map((e) => ({ at: String(e.at), actor: e.actor as OrderEvent["actor"], status: e.status as OrderStatus,
      paymentState: e.payment_state as PaymentState, note: s(e.note) })),
  };
}

const CLOSED: OrderStatus[] = ["completed", "cancelled", "returned"];
const SHIPPED: OrderStatus[] = ["shipped", "out_for_delivery", "delivered"];
const FORWARD: OrderStatus[] = ["preparing", "shipped", "out_for_delivery", "delivered"];
const money = (v: OrderView) => v.paymentState === "deposit_paid" || v.paymentState === "paid";

/** What the owner can do now; the database checks the same rules. */
export function ownerActions(v: OrderView) {
  const owner = v.role === "owner";
  return {
    acceptChanges: owner && v.status === "awaiting_supplier" && v.needsOwnerApproval,
    pay: owner && v.status === "awaiting_payment" && (v.paymentState === "unpaid" || v.paymentState === "proof_sent"),
    // A transfer needs its receipt (a deposit without the supplier's payment link is a transfer), and so does any
    // report after the first.
    receiptRequired: v.paymentMethod === "bank_transfer" || v.paymentState === "proof_sent"
      || (v.paymentMethod === "deposit" && !v.payout.paymentLink),
    cancel: owner && (v.status === "awaiting_supplier" || v.status === "awaiting_payment") && !money(v),
    confirmReceipt: owner && v.status === "delivered" && v.paymentState === "paid",
    waitingPayment: owner && v.status === "delivered" && v.paymentState !== "paid",
  };
}

/** What the supplier can do now; the database checks the same rules. */
export function supplierActions(v: OrderView) {
  const sup = v.role === "supplier";
  const at = FORWARD.indexOf(v.status);
  const advance = !sup ? [] : v.status === "paid" ? FORWARD : at >= 0 && v.status !== "delivered" ? FORWARD.slice(at + 1) : [];
  const dueLater = (v.paymentMethod === "cash_on_delivery" || v.paymentMethod === "deposit") && (v.paymentState === "unpaid" || v.paymentState === "deposit_paid");
  return {
    confirm: sup && v.status === "awaiting_supplier" && !v.needsOwnerApproval,
    confirmPayment: sup && ((v.status === "awaiting_payment" && (v.paymentState === "unpaid" || v.paymentState === "proof_sent"))
      || ([...FORWARD].includes(v.status) && dueLater)),
    advance,
    cancel: (!sup || CLOSED.includes(v.status) ? [] : money(v) ? ["cancelled", "returned"] : SHIPPED.includes(v.status) ? [] : ["cancelled"]) as ("cancelled" | "returned")[],
  };
}
