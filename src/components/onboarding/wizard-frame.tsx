import Link from "next/link";
import { Stepper } from "@/components/ui/stepper";
import { StatusBadge } from "@/components/ui/status-badge";
import { STEPS, type StepKey } from "@/lib/onboarding/steps";
import type { PropertyStatus } from "@/lib/status";

/** Header, stepper and card around one onboarding step. */
export function WizardFrame({ propertyId, current, completed, progress, title, hint, status, children }: {
  propertyId: string | null; current: StepKey | "review"; completed: StepKey[]; progress: number;
  title: string; hint?: string; status?: PropertyStatus; children: React.ReactNode;
}) {
  const index = current === "review" ? STEPS.length : STEPS.findIndex((s) => s.key === current);
  const steps = STEPS.map((s) => ({ key: s.key, label: s.required ? s.title : `${s.title} (اختياري)` }));
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/owner" className="text-sm text-muted hover:text-jolt">لوحة المالك</Link>
          <h1 className="mt-1 text-2xl font-bold text-ink">{propertyId ? "إعداد الشاليه" : "أضف شاليهك"}</h1>
        </div>
        {status && <StatusBadge kind="property" status={status} />}
      </div>
      <Stepper
        steps={steps} current={index} completed={completed} progress={progress}
        hrefs={propertyId ? STEPS.map((s) => `/owner/onboarding/${propertyId}/${s.key}`) : undefined}
      />
      <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft sm:p-7" aria-labelledby="step-title">
        <h2 id="step-title" className="text-lg font-bold text-ink">{title}</h2>
        {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
        <div className="mt-6">{children}</div>
      </section>
    </div>
  );
}
