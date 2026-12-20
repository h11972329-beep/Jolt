import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createPublicSupabase } from "@/lib/supabase/public";
import { RECEIPT_MAX_BYTES, RECEIPT_TYPES } from "./bank-transfer.server";
import type { DepositView, PayMethod, PayOptions } from "./deposit";

const BUCKET = "transfer-receipts";
const TOKEN = /^[0-9a-f]{48}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function loadPayOptions(propertyId: string): Promise<PayOptions> {
  const fallback = { cash: true, deposit: false, transfer: false, depositPercent: 30, platform: false, configured: false };
  if (!UUID.test(propertyId)) return fallback;
  const sb = createPublicSupabase();
  if (!sb) return fallback;
  const { data } = await sb.rpc("property_pay_options", { p_property: propertyId });
  const o = data as { cash: boolean; deposit: boolean; transfer?: boolean; deposit_percent: number; platform: boolean; configured?: boolean } | null;
  return o ? { cash: o.cash, deposit: o.deposit, transfer: o.transfer === true, depositPercent: Number(o.deposit_percent), platform: o.platform,
    configured: o.configured === true } : fallback;
}

/** Records the guest's choice on the request they just made. A failure leaves the request as cash, as before. */
export async function setPayMethod(token: string, method: PayMethod): Promise<boolean> {
  if (!TOKEN.test(token)) return false;
  const { error } = await createAdminSupabase().rpc("set_booking_pay_method", { p_token: token, p_method: method });
  return !error;
}

export async function loadDeposit(token: string): Promise<DepositView | null> {
  if (!TOKEN.test(token)) return null;
  const sb = createPublicSupabase();
  if (!sb) return null;
  const { data } = await sb.rpc("booking_deposit", { p_token: token });
  const d = data as Record<string, unknown> | null;
  if (!d) return null;
  return {
    method: (d.method as PayMethod | null) ?? null, amount: d.amount == null ? null : Number(d.amount), total: Number(d.total), status: String(d.status),
    account: (d.account as DepositView["account"]) ?? null, receipt: d.receipt === true,
    receiptAt: (d.receipt_at as string | null) ?? null, receiptDue: (d.receipt_due as string | null) ?? null, verified: d.verified === true,
  };
}

const ERR: Record<string, string> = {
  BAD_TRANSITION: "لم يعد هذا الطلب يقبل إيصالاً.",
  RECEIPT_LOCKED: "تحقق المالك من وصول المبلغ، فلا حاجة لإيصال آخر.",
  NOT_FOUND: "هذا الحجز لا يطلب عربوناً.",
};

/** Stores the deposit receipt privately, then records it; a refused upload is removed again. */
export async function submitDepositReceipt(token: string, file: File): Promise<{ ok: true; replaced: boolean } | { ok: false; error: string }> {
  if (!TOKEN.test(token)) return { ok: false, error: ERR.NOT_FOUND };
  if (!(RECEIPT_TYPES as readonly string[]).includes(file.type)) return { ok: false, error: "الملف يجب أن يكون صورة أو PDF." };
  if (file.size <= 0 || file.size > RECEIPT_MAX_BYTES) return { ok: false, error: "الحد الأقصى 5 ميجابايت." };
  const sb = createAdminSupabase();
  const { data: b } = await sb.from("bookings").select("id").eq("tracking_token", token).maybeSingle();
  if (!b) return { ok: false, error: ERR.NOT_FOUND };
  const path = `deposits/${b.id}/${Date.now()}.${EXT[file.type]}`;
  const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) return { ok: false, error: "تعذّر رفع الإيصال، حاول مرة أخرى." };
  const { data, error } = await sb.rpc("submit_deposit_receipt", { p_token: token, p_path: path });
  if (error) {
    await sb.storage.from(BUCKET).remove([path]);
    const code = Object.keys(ERR).find((k) => error.message.includes(k));
    return { ok: false, error: code ? ERR[code] : "تعذّر رفع الإيصال، حاول مرة أخرى." };
  }
  return { ok: true, replaced: data === "replaced" };
}
