"use client";
import { useActionState, useRef, useState } from "react";
import { LocateFixed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DraftForm } from "@/components/onboarding/draft-form";
import { ChoiceGroup, SelectField, StepFooter, TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { StepFormBase } from "./types";

export type DetailsInitial = {
  name: string; type: string; cityId: number | null; districtId?: number | null; address: string; description: string; location: string; slug: string;
};

const TYPES = [
  { value: "chalet", label: "شاليه" },
  { value: "rest_house", label: "استراحة" },
  { value: "villa", label: "فيلا" },
];

export function DetailsForm({ action, storageKey, savedAt, backHref, footerLabel, initial, cities, districts = [], slugLocked = false }: StepFormBase & {
  initial: DetailsInitial; cities: { id: number; name: string }[]; districts?: { id: number; cityId: number; name: string }[];
  /** After submission the slug is fixed: printed QR codes point at it. */
  slugLocked?: boolean;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const v = state.values;
  const locRef = useRef<HTMLInputElement>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string>();
  // The district list follows the city chosen in this form; changing the city clears the district.
  const [city, setCity] = useState(pick(v, "city", initial.cityId));
  const [seenCity, setSeenCity] = useState(v?.city);
  if (v?.city !== seenCity) { setSeenCity(v?.city); if (typeof v?.city === "string") setCity(v.city); }
  const cityDistricts = districts.filter((d) => String(d.cityId) === city);
  const districtValue = city === String(initial.cityId ?? "") ? pick(v, "district", initial.districtId ?? null) : pick(v, "district", null);

  function useMyLocation() {
    if (!navigator.geolocation) return setLocError("المتصفح لا يدعم تحديد الموقع");
    setLocating(true);
    setLocError(undefined);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (locRef.current) {
          locRef.current.value = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
          locRef.current.dispatchEvent(new Event("input", { bubbles: true }));
        }
        setLocating(false);
      },
      () => { setLocError("لم نتمكن من تحديد موقعك، الصق رابط خرائط Google بدلاً من ذلك"); setLocating(false); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <DraftForm storageKey={storageKey} savedAt={savedAt} action={formAction} className="space-y-5">
      <TextField label="اسم الشاليه" name="name" required maxLength={80} defaultValue={pick(v, "name", initial.name)} error={e.name} />
      <ChoiceGroup legend="نوع العقار" name="type" type="radio" columns={3} options={TYPES} selected={[pick(v, "type", initial.type || "chalet")]} error={e.type} />
      <SelectField label="المدينة" name="city" required defaultValue={pick(v, "city", initial.cityId)} error={e.city} onChange={setCity}>
        <option value="">اختر المدينة</option>
        {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </SelectField>
      {cityDistricts.length > 0 && (
        <SelectField key={city} label="الحي" name="district" defaultValue={cityDistricts.some((d) => String(d.id) === districtValue) ? districtValue : ""} error={e.district}>
          <option value="">بدون تحديد</option>
          {cityDistricts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </SelectField>
      )}
      <TextField label="العنوان" name="address" required maxLength={200} placeholder="الحي، الشارع" defaultValue={pick(v, "address", initial.address)} error={e.address} />
      <div>
        <Label htmlFor="f-location">الموقع على الخريطة</Label>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <input
              ref={locRef} id="f-location" name="location" dir="ltr" placeholder="https://maps.google.com/… أو 24.71, 46.67"
              defaultValue={pick(v, "location", initial.location)}
              aria-invalid={e.location ? true : undefined}
              className="h-11 w-full rounded-control border border-line bg-white px-4 text-end text-[15px] focus:border-jolt focus:outline-none focus:ring-4 focus:ring-jolt/10 aria-[invalid=true]:border-danger"
            />
          </div>
          <Button type="button" variant="outline" onClick={useMyLocation} loading={locating} aria-label="استخدم موقعي الحالي" className="shrink-0">
            <LocateFixed aria-hidden /> <span className="hidden sm:inline">موقعي الحالي</span>
          </Button>
        </div>
        {(e.location || locError) && <p role="alert" className="mt-1.5 text-sm text-danger">{e.location ?? locError}</p>}
        {!e.location && !locError && <p className="mt-1.5 text-xs text-muted">الصق رابط الموقع من خرائط Google، أو استخدم موقعك الحالي إن كنت في الشاليه.</p>}
      </div>
      <div>
        <Label htmlFor="f-description" required>وصف الشاليه</Label>
        <Textarea id="f-description" name="description" rows={5} maxLength={2000} defaultValue={pick(v, "description", initial.description)} error={e.description}
          placeholder="ما يميز شاليهك: المسبح، الجلسات، المساحات، مناسب للعائلات…" />
      </div>
      <div>
        <Label htmlFor="f-slug" required>رابط صفحة الحجز</Label>
        <div dir="ltr" className="flex items-stretch overflow-hidden rounded-control border border-line bg-white focus-within:border-jolt focus-within:ring-4 focus-within:ring-jolt/10">
          <span className="grid place-items-center bg-canvas px-3 text-sm text-muted">/c/</span>
          <input id="f-slug" name="slug" defaultValue={pick(v, "slug", initial.slug)} maxLength={60} autoCapitalize="off" spellCheck={false}
            readOnly={slugLocked} aria-readonly={slugLocked || undefined}
            aria-invalid={e.slug ? true : undefined} className="h-11 min-w-0 flex-1 px-3 text-[15px] focus:outline-none" />
        </div>
        {e.slug ? <p role="alert" className="mt-1.5 text-sm text-danger">{e.slug}</p>
          : slugLocked ? <p className="mt-1.5 text-xs text-muted">لا يمكن تغيير الرابط بعد إرسال الشاليه للمراجعة، حتى لا تتعطل رموز QR المطبوعة.</p>
          : <p className="mt-1.5 text-xs text-muted">حروف إنجليزية صغيرة وأرقام وشرطات، مثل rose-chalet. ستضعه في واتساب لاحقاً.</p>}
      </div>
      <StepFooter backHref={backHref} pending={pending} formError={e.form} label={footerLabel} />
    </DraftForm>
  );
}
