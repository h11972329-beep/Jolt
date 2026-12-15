import { expect, test } from "vitest";
import {
  NEGOTIATION_STATUS_LABEL, negotiationActions, ownerOfferSchema, supplierOfferSchema, toNegotiationRow, toNegotiationView,
} from "@/lib/negotiations/negotiations";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { notificationText } from "@/lib/notifications/templates";

const future = new Date(Date.now() + 86400e3).toISOString();
export const rawNegotiation = {
  id: "33333333-3333-3333-3333-333333333333", reference: "JN1000001", role: "owner", status: "open", turn: "owner",
  product_id: "p1", product_name: "جلسة خارجية", variant_name: null, cover_path: "c.jpg", quantity: 2, with_delivery: true,
  with_installation: false, min_qty: 1, supplier_name: "مصنع الراحة", owner_name: "علي", city: "الرياض", city_id: 7,
  inquiry_id: "22222222-2222-2222-2222-222222222222", last_offer_at: "2026-12-15T08:00:00Z", created_at: "2026-12-15T08:00:00Z",
  end_reason: null, base_delivery_fee: 15000, base_installation_fee: 5000, base_lead_min: 2, base_lead_max: 5, order_id: null,
  offers: [
    { id: 1, actor: "owner", quantity: 2, unit_price: 390000, delivery_fee: null, installation_fee: null, lead_days_min: null,
      lead_days_max: null, valid_days: null, note: "سعر الجملة؟", created_at: "2026-12-15T08:00:00Z" },
    { id: 2, actor: "supplier", quantity: 2, unit_price: 410000, delivery_fee: 10000, installation_fee: null, lead_days_min: 3,
      lead_days_max: 6, valid_days: 5, note: null, created_at: "2026-12-15T09:00:00Z" },
  ],
  quote: null,
};
const quote = { id: "q1", status: "active", valid_until: future, quantity: 2, unit_price: 410000, items_total: 820000, discount_total: 0,
  delivery_fee: 10000, installation_fee: 0, vat_rate: 0, vat_amount: 0, total: 830000, lead_days_min: 3, lead_days_max: 6,
  warranty: "سنتان", sale_terms: "شروط", return_policy: "سياسة", order_id: null };
const v = (over: Record<string, unknown> = {}) => toNegotiationView({ ...rawNegotiation, ...over }, (p) => `https://x/${p}`);

test("every negotiation state has an Arabic label", () => {
  expect(Object.keys(NEGOTIATION_STATUS_LABEL)).toHaveLength(7);
  expect(NEGOTIATION_STATUS_LABEL.open).toBe("قيد التفاوض");
  expect(NEGOTIATION_STATUS_LABEL.quote_expired).toBe("انتهت صلاحية العرض");
});

test("the view maps offers and the quote", () => {
  const x = v({ status: "agreed", quote });
  expect(x.offers[1]).toMatchObject({ actor: "supplier", unitPrice: 410000, deliveryFee: 10000, leadMin: 3, leadMax: 6, validDays: 5 });
  expect(x.quote).toMatchObject({ total: 830000, validUntil: future, leadMin: 3 });
  expect(x.coverUrl).toBe("https://x/c.jpg");
  expect(x.base).toEqual({ deliveryFee: 15000, installationFee: 5000, leadMin: 2, leadMax: 5 });
  expect(toNegotiationRow({ ...rawNegotiation, unit_price: 410000 }, (p) => p)).toMatchObject({ reference: "JN1000001", unitPrice: 410000, turn: "owner" });
});

test("actions follow the turn and the quote", () => {
  expect(negotiationActions(v())).toEqual({ counter: true, accept: true, decline: true, withdraw: true, buy: false });
  expect(negotiationActions(v({ turn: "supplier" }))).toEqual({ counter: false, accept: false, decline: false, withdraw: true, buy: false });
  expect(negotiationActions(v({ status: "declined" }))).toEqual({ counter: false, accept: false, decline: false, withdraw: false, buy: false });
  expect(negotiationActions(v({ status: "agreed", quote })).buy).toBe(true);
  expect(negotiationActions(v({ status: "agreed", quote: { ...quote, valid_until: "2020-01-01T00:00:00Z" } })).buy).toBe(false);
  expect(negotiationActions(v({ status: "agreed", quote, role: "supplier" })).buy).toBe(false);
});

test("offer forms take riyals and check the supplier's terms", () => {
  expect(ownerOfferSchema.parse({ unit_price: "3,900.50", quantity: "2", note: " " })).toEqual({ unit_price: 390050, quantity: 2 });
  expect(ownerOfferSchema.safeParse({ unit_price: "0", quantity: "1" }).success).toBe(false);
  expect(supplierOfferSchema.parse({ unit_price: "3800.50", quantity: "1", delivery_fee: "100", installation_fee: "", lead_days_min: "2",
    lead_days_max: "4", valid_days: "" })).toEqual({ unit_price: 380050, quantity: 1, delivery_fee: 10000, lead_days_min: 2, lead_days_max: 4, valid_days: 3 });
  expect(supplierOfferSchema.safeParse({ unit_price: "1", quantity: "1", valid_days: "0" }).success).toBe(false);
  expect(supplierOfferSchema.safeParse({ unit_price: "1", quantity: "1", lead_days_min: "5", lead_days_max: "2" }).success).toBe(false);
});

test("negotiation error codes are in Arabic", () => {
  expect(purchaseErrorMessage("NOT_YOUR_TURN")).toBe("بانتظار رد الطرف الآخر");
  expect(purchaseErrorMessage("QUOTE_LOCKED")).toBe("سعر هذا الطلب ثابت بعرض سعر ملزم");
  expect(purchaseErrorMessage("TOO_MANY_OFFERS")).toMatch(/20/);
  for (const k of ["NEGOTIATION_OPEN", "PRICE_INVALID", "LEAD_DAYS_INVALID", "VALIDITY_INVALID", "QUOTE_EXPIRED"]) {
    expect(purchaseErrorMessage(k)).not.toBe("تعذّر تنفيذ الطلب، حاول مرة أخرى");
  }
});

test("negotiation notifications link to the right side", () => {
  const n = notificationText("negotiation_new", { negotiation_id: "n1", reference: "JN1000001", name: "جلسة خارجية", owner_name: "علي" });
  expect(n.title).toBe("تفاوض جديد على جلسة خارجية");
  expect(n.href).toBe("/supplier/negotiations/n1");
  expect(n.body).toMatch(/72 ساعة/);
  const u = notificationText("negotiation_update", { negotiation_id: "n1", reference: "JN1000001", status: "agreed", to: "owner" });
  expect(u.title).toBe("تحديث على التفاوض JN1000001");
  expect(u.body).toMatch(/تم الاتفاق/);
  expect(u.href).toBe("/owner/partners/negotiations/n1");
  expect(notificationText("negotiation_update", { negotiation_id: "n1", reference: "JN1000001", to: "supplier" }).href).toBe("/supplier/negotiations/n1");
});
