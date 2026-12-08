export type StepKey = "details" | "facilities" | "photos" | "pricing" | "policies" | "plan" | "payments";

export const STEPS: readonly { key: StepKey; title: string; required: boolean }[] = [
  { key: "details", title: "بيانات الشاليه", required: true },
  { key: "facilities", title: "المرافق", required: true },
  { key: "photos", title: "الصور", required: true },
  { key: "pricing", title: "الأسعار والأوقات", required: true },
  { key: "policies", title: "السياسات", required: true },
  { key: "plan", title: "الخطة", required: true },
  { key: "payments", title: "المدفوعات", required: false },
];

export const STEP_KEYS = STEPS.map((s) => s.key);
export const MIN_PHOTOS = 3;
export const MAX_PHOTOS = 30;

/** What the progress calculation needs to know about a property and its owner. */
export type PropertySnapshot = {
  name: string;
  cityId: number | null;
  address: string | null;
  description: string | null;
  maxGuests: number | null;
  imageCount: number;
  hasCover: boolean;
  bookingUnit: "night" | "period";
  hasBasePrice: boolean;
  periodCount: number;
  cancellationPolicyId: string | null;
  licenseNumber: string | null;
  selectedPlanId: string | null;
  hasBankAccount: boolean;
};

const filled = (v: string | null | undefined) => !!v && v.trim() !== "";

/** Mirrors the database submit gate (migration 0011). */
export function completedSteps(s: PropertySnapshot): Set<StepKey> {
  const done = new Set<StepKey>();
  if (filled(s.name) && s.cityId != null && filled(s.address) && filled(s.description)) done.add("details");
  if (s.maxGuests != null && s.maxGuests > 0) done.add("facilities");
  if (s.imageCount >= MIN_PHOTOS && s.hasCover) done.add("photos");
  if (s.bookingUnit === "night" ? s.hasBasePrice : s.periodCount > 0) done.add("pricing");
  if (s.cancellationPolicyId && filled(s.licenseNumber)) done.add("policies");
  if (s.selectedPlanId) done.add("plan");
  if (s.hasBankAccount) done.add("payments");
  return done;
}

export function progressFor(s: PropertySnapshot): number {
  const required = STEPS.filter((x) => x.required);
  const done = completedSteps(s);
  return Math.round((100 * required.filter((x) => done.has(x.key)).length) / required.length);
}

export function nextStep(key: StepKey): StepKey | null {
  const i = STEP_KEYS.indexOf(key);
  return i >= 0 && i < STEP_KEYS.length - 1 ? STEP_KEYS[i + 1] : null;
}

export function firstIncompleteStep(s: PropertySnapshot): StepKey | null {
  const done = completedSteps(s);
  return STEPS.find((x) => x.required && !done.has(x.key))?.key ?? null;
}

export function isStepKey(v: string): v is StepKey {
  return (STEP_KEYS as string[]).includes(v);
}
