"use client";
import { useActionState, useState } from "react";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StepFooter, useSavedToast } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { ServiceArea } from "@/lib/supplier/schemas";

type Props = {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; cities: { id: number; name: string }[]; initial: ServiceArea[];
  locked?: boolean; backHref?: string; footerLabel?: string;
};
const riyals = (h: number) => (h ? String(h / 100) : "");

/** Cities the supplier serves; each ticked city asks for delivery, installation and lead time. */
export function AreasForm({ action, cities, initial, locked, backHref, footerLabel }: Props) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const saved = new Map(initial.map((r) => [r.cityId, r]));
  const [checked, setChecked] = useState<Set<number>>(() => new Set(initial.map((r) => r.cityId)));
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.values) setChecked(new Set(Object.keys(state.values).map((k) => /^city_(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number)));
  }
  const value = (name: string, fallback: string) => {
    const v = state.values?.[name];
    return typeof v === "string" ? v : fallback;
  };
  const flag = (name: string, fallback: boolean) => (state.values ? state.values[name] === "on" : fallback);
  const toggle = (id: number) => setChecked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset disabled={locked} className="space-y-3" aria-describedby={state.errors?.areas ? "areas-error" : undefined}>
        <legend className="mb-1 text-sm font-medium text-ink">المدن التي تخدمها</legend>
        <p className="text-xs text-muted">رسوم التوصيل تُحسب مرة لكل طلب، ورسوم التركيب لكل قطعة. يمكنك تعديلها لكل منتج لاحقاً.</p>
        <ul className="space-y-2">
          {cities.map((c) => {
            const on = checked.has(c.id);
            const row = saved.get(c.id);
            return (
              <li key={`${c.id}-${on}`} className="rounded-control border border-line bg-white p-3 has-[:checked]:border-jolt has-[:checked]:bg-jolt-50/40">
                <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-ink">
                  <input type="checkbox" name={`city_${c.id}`} checked={on} onChange={() => toggle(c.id)} className="size-4 accent-[var(--color-jolt)]" />
                  {c.name}
                </label>
                {on && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-sm text-ink">
                        <input type="checkbox" name={`delivery_${c.id}`} defaultChecked={flag(`delivery_${c.id}`, row?.deliveryAvailable ?? true)} className="size-4 accent-[var(--color-jolt)]" />
                        التوصيل متاح
                      </label>
                      <Label htmlFor={`dfee-${c.id}`}>{`رسوم التوصيل للطلب إلى ${c.name} (ر.س)`}</Label>
                      <Input id={`dfee-${c.id}`} name={`dfee_${c.id}`} inputMode="decimal" dir="ltr" className="text-end" placeholder="0"
                        defaultValue={value(`dfee_${c.id}`, row ? riyals(row.deliveryFee) : "")} />
                    </div>
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-sm text-ink">
                        <input type="checkbox" name={`install_${c.id}`} defaultChecked={flag(`install_${c.id}`, row?.installationAvailable ?? false)} className="size-4 accent-[var(--color-jolt)]" />
                        التركيب متاح
                      </label>
                      <Label htmlFor={`ifee-${c.id}`}>{`رسوم التركيب للقطعة في ${c.name} (ر.س)`}</Label>
                      <Input id={`ifee-${c.id}`} name={`ifee_${c.id}`} inputMode="decimal" dir="ltr" className="text-end" placeholder="0"
                        defaultValue={value(`ifee_${c.id}`, row ? riyals(row.installationFee) : "")} />
                    </div>
                    <div>
                      <Label htmlFor={`dmin-${c.id}`}>مدة التوصيل من (أيام)</Label>
                      <Input id={`dmin-${c.id}`} name={`dmin_${c.id}`} inputMode="numeric" dir="ltr" className="text-end"
                        defaultValue={value(`dmin_${c.id}`, row ? String(row.leadDaysMin) : "1")} />
                    </div>
                    <div>
                      <Label htmlFor={`dmax-${c.id}`}>إلى (أيام)</Label>
                      <Input id={`dmax-${c.id}`} name={`dmax_${c.id}`} inputMode="numeric" dir="ltr" className="text-end"
                        defaultValue={value(`dmax_${c.id}`, row ? String(row.leadDaysMax) : "3")} />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {state.errors?.areas && <FieldError id="areas-error">{state.errors.areas}</FieldError>}
      </fieldset>
      {!locked && <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={state.errors?.form} />}
    </form>
  );
}
