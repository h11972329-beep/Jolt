"use server";
import { revalidatePath } from "next/cache";
import { createPublicSupabase } from "@/lib/supabase/public";
import { orderErrorMessage } from "@/lib/orders/errors";
import { parseMessage } from "@/lib/orders/schemas";
import { fileGuestComplaintFor } from "@/lib/support/support.server";
import type { ComplaintState } from "@/lib/support/schemas";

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
