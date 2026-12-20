import { z } from "zod";
import { toLatinDigits } from "@/lib/digits";

/** A service order's deposit, paid to Jolt by bank transfer; Jolt refunds it or pays it to the provider. */
export type DepositStatus = "awaiting_receipt" | "received" | "refund_requested" | "refund_due" | "refunded" | "release_due" | "released" | "void";

export const DEPOSIT_STATUS_LABEL: Record<DepositStatus, string> = {
  awaiting_receipt: "بانتظار الإيصال",
  received: "وصل الإيصال",
  refund_requested: "طلب استرداد",
  refund_due: "مستحق للعميل",
  refunded: "أُعيد للعميل",
  release_due: "مستحق لمقدم الخدمة",
  released: "حُوّل لمقدم الخدمة",
  void: "ملغى",
};

export type ServiceDepositView = {
  amount: number; total: number; status: DepositStatus; account: { iban: string; beneficiary: string; bank: string } | null;
  receipt: boolean; receiptAt: string | null; confirmed: boolean; lateAfter: string; canReport: boolean;
  refundReason: string | null; adminNote: string | null;
};

export function toDepositView(d: Record<string, unknown> | null): ServiceDepositView | null {
  if (!d) return null;
  return {
    amount: Number(d.amount), total: Number(d.total), status: d.status as DepositStatus,
    account: (d.account as ServiceDepositView["account"]) ?? null, receipt: d.receipt === true,
    receiptAt: (d.receipt_at as string | null) ?? null, confirmed: d.confirmed === true, lateAfter: String(d.late_after),
    canReport: d.can_report === true, refundReason: (d.refund_reason as string | null) ?? null, adminNote: (d.admin_note as string | null) ?? null,
  };
}

const AMOUNT = "العربون بين 1 و1000 ريال";
export const depositSettingsSchema = z.object({
  active: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  amount: z.preprocess((v) => Math.round(Number(toLatinDigits(String(v ?? "")).trim()) * 100),
    z.number({ error: AMOUNT }).int(AMOUNT).min(100, AMOUNT).max(100000, AMOUNT)),
  iban: z.preprocess((v) => toLatinDigits(String(v ?? "")).replace(/\s/g, "").toUpperCase(),
    z.string().regex(/^SA\d{22}$/, "أدخل آيبان سعودياً صحيحاً يبدأ بـ SA ويتكوّن من 24 خانة")),
  beneficiary: z.preprocess((v) => String(v ?? "").trim(), z.string().min(2, "أدخل اسم المستفيد").max(80, "اسم المستفيد 80 حرفاً على الأكثر")),
  bank: z.preprocess((v) => String(v ?? "").trim(), z.string().min(2, "أدخل اسم البنك").max(60, "اسم البنك 60 حرفاً على الأكثر")),
});
export type DepositSettings = z.infer<typeof depositSettingsSchema>;

export type DepositAction = "confirm" | "reject_receipt" | "refund" | "deny_refund" | "release";
