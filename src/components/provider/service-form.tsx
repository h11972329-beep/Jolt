"use client";
import { useActionState } from "react";
import { SelectField, StepFooter, TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/ui/input";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { ServiceData } from "@/lib/provider/schemas";

export function ServiceForm({ action, categories, initial, footerLabel = "حفظ", backHref, note }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; categories: { id: number; name: string }[];
  initial: ServiceData | null; footerLabel?: string; backHref?: string; note?: string;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  const area = (name: string, label: string, saved: string | null | undefined, max: number, rows = 3) => (
    <div>
      <Label htmlFor={`f-${name}`}>{label}</Label>
      <Textarea id={`f-${name}`} name={name} rows={rows} maxLength={max} defaultValue={pick(v, name, saved)}
        aria-invalid={e[name] ? true : undefined} aria-describedby={e[name] ? `f-${name}-error` : undefined} />
      {e[name] && <FieldError id={`f-${name}-error`}>{e[name]}</FieldError>}
    </div>
  );
  return (
    <form action={formAction} className="space-y-5" noValidate>
      {note && <p className="rounded-control bg-jolt-50 px-4 py-3 text-sm text-ink">{note}</p>}
      <TextField label="اسم الخدمة" name="name" required maxLength={80} defaultValue={pick(v, "name", initial?.name)} error={e.name} />
      <SelectField label="القسم" name="category" required defaultValue={pick(v, "category", initial?.categoryId)} error={e.category}>
        <option value="">اختر القسم</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </SelectField>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="السعر (ر.س)" name="price" required inputMode="decimal" dir="ltr" className="text-end" placeholder="350"
          defaultValue={pick(v, "price", initial ? String(initial.price / 100) : null)} error={e.price} />
        <TextField label="مدة التأجير بالدقائق (اختياري)" name="duration" inputMode="numeric" dir="ltr" className="text-end" placeholder="180"
          defaultValue={pick(v, "duration", initial?.durationMinutes)} error={e.duration} hint="للخدمات التي تؤجر لمدة محددة." />
      </div>
      {area("description", "وصف الخدمة (اختياري)", initial?.description, 1000, 4)}
      {area("delivery_terms", "شروط التوصيل (اختياري)", initial?.deliveryTerms, 300, 2)}
      {area("setup_terms", "شروط التركيب (اختياري)", initial?.setupTerms, 300, 2)}
      <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={e.form} />
    </form>
  );
}
