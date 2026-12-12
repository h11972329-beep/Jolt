"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { RECEIPT_MAX_BYTES, RECEIPT_TYPES, removeReceiptFile, uploadReceiptFile } from "@/lib/payments/bank-transfer.server";

export type SubState = { ok: boolean; message?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const ERRORS: Record<string, string> = {
  IN_REVIEW: "لديك إيصال قيد المراجعة",
  PLAN_INVALID: "الباقة غير متاحة.",
  NOT_ACCEPTING_RECEIPTS: "لا يمكن رفع إيصال لهذا التحويل الآن. حدّث الصفحة.",
};
const fail = (raw: string | undefined, fallback: string): SubState => {
  const code = Object.keys(ERRORS).find((k) => (raw ?? "").includes(k));
  return { ok: false, message: code ? ERRORS[code] : fallback };
};

/** «اختر» a plan: opens (or reuses) a bank transfer for it. */
export async function startTransfer(_prev: SubState, fd: FormData): Promise<SubState> {
  await requireRole("owner");
  const plan = String(fd.get("plan") ?? "");
  if (!["basic", "premium"].includes(plan)) return { ok: false, message: ERRORS.PLAN_INVALID };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("open_subscription_transfer", { p_plan_key: plan });
  if (error) return fail(error.message, "تعذّر فتح التحويل، حاول مرة أخرى.");
  revalidatePath("/owner/subscription");
  return { ok: true };
}

/** Stores the owner's receipt under sub/<uid>/ and reports it; a receipt the database refuses is removed again. */
export async function uploadSubscriptionReceipt(_prev: SubState, fd: FormData): Promise<SubState> {
  const user = await requireRole("owner");
  const payment = String(fd.get("payment") ?? "");
  const file = fd.get("receipt");
  if (!UUID.test(payment) || !(file instanceof File)) return { ok: false, message: "طلب غير صالح." };
  if (!(RECEIPT_TYPES as readonly string[]).includes(file.type)) return { ok: false, message: "الملف يجب أن يكون صورة أو PDF." };
  if (file.size <= 0 || file.size > RECEIPT_MAX_BYTES) return { ok: false, message: "الحد الأقصى 5 ميجابايت." };
  const path = `sub/${user.id}/${randomUUID()}.${EXT[file.type]}`;
  try {
    await uploadReceiptFile(path, file);
  } catch {
    return { ok: false, message: "تعذّر رفع الإيصال، حاول مرة أخرى." };
  }
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("submit_subscription_receipt", { p_payment: payment, p_path: path });
  if (error) {
    await removeReceiptFile(path).catch(() => undefined);
    return fail(error.message, "تعذّر رفع الإيصال، حاول مرة أخرى.");
  }
  revalidatePath("/owner/subscription");
  return { ok: true, message: "استلمنا إيصالك" };
}
