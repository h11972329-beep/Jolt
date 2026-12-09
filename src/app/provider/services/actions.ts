"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadMyProvider, loadMyService } from "@/lib/provider/data.server";
import { MAX_SERVICE_PHOTOS, parseAvailability, parseService } from "@/lib/provider/schemas";
import { providerErrorMessage } from "@/lib/provider/errors";
import { formValues } from "@/lib/provider/form-values";
import type { StepState } from "@/app/owner/onboarding/actions";

const NOT_FOUND: StepState = { ok: false, errors: { form: "الخدمة غير موجودة" } };
const PATH = (id: string) => new RegExp(`^${id}/[0-9a-f-]{36}\\.webp$`, "i");
type Result = { ok: boolean; errors?: Record<string, string> };

function serviceRow(d: ReturnType<typeof parseService> & { ok: true }) {
  const s = d.data;
  return {
    name: s.name, category_id: s.categoryId, description: s.description, price: s.price,
    rental_duration_minutes: s.durationMinutes, delivery_terms: s.deliveryTerms, setup_terms: s.setupTerms,
  };
}
const refresh = (id?: string) => {
  revalidatePath("/provider", "layout");
  if (id) revalidatePath(`/provider/services/${id}`);
};

/** A new service starts in review with a default weekly availability; the provider then adds photos. */
export async function createService(_prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("provider");
  const values = formValues(form);
  const parsed = parseService(values);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values };
  const me = await loadMyProvider();
  if (!me) return { ok: false, errors: { form: "أكمل بيانات المنشأة أولاً" }, values };
  if (me.status === "suspended") return { ok: false, errors: { form: "حسابك موقوف" }, values };
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("services").insert({ provider_id: me.id, ...serviceRow(parsed) }).select("id").single();
  if (error || !data) return { ok: false, errors: { form: providerErrorMessage(error) }, values };
  await sb.from("service_availability").insert({ service_id: data.id, weekdays: [0, 1, 2, 3, 4, 5, 6], start_time: "08:00", end_time: "23:00" });
  refresh();
  redirect(`/provider/services/${data.id}?new=1`);
}

export async function updateService(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("provider");
  const values = formValues(form);
  const parsed = parseService(values);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values };
  if (!(await loadMyService(id))) return { ...NOT_FOUND, values };
  const sb = await createServerSupabase();
  const { error } = await sb.from("services").update(serviceRow(parsed)).eq("id", id);
  if (error) return { ok: false, errors: { form: providerErrorMessage(error) }, values };
  refresh(id);
  return { ok: true, message: "تم الحفظ" };
}

/** Replaces the weekly availability row (per-date exceptions come with ordering). */
export async function saveAvailability(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("provider");
  const values = formValues(form, ["weekdays"]);
  const parsed = parseAvailability(values);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values };
  if (!(await loadMyService(id))) return { ...NOT_FOUND, values };
  const sb = await createServerSupabase();
  const del = await sb.from("service_availability").delete().eq("service_id", id).is("exception_date", null);
  const ins = del.error ? del : await sb.from("service_availability").insert({
    service_id: id, weekdays: parsed.data.weekdays, start_time: parsed.data.start, end_time: parsed.data.end,
  });
  if (ins.error) return { ok: false, errors: { form: providerErrorMessage(ins.error) }, values };
  refresh(id);
  return { ok: true, message: "تم حفظ الأوقات" };
}

export async function setServiceActive(id: string, active: boolean): Promise<Result> {
  await requireRole("provider");
  if (!(await loadMyService(id))) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.from("services").update({ active }).eq("id", id);
  if (error) return { ok: false, errors: { form: providerErrorMessage(error) } };
  refresh(id);
  return { ok: true };
}

export async function addServiceImage(id: string, path: string): Promise<Result> {
  await requireRole("provider");
  const service = await loadMyService(id);
  if (!service) return NOT_FOUND;
  if (!PATH(id).test(path)) return { ok: false, errors: { form: "مسار الصورة غير صالح" } };
  if (service.images.length >= MAX_SERVICE_PHOTOS) return { ok: false, errors: { form: `يمكنك إضافة ${MAX_SERVICE_PHOTOS} صور كحد أقصى` } };
  const sb = await createServerSupabase();
  const { error } = await sb.from("service_images").insert({ service_id: id, path, sort_order: (service.images.at(-1)?.sortOrder ?? -1) + 1 });
  if (error) return { ok: false, errors: { form: providerErrorMessage(error) } };
  refresh(id);
  return { ok: true };
}

export async function removeServiceImage(id: string, imageId: string): Promise<Result> {
  await requireRole("provider");
  const service = await loadMyService(id);
  const image = service?.images.find((i) => i.id === imageId);
  if (!service || !image) return NOT_FOUND;
  if (service.status === "active" && service.images.length <= 1) return { ok: false, errors: { form: "الخدمة المنشورة تحتاج صورة واحدة على الأقل" } };
  const sb = await createServerSupabase();
  const { error } = await sb.from("service_images").delete().eq("id", imageId);
  if (error) return { ok: false, errors: { form: providerErrorMessage(error) } };
  await sb.storage.from("service-images").remove([image.path]);
  refresh(id);
  return { ok: true };
}

/** A returned service goes back to the review queue. */
export async function resubmitService(id: string): Promise<Result> {
  await requireRole("provider");
  const service = await loadMyService(id);
  if (!service) return NOT_FOUND;
  if (service.status !== "inactive") return { ok: false, errors: { form: "الخدمة ليست معادة للتعديل" } };
  if (!service.imageCount) return { ok: false, errors: { form: "أضف صورة واحدة على الأقل قبل الإرسال" } };
  const sb = await createServerSupabase();
  const { error } = await sb.from("services").update({ status: "pending_review" }).eq("id", id);
  if (error) return { ok: false, errors: { form: providerErrorMessage(error) } };
  refresh(id);
  return { ok: true };
}
