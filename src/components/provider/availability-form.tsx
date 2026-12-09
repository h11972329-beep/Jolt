"use client";
import { useActionState } from "react";
import { ChoiceGroup, StepFooter, TextField, pick, pickList, useSavedToast } from "@/components/onboarding/fields";
import { weekdayLabels } from "@/lib/provider/weekdays";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { AvailabilityData } from "@/lib/provider/schemas";

export function AvailabilityForm({ action, initial }: {
  action: (prev: StepState, fd: FormData) => Promise<StepState>; initial: AvailabilityData | null;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <ChoiceGroup legend="أيام التوفر" name="weekdays" type="checkbox" columns={4}
        options={weekdayLabels().map((d) => ({ value: String(d.value), label: d.label }))}
        selected={pickList(v, "weekdays", initial?.weekdays ?? [0, 1, 2, 3, 4, 5, 6])} error={e.weekdays} />
      <div className="grid grid-cols-2 gap-5">
        <TextField label="من" name="start" type="time" dir="ltr" defaultValue={pick(v, "start", initial?.start ?? "08:00")} error={e.start} />
        <TextField label="إلى" name="end" type="time" dir="ltr" defaultValue={pick(v, "end", initial?.end ?? "23:00")} error={e.end} />
      </div>
      <p className="text-xs text-muted">لإيقاف الخدمة يوماً معيناً، أوقفها من قائمة الخدمات ثم أعد تشغيلها.</p>
      <StepFooter pending={pending} label="حفظ الأوقات" formError={e.form} />
    </form>
  );
}
