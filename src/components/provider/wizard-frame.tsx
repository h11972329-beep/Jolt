import Link from "next/link";
import { AlertTriangle, Clock } from "lucide-react";
import { Stepper } from "@/components/ui/stepper";
import { PROVIDER_STEPS, providerProgress, type ProviderCompletion, type ProviderStage, type ProviderStepKey } from "@/lib/provider/steps";

/** Stage banner shared by the wizard and the provider home: in review, returned with a note, or suspended. */
export function StageNotice({ stage, note }: { stage: ProviderStage; note: string | null }) {
  if (stage === "in_review") {
    return (
      <p role="status" className="flex items-start gap-2 rounded-control bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <Clock className="mt-0.5 size-4 shrink-0" aria-hidden /> بياناتك قيد المراجعة، ستتمكن من التعديل بعد رد فريق Jolt.
      </p>
    );
  }
  if ((stage === "draft" || stage === "suspended") && note) {
    return (
      <div role="alert" className={stage === "suspended" ? "rounded-control bg-red-50 px-4 py-3 text-sm text-red-800" : "rounded-control bg-amber-50 px-4 py-3 text-sm text-amber-900"}>
        <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4" aria-hidden />
          {stage === "suspended" ? "حسابك موقوف" : "أعاد فريق Jolt طلبك للتعديل"}</p>
        <p className="mt-1">{note}</p>
      </div>
    );
  }
  return null;
}

export function ProviderWizardFrame({ current, completion, stage, note, title, hint, children }: {
  current: ProviderStepKey | "review"; completion: ProviderCompletion; stage: ProviderStage; note: string | null;
  title: string; hint?: string; children: React.ReactNode;
}) {
  const index = current === "review" ? PROVIDER_STEPS.length : PROVIDER_STEPS.findIndex((s) => s.key === current);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/provider" className="text-sm text-muted hover:text-jolt">لوحة مقدم الخدمة</Link>
        <h1 className="mt-1 text-2xl font-bold text-ink">إعداد حسابك</h1>
      </div>
      <StageNotice stage={stage} note={note} />
      <Stepper
        steps={PROVIDER_STEPS.map((s) => ({ key: s.key, label: s.required ? s.title : `${s.title} (اختياري)` }))}
        current={index} completed={PROVIDER_STEPS.filter((s) => completion[s.key]).map((s) => s.key)}
        progress={providerProgress(completion)} hrefs={PROVIDER_STEPS.map((s) => `/provider/onboarding/${s.key}`)}
      />
      <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft sm:p-7" aria-labelledby="step-title">
        <h2 id="step-title" className="text-lg font-bold text-ink">{title}</h2>
        {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
        <div className="mt-6">{children}</div>
      </section>
    </div>
  );
}
