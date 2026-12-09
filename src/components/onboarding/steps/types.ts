import type { StepState } from "@/app/owner/onboarding/actions";

export type StepAction = (prev: StepState, form: FormData) => Promise<StepState>;
export type StepFormBase = {
  action: StepAction;
  /** null: keep no local draft (edit pages, bank details). */
  storageKey: string | null;
  savedAt: string;
  backHref?: string;
  /** Submit label; the wizard default is «حفظ ومتابعة». */
  footerLabel?: string;
};
