"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadProperty } from "@/lib/onboarding/data.server";
import { dbErrorMessage, submitErrorMessage } from "@/lib/onboarding/errors";
import { MAX_PHOTOS, STEP_KEYS, isStepKey, nextStep, progressFor, type StepKey } from "@/lib/onboarding/steps";
import {
  parseBank, parseDetails, parseFacilities, parsePlan, parsePolicies, parsePricing, type DetailsData,
} from "@/lib/onboarding/schemas";

export type StepState = { ok: boolean; errors?: Record<string, string>; values?: Record<string, string | string[]>; message?: string };

const NOT_FOUND: StepState = { ok: false, errors: { form: "لم نجد هذا العقار" } };
const FAILED = "تعذر الحفظ، حاول مرة أخرى";
const SLUG_TAKEN = "هذا الرابط مستخدم، جرّب غيره";

/** Form fields as strings, or string[] where a field repeats (checkboxes, periods). */
function formValues(form: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(form.keys())) {
    if (key.startsWith("$")) continue;
    const all = form.getAll(key).filter((v): v is string => typeof v === "string");
    out[key] = all.length > 1 || key.endsWith("[]") || ["amenities", "working_days"].includes(key) || key.startsWith("period_") ? all : (all[0] ?? "");
  }
  // An unchecked group sends nothing; record it as empty so the form doesn't fall back to saved ticks.
  for (const key of ["amenities", "working_days"]) if (!(key in out)) out[key] = [];
  return out;
}

const isSlugConflict = (e: { code?: string; message?: string } | null) => e?.code === "23505" && /slug/.test(e.message ?? "");
const DISTRICT_INVALID = "اختر حياً من أحياء المدينة المختارة";
const isDistrictInvalid = (e: { message?: string } | null) => !!e?.message?.includes("DISTRICT_INVALID");

function detailsRow(d: DetailsData) {
  return { name: d.name, type: d.type, city_id: d.cityId, district_id: d.districtId, address: d.address, description: d.description,
    lat: d.lat, lng: d.lng, slug: d.slug };
}

/** Recomputes progress after a save and records the furthest step reached. */
async function refreshProgress(id: string, step: StepKey | null): Promise<void> {
  const p = await loadProperty(id);
  if (!p) return;
  const furthest = [p.onboardingStep, step].filter((s): s is StepKey => !!s && isStepKey(s))
    .sort((a, b) => STEP_KEYS.indexOf(b) - STEP_KEYS.indexOf(a))[0] ?? null;
  const sb = await createServerSupabase();
  await sb.from("properties").update({ onboarding_progress: progressFor(p.snapshot), onboarding_step: furthest }).eq("id", id);
}

export async function createProperty(_prev: StepState, form: FormData): Promise<StepState> {
  const user = await requireRole("owner");
  const values = formValues(form);
  const parsed = parseDetails(values);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values };
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("properties").insert({ owner_id: user.id, ...detailsRow(parsed.data) }).select("id").single();
  if (isDistrictInvalid(error)) return { ok: false, errors: { district: DISTRICT_INVALID }, values };
  if (error || !data) return { ok: false, errors: { [isSlugConflict(error) ? "slug" : "form"]: isSlugConflict(error) ? SLUG_TAKEN : FAILED }, values };
  await refreshProgress(data.id, "details");
  redirect(`/owner/onboarding/${data.id}/facilities`);
}

