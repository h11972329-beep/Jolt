"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadMyProduct } from "@/lib/supplier/products.server";
import { parseOffer, parseProduct, parseVariants } from "@/lib/supplier/product-schemas";
import { feeHalalas } from "@/lib/supplier/schemas";
import { incompleteMessage, supplierErrorMessage } from "@/lib/supplier/errors";
import { formValues } from "@/lib/provider/form-values";
import type { StepState } from "@/app/owner/onboarding/actions";

type Result = { ok: boolean; message?: string; errors?: { form?: string } };
const NOT_FOUND = { ok: false, errors: { form: "لم نجد هذا المنتج في متجرك" } } as const;
const refresh = (id?: string) => {
  revalidatePath("/supplier/products");
  if (id) revalidatePath(`/supplier/products/${id}`);
  revalidatePath("/supplier");
};
const dbFail = (e: { message?: string; details?: string | null; code?: string }) => incompleteMessage(e) ?? supplierErrorMessage(e);

/** Saves the main product form; a new product goes to its edit page, where photos and offers are added. */
export async function saveProduct(id: string | null, _prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("supplier");
  const values = formValues(form, ["area", "serve"]);
  const fail = (errors: Record<string, string>): StepState => ({ ok: false, errors, values });
  if (id && !(await loadMyProduct(id))) return fail({ form: NOT_FOUND.errors.form });
  const p = parseProduct(values);
  if (!p.ok) return fail(p.errors);
  const d = p.data;
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("save_product", { p_id: id, p: {
    name: d.name, category_id: d.categoryId, brand: d.brand, description: d.description, specs: d.specs, video_url: d.videoUrl,
    base_price: d.basePrice, partner_price: d.partnerPrice, price_type: d.priceType, show_negotiable: d.showNegotiable,
    prices_include_vat: d.pricesIncludeVat, min_order_qty: d.minOrderQty, quantity: d.quantity, stock_status: d.stockStatus,
    offer_valid_until: d.offerValidUntil, installation_available: d.installationAvailable, excluded_city_ids: d.excludedCityIds,
    warranty: d.warranty, sale_terms: d.saleTerms, return_policy: d.returnPolicy,
  } });
  if (error) return fail({ form: dbFail(error) });
  refresh(id ?? undefined);
  if (!id) redirect(`/supplier/products/${data}?created=1`);
  return { ok: true, message: "تم حفظ المنتج" };
}

const photoPath = (supplier: string, product: string) => new RegExp(`^${supplier}/${product}/[A-Za-z0-9._-]{1,100}$`);

export async function addProductPhoto(id: string, path: string): Promise<Result> {
  await requireRole("supplier");
  const p = await loadMyProduct(id);
  if (!p) return NOT_FOUND;
  if (!photoPath(p.supplierId, p.id).test(path)) return { ok: false, errors: { form: "مسار الصورة غير صالح" } };
  if (p.images.length >= 10) return { ok: false, errors: { form: "الحد الأقصى 10 صور" } };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_product_images", { p_product: id, p_paths: [...p.images.map((i) => i.path), path] });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  refresh(id);
  return { ok: true };
}

export async function removeProductPhoto(id: string, path: string): Promise<Result> {
  await requireRole("supplier");
  const p = await loadMyProduct(id);
  if (!p || !p.images.some((i) => i.path === path)) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_product_images", { p_product: id, p_paths: p.images.map((i) => i.path).filter((x) => x !== path) });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  await sb.storage.from("supplier-media").remove([path]);
  refresh(id);
  return { ok: true };
}

/** Makes a photo the cover (moves it first). */
export async function makeCoverPhoto(id: string, path: string): Promise<Result> {
  await requireRole("supplier");
  const p = await loadMyProduct(id);
  if (!p || !p.images.some((i) => i.path === path)) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_product_images", { p_product: id, p_paths: [path, ...p.images.map((i) => i.path).filter((x) => x !== path)] });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  refresh(id);
  return { ok: true };
}

export async function saveVariants(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("supplier");
  const values = formValues(form);
  const p = await loadMyProduct(id);
  if (!p) return { ok: false, errors: { form: NOT_FOUND.errors.form }, values };
  const v = parseVariants(values, p.basePrice, p.partnerPrice);
  if (!v.ok) return { ok: false, errors: { form: v.errors.rows ?? "راجع الخيارات" }, values };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("save_product_variants", { p_product: id, p_rows: v.data.map((r) => ({
    id: r.id, name: r.name, sku: r.sku, base_price: r.basePrice, partner_price: r.partnerPrice, quantity: r.quantity, stock_status: r.stockStatus,
  })) });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) }, values };
  refresh(id);
  return { ok: true, message: "تم حفظ الخيارات" };
}

