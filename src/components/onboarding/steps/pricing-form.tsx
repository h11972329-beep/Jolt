"use client";
import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { DraftForm } from "@/components/onboarding/draft-form";
import { ChoiceGroup, StepFooter, TextField, pick, pickList, useSavedToast } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { Period } from "@/lib/onboarding/schemas";
import type { StepFormBase } from "./types";

const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

/** Halalas → the SAR string a person types ("450" or "450.50"). */
export function sarInput(h: number | null | undefined): string {
  if (h === null || h === undefined) return "";
  return h % 100 ? (h / 100).toFixed(2) : String(h / 100);
}

type Row = { key: number; name: string; start: string; end: string; price: string };

function rowsFromValues(v: Record<string, string | string[]>, base: number): Row[] {
  const at = (k: string, i: number) => [v[k] ?? []].flat()[i] ?? "";
  return [v.period_name ?? []].flat().map((name, i) => ({
    key: base + i, name, start: at("period_start", i), end: at("period_end", i), price: at("period_price", i),
  }));
}

export function PricingForm({ action, storageKey, savedAt, backHref, footerLabel, initial }: StepFormBase & {
  initial: {
    bookingUnit: "night" | "period"; basePrice: number | null; weekendPrice: number | null; checkIn: string; checkOut: string;
    workingDays: number[]; minNights: number; periods: Period[];
  };
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  const [unit, setUnit] = useState<string>(pick(v, "booking_unit", initial.bookingUnit));
  const [rows, setRows] = useState<Row[]>(() =>
    v ? rowsFromValues(v, 0) : initial.periods.map((p, i) => ({ key: i, name: p.name, start: p.start, end: p.end, price: sarInput(p.price) })),
  );
  // React resets the form after an action; rebuild the period rows (fresh keys remount them) from what was submitted.
  const [seen, setSeen] = useState({ state, gen: 1 });
  if (state !== seen.state) {
    const gen = seen.gen + 1;
    setSeen({ state, gen });
    if (state.values) {
      setRows(rowsFromValues(state.values, gen * 1000));
      setUnit(pick(state.values, "booking_unit", initial.bookingUnit));
    }
  }
  const addRow = () => setRows((r) => [...r, { key: Date.now(), name: "", start: "08:00", end: "16:00", price: "" }]);
  const num = { inputMode: "decimal" as const, dir: "ltr", className: "text-end" };
  const input = "h-11 w-full rounded-control border border-line bg-white px-3 text-[15px] focus:border-jolt focus:outline-none focus:ring-4 focus:ring-jolt/10";

  return (
    <DraftForm storageKey={storageKey} savedAt={savedAt} action={formAction} className="space-y-6">
      {/* Uncontrolled + keyed: the post-action form reset would otherwise clear a controlled radio's DOM state. */}
      <fieldset key={seen.gen}>
        <legend className="mb-2 text-sm font-medium text-ink">نظام الحجز</legend>
        <div className="grid grid-cols-2 gap-2">
          {[{ value: "night", label: "بالليلة" }, { value: "period", label: "بالفترة (صباحية / مسائية)" }].map((o) => (
            <label key={o.value} className="flex cursor-pointer items-center gap-3 rounded-control border border-line bg-white p-3 text-sm font-medium has-[:checked]:border-jolt has-[:checked]:bg-jolt-50">
              <input type="radio" name="booking_unit" value={o.value} defaultChecked={unit === o.value} onChange={() => setUnit(o.value)} className="size-4 accent-[var(--color-jolt)]" />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={unit === "night" ? "سعر الليلة (ر.س)" : "سعر الليلة الكاملة (اختياري)"} name="base_price" required={unit === "night"} {...num}
          defaultValue={pick(v, "base_price", sarInput(initial.basePrice))} error={e.base_price} />
        <TextField label="سعر الخميس والجمعة (اختياري)" name="weekend_price" {...num}
          defaultValue={pick(v, "weekend_price", sarInput(initial.weekendPrice))} error={e.weekend_price} />
      </div>

      {unit === "period" && (
        <section aria-labelledby="periods-h" className="space-y-3">
          <h3 id="periods-h" className="text-sm font-medium text-ink">الفترات</h3>
          {rows.length === 0 && <p className="text-sm text-muted">أضف فترة مثل: صباحية من 8 ص إلى 4 م.</p>}
          {rows.map((r, i) => (
            <div key={r.key} className="grid grid-cols-2 gap-2 rounded-control border border-line p-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]">
              <input name="period_name" aria-label={`اسم الفترة ${i + 1}`} placeholder="صباحية" defaultValue={r.name} className={`${input} col-span-2 sm:col-span-1`} />
              <input name="period_start" type="time" aria-label="من" defaultValue={r.start} className={input} />
              <input name="period_end" type="time" aria-label="إلى" defaultValue={r.end} className={input} />
              <input name="period_price" inputMode="decimal" dir="ltr" aria-label="السعر (ر.س)" placeholder="السعر" defaultValue={r.price} className={`${input} text-end`} />
              <Button type="button" variant="ghost" size="sm" aria-label={`حذف الفترة ${i + 1}`} onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          {e.periods && <FieldError>{e.periods}</FieldError>}
          {rows.length < 6 && (
            <Button type="button" variant="outline" size="sm" onClick={addRow}><Plus aria-hidden /> إضافة فترة</Button>
          )}
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="وقت الدخول" name="check_in" type="time" required defaultValue={pick(v, "check_in", initial.checkIn)} error={e.check_in} />
        <TextField label="وقت الخروج" name="check_out" type="time" required defaultValue={pick(v, "check_out", initial.checkOut)} error={e.check_out} />
        <TextField label="أقل عدد ليالٍ" name="min_nights" inputMode="numeric" dir="ltr" className="text-end" defaultValue={pick(v, "min_nights", initial.minNights)} error={e.min_nights} />
      </div>

      <ChoiceGroup legend="أيام العمل" name="working_days" type="checkbox" columns={4}
        options={DAYS.map((d, i) => ({ value: String(i), label: d }))}
        selected={pickList(v, "working_days", initial.workingDays)} error={e.working_days} />

      <StepFooter backHref={backHref} pending={pending} formError={e.form} label={footerLabel} />
    </DraftForm>
  );
}
