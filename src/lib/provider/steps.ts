export type ProviderStepKey = "business" | "coverage" | "services" | "payments" | "bank";

export const PROVIDER_STEPS: readonly { key: ProviderStepKey; title: string; required: boolean }[] = [
  { key: "business", title: "بيانات المنشأة", required: true },
  { key: "coverage", title: "المدن والتغطية", required: true },
  { key: "services", title: "الخدمات", required: true },
  { key: "payments", title: "طرق الدفع", required: true },
  { key: "bank", title: "الحساب البنكي", required: false },
];

/** What provider_completion() (migration 0017) returns; the database is the source of truth. */
export type ProviderCompletion = Record<ProviderStepKey, boolean>;
export const EMPTY_COMPLETION: ProviderCompletion = { business: false, coverage: false, services: false, payments: false, bank: false };

const REQUIRED = PROVIDER_STEPS.filter((s) => s.required).map((s) => s.key);

export function providerProgress(c: ProviderCompletion): number {
  return Math.round((REQUIRED.filter((k) => c[k]).length / REQUIRED.length) * 100);
}

export const canSubmit = (c: ProviderCompletion) => REQUIRED.every((k) => c[k]);

export type ProviderStatus = "pending" | "approved" | "suspended";
export type ProviderStage = "draft" | "in_review" | "approved" | "suspended";
export function providerStage(row: { status: ProviderStatus; submittedAt: string | null } | null): ProviderStage {
  if (!row) return "draft";
  if (row.status === "approved") return "approved";
  if (row.status === "suspended") return "suspended";
  return row.submittedAt ? "in_review" : "draft";
}

/** The draft-stage hint on the provider home: what is left, or that the file is ready to send. */
export function providerHomeHint(progress: number): string {
  return progress >= 100
    ? "اكتمل ملفك — أرسله للمراجعة من صفحة المراجعة."
    : `اكتمل ${progress}٪ — أكمل الخطوات الناقصة ثم أرسل للمراجعة.`;
}
