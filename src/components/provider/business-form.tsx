"use client";
import { useActionState } from "react";
import { SelectField, StepFooter, TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/ui/input";
import type { StepState } from "@/app/owner/onboarding/actions";

type Initial = { businessName: string; crNumber: string | null; contactPhone: string; cityId: number | null; description: string | null } | null;

export function BusinessForm({ action, cities, initial, locked, backHref, footerLabel }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; cities: { id: number; name: string }[]; initial: Initial;
  locked?: boolean; backHref?: string; footerLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset disabled={locked} className="space-y-5">
        <TextField label="اسم المنشأة" name="business_name" required maxLength={80} defaultValue={pick(v, "business_name", initial?.businessName)} error={e.business_name} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="جوال التواصل" name="contact_phone" required type="tel" dir="ltr" className="text-end" placeholder="05XXXXXXXX"
            inputMode="tel" defaultValue={pick(v, "contact_phone", initial?.contactPhone)} error={e.contact_phone}
            hint="يظهر لفريق Jolt وللضيف بعد قبول طلبه فقط." />
          <TextField label="رقم السجل التجاري (اختياري)" name="cr_number" dir="ltr" className="text-end" inputMode="numeric" maxLength={10}
            defaultValue={pick(v, "cr_number", initial?.crNumber)} error={e.cr_number} />
        </div>
        <SelectField label="المدينة الرئيسية" name="city" required defaultValue={pick(v, "city", initial?.cityId)} error={e.city}>
          <option value="">اختر المدينة</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <div>
          <Label htmlFor="f-description">نبذة عن خدماتك (اختياري)</Label>
          <Textarea id="f-description" name="description" rows={3} maxLength={500} defaultValue={pick(v, "description", initial?.description)}
            aria-invalid={e.description ? true : undefined} />
          {e.description && <FieldError>{e.description}</FieldError>}
        </div>
      </fieldset>
      {!locked && <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={e.form} />}
    </form>
  );
}
