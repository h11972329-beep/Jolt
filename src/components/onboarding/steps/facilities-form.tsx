"use client";
import { useActionState } from "react";
import { DraftForm } from "@/components/onboarding/draft-form";
import { ChoiceGroup, StepFooter, TextField, pick, pickList, useSavedToast } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { StepFormBase } from "./types";

export function FacilitiesForm({ action, storageKey, savedAt, backHref, footerLabel, initial, amenities }: StepFormBase & {
  initial: { maxGuests: number | null; roomsCount: number | null; facilitiesCount: number | null; amenityIds: number[] };
  amenities: { id: number; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  const num = { inputMode: "numeric" as const, dir: "ltr", className: "text-end" };
  return (
    <DraftForm storageKey={storageKey} savedAt={savedAt} action={formAction} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="السعة (عدد الضيوف)" name="max_guests" required {...num} defaultValue={pick(v, "max_guests", initial.maxGuests)} error={e.max_guests} />
        <TextField label="عدد الغرف" name="rooms_count" {...num} defaultValue={pick(v, "rooms_count", initial.roomsCount)} error={e.rooms_count} />
        <TextField label="عدد دورات المياه والمرافق" name="facilities_count" {...num} defaultValue={pick(v, "facilities_count", initial.facilitiesCount)} error={e.facilities_count} />
      </div>
      <ChoiceGroup
        legend="المميزات" name="amenities" type="checkbox" columns={3}
        options={amenities.map((a) => ({ value: String(a.id), label: a.name }))}
        selected={pickList(v, "amenities", initial.amenityIds)} error={e.amenities}
      />
      <StepFooter backHref={backHref} pending={pending} formError={e.form} label={footerLabel} />
    </DraftForm>
  );
}
