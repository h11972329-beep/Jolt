import type { StepState } from "@/app/owner/onboarding/actions";

export type StepAction = (prev: StepState, form: FormData) => Promise<StepState>;
export type StepFormBase = { action: StepAction; storageKey: string; savedAt: string; backHref?: string };
