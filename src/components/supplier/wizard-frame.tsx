import Link from "next/link";
import { Clock } from "lucide-react";
import { Stepper } from "@/components/ui/stepper";
import { SUPPLIER_STEPS, type SupplierStatus, type SupplierStepKey } from "@/lib/supplier/steps";
import { StoreState } from "@/components/supplier/store-state";

export function SupplierWizardFrame({ current, missing, hasStore, status, note, title, hint, children }: {
  current: SupplierStepKey | "review"; missing: string[]; hasStore: boolean; status: SupplierStatus | null; note: string | null;
  title: string; hint?: string; children: React.ReactNode;
}) {
  const index = current === "review" ? SUPPLIER_STEPS.length : SUPPLIER_STEPS.findIndex((s) => s.key === current);
  const done = SUPPLIER_STEPS.filter((s) => hasStore && !missing.includes(s.key)).map((s) => s.key);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/supplier" className="text-sm text-muted hover:text-jolt">لوحة المورد</Link>
        <h1 className="mt-1 text-2xl font-bold text-ink">إعداد متجرك</h1>
      </div>
      {status === "pending_review" && (
        <p role="status" className="flex items-start gap-2 rounded-control bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden /> متجرك قيد المراجعة، ستتمكن من التعديل بعد رد فريق Jolt.
        </p>
      )}
      {status === "returned" && <StoreState status="returned" note={note} />}
      <Stepper steps={SUPPLIER_STEPS.map((s) => ({ key: s.key, label: s.title }))} current={index} completed={done}
        progress={Math.round((done.length / SUPPLIER_STEPS.length) * 100)} hrefs={SUPPLIER_STEPS.map((s) => `/supplier/onboarding/${s.key}`)} />
      <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft sm:p-7" aria-labelledby="step-title">
        <h2 id="step-title" className="text-lg font-bold text-ink">{title}</h2>
        {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
        <div className="mt-6">{children}</div>
      </section>
    </div>
  );
}
