"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { supplierErrorMessage } from "@/lib/supplier/errors";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { paymentSettingsSchema, payoutSchema } from "@/lib/purchases/payments";
import type { StepState } from "@/app/owner/onboarding/actions";

type Result = { ok: boolean; errors?: { form?: string } };

/** Stores the uploaded logo path and removes the previous logo file. */
export async function setSupplierLogo(path: string | null): Promise<Result> {
  await requireRole("supplier");
  const me = await loadMySupplier();
  if (!me) return { ok: false, errors: { form: "ابدأ ببيانات المنشأة" } };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_supplier_logo", { p_path: path });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  if (me.logoPath && me.logoPath !== path) await sb.storage.from("supplier-media").remove([me.logoPath]);
  revalidatePath("/supplier", "layout");
  return { ok: true };
}

const formValues = (fd: FormData) =>
  Object.fromEntries([...fd.entries()].filter(([k, v]) => !k.startsWith("$") && typeof v === "string")) as Record<string, string>;
const issues = (list: { path: PropertyKey[]; message: string }[]) =>
  Object.fromEntries(list.map((i) => [String(i.path[0] ?? "form"), purchaseErrorMessage(i.message)]));

/** Saves which payment methods owners can choose. */
export async function savePaymentMethods(_prev: StepState, fd: FormData): Promise<StepState> {
  await requireRole("supplier");
  const values = formValues(fd);
  const parsed = paymentSettingsSchema.safeParse({
    bank_transfer: values.bank_transfer === "on", payment_link: values.payment_link === "on",
    cash_on_delivery: values.cash_on_delivery === "on", deposit: values.deposit === "on",
    deposit_pct: values.deposit === "on" ? values.deposit_pct : undefined,
  });
  if (!parsed.success) return { ok: false, errors: issues(parsed.error.issues), values };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("save_payment_methods", { p: parsed.data });
  if (error) return { ok: false, errors: { form: purchaseErrorMessage(error.message) }, values };
  revalidatePath("/supplier/settings");
  return { ok: true, message: "تم حفظ طرق الدفع" };
}

/** Sends new bank details or a payment link to Jolt's review. */
export async function submitPayout(_prev: StepState, fd: FormData): Promise<StepState> {
  await requireRole("supplier");
  const values = formValues(fd);
  const parsed = payoutSchema.safeParse(values);
  if (!parsed.success) return { ok: false, errors: issues(parsed.error.issues), values };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("submit_payout_details", { p: parsed.data });
  if (error) return { ok: false, errors: { form: purchaseErrorMessage(error.message) }, values };
  revalidatePath("/supplier/settings");
  return { ok: true, message: "أُرسلت البيانات لمراجعة Jolt" };
}
