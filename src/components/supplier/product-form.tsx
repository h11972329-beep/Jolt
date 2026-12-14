"use client";
import { useActionState } from "react";
import { SelectField, StepFooter, TextField, pick, pickList, useSavedToast } from "@/components/onboarding/fields";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/ui/input";
import { PRICE_TYPES, PRICE_TYPE_LABEL, STOCK, STOCK_LABEL } from "@/lib/supplier/product-schemas";
import type { ProductDetail } from "@/lib/supplier/products.server";
import type { StepState } from "@/app/owner/onboarding/actions";

const riyals = (h: number | null | undefined) => (h === null || h === undefined ? null : String(h / 100));
const box = "space-y-4 rounded-card border border-line/70 bg-white p-5 shadow-soft";
const legend = "mb-1 text-lg font-bold text-ink";
const check = "flex items-center gap-2 text-sm text-ink";

/** The product's main form: five sections in the spec's order. Cities are the store's; unticking one excludes it. */
export function ProductForm({ action, categories, cities, initial, vatRegistered }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>;
  categories: { id: number; name: string }[]; cities: { id: number; name: string }[];
  initial: ProductDetail | null; vatRegistered: boolean;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  const area = (name: string, label: string, saved: string | null | undefined, rows: number, max: number, hint?: string) => (
    <div>
      <Label htmlFor={`f-${name}`}>{label}</Label>
      <Textarea id={`f-${name}`} name={name} rows={rows} maxLength={max} defaultValue={pick(v, name, saved)}
        aria-invalid={e[name] ? true : undefined} aria-describedby={e[name] ? `f-${name}-error` : undefined} />
      {e[name] ? <FieldError id={`f-${name}-error`}>{e[name]}</FieldError> : hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  );
  const checked = (name: string, saved: boolean) => (v ? v[name] === "on" : saved);
  const excluded = new Set((initial?.excludedCityIds ?? []).map(String));
  const served = v ? pickList(v, "serve", []) : cities.map((c) => String(c.id)).filter((c) => !excluded.has(c));
  const specs = (initial?.specs ?? []).map((s) => `${s.label}: ${s.value}`).join("\n");
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset className={box}>
        <legend className={legend}>البيانات</legend>
        <TextField label="اسم المنتج" name="name" required maxLength={120} defaultValue={pick(v, "name", initial?.name)} error={e.name} />
        <SelectField label="القسم" name="category" defaultValue={pick(v, "category", initial?.categoryId)} error={e.category}>
          <option value="">اختر القسم</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <TextField label="العلامة التجارية (اختياري)" name="brand" maxLength={60} defaultValue={pick(v, "brand", initial?.brand)} error={e.brand} />
        {area("description", "الوصف", initial?.description, 5, 4000, "ما يحتاج المشتري معرفته: المقاسات، الخامة، الاستخدام.")}
        {area("specs", "المواصفات (اختياري)", specs, 4, 4000, "سطر لكل مواصفة بالشكل «الاسم: القيمة»، مثل «اللون: رمادي».")}
        <TextField label="رابط فيديو (اختياري)" name="video_url" dir="ltr" inputMode="url" defaultValue={pick(v, "video_url", initial?.videoUrl)} error={e.video_url}
          hint="من YouTube أو Vimeo." />
      </fieldset>

      <fieldset className={box}>
        <legend className={legend}>السعر</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="السعر الأساسي (ريال)" name="base_price" inputMode="decimal" dir="ltr" defaultValue={pick(v, "base_price", riyals(initial?.basePrice))} error={e.base_price}
            hint="السعر المعتاد لغير المشتركين." />
          <TextField label="سعر مشترك Jolt (ريال)" name="partner_price" inputMode="decimal" dir="ltr" defaultValue={pick(v, "partner_price", riyals(initial?.partnerPrice))}
            error={e.partner_price} hint="أقل من السعر الأساسي. اتركه فارغاً إن لم يوجد." />
        </div>
        <SelectField label="نوع السعر" name="price_type" defaultValue={pick(v, "price_type", initial?.priceType ?? "fixed")} error={e.price_type}>
          {PRICE_TYPES.map((t) => <option key={t} value={t}>{PRICE_TYPE_LABEL[t]}</option>)}
        </SelectField>
        <label className={check}><input type="checkbox" name="show_negotiable" defaultChecked={checked("show_negotiable", initial?.showNegotiable ?? false)} className="size-4" /> أظهر «السعر قابل للتفاوض»</label>
        {vatRegistered && (
          <label className={check}><input type="checkbox" name="prices_include_vat" defaultChecked={checked("prices_include_vat", initial?.pricesIncludeVat ?? true)} className="size-4" /> الأسعار شاملة ضريبة القيمة المضافة</label>
        )}
        <TextField label="آخر يوم لصلاحية السعر (اختياري)" name="offer_valid_until" type="date" dir="ltr" defaultValue={pick(v, "offer_valid_until", initial?.offerValidUntil)}
          error={e.offer_valid_until} hint="بعده تختفي شارة شريك Jolt حتى تحدّث السعر." />
      </fieldset>

      <fieldset className={box}>
        <legend className={legend}>المخزون</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="الكمية المتوفرة" name="quantity" inputMode="numeric" dir="ltr" defaultValue={pick(v, "quantity", initial?.quantity)} error={e.quantity} />
          <SelectField label="حالة المخزون" name="stock_status" defaultValue={pick(v, "stock_status", initial?.stockStatus)} error={e.stock_status}>
            <option value="">اختر</option>
            {STOCK.map((s) => <option key={s} value={s}>{STOCK_LABEL[s]}</option>)}
          </SelectField>
          <TextField label="أقل كمية للطلب" name="min_order_qty" inputMode="numeric" dir="ltr" defaultValue={pick(v, "min_order_qty", initial?.minOrderQty ?? 1)} error={e.min_order_qty} />
        </div>
      </fieldset>

      <fieldset className={box}>
        <legend className={legend}>التوصيل والتركيب</legend>
        <div>
          <p className="mb-2 text-sm font-medium text-ink">المدن التي يخدمها المنتج</p>
          {cities.length === 0 ? <p className="text-sm text-muted">أضف مدن متجرك من الإعدادات أولاً.</p> : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {cities.map((c) => (
                <label key={c.id} className={check}>
                  <input type="hidden" name="area" value={c.id} />
                  <input type="checkbox" name="serve" value={c.id} defaultChecked={served.includes(String(c.id))} className="size-4" /> {c.name}
                </label>
              ))}
            </div>
          )}
          <p className="mt-1.5 text-xs text-muted">رسوم التوصيل والتركيب لكل مدينة من إعدادات المتجر، ويمكنك تغييرها لهذا المنتج بعد الحفظ.</p>
        </div>
        <label className={check}><input type="checkbox" name="installation_available" defaultChecked={checked("installation_available", initial?.installationAvailable ?? false)} className="size-4" /> المنتج يحتاج تركيباً ونقدمه</label>
      </fieldset>

      <fieldset className={box}>
        <legend className={legend}>الضمان والشروط</legend>
        {area("warranty", "الضمان", initial?.warranty, 2, 500, "مثل «سنتان على المحرك» أو «بدون ضمان».")}
        {area("sale_terms", "شروط البيع", initial?.saleTerms, 3, 3000)}
        {area("return_policy", "سياسة الاسترجاع والاستبدال", initial?.returnPolicy, 3, 3000)}
        {!initial && <p className="text-xs text-muted">تُملأ من شروط متجرك الافتراضية إن تركتها فارغة.</p>}
      </fieldset>

      <StepFooter pending={pending} label={initial ? "حفظ" : "إنشاء المنتج"} formError={e.form} />
    </form>
  );
}
