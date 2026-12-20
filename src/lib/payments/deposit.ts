import { z } from "zod";
import { toLatinDigits } from "@/lib/digits";

export type PayMethod = "cash" | "deposit" | "transfer" | "platform";
export type PayOptions = { cash: boolean; deposit: boolean; transfer: boolean; depositPercent: number; platform: boolean; configured: boolean };
export type DepositView = {
  method: PayMethod | null; amount: number | null; total: number; status: string;
  account: { iban: string; beneficiary: string; bank: string } | null;
  receipt: boolean; receiptAt: string | null; receiptDue: string | null; verified: boolean;
};

export const METHOD_LABEL: Record<PayMethod, string> = {
  cash: "الدفع عند الوصول",
  deposit: "عربون بالتحويل البنكي للمالك",
  transfer: "تحويل المبلغ كاملاً لحساب المالك",
  platform: "الدفع الإلكتروني (مدى و Apple Pay)",
};

/** Which methods the guest may pick: the chalet's choices, with platform only while Jolt's online payments are on. */
export function availableMethods(o: PayOptions, onlineOn: boolean): PayMethod[] {
  const out: PayMethod[] = [];
  if (o.platform && onlineOn) out.push("platform");
  if (o.transfer) out.push("transfer");
  if (o.deposit) out.push("deposit");
  if (o.cash || out.length === 0) out.push("cash");
  return out;
}

export function depositOf(total: number, percent: number): number {
  return Math.max(100, Math.round((total * percent) / 100));
}

const flag = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

/** The owner's «طرق الدفع» form. */
export const paySettingsSchema = z.object({
  cash: flag,
  deposit: flag,
  transfer: flag,
  platform: flag,
  percent: z.preprocess((v) => Number(toLatinDigits(String(v ?? "30")).trim() || "30"),
    z.number({ error: "نسبة العربون بين 10 و100" }).int("نسبة العربون بين 10 و100").min(10, "نسبة العربون بين 10 و100").max(100, "نسبة العربون بين 10 و100")),
  iban: z.preprocess((v) => toLatinDigits(String(v ?? "")).replace(/\s/g, "").toUpperCase(), z.string()),
  beneficiary: z.preprocess((v) => String(v ?? "").trim(), z.string().max(80, "اسم المستفيد 80 حرفاً على الأكثر")),
  bank: z.preprocess((v) => String(v ?? "").trim(), z.string().max(60, "اسم البنك 60 حرفاً على الأكثر")),
}).superRefine((s, ctx) => {
  if (!s.cash && !s.deposit && !s.transfer && !s.platform) ctx.addIssue({ code: "custom", message: "اختر طريقة دفع واحدة على الأقل", path: ["cash"] });
  if (s.deposit || s.transfer) {
    if (!/^SA\d{22}$/.test(s.iban)) ctx.addIssue({ code: "custom", message: "أدخل آيبان سعودياً صحيحاً يبدأ بـ SA ويتكوّن من 24 خانة", path: ["iban"] });
    if (s.beneficiary.length < 2) ctx.addIssue({ code: "custom", message: "أدخل اسم المستفيد كما في البنك", path: ["beneficiary"] });
    if (s.bank.length < 2) ctx.addIssue({ code: "custom", message: "أدخل اسم البنك", path: ["bank"] });
  }
});
export type PaySettings = z.infer<typeof paySettingsSchema>;
