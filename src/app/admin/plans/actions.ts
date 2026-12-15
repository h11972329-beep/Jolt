"use server";
import { revalidatePath, updateTag } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { planSchema } from "@/lib/admin/plans";

type Result = { ok: boolean; message?: string };
const ERR: Record<string, string> = {
  PLAN_EXISTS: "توجد باقة بهذا الاسم",
  PLAN_INVALID: "تحقّق من الاسم والسعر",
  NOT_FOUND: "الباقة غير موجودة",
  ADMIN_ONLY: "هذا الإجراء لمشرف المنصة فقط",
};

/** Adds an owner plan or edits one. Plans are switched off, never deleted. */
export async function savePlan(_prev: Result, fd: FormData): Promise<Result> {
  await requireRole("admin");
  const get = (k: string) => fd.get(k) ?? undefined;
  const parsed = planSchema.safeParse({ key: get("key"), name: get("name"), description: get("description"), price: get("price"),
    services: get("services"), partner: get("partner"), active: get("active") });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "تحقّق من البيانات" };
  const p = parsed.data;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_save_plan", { p_key: p.key, p_name: p.name, p_description: p.description, p_price: p.price,
    p_services: p.services, p_partner: p.partner, p_active: p.active });
  if (error) {
    const code = Object.keys(ERR).find((c) => error.message.includes(c));
    return { ok: false, message: code ? ERR[code] : "تعذّر الحفظ، حاول مرة أخرى" };
  }
  revalidatePath("/admin/plans");
  updateTag("plans");
  updateTag("onboarding_reference");
  return { ok: true, message: p.key ? "حُفظت الباقة" : "أُضيفت الباقة" };
}
