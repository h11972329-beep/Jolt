"use client";
import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { StepFooter, pick, useSavedToast } from "@/components/onboarding/fields";
import { formatSAR } from "@/lib/money";
import type { ProductDetail } from "@/lib/supplier/products.server";
import type { StepState } from "@/app/owner/onboarding/actions";

const riyals = (h: number | undefined) => (h === undefined ? null : String(h / 100));

/** Per-city delivery and installation for this product; empty fields keep the store's defaults. */
export function ProductRates({ action, product }: { action: (prev: StepState, fd: FormData) => Promise<StepState>; product: ProductDetail }) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const v = state.values;
  const cities = product.areas.filter((a) => !product.excludedCityIds.includes(a.cityId));
  if (cities.length === 0) return <p className="text-sm text-muted">لا مدن مختارة لهذا المنتج.</p>;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <p className="text-sm text-muted">اترك الحقول فارغة لاستخدام رسوم المتجر الافتراضية.</p>
      {cities.map((a) => {
        const s = product.shipping.find((x) => x.cityId === a.cityId), ins = product.installation.find((x) => x.cityId === a.cityId);
        return (
          <div key={a.cityId} className="space-y-2 rounded-control border border-line p-3">
            <p className="font-semibold text-ink">{a.name}</p>
            {a.deliveryAvailable ? (
              <div className="grid gap-2 sm:grid-cols-3">
                <Input aria-label={`رسوم التوصيل إلى ${a.name}`} placeholder={`التوصيل: ${formatSAR(a.deliveryFee)}`} inputMode="decimal" dir="ltr"
                  name={`sfee_${a.cityId}`} defaultValue={pick(v, `sfee_${a.cityId}`, riyals(s?.fee))} />
                <Input aria-label={`أقل مدة توصيل إلى ${a.name} بالأيام`} placeholder={`من ${a.leadDaysMin} يوم`} inputMode="numeric" dir="ltr"
                  name={`smin_${a.cityId}`} defaultValue={pick(v, `smin_${a.cityId}`, s?.leadDaysMin)} />
                <Input aria-label={`أطول مدة توصيل إلى ${a.name} بالأيام`} placeholder={`إلى ${a.leadDaysMax} يوم`} inputMode="numeric" dir="ltr"
                  name={`smax_${a.cityId}`} defaultValue={pick(v, `smax_${a.cityId}`, s?.leadDaysMax)} />
              </div>
            ) : <p className="text-sm text-muted">لا توصيل لهذه المدينة في إعدادات المتجر.</p>}
            {product.installationAvailable && (
              <div className="flex flex-wrap items-center gap-3">
                <Input aria-label={`رسوم التركيب في ${a.name}`} placeholder={`التركيب: ${formatSAR(a.installationFee)}`} inputMode="decimal" dir="ltr" className="max-w-48"
                  name={`ifee_${a.cityId}`} defaultValue={pick(v, `ifee_${a.cityId}`, riyals(ins?.fee))} />
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" name={`ioff_${a.cityId}`} defaultChecked={v ? v[`ioff_${a.cityId}`] === "on" : ins ? !ins.available : false} className="size-4" />
                  لا تركيب في هذه المدينة
                </label>
              </div>
            )}
          </div>
        );
      })}
      <StepFooter pending={pending} label="حفظ رسوم المدن" formError={state.errors?.form} />
    </form>
  );
}
