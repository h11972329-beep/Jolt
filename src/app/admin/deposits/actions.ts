"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { depositSettingsSchema, type DepositAction } from "@/lib/payments/service-deposit";

type Result = { ok: boolean; message?: string };
const ACTIONS: DepositAction[] = ["confirm", "reject_receipt", "refund", "deny_refund", "release"];
const DONE: Record<DepositAction, string> = {
  confirm: "تم تأكيد وصول العربون", reject_receipt: "رُفض الإيصال وأُبلغ العميل في صفحة طلبه", refund: "سُجّل إرجاع العربون للعميل",
  deny_refund: "رُفض طلب الاسترداد", release: "سُجّل تحويل العربون لمقدم الخدمة",
};
const ERR: Record<string, string> = {
  NOTE_REQUIRED: "اكتب ملاحظة توضح السبب",
  NOT_CONFIRMED: "أكّد وصول المبلغ أولاً",
  BAD_TRANSITION: "تغيّرت حالة العربون، حدّث الصفحة",
  NOTE_TOO_LONG: "الملاحظة 300 حرف على الأكثر",
  AMOUNT_INVALID: "العربون بين 1 و1000 ريال",
  ACCOUNT_INVALID: "تحقّق من الآيبان واسم المستفيد والبنك",
};
const fail = (raw: string): Result => {
  const code = Object.keys(ERR).find((c) => raw.includes(c));
  return { ok: false, message: code ? ERR[code] : "تعذّر الحفظ، حاول مرة أخرى" };
};

export async function saveDepositSettings(_prev: Result, fd: FormData): Promise<Result> {
  await requireRole("admin");
  const p = depositSettingsSchema.safeParse({ active: fd.get("active"), amount: fd.get("amount"), iban: fd.get("iban"),
    beneficiary: fd.get("beneficiary"), bank: fd.get("bank") });
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "تحقّق من البيانات" };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_save_deposit_settings", { p_active: p.data.active, p_amount: p.data.amount, p_iban: p.data.iban,
    p_beneficiary: p.data.beneficiary, p_bank: p.data.bank });
  if (error) return fail(error.message);
  revalidatePath("/admin/deposits");
  return { ok: true, message: "تم الحفظ" };
}

export async function depositAction(_prev: Result, fd: FormData): Promise<Result> {
  await requireRole("admin");
  const action = String(fd.get("action") ?? "") as DepositAction;
  const order = String(fd.get("order") ?? "");
  if (!ACTIONS.includes(action) || !/^[0-9a-f-]{36}$/i.test(order)) return { ok: false, message: "إجراء غير معروف" };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_order_deposit_action", { p_order: order, p_action: action, p_note: String(fd.get("note") ?? "").trim() || null });
  if (error) return fail(error.message);
  revalidatePath("/admin/deposits");
  return { ok: true, message: DONE[action] };
}
