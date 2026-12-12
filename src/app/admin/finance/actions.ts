"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { runPendingRefunds } from "@/lib/payments/service.server";
import { financeErrorMessage } from "@/lib/admin/finance-errors";
import { toHalalas } from "@/lib/money";
import type { ActState } from "@/components/admin/finance/act-form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAD: ActState = { ok: false, message: "طلب غير صالح." };
const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** Runs one admin finance RPC with the admin's session (each RPC re-checks is_admin()). */
async function call(fn: string, args: Record<string, unknown>, done: string): Promise<ActState> {
  await requireRole("admin");
  const sb = await createServerSupabase();
  const { error } = await sb.rpc(fn as never, args as never);
  if (error) return { ok: false, message: financeErrorMessage(error) };
  revalidatePath("/admin/finance");
  return { ok: true, message: done };
}

const PAYOUT_DONE: Record<string, string> = { approve: "اعتُمد التحويل.", sent: "سُجّل التحويل.", failed: "سُجّل تعذّر التحويل." };
export async function payoutAction(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "id"), decision = field(fd, "decision");
  if (!UUID.test(id) || !(decision in PAYOUT_DONE)) return BAD;
  return call("admin_payout_action", { p_payout: id, p_action: decision, p_reference: field(fd, "reference") || null }, PAYOUT_DONE[decision]);
}

export async function verifyBankAccount(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "id"), decision = field(fd, "decision");
  if (!UUID.test(id) || !["verified", "rejected"].includes(decision)) return BAD;
  return call("admin_verify_bank_account", { p_account: id, p_decision: decision }, decision === "verified" ? "وُثّق الحساب." : "رُفض الحساب.");
}

export async function openDispute(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "payment");
  if (!UUID.test(id)) return BAD;
  return call("admin_open_dispute", { p_payment: id, p_notes: field(fd, "notes") || null }, "فُتح الاعتراض وجُمّدت أرباح الدفعة.");
}

export async function resolveDispute(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "id"), outcome = field(fd, "outcome");
  if (!UUID.test(id) || !["won", "lost"].includes(outcome)) return BAD;
  return call("admin_resolve_dispute", { p_dispute: id, p_outcome: outcome }, outcome === "won" ? "أُغلق الاعتراض لصالحنا." : "سُجّلت خسارة الاعتراض.");
}

export async function markManualRefund(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "id");
  if (!UUID.test(id)) return BAD;
  return call("admin_mark_manual_refund", { p_refund: id, p_bank_reference: field(fd, "reference") }, "سُجّل الاسترداد.");
}

/** Retries a payment's unsent gateway refunds now (service role, through the payments service). */
export async function retryRefund(_prev: ActState, fd: FormData): Promise<ActState> {
  await requireRole("admin");
  const id = field(fd, "payment");
  if (!UUID.test(id)) return BAD;
  let r: { sent: number; failed: number };
  try { r = await runPendingRefunds(id); } catch { return { ok: false, message: "بوابة الدفع غير متاحة الآن." }; }
  revalidatePath("/admin/finance");
  return r.failed ? { ok: false, message: "فشل الاسترداد مرة أخرى، راجع بوابة الدفع." } : { ok: true, message: r.sent ? "أُرسل الاسترداد." : "لا شيء للإرسال الآن." };
}

export async function recordManualPayment(_prev: ActState, fd: FormData): Promise<ActState> {
  await requireRole("admin");
  const reference = field(fd, "booking").toUpperCase();
  if (!reference) return BAD;
  const sb = await createServerSupabase();
  const { data: b } = await sb.from("bookings").select("id").eq("reference", reference).maybeSingle();
  if (!b) return { ok: false, message: "لا يوجد حجز بهذا المرجع." };
  return call("admin_record_manual_payment", { p_booking: b.id, p_reference: field(fd, "reference") }, "سُجّلت الدفعة.");
}

export async function recordReceivable(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "provider");
  if (!UUID.test(id)) return BAD;
  let amount: number;
  try { amount = toHalalas(field(fd, "amount")); } catch { return { ok: false, message: "المبلغ غير صحيح." }; }
  return call("admin_record_receivable_payment", { p_provider: id, p_amount: amount, p_reference: field(fd, "reference") }, "سُجّل السداد.");
}

const CONFIRM_DONE: Record<string, string> = {
  paid: "تم تأكيد الدفع",
  underpaid: "المبلغ ناقص: أُلغي الحجز وأُنشئ استرداد",
  refunded: "تم التأكيد وأُنشئ الاسترداد",
  guest_cancelled: "تم التأكيد وأُنشئ الاسترداد",
};

/** «تأكيد الدفع» on a bank-transfer receipt, with the amount that actually arrived (0028 settles what is owed). */
export async function confirmTransfer(_prev: ActState, fd: FormData): Promise<ActState> {
  await requireRole("admin");
  const id = field(fd, "payment");
  if (!UUID.test(id)) return BAD;
  let amount: number;
  try { amount = toHalalas(field(fd, "received")); } catch { return { ok: false, message: "أدخل المبلغ المستلم" }; }
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("admin_confirm_transfer", { p_payment: id, p_received: amount, p_reference: field(fd, "reference") || null });
  if (error) return { ok: false, message: financeErrorMessage(error) };
  revalidatePath("/admin/finance");
  return { ok: true, message: CONFIRM_DONE[String(data)] ?? "تم تأكيد الدفع" };
}

/** «رفض» a receipt: no money arrived (no ledger, no refund); the booking is cancelled before check-in. */
export async function rejectTransfer(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "payment"), reason = field(fd, "reason");
  if (!UUID.test(id)) return BAD;
  if (!reason) return { ok: false, message: "اكتب سبب الرفض." };
  return call("admin_reject_transfer", { p_payment: id, p_reason: reason }, "رُفض الإيصال.");
}

/** «تأكيد وتفعيل الاشتراك»: the owner's month starts (or extends) and an invoice is issued (0033). */
export async function confirmSubscription(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "payment");
  if (!UUID.test(id)) return BAD;
  return call("admin_confirm_subscription", { p_payment: id }, "تم تفعيل الاشتراك.");
}

/** «رفض» a subscription receipt: the owner sees the reason and can upload another. */
export async function rejectSubscription(_prev: ActState, fd: FormData): Promise<ActState> {
  const id = field(fd, "payment"), reason = field(fd, "reason");
  if (!UUID.test(id)) return BAD;
  if (reason.length < 3) return { ok: false, message: "اكتب سبب الرفض." };
  return call("admin_reject_subscription", { p_payment: id, p_reason: reason }, "رُفض الإيصال وأُبلغ المالك.");
}
