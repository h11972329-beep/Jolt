"use client";
import { useActionState } from "react";
import { ChoiceGroup, StepFooter, pickList, useSavedToast } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";

/** Which payment methods the provider accepts for orders. */
export function PaymentMethodsForm({ action, initial, locked, backHref, footerLabel }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; initial: { acceptsCash: boolean; acceptsOnline: boolean };
  locked?: boolean; backHref?: string; footerLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const saved = [initial.acceptsCash && "cash", initial.acceptsOnline && "online"].filter((x): x is string => !!x);
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset disabled={locked}>
        <ChoiceGroup legend="طرق الدفع التي تقبلها" name="method" type="checkbox" error={state.errors?.methods} selected={pickList(state.values, "method", saved)}
          options={[
            { value: "cash", label: "كاش عند الوصول", description: "يصلك الطلب فوراً مع عداد 15 دقيقة للقبول." },
            { value: "online", label: "دفع إلكتروني", description: "يدفع العميل عبر Jolt وتصلك مستحقاتك بالتحويل." },
          ]} />
      </fieldset>
      {!locked && <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={state.errors?.form} />}
    </form>
  );
}
