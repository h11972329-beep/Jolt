"use client";
import { useActionState, useState } from "react";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StepFooter } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { CoverageRow, DistrictRate } from "@/lib/provider/schemas";

type Props = {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; cities: { id: number; name: string }[]; initial: CoverageRow[];
  /** Active districts; a checked city lists its own with an optional fee and time each. */
  districts?: { id: number; cityId: number; name: string }[]; districtRates?: DistrictRate[];
  locked?: boolean; backHref?: string; footerLabel?: string;
};

const riyals = (h: number) => String(h / 100);

/** Cities the provider serves; each checked city asks for its delivery fee and travel time. */
export function CoverageForm({ action, cities, initial, districts = [], districtRates = [], locked, backHref, footerLabel }: Props) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  const saved = new Map(initial.map((r) => [r.cityId, r]));
  const savedRates = new Map(districtRates.map((r) => [r.districtId, r]));
  const [checked, setChecked] = useState<Set<number>>(() => new Set(initial.map((r) => r.cityId)));
  // After a failed save the form shows what was sent, including which cities were ticked.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.values) setChecked(new Set(Object.keys(state.values).map((k) => /^city_(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number)));
  }
  const value = (name: string, fallback: string) => {
    const v = state.values?.[name];
    return typeof v === "string" ? v : fallback;
  };
  const toggle = (id: number) => setChecked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset disabled={locked} className="space-y-3" aria-describedby={state.errors?.coverage ? "coverage-error" : undefined}>
        <legend className="mb-1 text-sm font-medium text-ink">المدن التي تخدمها</legend>
        <p className="text-xs text-muted">رسوم التوصيل لك كاملة، وزمن الوصول يظهر للعميل كوقت وصول تقديري.</p>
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
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor={`fee-${c.id}`}>{`رسوم التوصيل إلى ${c.name} (ر.س)`}</Label>
                      <Input id={`fee-${c.id}`} name={`fee_${c.id}`} inputMode="decimal" dir="ltr" className="text-end" placeholder="0"
                        defaultValue={value(`fee_${c.id}`, row ? riyals(row.deliveryFee) : "")} />
                    </div>
                    <div>
                      <Label htmlFor={`minutes-${c.id}`}>{`زمن الوصول إلى ${c.name} (دقيقة)`}</Label>
                      <Input id={`minutes-${c.id}`} name={`minutes_${c.id}`} inputMode="numeric" dir="ltr" className="text-end"
                        defaultValue={value(`minutes_${c.id}`, row ? String(row.travelMinutes) : "")} />
                    </div>
                  </div>
                )}
                {on && districts.some((d) => d.cityId === c.id) && (
                  <details className="mt-3 rounded-control border border-line/70 bg-white p-3"
                    open={districts.some((d) => d.cityId === c.id && (savedRates.has(d.id) || !!value(`dfee_${d.id}`, "")))}>
                    <summary className="cursor-pointer text-sm font-medium text-jolt">أسعار حسب الحي (اختياري)</summary>
                    <p className="mt-2 text-xs text-muted">{`اترك الحي فارغاً ليأخذ رسوم ${c.name} وزمن وصولها.`}</p>
                    <ul className="mt-2 space-y-3">
                      {districts.filter((d) => d.cityId === c.id).map((d) => {
                        const r = savedRates.get(d.id);
                        return (
                          <li key={d.id} className="grid grid-cols-2 gap-3">
                            <div>
                              <Label htmlFor={`dfee-${d.id}`}>{`رسوم التوصيل إلى ${d.name} (ر.س)`}</Label>
                              <Input id={`dfee-${d.id}`} name={`dfee_${d.id}`} inputMode="decimal" dir="ltr" className="text-end"
                                placeholder={row ? riyals(row.deliveryFee) : ""} defaultValue={value(`dfee_${d.id}`, r ? riyals(r.deliveryFee) : "")} />
                            </div>
                            <div>
                              <Label htmlFor={`dmin-${d.id}`}>{`زمن الوصول إلى ${d.name} (دقيقة)`}</Label>
                              <Input id={`dmin-${d.id}`} name={`dmin_${d.id}`} inputMode="numeric" dir="ltr" className="text-end"
                                placeholder={row ? String(row.travelMinutes) : ""} defaultValue={value(`dmin_${d.id}`, r ? String(r.travelMinutes) : "")} />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        {state.errors?.coverage && <FieldError id="coverage-error">{state.errors.coverage}</FieldError>}
      </fieldset>
      {!locked && <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={state.errors?.form} />}
    </form>
  );
}
