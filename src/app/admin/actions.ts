"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { providerErrorMessage } from "@/lib/provider/errors";
import type { ReviewState } from "@/components/admin/review-queue";

const DONE: Record<string, string> = { approve: "تم الاعتماد", return: "أُعيد الطلب للمورد", reject: "أُعيدت الخدمة للمورد" };

async function review(fn: "admin_review_provider" | "admin_review_service", idKey: "p_provider" | "p_service", allowed: string[], form: FormData): Promise<ReviewState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? "");
  const decision = String(form.get("decision") ?? "");
  const note = String(form.get("note") ?? "").trim() || null;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !allowed.includes(decision)) return { ok: false, message: "طلب غير صالح", at: Date.now() };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc(fn, { [idKey]: id, p_decision: decision, p_note: note } as never);
  if (error) return { ok: false, message: providerErrorMessage(error), at: Date.now() };
  revalidatePath("/admin");
  return { ok: true, message: DONE[decision], at: Date.now() };
}

export async function reviewProvider(_prev: ReviewState, form: FormData): Promise<ReviewState> {
  return review("admin_review_provider", "p_provider", ["approve", "return"], form);
}
export async function reviewService(_prev: ReviewState, form: FormData): Promise<ReviewState> {
  return review("admin_review_service", "p_service", ["approve", "reject"], form);
}
