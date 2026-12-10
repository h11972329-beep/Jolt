"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminErrorMessage } from "@/lib/admin/errors";
import type { ActionState } from "@/components/admin/action-dialog";

const UUID = /^[0-9a-f-]{36}$/i;
const DONE: Record<string, string> = { open: "أُعيد فتح الشكوى", in_progress: "تولّيت الشكوى", resolved: "حُلّت الشكوى وأُرسل الرد", closed: "أُغلقت الشكوى" };
const bad = (): ActionState => ({ ok: false, message: "طلب غير صالح", at: Date.now() });

export async function updateComplaint(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), status = String(form.get("status") ?? "");
  const resolution = String(form.get("resolution") ?? "").trim() || null;
  if (!UUID.test(id) || !(status in DONE)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_update_complaint", { p_id: id, p_status: status, p_resolution: resolution, p_take: form.get("take") === "true" } as never);
  if (error) return { ok: false, message: adminErrorMessage(error), at: Date.now() };
  revalidatePath("/admin/support"); revalidatePath("/admin");
  return { ok: true, message: DONE[status], at: Date.now() };
}

export async function updateInquiry(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), status = String(form.get("status") ?? "");
  if (!UUID.test(id) || !["new", "contacted", "closed"].includes(status)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_update_inquiry", { p_id: id, p_status: status } as never);
  if (error) return { ok: false, message: adminErrorMessage(error), at: Date.now() };
  revalidatePath("/admin/support"); revalidatePath("/admin");
  return { ok: true, message: "تم تحديث الرسالة", at: Date.now() };
}
