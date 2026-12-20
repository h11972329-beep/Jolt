"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { paySettingsSchema } from "@/lib/payments/deposit";

type Result = { ok: boolean; message?: string };
const ERR: Record<string, string> = {
  LICENSE_REQUIRED: "الدفع عبر المنصة متاح بعد اعتماد ترخيص الشاليه",
  DEPOSIT_ACCOUNT_REQUIRED: "أدخل الآيبان واسم المستفيد واسم البنك لتفعيل التحويل",
  PAY_METHOD_REQUIRED: "اختر طريقة دفع واحدة على الأقل",
  DEPOSIT_PERCENT_INVALID: "نسبة العربون بين 10 و100",
  NOT_FOUND: "الشاليه غير موجود",
};

export async function savePaySettings(propertyId: string, _prev: Result, fd: FormData): Promise<Result> {
  await requireRole("owner");
  const parsed = paySettingsSchema.safeParse({ cash: fd.get("cash"), deposit: fd.get("deposit"), transfer: fd.get("transfer"), platform: fd.get("platform"),
    percent: fd.get("percent"), iban: fd.get("iban"), beneficiary: fd.get("beneficiary"), bank: fd.get("bank") });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "تحقّق من البيانات" };
  const s = parsed.data;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("owner_save_payment_settings", { p_property: propertyId, p_cash: s.cash, p_deposit: s.deposit,
    p_percent: s.percent, p_iban: s.iban || null, p_beneficiary: s.beneficiary || null, p_bank: s.bank || null, p_platform: s.platform, p_transfer: s.transfer });
  if (error) {
    const code = Object.keys(ERR).find((c) => error.message.includes(c));
    return { ok: false, message: code ? ERR[code] : "تعذّر الحفظ، حاول مرة أخرى" };
  }
  revalidatePath("/owner/payments");
  return { ok: true, message: "حُفظت طرق الدفع" };
}
