"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { parseServiceAreas, parseSupplierProfile, parseSupplierTerms } from "@/lib/supplier/schemas";
import { supplierErrorMessage } from "@/lib/supplier/errors";
import { SUPPLIER_TERMS_VERSION } from "@/lib/supplier/terms";
import { formValues } from "@/lib/provider/form-values";
import type { StepState } from "@/app/owner/onboarding/actions";

export type SupplierFormStep = "profile" | "areas" | "terms";
const NEXT: Record<SupplierFormStep, string> = {
  profile: "/supplier/onboarding/areas", areas: "/supplier/onboarding/terms", terms: "/supplier/onboarding/review",
};

/** Saves one part of the store. The wizard moves on; settings stays and confirms. */
export async function saveSupplierStep(step: SupplierFormStep, mode: "wizard" | "settings", _prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("supplier");
  const values = formValues(form);
  const fail = (errors: Record<string, string>): StepState => ({ ok: false, errors, values });
  const me = await loadMySupplier();
  if (me?.status === "pending_review") return fail({ form: "متجرك قيد المراجعة، ستتمكن من التعديل بعد رد فريق Jolt" });
  if (!me && step !== "profile") return fail({ form: "ابدأ ببيانات المنشأة" });
  const sb = await createServerSupabase();

  let error: { code?: string; message?: string } | null = null;
  if (step === "profile") {
    const p = parseSupplierProfile(values);
    if (!p.ok) return fail(p.errors);
    const d = p.data;
    ({ error } = await sb.rpc("save_supplier_profile", { p: {
      trade_name: d.tradeName, legal_name: d.legalName, cr_number: d.crNumber, vat_number: d.vatNumber, contact_phone: d.contactPhone,
      email: d.email, main_city_id: d.mainCityId, about: d.about,
    } }));
  } else if (step === "areas") {
    const p = parseServiceAreas(values);
    if (!p.ok) return fail(p.errors);
    ({ error } = await sb.rpc("set_supplier_areas", { p_rows: p.data.map((a) => ({
      city_id: a.cityId, delivery_available: a.deliveryAvailable, delivery_fee: a.deliveryFee, installation_available: a.installationAvailable,
      installation_fee: a.installationFee, lead_days_min: a.leadDaysMin, lead_days_max: a.leadDaysMax,
    })) }));
  } else {
    const p = parseSupplierTerms(values);
    if (!p.ok) return fail(p.errors);
    ({ error } = await sb.rpc("save_supplier_terms", { p: {
      default_warranty: p.data.warranty, default_sale_terms: p.data.saleTerms, default_return_policy: p.data.returnPolicy,
    } }));
  }
  if (error) return fail({ form: supplierErrorMessage(error) });

  revalidatePath("/supplier", "layout");
  if (mode === "wizard") redirect(NEXT[step]);
  return { ok: true, message: "تم الحفظ" };
}

export type SubmitState = { ok: boolean; message?: string };
/** Sends the store for review; the supplier must tick the current supplier terms. */
export async function submitStore(_prev: SubmitState, form: FormData): Promise<SubmitState> {
  await requireRole("supplier");
  if (form.get("agree") !== "on") return { ok: false, message: "وافق على شروط الموردين قبل الإرسال" };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("submit_supplier", { p_agreement_version: SUPPLIER_TERMS_VERSION });
  if (error) return { ok: false, message: supplierErrorMessage(error) };
  revalidatePath("/supplier", "layout");
  redirect("/supplier?sent=1");
}
