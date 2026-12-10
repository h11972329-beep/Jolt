"use server";
import { revalidatePath, updateTag } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminErrorMessage } from "@/lib/admin/errors";
import { FLAG_DEFAULTS } from "@/lib/flags";
import type { ActionState } from "@/components/admin/action-dialog";

export async function setFlag(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const key = String(form.get("key") ?? ""), enabled = String(form.get("enabled") ?? "");
  if (!(key in FLAG_DEFAULTS) || !["true", "false"].includes(enabled)) return { ok: false, message: "طلب غير صالح", at: Date.now() };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_set_flag", { p_key: key, p_enabled: enabled === "true" } as never);
  if (error) return { ok: false, message: adminErrorMessage(error), at: Date.now() };
  updateTag("feature_flags");
  revalidatePath("/admin/flags");
  return { ok: true, message: enabled === "true" ? "تم التشغيل" : "تم الإيقاف", at: Date.now() };
}
