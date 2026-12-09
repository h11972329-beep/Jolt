"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadProperty } from "@/lib/onboarding/data.server";
import { dbErrorMessage } from "@/lib/onboarding/errors";
import { parseCaption, parseDateRule, parseMinNights, parseSeason } from "@/lib/owner/rules";
import type { StepState } from "@/app/owner/onboarding/actions";

const NOT_FOUND: StepState = { ok: false, errors: { form: "لم نجد هذا العقار" } };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const raw = (form: FormData) => Object.fromEntries([...form.entries()].filter(([k, v]) => !k.startsWith("$") && typeof v === "string")) as Record<string, string>;

/** Owner + RLS-visible property, or null. */
async function owned(id: string) {
  await requireRole("owner");
  return loadProperty(id);
}
const done = (): StepState => {
  revalidatePath("/owner", "layout");
  return { ok: true, message: "تم الحفظ" };
};

export async function reorderImages(id: string, ids: string[]): Promise<StepState> {
  if (!(await owned(id))) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("reorder_property_images", { p_property: id, p_ids: ids });
  return error ? { ok: false, errors: { form: dbErrorMessage(error) } } : done();
}

export async function updateCaption(id: string, imageId: string, caption: string): Promise<StepState> {
  const p = await owned(id);
  if (!p || !p.images.some((i) => i.id === imageId)) return NOT_FOUND;
  const r = parseCaption(caption);
  if (!r.ok) return { ok: false, errors: { caption: r.errors.caption ?? "" } };
  const sb = await createServerSupabase();
  const { error } = await sb.from("property_images").update({ caption: r.data }).eq("id", imageId);
  return error ? { ok: false, errors: { form: dbErrorMessage(error) } } : done();
}

export async function setClosedDays(id: string, days: string[], closed: boolean): Promise<StepState> {
  if (!(await owned(id))) return NOT_FOUND;
  const clean = [...new Set(days)].filter((d) => ISO.test(d));
  if (!clean.length || clean.length > 366) return { ok: false, errors: { form: "اختر يوماً واحداً على الأقل" } };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_closed_days", { p_property: id, p_days: clean, p_closed: closed });
  return error ? { ok: false, errors: { form: dbErrorMessage(error) } } : done();
}

export async function addSeason(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  const values = raw(form);
  if (!(await owned(id))) return NOT_FOUND;
  const r = parseSeason(values);
  if (!r.ok) return { ok: false, errors: r.errors as Record<string, string>, values };
  const sb = await createServerSupabase();
  const { error } = await sb.from("pricing_rules").insert({
    property_id: id, kind: "season", date_from: r.data.from, date_to: r.data.to, price: r.data.price, min_nights: r.data.minNights,
    weekdays: null, priority: 0,
  });
  return error ? { ok: false, errors: { form: dbErrorMessage(error) }, values } : done();
}

export async function addDateRule(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  const values = raw(form);
  if (!(await owned(id))) return NOT_FOUND;
  const r = parseDateRule(values);
  if (!r.ok) return { ok: false, errors: r.errors as Record<string, string>, values };
  const sb = await createServerSupabase();
  const { error } = await sb.from("pricing_rules").insert({
    property_id: id, kind: "date", date_from: r.data.date, date_to: r.data.date, price: r.data.price, min_nights: null,
    weekdays: null, priority: 0,
  });
  return error ? { ok: false, errors: { form: dbErrorMessage(error) }, values } : done();
}

export async function deleteRule(id: string, ruleId: string): Promise<StepState> {
  if (!(await owned(id))) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.from("pricing_rules").delete().eq("id", ruleId).eq("property_id", id).in("kind", ["season", "date"]);
  return error ? { ok: false, errors: { form: dbErrorMessage(error) } } : done();
}

export async function setMinNights(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  const values = raw(form);
  if (!(await owned(id))) return NOT_FOUND;
  const r = parseMinNights(values.min_nights);
  if (!r.ok) return { ok: false, errors: r.errors as Record<string, string>, values };
  const sb = await createServerSupabase();
  const { error } = await sb.from("properties").update({ min_nights: r.data }).eq("id", id);
  return error ? { ok: false, errors: { form: dbErrorMessage(error) }, values } : done();
}
