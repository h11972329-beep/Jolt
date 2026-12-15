// The supplier's side of an order. Pure.
import { z } from "zod";
import type { OrderStatus } from "@/lib/purchases/orders";

export const SUPPLIER_STEP_LABEL: Partial<Record<OrderStatus, string>> = {
  preparing: "قيد التجهيز", shipped: "تم الشحن", out_for_delivery: "خرج للتوصيل", delivered: "تم التسليم",
};

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const riyals = z.unknown().transform(text).refine((v) => v === "" || /^\d{1,7}(\.\d{1,2})?$/.test(v.replace(/,/g, "")), "AMOUNT_INVALID")
  .transform((v) => (v === "" ? undefined : Math.round(Number(v.replace(/,/g, "")) * 100)));
const day = z.unknown().transform(text).refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "DATES_INVALID");

/** «تعديل السعر أو الرسوم» before confirming: riyals in, halalas out; empty fields are left as ordered. */
export const changeSchema = z.object({
  unit_price: riyals, delivery_fee: riyals, installation_fee: riyals, eta_from: day, eta_to: day,
  note: z.unknown().transform(text).refine((v) => v.length <= 500, "NOTE_TOO_LONG"),
}).partial().superRefine((v, ctx) => {
  if (!!v.eta_from !== !!v.eta_to || (v.eta_from && v.eta_to && v.eta_to < v.eta_from)) ctx.addIssue({ code: "custom", path: ["eta_to"], message: "DATES_INVALID" });
}).transform((v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== "")) as {
  unit_price?: number; delivery_fee?: number; installation_fee?: number; eta_from?: string; eta_to?: string; note?: string;
});
