"use client";
import { useActionState } from "react";
import { DraftForm } from "@/components/onboarding/draft-form";
import { ChoiceGroup, StepFooter, TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { StepFormBase } from "./types";

export function PoliciesForm({ action, storageKey, savedAt, backHref, footerLabel, initial, policies }: StepFormBase & {
  initial: { bookingMode: string; cancellationPolicyId: string | null; licenseNumber: string | null };
  policies: { id: string; name: string; description: string | null }[];
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <DraftForm storageKey={storageKey} savedAt={savedAt} action={formAction} className="space-y-6">
      <ChoiceGroup
        legend="طريقة الحجز" name="booking_mode" type="radio"
        options={[
          { value: "request", label: "بموافقتي", description: "يصلك طلب الحجز وتقبله أو ترفضه خلال 24 ساعة" },
          { value: "instant", label: "حجز فوري", description: "يتأكد الحجز مباشرة بعد الدفع" },
        ]}
        selected={[pick(v, "booking_mode", initial.bookingMode)]} error={e.booking_mode}
      />
      <ChoiceGroup
        legend="سياسة الإلغاء" name="cancellation_policy_id" type="radio" columns={3}
        options={policies.map((p) => ({ value: p.id, label: p.name, description: p.description ?? undefined }))}
        selected={[pick(v, "cancellation_policy_id", initial.cancellationPolicyId)]} error={e.cancellation_policy_id}
      />
      <TextField
        label="رقم ترخيص وزارة السياحة" name="license_number" required dir="ltr" className="text-end" maxLength={50}
        defaultValue={pick(v, "license_number", initial.licenseNumber)} error={e.license_number}
        hint="يراجعه فريق Jolt قبل تفعيل استقبال الحجوزات."
      />
      <StepFooter backHref={backHref} pending={pending} formError={e.form} label={footerLabel} />
    </DraftForm>
  );
}