/**
 * Per-city overrides. Delivery: `sfee_<id>`, `smin_<id>`, `smax_<id>` (all empty = the city's defaults).
 * Installation: `ioff_<id>` turns it off for the city; `ifee_<id>` changes its fee.
 */
export async function saveRates(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("supplier");
  const values = formValues(form);
  const fail = (m: string): StepState => ({ ok: false, errors: { form: m }, values });
  const p = await loadMyProduct(id);
  if (!p) return fail(NOT_FOUND.errors.form);
  const str = (k: string) => (typeof values[k] === "string" ? (values[k] as string).trim() : "");
  const shipping: { city_id: number; fee: number; lead_days_min: number; lead_days_max: number }[] = [];
  const installation: { city_id: number; available: boolean; fee: number }[] = [];
  for (const a of p.areas) {
    const c = a.cityId;
    if (str(`sfee_${c}`) || str(`smin_${c}`) || str(`smax_${c}`)) {
      const fee = feeHalalas(str(`sfee_${c}`));
      const min = Number(str(`smin_${c}`) || NaN), max = Number(str(`smax_${c}`) || NaN);
      if (fee === null) return fail(`${a.name}: الرسوم بالريال بين 0 و100000`);
      if (![min, max].every((n) => Number.isInteger(n) && n >= 0 && n <= 180)) return fail(`${a.name}: مدة التوصيل بالأيام بين 0 و180`);
      if (max < min) return fail(`${a.name}: مدة التوصيل «إلى» يجب ألا تقل عن «من»`);
      shipping.push({ city_id: c, fee, lead_days_min: min, lead_days_max: max });
    }
    if (values[`ioff_${c}`] === "on" || str(`ifee_${c}`)) {
      const fee = feeHalalas(str(`ifee_${c}`));
      if (fee === null) return fail(`${a.name}: الرسوم بالريال بين 0 و100000`);
      installation.push({ city_id: c, available: values[`ioff_${c}`] !== "on", fee });
    }
  }
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_product_rates", { p_product: id, p_shipping: shipping, p_installation: installation });
  if (error) return fail(supplierErrorMessage(error));
  refresh(id);
  return { ok: true, message: "تم حفظ رسوم المدن" };
}

export async function saveOffer(id: string, _prev: StepState, form: FormData): Promise<StepState> {
  await requireRole("supplier");
  const values = formValues(form);
  if (!(await loadMyProduct(id))) return { ok: false, errors: { form: NOT_FOUND.errors.form }, values };
  const o = parseOffer(values);
  if (!o.ok) return { ok: false, errors: o.errors, values };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("save_offer", { p_id: null, p_product: id, p: {
    kind: o.data.kind, value: o.data.value, value_kind: o.data.valueKind, min_qty: o.data.minQty, starts_at: o.data.startsAt, ends_at: o.data.endsAt,
  } });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) }, values };
  refresh(id);
  return { ok: true, message: "تمت إضافة العرض" };
}

export async function toggleOffer(id: string, offerId: string, active: boolean): Promise<Result> {
  await requireRole("supplier");
  const p = await loadMyProduct(id);
  if (!p || !p.offers.some((o) => o.id === offerId)) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_offer_active", { p_offer: offerId, p_active: active });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  refresh(id);
  return { ok: true, message: active ? "تم تفعيل العرض" : "تم إيقاف العرض" };
}

export async function deleteOffer(id: string, offerId: string): Promise<Result> {
  await requireRole("supplier");
  const p = await loadMyProduct(id);
  if (!p || !p.offers.some((o) => o.id === offerId)) return NOT_FOUND;
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("delete_offer", { p_offer: offerId });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  refresh(id);
  return { ok: true, message: "تم حذف العرض" };
}

export async function publishProduct(id: string): Promise<Result> {
  await requireRole("supplier");
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("publish_product", { p_product: id });
  if (error) return { ok: false, errors: { form: dbFail(error) } };
  refresh(id);
  return { ok: true, message: data === "pending_review" ? "أُرسل المنتج للمراجعة، سننشره بعد اعتماده" : "تم نشر المنتج" };
}

export async function setProductHidden(id: string, hidden: boolean): Promise<Result> {
  await requireRole("supplier");
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_product_visibility", { p_product: id, p_hidden: hidden });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  refresh(id);
  return { ok: true, message: hidden ? "تم إخفاء المنتج" : "عاد المنتج للظهور" };
}

export async function deleteProduct(id: string): Promise<Result> {
  await requireRole("supplier");
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("delete_product", { p_product: id });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  const paths = (data as string[] | null) ?? [];
  if (paths.length) await sb.storage.from("supplier-media").remove(paths);
  refresh();
  redirect("/supplier/products?deleted=1");
}
