"use server";
import { revalidatePath } from "next/cache";
import { createPublicSupabase } from "@/lib/supabase/public";
import { orderErrorMessage } from "@/lib/orders/errors";
import { parseMessage } from "@/lib/orders/schemas";
import { fileGuestComplaintFor } from "@/lib/support/support.server";
import type { ComplaintState } from "@/lib/support/schemas";
import { reportOrderLate, submitOrderDepositReceipt } from "@/lib/payments/service-deposit.server";
import type { UploadState } from "@/components/payments/transfer-card";

export async function sendGuestMessage(token: string, body: string): Promise<{ ok: boolean; message?: string }> {
  const m = parseMessage(body);
  if (!m.ok) return { ok: false, message: m.error };
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: "الخدمة غير متاحة الآن، حاول لاحقاً" };
  const { error } = await sb.rpc("guest_send_message", { p_token: token, p_body: m.body });
  if (error) return { ok: false, message: orderErrorMessage(error.message) };
  revalidatePath(`/o/${token}`);
  return { ok: true };
}

/** A complaint from the guest's service-order link. */
export async function fileGuestComplaint(token: string, _prev: ComplaintState, fd: FormData): Promise<ComplaintState> {
  const r = await fileGuestComplaintFor(token, fd);
  if (r.ok) revalidatePath(`/o/${encodeURIComponent(token)}`);
  return r;
}

/** The guest's receipt for a deposit paid to Jolt. */
export async function uploadOrderDeposit(token: string, _prev: UploadState, fd: FormData): Promise<UploadState> {
  const file = fd.get("receipt");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "اختر صورة الإيصال أولاً." };
  const r = await submitOrderDepositReceipt(token, file);
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath(`/o/${encodeURIComponent(token)}`);
  return { ok: true, result: r.replaced ? "replaced" : "received" };
}

/** The provider is over an hour late or did not come: the guest asks Jolt for the deposit back. */
export async function askDepositRefund(token: string, _prev: UploadState, fd: FormData): Promise<UploadState> {
  const r = await reportOrderLate(token, String(fd.get("reason") ?? "").trim());
  if (r.ok) revalidatePath(`/o/${encodeURIComponent(token)}`);
  return r;
}