/** Validates and writes one step's values; ok:true means saved (callers decide whether to redirect). */
async function persistStep(id: string, step: StepKey, form: FormData): Promise<StepState> {
  const user = await requireRole("owner");
  if (!isStepKey(step) || step === "photos") return { ok: false, errors: { form: FAILED } };
  const property = await loadProperty(id);
  if (!property) return NOT_FOUND;
  const values = formValues(form);
  const sb = await createServerSupabase();
  const fail = (errors: Record<string, string>): StepState => ({ ok: false, errors, values });

  switch (step) {
    case "details": {
      // A submitted property keeps its slug (printed QR codes point at it); the form shows it read-only.
      const r = parseDetails(property.status === "draft" ? values : { ...values, slug: property.slug });
      if (!r.ok) return fail(r.errors);
      const row = detailsRow(r.data);
      const { error } = await sb.from("properties")
        .update(property.status === "draft" ? row : { ...row, slug: undefined }).eq("id", id);
      if (error) return fail(isSlugConflict(error) ? { slug: SLUG_TAKEN } : isDistrictInvalid(error) ? { district: DISTRICT_INVALID } : { form: dbErrorMessage(error) });
      break;
    }
    case "facilities": {
      const r = parseFacilities(values);
      if (!r.ok) return fail(r.errors);
      const d = r.data;
      const { error } = await sb.from("properties")
        .update({ max_guests: d.maxGuests, rooms_count: d.roomsCount, facilities_count: d.facilitiesCount }).eq("id", id);
      if (error) return fail({ form: FAILED });
      const { error: e2 } = await sb.rpc("set_property_amenities", { p_property: id, p_ids: d.amenityIds });
      if (e2) return fail({ amenities: "اختر من القائمة فقط" });
      break;
    }
    case "pricing": {
      const r = parsePricing(values);
      if (!r.ok) return fail(r.errors);
      const d = r.data;
      const { error } = await sb.from("properties").update({
        check_in_time: d.checkIn, check_out_time: d.checkOut, working_days: d.workingDays, min_nights: d.minNights,
      }).eq("id", id);
      if (error) return fail({ form: FAILED });
      // Base, Thu/Fri and periods are replaced in one transaction (migration 0013).
      const { error: e2 } = await sb.rpc("save_property_pricing", {
        p_property: id, p_unit: d.bookingUnit, p_base: d.basePrice, p_weekend: d.weekendPrice,
        p_periods: d.bookingUnit === "period" ? d.periods : [],
      });
      if (e2) return fail({ form: dbErrorMessage(e2) });
      break;
    }
    case "policies": {
      const r = parsePolicies(values);
      if (!r.ok) return fail(r.errors);
      const { error } = await sb.from("properties").update({
        booking_mode: r.data.bookingMode, cancellation_policy_id: r.data.cancellationPolicyId, license_number: r.data.licenseNumber,
      }).eq("id", id);
      if (error) return fail({ cancellation_policy_id: "اختر سياسة الإلغاء" });
      break;
    }
    case "plan": {
      const r = parsePlan(values);
      if (!r.ok) return fail(r.errors);
      const { error } = await sb.from("users").update({ selected_plan_id: r.data.planId }).eq("id", user.id);
      if (error) return fail({ plan_id: "اختر الخطة" });
      break;
    }
    case "payments": {
      const r = parseBank(values);
      if (!r.ok) return fail(r.errors);
      const d = r.data;
      const row = { bank_name: d.bankName, iban: d.iban, beneficiary_name: d.beneficiaryName, national_id_last4: d.nationalIdLast4 };
      const { data: existing } = await sb.from("bank_accounts").select("id")
        .eq("holder_type", "owner").eq("holder_id", user.id).order("created_at").limit(1).maybeSingle();
      const { error } = existing
        ? await sb.from("bank_accounts").update(row).eq("id", existing.id)
        : await sb.from("bank_accounts").insert({ ...row, holder_type: "owner", holder_id: user.id, verification_status: "pending" });
      if (error) return fail({ form: FAILED });
      break;
    }
  }

  await refreshProgress(id, step);
  return { ok: true };
}

/** Wizard save: on success moves to the next step (or review). */
export async function saveStep(id: string, step: StepKey, _prev: StepState, form: FormData): Promise<StepState> {
  const r = await persistStep(id, step, form);
  if (!r.ok) return r;
  const next = nextStep(step);
  redirect(next ? `/owner/onboarding/${id}/${next}` : `/owner/onboarding/${id}/review`);
}

/** In-place save for /owner/property: stays on the page and confirms. */
export async function saveSection(id: string, step: StepKey, _prev: StepState, form: FormData): Promise<StepState> {
  const r = await persistStep(id, step, form);
  if (!r.ok) return r;
  revalidatePath("/owner", "layout");
  return { ok: true, message: "تم الحفظ", values: formValues(form) };
}

const PATH = (id: string) => new RegExp(`^${id}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.webp$`);

/** Records a photo the browser already uploaded to property-images/<id>/<uuid>.webp. */
export async function registerImage(id: string, path: string): Promise<StepState> {
  await requireRole("owner");
  const property = await loadProperty(id);
  if (!property) return NOT_FOUND;
  if (!PATH(id).test(path)) return { ok: false, errors: { form: "مسار الصورة غير صالح" } };
  if (property.images.length >= MAX_PHOTOS) return { ok: false, errors: { form: `يمكنك إضافة ${MAX_PHOTOS} صورة كحد أقصى` } };
  const sb = await createServerSupabase();
  const last = property.images.at(-1)?.sortOrder ?? -1;
  const { error } = await sb.from("property_images").insert({
    property_id: id, path, sort_order: last + 1, is_cover: !property.images.some((i) => i.isCover),
  });
  if (error) return { ok: false, errors: { form: FAILED } };
  await refreshProgress(id, "photos");
  return { ok: true };
}

export async function removeImage(id: string, imageId: string): Promise<StepState> {
  await requireRole("owner");
  const property = await loadProperty(id);
  const image = property?.images.find((i) => i.id === imageId);
  if (!property || !image) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.from("property_images").delete().eq("id", imageId);
  if (error) return { ok: false, errors: { form: dbErrorMessage(error) } };
  await sb.storage.from("property-images").remove([image.path]);
  const rest = property.images.filter((i) => i.id !== imageId);
  if (image.isCover && rest.length) await sb.rpc("set_property_cover", { p_image: rest[0].id });
  await refreshProgress(id, null);
  return { ok: true };
}

export async function setCover(id: string, imageId: string): Promise<StepState> {
  await requireRole("owner");
  const property = await loadProperty(id);
  if (!property || !property.images.some((i) => i.id === imageId)) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_property_cover", { p_image: imageId });
  return error ? { ok: false, errors: { form: FAILED } } : { ok: true };
}

export type SubmitState = { ok: boolean; message?: string; step?: StepKey | null };

export async function submitForReview(id: string): Promise<SubmitState> {
  await requireRole("owner");
  const property = await loadProperty(id);
  if (!property) return { ok: false, message: "لم نجد هذا العقار" };
  if (property.status !== "draft") return { ok: true };
  const sb = await createServerSupabase();
  const { error } = await sb.from("properties").update({ status: "pending_review" }).eq("id", id);
  if (error) {
    const m = submitErrorMessage(error.message);
    return { ok: false, message: m.message, step: m.step };
  }
  return { ok: true };
}
