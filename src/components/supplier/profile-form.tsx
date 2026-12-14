"use client";
import { useActionState } from "react";
import { SelectField, StepFooter, TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/ui/input";
import type { StepState } from "@/app/owner/onboarding/actions";

type Initial = {
  tradeName: string; legalName: string; crNumber: string; vatNumber: string | null; contactPhone: string; email: string;
  mainCityId: number; about: string; identityLocked: boolean;
} | null;

const LOCKED_HINT = "لتعديلها تواصل مع دعم Jolt";

export function ProfileForm({ action, cities, initial, locked, backHref, footerLabel }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; cities: { id: number; name: string }[]; initial: Initial;
  locked?: boolean; backHref?: string; footerLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  const idLock = !!initial?.identityLocked;
  const lockProps = idLock ? { readOnly: true, "aria-readonly": true, hint: LOCKED_HINT, className: "bg-canvas" } : {};
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset disabled={locked} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="الاسم التجاري" name="trade_name" required maxLength={80} defaultValue={pick(v, "trade_name", initial?.tradeName)}
            error={e.trade_name} {...lockProps} hint={idLock ? LOCKED_HINT : "يظهر لأصحاب الشاليهات."} />
          <TextField label="الاسم النظامي (كما في السجل)" name="legal_name" required maxLength={120} defaultValue={pick(v, "legal_name", initial?.legalName)}
            error={e.legal_name} {...lockProps} />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="رقم السجل التجاري" name="cr_number" required dir="ltr" inputMode="numeric" maxLength={10}
            defaultValue={pick(v, "cr_number", initial?.crNumber)} error={e.cr_number} {...lockProps} className={idLock ? "bg-canvas text-end" : "text-end"} />
          <TextField label="الرقم الضريبي (اختياري)" name="vat_number" dir="ltr" inputMode="numeric" maxLength={15}
            defaultValue={pick(v, "vat_number", initial?.vatNumber)} error={e.vat_number} {...lockProps} className={idLock ? "bg-canvas text-end" : "text-end"}
            hint={idLock ? LOCKED_HINT : "إن لم تكن مسجلاً في ضريبة القيمة المضافة اتركه فارغاً."} />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="جوال التواصل" name="contact_phone" required type="tel" dir="ltr" className="text-end" placeholder="05XXXXXXXX"
            inputMode="tel" defaultValue={pick(v, "contact_phone", initial?.contactPhone)} error={e.contact_phone} />
          <TextField label="بريد التواصل" name="email" required type="email" dir="ltr" className="text-end"
            defaultValue={pick(v, "email", initial?.email)} error={e.email} />
        </div>
        <SelectField label="المدينة الرئيسية" name="city" required defaultValue={pick(v, "city", initial?.mainCityId)} error={e.city}>
          <option value="">اختر المدينة</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <div>
          <Label htmlFor="f-about" required>نبذة عن المنشأة</Label>
          <Textarea id="f-about" name="about" rows={4} maxLength={1000} defaultValue={pick(v, "about", initial?.about)}
            aria-invalid={e.about ? true : undefined} aria-describedby={e.about ? "f-about-error" : undefined} />
          {e.about ? <FieldError id="f-about-error">{e.about}</FieldError> : <p className="mt-1.5 text-xs text-muted">من 20 إلى 1000 حرف: ماذا تصنع أو تورّد، ومنذ متى.</p>}
        </div>
      </fieldset>
      {!locked && <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={e.form} />}
    </form>
  );
}
