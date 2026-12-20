"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadMyProvider } from "@/lib/provider/data.server";
import { parseBusiness, parseCoverage, parseDistrictRates, parsePaymentMethods } from "@/lib/provider/schemas";
import { parseBank } from "@/lib/onboarding/schemas";
import { providerErrorMessage } from "@/lib/provider/errors";
import { providerStage } from "@/lib/provider/steps";
import { formValues } from "@/lib/provider/form-values";
import type { StepState } from "@/app/owner/onboarding/actions";

export type ProviderFormStep = "business" | "coverage" | "payments" | "bank";
const NEXT: Record<ProviderFormStep, string> = {
  business: "/provider/onboarding/coverage", coverage: "/provider/onboarding/services",
  payments: "/provider/onboarding/bank", bank: "/provider/onboarding/review",
};
const FAILED = "تعذر الحفظ، حاول مرة أخرى";

/** Saves one part of the provider's details. The wizard moves on to the next step; settings stay and confirm. */
export async function saveProviderStep(step: ProviderFormStep, mode: "wizard" | "settings", _prev: StepState, form: FormData): Promise<StepState> {
  const user = await requireRole("provider");
  const values = formValues(form, ["method"]);
  const fail = (errors: Record<string, string>): StepState => ({ ok: false, errors, values });
  const me = await loadMyProvider();
  if (providerStage(me) === "in_review") return fail({ form: "بياناتك قيد المراجعة، ستتمكن من التعديل بعد رد فريق Jolt" });
  if (!me && step !== "business") return fail({ form: "ابدأ ببيانات المنشأة" });
  const sb = await createServerSupabase();

  if (step === "business") {
    const p = parseBusiness(values);
    if (!p.ok) return fail(p.errors);
    const row = { business_name: p.data.businessName, cr_number: p.data.crNumber, contact_phone: p.data.contactPhone,
      base_city_id: p.data.cityId, description: p.data.description };
    const { error } = me
      ? await sb.from("service_providers").update(row).eq("id", me.id)
      : await sb.from("service_providers").insert({ user_id: user.id, ...row });
    if (error) return fail({ form: providerErrorMessage(error) });
  } else if (step === "coverage") {
    const p = parseCoverage(values);
    if (!p.ok) return fail(p.errors);
    const rates = parseDistrictRates(values);
    if (!rates.ok) return fail(rates.errors);
    const keep = p.data.map((r) => r.cityId);
    // Upsert first: if the delete then fails, the provider keeps extra cities rather than none.
    const up = await sb.from("provider_coverage").upsert(
      p.data.map((r) => ({ provider_id: me!.id, city_id: r.cityId, delivery_fee: r.deliveryFee, travel_minutes: r.travelMinutes })),
      { onConflict: "provider_id,city_id" });
    if (up.error) return fail({ form: FAILED });
    const del = await sb.from("provider_coverage").delete().eq("provider_id", me!.id).not("city_id", "in", `(${keep.join(",")})`);
    if (del.error) return fail({ form: FAILED });
    // District prices: filled districts are kept, blank ones fall back to the city's price. Leaving a city already
    // dropped its districts (database trigger).
    const keepDistricts = rates.data.map((r) => r.districtId);
    if (keepDistricts.length) {
      const ur = await sb.from("provider_district_rates").upsert(
        rates.data.map((r) => ({ provider_id: me!.id, district_id: r.districtId, delivery_fee: r.deliveryFee, travel_minutes: r.travelMinutes })),
        { onConflict: "provider_id,district_id" });
      if (ur.error) return fail({ coverage: ur.error.message.includes("DISTRICT_INVALID") ? "اختر أحياء من المدن التي تخدمها" : FAILED });
    }
    const dr = keepDistricts.length
      ? await sb.from("provider_district_rates").delete().eq("provider_id", me!.id).not("district_id", "in", `(${keepDistricts.join(",")})`)
      : await sb.from("provider_district_rates").delete().eq("provider_id", me!.id);
    if (dr.error) return fail({ form: FAILED });
  } else if (step === "payments") {
    const methods = values.method as string[];
    const p = parsePaymentMethods({ cash: methods.includes("cash"), online: methods.includes("online"), deposit: methods.includes("deposit") });
    if (!p.ok) return fail(p.errors);
    const { error } = await sb.from("service_providers").update({ accepts_cash: p.data.acceptsCash, accepts_online: p.data.acceptsOnline, deposit_required: p.data.depositRequired }).eq("id", me!.id);
    if (error) return fail({ form: FAILED });
  } else {
    const p = parseBank(values);
    if (!p.ok) return fail(p.errors);
    const row = { bank_name: p.data.bankName, iban: p.data.iban, beneficiary_name: p.data.beneficiaryName, national_id_last4: p.data.nationalIdLast4 };
    const { data: existing } = await sb.from("bank_accounts").select("id").eq("holder_type", "provider").eq("holder_id", me!.id).order("created_at").limit(1).maybeSingle();
    const { error } = existing
      ? await sb.from("bank_accounts").update(row).eq("id", existing.id)
      : await sb.from("bank_accounts").insert({ holder_type: "provider", holder_id: me!.id, ...row });
    if (error) return fail({ form: FAILED });
  }

  revalidatePath("/provider", "layout");
  if (mode === "wizard") redirect(NEXT[step]);
  return { ok: true, message: "تم الحفظ" };
}

export type SubmitState = { ok: boolean; message?: string };
export async function submitProvider(): Promise<SubmitState> {
  await requireRole("provider");
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("submit_provider");
  if (error) return { ok: false, message: providerErrorMessage(error) };
  revalidatePath("/provider", "layout");
  redirect("/provider?sent=1");
}
