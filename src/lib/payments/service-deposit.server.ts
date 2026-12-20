import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createPublicSupabase } from "@/lib/supabase/public";
import { createServerSupabase } from "@/lib/supabase/server";
import { RECEIPT_MAX_BYTES, RECEIPT_TYPES } from "./bank-transfer.server";
import { toDepositView, type DepositStatus, type ServiceDepositView } from "./service-deposit";

const BUCKET = "transfer-receipts";
const TOKEN = /^[0-9a-f]{48}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** The guest's view of an order's deposit (null when the order needs none). */
export async function loadOrderDeposit(token: string): Promise<ServiceDepositView | null> {
  if (!TOKEN.test(token)) return null;
  const sb = createPublicSupabase();
  if (!sb) return null;
  const { data } = await sb.rpc("order_deposit", { p_token: token });
  return toDepositView(data as Record<string, unknown> | null);
}

/** Jolt's deposit terms, for providers' settings (null when off). */
export async function loadDepositTerms(): Promise<{ amount: number; lateMinutes: number } | null> {
  const sb = createPublicSupabase();
  if (!sb) return null;
  const { data } = await sb.rpc("service_deposit_terms");
  const t = data as { active: boolean; amount: number; late_minutes: number } | null;
  return t?.active ? { amount: Number(t.amount), lateMinutes: Number(t.late_minutes) } : null;
}

/** Service id → deposit, for the chalet's services that ask for one. */
export async function loadServiceDeposits(propertyId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const sb = createPublicSupabase();
  if (!sb || !UUID.test(propertyId)) return out;
  const { data } = await sb.rpc("guest_service_deposits", { p_property: propertyId });
  for (const r of (data ?? []) as { service_id: string; amount: number }[]) out.set(r.service_id, Number(r.amount));
  return out;
}

const ERR: Record<string, string> = {
  RECEIPT_LOCKED: "أكّدت Jolt استلام العربون، فلا حاجة لإيصال آخر.",
  BAD_TRANSITION: "لم يعد هذا الطلب يقبل إيصالاً.",
  NOT_FOUND: "هذا الطلب لا يطلب عربوناً.",
  TOO_EARLY: "يمكنك طلب الاسترداد بعد مرور ساعة على الموعد دون وصول مقدم الخدمة.",
  NOTE_TOO_LONG: "النص طويل جداً (300 حرف كحد أقصى).",
};
const message = (raw: string, fallback: string) => {
  const code = Object.keys(ERR).find((k) => raw.includes(k));
  return code ? ERR[code] : fallback;
};

/** Stores the receipt privately, then records it; a refused upload is removed again. */
export async function submitOrderDepositReceipt(token: string, file: File): Promise<{ ok: true; replaced: boolean } | { ok: false; error: string }> {
  if (!TOKEN.test(token)) return { ok: false, error: ERR.NOT_FOUND };
  if (!(RECEIPT_TYPES as readonly string[]).includes(file.type)) return { ok: false, error: "الملف يجب أن يكون صورة أو PDF." };
  if (file.size <= 0 || file.size > RECEIPT_MAX_BYTES) return { ok: false, error: "الحد الأقصى 5 ميجابايت." };
  const sb = createAdminSupabase();
  const { data: o } = await sb.from("service_orders").select("id").eq("tracking_token", token).maybeSingle();
  if (!o) return { ok: false, error: ERR.NOT_FOUND };
  const path = `service-deposits/${o.id}/${Date.now()}.${EXT[file.type]}`;
  const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) return { ok: false, error: "تعذّر رفع الإيصال، حاول مرة أخرى." };
  const { data, error } = await sb.rpc("submit_order_deposit_receipt", { p_token: token, p_path: path });
  if (error) {
    await sb.storage.from(BUCKET).remove([path]);
    return { ok: false, error: message(error.message, "تعذّر رفع الإيصال، حاول مرة أخرى.") };
  }
  return { ok: true, replaced: data === "replaced" };
}

export async function reportOrderLate(token: string, reason: string): Promise<{ ok: boolean; message?: string }> {
  const sb = createPublicSupabase();
  if (!sb || !TOKEN.test(token)) return { ok: false, message: ERR.NOT_FOUND };
  const { error } = await sb.rpc("report_order_late", { p_token: token, p_reason: reason.slice(0, 300) || null });
  return error ? { ok: false, message: message(error.message, "تعذّر إرسال الطلب، حاول مرة أخرى.") } : { ok: true };
}

/** The deposit of one of the signed-in provider's orders (row security keeps others out). */
export async function loadProviderOrderDeposit(orderId: string): Promise<{ amount: number; status: DepositStatus; receipt: boolean; confirmed: boolean } | null> {
  if (!UUID.test(orderId)) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.from("order_deposits").select("amount, status, receipt_at, confirmed_at").eq("order_id", orderId).maybeSingle();
  return data ? { amount: Number(data.amount), status: data.status as DepositStatus, receipt: !!data.receipt_at, confirmed: !!data.confirmed_at } : null;
}

export type AdminDepositRow = {
  orderId: string; reference: string; orderStatus: string; service: string; provider: string; guest: string; phone: string;
  scheduledAt: string; arrivedAt: string | null; total: number; amount: number; status: DepositStatus; receiptPath: string | null;
  receiptAt: string | null; confirmedAt: string | null; refundReason: string | null; adminNote: string | null;
};

export async function loadAdminDeposits(): Promise<AdminDepositRow[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("admin_order_deposits");
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    orderId: String(r.order_id), reference: String(r.reference), orderStatus: String(r.order_status), service: String(r.service),
    provider: String(r.provider), guest: String(r.guest), phone: String(r.phone), scheduledAt: String(r.scheduled_at),
    arrivedAt: (r.arrived_at as string | null) ?? null, total: Number(r.total), amount: Number(r.amount), status: r.status as DepositStatus,
    receiptPath: (r.receipt_path as string | null) ?? null, receiptAt: (r.receipt_at as string | null) ?? null,
    confirmedAt: (r.confirmed_at as string | null) ?? null, refundReason: (r.refund_reason as string | null) ?? null,
    adminNote: (r.admin_note as string | null) ?? null,
  }));
}

export async function loadAdminDepositSettings(): Promise<{ active: boolean; amount: number; iban: string; beneficiary: string; bank: string } | null> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("service_deposit_settings").select("active, amount, iban, beneficiary, bank_name").maybeSingle();
  return data ? { active: data.active, amount: Number(data.amount), iban: data.iban, beneficiary: data.beneficiary, bank: data.bank_name } : null;
}

/** A short-lived link to a deposit receipt, for admins only (callers check the role). */
export async function depositReceiptUrl(path: string): Promise<string | null> {
  if (!/^service-deposits\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(path)) return null;
  const { data } = await createAdminSupabase().storage.from(BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}
