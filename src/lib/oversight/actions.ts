"use server";
import { redirect } from "next/navigation";
import { revalidatePath, updateTag } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import {
  agreementSchema, citySchema, commissionSchema, districtSchema, complaintSchema, decisionSchema, messageSchema, replySchema, reportSchema, reviewSchema,
} from "./oversight";

export type OversightActionResult = { ok: boolean; message?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GONE = "غير متاح";
const get = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const fail = (code: string | undefined): OversightActionResult => ({ ok: false, message: purchaseErrorMessage(code) });
const refresh = (...paths: string[]) => paths.forEach((p) => revalidatePath(p));
const complaintPaths = (id: string) => [`/owner/partners/complaints/${id}`, `/supplier/complaints/${id}`, `/admin/partners/complaints/${id}`,
  "/admin/partners/complaints", "/admin/partners"];

async function call(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: string | null }> {
  if (!(await getCurrentUser())) return { data: null, error: "NOT_FOUND" };
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc(fn, args);
  return { data, error: error?.message ?? null };
}

/** Opens a complaint on an order as its owner or supplier, then shows it on the caller's own complaint page. */
export async function openComplaint(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const order = get(fd, "order");
  if (!UUID.test(order)) return { ok: false, message: GONE };
  const parsed = complaintSchema.safeParse({ kind: get(fd, "kind"), description: get(fd, "description") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { data, error } = await call("open_complaint", { p_order: order, p_kind: parsed.data.kind, p_description: parsed.data.description });
  if (error) return fail(error);
  const id = data as string;
  refresh(`/owner/partners/orders/${order}`, `/supplier/orders/${order}`, ...complaintPaths(id));
  redirect(get(fd, "side") === "supplier" ? `/supplier/complaints/${id}` : `/owner/partners/complaints/${id}`);
}

export async function sendComplaintMessage(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const id = get(fd, "complaint");
  if (!UUID.test(id)) return { ok: false, message: GONE };
  const parsed = messageSchema.safeParse({ body: get(fd, "body") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { error } = await call("complaint_message", { p_id: id, p_body: parsed.data.body });
  if (error) return fail(error);
  refresh(...complaintPaths(id));
  return { ok: true, message: "أُرسلت رسالتك" };
}

export async function setComplaintStatus(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const id = get(fd, "complaint");
  if (!UUID.test(id)) return { ok: false, message: GONE };
  const parsed = decisionSchema.safeParse({ status: get(fd, "status"), note: get(fd, "note") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { error } = await call("admin_complaint_status", { p_id: id, p_status: parsed.data.status, p_note: parsed.data.note });
  if (error) return fail(error);
  refresh(...complaintPaths(id));
  return { ok: true, message: parsed.data.status === "in_review" ? "الشكوى قيد المراجعة" : "سُجّل القرار وأُبلغ الطرفان" };
}

export async function reviewOrder(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const order = get(fd, "order");
  if (!UUID.test(order)) return { ok: false, message: GONE };
  const parsed = reviewSchema.safeParse({ stars: get(fd, "stars"), comment: get(fd, "comment") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { error } = await call("review_order", { p_order: order, p_stars: parsed.data.stars, p_comment: parsed.data.comment });
  if (error) return fail(error);
  refresh(`/owner/partners/orders/${order}`, `/supplier/orders/${order}`);
  return { ok: true, message: "شكراً، سُجّل تقييمك" };
}

export async function replyReview(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const review = get(fd, "review"), order = get(fd, "order");
  if (!UUID.test(review)) return { ok: false, message: GONE };
  const parsed = replySchema.safeParse({ body: get(fd, "body") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { error } = await call("reply_review", { p_review: review, p_body: parsed.data.body });
  if (error) return fail(error);
  if (UUID.test(order)) refresh(`/supplier/orders/${order}`, `/owner/partners/orders/${order}`);
  return { ok: true, message: "نُشر ردّك" };
}

export async function hideReview(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const review = get(fd, "review"), hidden = get(fd, "hidden") === "true", note = get(fd, "note").trim();
  if (!UUID.test(review)) return { ok: false, message: GONE };
  if (hidden && (note.length < 3 || note.length > 500)) return fail("DECISION_NOTE_REQUIRED");
  const { error } = await call("admin_hide_review", { p_review: review, p_hidden: hidden, p_note: note || null });
  if (error) return fail(error);
  const supplier = get(fd, "supplier");
  if (UUID.test(supplier)) refresh(`/admin/partners/suppliers/${supplier}`);
  return { ok: true, message: hidden ? "أُخفي التقييم" : "أُظهر التقييم" };
}

export async function reportOffer(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const product = get(fd, "product");
  if (!UUID.test(product)) return { ok: false, message: GONE };
  const parsed = reportSchema.safeParse({ reason: get(fd, "reason") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { error } = await call("report_offer", { p_product: product, p_reason: parsed.data.reason });
  if (error) return fail(error);
  refresh("/admin/partners/reports", "/admin/partners");
  return { ok: true, message: "وصل بلاغك إلى إدارة Jolt، ولن يظهر اسمك للمورد" };
}

export async function resolveReport(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const id = get(fd, "report"), decision = get(fd, "decision"), note = get(fd, "note").trim();
  if (!UUID.test(id) || !["actioned", "dismissed"].includes(decision)) return { ok: false, message: GONE };
  if (note.length > 500) return fail("NOTE_TOO_LONG");
  const { error } = await call("admin_resolve_report", { p_id: id, p_decision: decision, p_note: note || null });
  if (error) return fail(error);
  refresh("/admin/partners/reports", "/admin/partners");
  return { ok: true, message: "سُجّل القرار" };
}

export async function publishAgreement(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const parsed = agreementSchema.safeParse({ body: get(fd, "body") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { data, error } = await call("admin_publish_agreement", { p_body: parsed.data.body });
  if (error) return fail(error);
  refresh("/admin/partners/agreement", "/supplier", "/supplier/agreement");
  return { ok: true, message: `نُشرت النسخة ${String(data)} وأُبلغ الموردون` };
}

export async function acceptAgreement(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const version = Number(get(fd, "version"));
  if (!Number.isInteger(version) || version <= 0) return { ok: false, message: GONE };
  const { error } = await call("accept_agreement", { p_version: version });
  if (error) return fail(error);
  refresh("/supplier", "/supplier/agreement", "/admin/partners/agreement");
  return { ok: true, message: "شكراً، سُجّلت موافقتك على الاتفاقية" };
}

/** Commission settings: overrides arrive as `override_category` / `override_pct` pairs; empty rates are dropped. */
export async function saveCommission(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const cats = fd.getAll("override_category").map(String), pcts = fd.getAll("override_pct").map(String);
  const overrides = cats.map((category_id, i) => ({ category_id, pct: pcts[i] ?? "" })).filter((o) => o.category_id && o.pct.trim() !== "");
  const parsed = commissionSchema.safeParse({ enabled: get(fd, "enabled"), pct: get(fd, "pct"), overrides });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const { error } = await call("admin_save_commission", { p_enabled: parsed.data.enabled, p_pct: parsed.data.pct, p_overrides: parsed.data.overrides });
  if (error) return fail(error);
  refresh("/admin/partners/commission");
  return { ok: true, message: "حُفظت الإعدادات" };
}

export async function saveCity(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const parsed = citySchema.safeParse({ id: get(fd, "id"), name_ar: get(fd, "name_ar"), name_en: get(fd, "name_en"),
    region: get(fd, "region"), active: get(fd, "active") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const d = parsed.data;
  const { error } = await call("admin_save_city", { p_id: d.id, p_name_ar: d.name_ar, p_name_en: d.name_en, p_region: d.region, p_active: d.active });
  if (error) return fail(error);
  refresh("/admin/cities");
  updateTag("onboarding_reference"); // the owner's chalet form lists active cities from the cached reference data
  return { ok: true, message: d.id ? "حُفظت المدينة" : "أُضيفت المدينة" };
}

/** Adds a district to a city, or renames it or switches it off. Districts are never deleted. */
export async function saveDistrict(_prev: OversightActionResult, fd: FormData): Promise<OversightActionResult> {
  const parsed = districtSchema.safeParse({ id: get(fd, "id"), city: get(fd, "city"), name_ar: get(fd, "name_ar"), active: get(fd, "active") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message);
  const d = parsed.data;
  const { error } = await call("admin_save_district", { p_id: d.id, p_city: d.city, p_name: d.name_ar, p_active: d.active });
  if (error) return fail(error);
  refresh(`/admin/cities/${d.city}`);
  updateTag("onboarding_reference");
  return { ok: true, message: d.id ? "حُفظ الحي" : "أُضيف الحي" };
}
