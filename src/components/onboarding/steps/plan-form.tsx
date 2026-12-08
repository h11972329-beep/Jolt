"use client";
import { useActionState } from "react";
import { Check, X } from "lucide-react";
import { DraftForm } from "@/components/onboarding/draft-form";
import { StepFooter, pick } from "@/components/onboarding/fields";
import { FieldError } from "@/components/ui/input";
import { formatSAR } from "@/lib/money";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { StepFormBase } from "./types";

export function PlanForm({ action, storageKey, savedAt, backHref, selected, plans }: StepFormBase & {
  selected: string | null;
  plans: { id: string; name: string; description: string | null; price: number; marketplace: boolean }[];
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  const e = state.errors ?? {};
  const current = pick(state.values, "plan_id", selected);
  return (
    <DraftForm storageKey={storageKey} savedAt={savedAt} action={formAction} className="space-y-5">
      <fieldset>
        <legend className="mb-3 text-sm font-medium text-ink">اختر خطتك</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {plans.map((p) => (
            <label key={p.id} data-plan={p.id} className="relative flex cursor-pointer flex-col gap-2 rounded-card border border-line bg-white p-5 has-[:checked]:border-jolt has-[:checked]:shadow-soft has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-jolt/10">
              <span className="flex items-center justify-between">
                <span className="text-base font-bold text-ink">{p.name}</span>
                <input type="radio" name="plan_id" value={p.id} defaultChecked={current === p.id} className="size-4 accent-[var(--color-jolt)]" />
              </span>
              <span className="text-2xl font-bold text-jolt">{formatSAR(p.price)} <span className="text-sm font-medium text-muted">/ شهرياً</span></span>
              {p.description && <span className="text-sm text-muted">{p.description}</span>}
              <span className="flex items-center gap-1.5 text-sm">
                {p.marketplace ? <Check className="size-4 text-success" aria-hidden /> : <X className="size-4 text-muted" aria-hidden />}
                {p.marketplace ? "سوق الخدمات الإضافية والعمولات" : "بدون سوق الخدمات الإضافية"}
              </span>
            </label>
          ))}
        </div>
        {e.plan_id && <FieldError>{e.plan_id}</FieldError>}
      </fieldset>
      <p className="rounded-control bg-canvas px-4 py-3 text-sm text-muted">لن يُطلب منك الدفع الآن. ندفع الاشتراك عند تفعيل شاليهك بعد المراجعة.</p>
      <StepFooter backHref={backHref} pending={pending} formError={e.form} />
    </DraftForm>
  );
}
