"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { adminErrorMessage } from "@/lib/admin/errors";
import type { ActionState } from "@/components/admin/action-dialog";

const UUID = /^[0-9a-f-]{36}$/i;

export async function setUserStatus(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), status = String(form.get("status") ?? "");
  const note = String(form.get("note") ?? "").trim() || null;
  if (!UUID.test(id) || !["active", "suspended"].includes(status)) return { ok: false, message: "طلب غير صالح", at: Date.now() };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_set_user_status", { p_user: id, p_status: status, p_note: note } as never);
  if (error) return { ok: false, message: adminErrorMessage(error), at: Date.now() };
  // Also ban (or unban) the account in Auth: a suspended user's session can no longer be refreshed, even outside the app.
  const { error: banError } = await createAdminSupabase().auth.admin.updateUserById(id, { ban_duration: status === "suspended" ? "876000h" : "none" });
  revalidatePath("/admin/users");
  const done = status === "suspended" ? "تم إيقاف الحساب" : "أُعيد تفعيل الحساب";
  return { ok: true, message: banError ? `${done}، لكن تعذر تحديث حالة الدخول؛ أعد المحاولة.` : done, at: Date.now() };
}
