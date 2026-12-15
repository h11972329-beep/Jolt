"use client";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import type { NegotiationView, Offer } from "@/lib/negotiations/negotiations";

const riyals = (h: number | null | undefined) => (h === null || h === undefined ? "" : String(h / 100));

function Field({ id, label, name, value, required, hint, numeric = "decimal" }: {
  id: string; label: string; name: string; value: string; required?: boolean; hint?: string; numeric?: "decimal" | "numeric";
}) {
  return (
    <div>
      <Label htmlFor={id} required={required}>{label}</Label>
      <Input id={id} name={name} defaultValue={value} inputMode={numeric} dir="ltr" className="text-end" />
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** The fields both sides send; the supplier also sets fees, delivery days and how long the quote stays valid. */
export function OfferFields({ role, prefix, last, own, view, minQty }: {
  role: "owner" | "supplier"; prefix: string; last?: Offer; own?: Offer; view?: NegotiationView; minQty: number;
}) {
  const b = view?.base;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${prefix}-unit`} label="سعر الوحدة (ريال)" name="unit_price" value={riyals(last?.unitPrice)} required />
        <Field id={`${prefix}-qty`} label="الكمية" name="quantity" value={String(last?.quantity ?? view?.quantity ?? minQty)} numeric="numeric" required
          hint={minQty > 1 ? `أقل كمية للطلب ${minQty}` : undefined} />
      </div>
      {role === "supplier" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {view?.withDelivery && <Field id={`${prefix}-dlv`} label="رسوم التوصيل (ريال)" name="delivery_fee" value={riyals(own?.deliveryFee ?? b?.deliveryFee)} />}
          {view?.withInstallation && <Field id={`${prefix}-inst`} label="رسوم التركيب (ريال)" name="installation_fee" value={riyals(own?.installationFee ?? b?.installationFee)} />}
          <Field id={`${prefix}-lmin`} label="أقل مدة تسليم (أيام)" name="lead_days_min" value={String(own?.leadMin ?? b?.leadMin ?? "")} numeric="numeric" />
          <Field id={`${prefix}-lmax`} label="أقصى مدة تسليم (أيام)" name="lead_days_max" value={String(own?.leadMax ?? b?.leadMax ?? "")} numeric="numeric" />
          <Field id={`${prefix}-valid`} label="صلاحية العرض بعد القبول (أيام)" name="valid_days" value={String(own?.validDays ?? 3)} numeric="numeric"
            hint="من يوم إلى 30 يوماً" />
        </div>
      )}
      <div>
        <Label htmlFor={`${prefix}-note`}>ملاحظة (اختياري)</Label>
        <Textarea id={`${prefix}-note`} name="note" rows={2} maxLength={500} />
      </div>
    </>
  );
}

/** A counter-offer in an open negotiation, prefilled with the last offer (and, for the supplier, their own last terms). */
export function OfferForm({ role, view, action }: { role: "owner" | "supplier"; view: NegotiationView; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  const last = view.offers[view.offers.length - 1];
  const own = [...view.offers].reverse().find((o) => o.actor === role);
  return (
    <form action={run} className="space-y-3 rounded-card border border-line bg-white p-4" noValidate>
      <h3 className="font-semibold text-ink">عرض مقابل</h3>
      <input type="hidden" name="negotiation" value={view.id} />
      <OfferFields role={role} prefix={`offer-${view.id}`} last={last} own={own} view={view} minQty={view.minQty} />
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" loading={pending}>إرسال عرض مقابل</Button>
    </form>
  );
}

export type StartProduct = {
  id: string; minQty: number; variants: { id: string; name: string }[]; cityId: number; cityName: string;
  deliveryAvailable: boolean; installationAvailable: boolean; listPrice: number | null;
};

/** The owner's first offer: what they want (option, quantity, delivery, installation) and the unit price they propose. */
export function NegotiationStartForm({ product: p, action }: { product: StartProduct; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-4 rounded-card border border-line bg-white p-4" noValidate>
      <input type="hidden" name="product" value={p.id} />
      <input type="hidden" name="city" value={p.cityId} />
      {p.variants.length > 0 && (
        <div>
          <Label htmlFor="ns-variant" required>النوع</Label>
          <select id="ns-variant" name="variant" className="mt-1 w-full rounded-control border border-line bg-white px-3 py-2.5 text-sm">
            {p.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium text-ink">التوصيل والتركيب في {p.cityName}</legend>
        {p.deliveryAvailable && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="delivery" defaultChecked className="size-4 accent-[var(--color-jolt)]" />توصيل إلى {p.cityName}</label>
        )}
        {p.installationAvailable && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="installation" className="size-4 accent-[var(--color-jolt)]" />تركيب المنتج</label>
        )}
      </fieldset>
      <OfferFields role="owner" prefix="ns" minQty={p.minQty} />
      {p.listPrice !== null && <p className="text-xs text-muted">السعر المعلن للوحدة {String(p.listPrice / 100)} ريال. رسوم التوصيل والتركيب ومدة التسليم يحددها المورد في رده.</p>}
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" loading={pending}>إرسال العرض للمورد</Button>
      <p className="text-xs text-muted">التفاوض لا يعني الشراء ولا الدفع؛ عند الاتفاق يصدر عرض سعر ملزم تقرر بعده الشراء.</p>
    </form>
  );
}
