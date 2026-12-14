"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import type { ActionState } from "@/components/admin/action-dialog";

/** Turns «أسعار شركاء Jolt» on or off for one plan. */
export async function setPlanPartnerPricing(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const plan = String(form.get("plan") ?? "");
  const enabled = form.get("enabled") === "true";
  if (!/^[a-z0-9_-]{1,40}$/.test(plan)) return { ok: false, message: "طلب غير صالح", at: Date.now() };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_set_plan_partner_pricing", { p_plan_key: plan, p_enabled: enabled });
  if (error) return { ok: false, message: error.message.includes("NOT_FOUND") ? "الباقة غير موجودة" : "تعذّر الحفظ، حاول مرة أخرى", at: Date.now() };
  revalidatePath("/admin/plans");
  return { ok: true, message: enabled ? "شُغّل القسم لهذه الباقة" : "أُوقف القسم لهذه الباقة", at: Date.now() };
}
