"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminErrorMessage } from "@/lib/admin/errors";
import type { ActionState } from "@/components/admin/action-dialog";

const UUID = /^[0-9a-f-]{36}$/i;
const DONE: Record<string, string> = { approve: "تم اعتماد الشاليه", return: "أُعيد الشاليه للمالك", suspend: "تم إيقاف الشاليه", reinstate: "أُعيد تفعيل الشاليه" };
const bad = (): ActionState => ({ ok: false, message: "طلب غير صالح", at: Date.now() });

export async function reviewProperty(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), decision = String(form.get("decision") ?? "");
  const note = String(form.get("note") ?? "").trim() || null;
  if (!UUID.test(id) || !(decision in DONE)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_review_property", { p_property: id, p_decision: decision, p_note: note } as never);
  if (error) return { ok: false, message: adminErrorMessage(error), at: Date.now() };
  revalidatePath("/admin/properties"); revalidatePath("/admin");
  return { ok: true, message: DONE[decision], at: Date.now() };
}

export async function setPropertyBookings(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), enabled = String(form.get("enabled") ?? "");
  if (!UUID.test(id) || !["true", "false"].includes(enabled)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_set_property_bookings", { p_property: id, p_enabled: enabled === "true" } as never);
  if (error) return { ok: false, message: adminErrorMessage(error), at: Date.now() };
  revalidatePath("/admin/properties");
  return { ok: true, message: enabled === "true" ? "فُتح استقبال الحجوزات" : "أُغلق استقبال الحجوزات", at: Date.now() };
}
