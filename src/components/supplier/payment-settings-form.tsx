"use client";
import { useActionState, useState } from "react";
import { StepFooter, useSavedToast } from "@/components/onboarding/fields";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PAYMENT_METHODS, PAYMENT_METHOD_HINT, PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/lib/purchases/payments";
import type { StepState } from "@/app/owner/onboarding/actions";

type Props = {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; initial: Record<PaymentMethod, boolean>; depositPct: number | null;
};

/** Which payment methods owners can choose at checkout; each one is switched on or off by the supplier. */
export function PaymentSettingsForm({ action, initial, depositPct }: Props) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const [on, setOn] = useState<Record<PaymentMethod, boolean>>(initial);
  const e = state.errors ?? {};
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <ul className="space-y-2">
        {PAYMENT_METHODS.map((m) => (
          <li key={m} className="flex items-start justify-between gap-3 rounded-control border border-line bg-white p-3">
            <div>
              <p className="text-sm font-semibold text-ink">{PAYMENT_METHOD_LABEL[m]}</p>
              <p className="mt-0.5 text-xs text-muted">{PAYMENT_METHOD_HINT[m]}</p>
              {m === "deposit" && on.deposit && (
                <div className="mt-3 max-w-40">
                  <Label htmlFor="f-deposit-pct" required>نسبة العربون (%)</Label>
                  <Input id="f-deposit-pct" name="deposit_pct" inputMode="numeric" dir="ltr" className="text-end"
                    defaultValue={String(state.values?.deposit_pct ?? depositPct ?? 30)}
                    aria-invalid={e.deposit_pct ? true : undefined} aria-describedby={e.deposit_pct ? "f-deposit-pct-error" : undefined} />
                  {e.deposit_pct && <FieldError id="f-deposit-pct-error">{e.deposit_pct}</FieldError>}
                </div>
              )}
              {m === "deposit" && e.deposit && <FieldError>{e.deposit}</FieldError>}
            </div>
            <input type="hidden" name={m} value={on[m] ? "on" : ""} />
            <Switch checked={on[m]} label={PAYMENT_METHOD_LABEL[m]} onChange={(v) => setOn((s) => ({ ...s, [m]: v }))} />
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">يدفع العميل لك مباشرة؛ Jolt لا تستلم المبالغ ولا تأخذ عمولة.</p>
      <StepFooter pending={pending} label="حفظ طرق الدفع" formError={e.form} />
    </form>
  );
}
