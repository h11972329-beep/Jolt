"use client";
import { useActionState } from "react";
import { ChoiceGroup, StepFooter, pickList, useSavedToast } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";
import { formatSAR } from "@/lib/money";

/** Which payment methods the provider accepts for orders: cash without a deposit, or a deposit to Jolt and the rest
 *  in cash (one of the two), and online payment. */
export function PaymentMethodsForm({ action, initial, locked, backHref, footerLabel, depositAmount }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>;
  initial: { acceptsCash: boolean; acceptsOnline: boolean; depositRequired?: boolean };
  locked?: boolean; backHref?: string; footerLabel?: string; depositAmount?: number | null;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const saved = [initial.acceptsCash && !initial.depositRequired && "cash", initial.depositRequired && "deposit", initial.acceptsOnline && "online"].filter((x): x is string => !!x);
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <fieldset disabled={locked}>
        <ChoiceGroup legend="طرق الدفع التي تقبلها" name="method" type="checkbox" error={state.errors?.methods} selected={pickList(state.values, "method", saved)}
          options={[
            { value: "cash", label: "كاش عند الوصول", description: "بدون عربون. يصلك الطلب فوراً مع عداد 15 دقيقة للقبول." },
            { value: "deposit", label: "عربون عبر Jolt والباقي كاش عند الوصول",
              description: `يحوّل العميل عربوناً${depositAmount ? ` قدره ${formatSAR(depositAmount)}` : ""} إلى حساب Jolt، وتحوّله لك Jolt مع مستحقاتك بعد إتمام الخدمة. إن اعتذرت أو تأخرت أكثر من ساعة يُعاد للعميل.` },
            { value: "online", label: "دفع إلكتروني", description: "يدفع العميل عبر Jolt وتصلك مستحقاتك بالتحويل." },
          ]} />
      </fieldset>
      {!locked && <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={state.errors?.form} />}
    </form>
  );
}
