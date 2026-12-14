"use client";
import { useActionState } from "react";
import { StepFooter, pick, useSavedToast } from "@/components/onboarding/fields";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/ui/input";
import type { StepState } from "@/app/owner/onboarding/actions";

type Initial = { defaultWarranty: string | null; defaultSaleTerms: string | null; defaultReturnPolicy: string | null } | null;

const FIELDS = [
  { name: "warranty", label: "الضمان الافتراضي", rows: 2, max: 500, hint: "مثل «سنتان على المحرك» أو «بدون ضمان».", key: "defaultWarranty" },
  { name: "sale_terms", label: "شروط البيع", rows: 4, max: 3000, hint: "متى يُعد الطلب مؤكداً، وكيف يتم الاستلام.", key: "defaultSaleTerms" },
  { name: "return_policy", label: "سياسة الاسترجاع والاستبدال", rows: 4, max: 3000, hint: "المدة والحالات المقبولة.", key: "defaultReturnPolicy" },
] as const;

/** The store's default warranty and terms; each new product starts from them. */
export function TermsForm({ action, initial, locked, backHref, footerLabel }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; initial: Initial; locked?: boolean; backHref?: string; footerLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset disabled={locked} className="space-y-5">
        {FIELDS.map((f) => (
          <div key={f.name}>
            <Label htmlFor={`f-${f.name}`} required>{f.label}</Label>
            <Textarea id={`f-${f.name}`} name={f.name} rows={f.rows} maxLength={f.max} defaultValue={pick(state.values, f.name, initial?.[f.key])}
              aria-invalid={e[f.name] ? true : undefined} aria-describedby={e[f.name] ? `f-${f.name}-error` : undefined} />
            {e[f.name] ? <FieldError id={`f-${f.name}-error`}>{e[f.name]}</FieldError> : <p className="mt-1.5 text-xs text-muted">{f.hint}</p>}
          </div>
        ))}
      </fieldset>
      {!locked && <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={e.form} />}
    </form>
  );
}
