"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminErrorMessage } from "@/lib/admin/errors";
import { incompleteMessage } from "@/lib/supplier/errors";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import type { ActionState } from "@/components/admin/action-dialog";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (): ActionState => ({ ok: false, message: "طلب غير صالح", at: Date.now() });
const done = (message: string): ActionState => ({ ok: true, message, at: Date.now() });
const failed = (e: { message?: string; details?: string | null }): ActionState =>
  ({ ok: false, message: incompleteMessage(e) ?? adminErrorMessage(e), at: Date.now() });
const note = (form: FormData) => String(form.get("note") ?? "").trim() || null;
const refresh = () => { revalidatePath("/admin/suppliers", "layout"); revalidatePath("/admin"); };

const SUPPLIER_DONE: Record<string, string> = {
  approve: "تم اعتماد المورد", return: "أُعيد الطلب للمورد", suspend: "تم إيقاف المورد", reinstate: "أُعيد تفعيل المورد",
};
export async function reviewSupplier(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), decision = String(form.get("decision") ?? "");
  if (!UUID.test(id) || !(decision in SUPPLIER_DONE)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_review_supplier", { p_supplier: id, p_decision: decision, p_note: note(form) });
  if (error) return failed(error);
  refresh();
  return done(SUPPLIER_DONE[decision]);
}

const PRODUCT_DONE: Record<string, string> = {
  approve: "تم نشر المنتج", reject: "أُعيد المنتج للمورد", suspend: "تم إيقاف المنتج", reinstate: "أُعيد نشر المنتج",
};
export async function reviewProduct(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), decision = String(form.get("decision") ?? "");
  if (!UUID.test(id) || !(decision in PRODUCT_DONE)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_review_product", { p_product: id, p_decision: decision, p_note: note(form) });
  if (error) return failed(error);
  refresh();
  return done(PRODUCT_DONE[decision]);
}

export async function setBadgeBlock(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), blocked = String(form.get("blocked") ?? "");
  if (!UUID.test(id) || !["true", "false"].includes(blocked)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_set_badge_block", { p_product: id, p_blocked: blocked === "true", p_note: note(form) });
  if (error) return failed(error);
  refresh();
  return done(blocked === "true" ? "أُوقفت الشارة" : "أُعيدت الشارة");
}

export async function flagOffer(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), flag = String(form.get("flag") ?? "");
  if (!UUID.test(id) || !["true", "false"].includes(flag)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_flag_offer", { p_offer: id, p_flag: flag === "true", p_note: note(form) });
  if (error) return failed(error);
  refresh();
  return done(flag === "true" ? "أُوقف العرض" : "أُعيد العرض");
}

export async function saveCategory(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const raw = String(form.get("id") ?? "");
  const id = raw === "" ? null : /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  const sort = Number(String(form.get("sort") ?? "0").trim() || "0");
  const name = String(form.get("name") ?? "").trim();
  if (Number.isNaN(id) || !Number.isInteger(sort) || sort < 0 || sort > 100000) return bad();
  if (name.length < 2 || name.length > 60) return { ok: false, message: "اكتب اسم القسم (2–60 حرفاً)", at: Date.now() };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_save_category", { p_id: id, p_name: name, p_sort: sort, p_active: form.get("active") === "on" });
  if (error) return failed(error);
  revalidatePath("/admin/suppliers/categories");
  return done(id === null ? "تمت إضافة القسم" : "تم حفظ القسم");
}

const PAYOUT_DONE: Record<string, string> = { approve: "اعتُمدت بيانات الدفع", return: "أُعيدت البيانات للمورد" };
export async function reviewPayout(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const id = String(form.get("id") ?? ""), decision = String(form.get("decision") ?? "");
  if (!UUID.test(id) || !(decision in PAYOUT_DONE)) return bad();
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("admin_review_payout", { p_supplier: id, p_decision: decision, p_note: note(form) });
  if (error) return { ok: false, message: purchaseErrorMessage(error.message ?? ""), at: Date.now() };
  revalidatePath("/admin/suppliers/payouts");
  revalidatePath("/admin");
  return done(PAYOUT_DONE[decision]);
}
