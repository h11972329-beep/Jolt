import { z } from "zod";

export const PAYMENT_METHODS = ["bank_transfer", "payment_link", "cash_on_delivery", "deposit"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  bank_transfer: "تحويل بنكي", payment_link: "دفع إلكتروني", cash_on_delivery: "الدفع عند الاستلام", deposit: "دفع عربون",
};
export const PAYMENT_METHOD_HINT: Record<PaymentMethod, string> = {
  bank_transfer: "يحوّل العميل إلى حسابك ويرفع الإيصال.",
  payment_link: "يدفع العميل عبر رابط الدفع الخاص بك (مثل Moyasar أو Tap أو PayTabs).",
  cash_on_delivery: "يدفع العميل عند الاستلام، وتؤكد أنت كل طلب قبل تجهيزه.",
  deposit: "يدفع العميل نسبة مقدماً بالتحويل أو الرابط، والباقي عند الاستلام.",
};

/** The same methods as the owner reads them at checkout. */
export const PAYMENT_METHOD_OWNER_HINT: Record<PaymentMethod, string> = {
  bank_transfer: "تحوّل إلى حساب المورد بعد تأكيد الطلب وترفع الإيصال.",
  payment_link: "تدفع عبر رابط الدفع الخاص بالمورد بعد تأكيد الطلب.",
  cash_on_delivery: "تدفع عند الاستلام بعد موافقة المورد على الطلب.",
  deposit: "تدفع نسبة مقدماً للمورد، والباقي عند الاستلام.",
};

export type PayoutDetails = { iban: string | null; beneficiary: string | null; bankName: string | null; paymentLink: string | null };
export type PayoutStatus = "none" | "pending" | "returned";

export const paymentSettingsSchema = z.object({
  bank_transfer: z.boolean(), payment_link: z.boolean(), cash_on_delivery: z.boolean(), deposit: z.boolean(),
  deposit_pct: z.coerce.number().int().optional(),
}).superRefine((v, ctx) => {
  if (!v.bank_transfer && !v.payment_link && !v.cash_on_delivery && !v.deposit) {
    ctx.addIssue({ code: "custom", path: ["form"], message: "METHOD_REQUIRED" });
  }
  if (v.deposit) {
    if (v.deposit_pct === undefined || v.deposit_pct < 10 || v.deposit_pct > 90) ctx.addIssue({ code: "custom", path: ["deposit_pct"], message: "DEPOSIT_PCT" });
    if (!v.bank_transfer && !v.payment_link) ctx.addIssue({ code: "custom", path: ["deposit"], message: "DEPOSIT_NEEDS_PREPAY" });
  }
});

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
export const payoutSchema = z.object({
  iban: z.unknown().transform((v) => text(v).replace(/\s+/g, "").toUpperCase()),
  beneficiary: z.unknown().transform(text),
  bank_name: z.unknown().transform(text),
  payment_link: z.unknown().transform(text),
}).superRefine((v, ctx) => {
  const anyBank = !!(v.iban || v.beneficiary || v.bank_name);
  if (!anyBank && !v.payment_link) ctx.addIssue({ code: "custom", path: ["form"], message: "PAYOUT_REQUIRED" });
  if (anyBank) {
    if (!/^SA[0-9]{22}$/.test(v.iban)) ctx.addIssue({ code: "custom", path: ["iban"], message: "IBAN_INVALID" });
    if (v.beneficiary.length < 2 || v.beneficiary.length > 120) ctx.addIssue({ code: "custom", path: ["beneficiary"], message: "BENEFICIARY_INVALID" });
    if (v.bank_name.length < 2 || v.bank_name.length > 80) ctx.addIssue({ code: "custom", path: ["bank_name"], message: "BANK_INVALID" });
  }
  if (v.payment_link && (!/^https:\/\/\S+$/.test(v.payment_link) || v.payment_link.length < 12 || v.payment_link.length > 500)) {
    ctx.addIssue({ code: "custom", path: ["payment_link"], message: "LINK_INVALID" });
  }
}).transform((v) => ({
  iban: v.iban || null, beneficiary: v.beneficiary || null, bank_name: v.bank_name || null, payment_link: v.payment_link || null,
}));

/** SA03 8000 0000 6080 1016 7519 */
export const formatIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();
