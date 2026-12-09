import type { Metadata } from "next";
import Link from "next/link";
import { Check, CircleDashed } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadMyProvider } from "@/lib/provider/data.server";
import { EMPTY_COMPLETION, PROVIDER_STEPS, canSubmit, providerStage } from "@/lib/provider/steps";
import { ProviderWizardFrame } from "@/components/provider/wizard-frame";
import { ProviderSubmitPanel } from "@/components/provider/submit-panel";

export const metadata: Metadata = { title: "مراجعة وإرسال" };

export default async function ProviderReviewPage() {
  await requireRole("provider");
  const me = await loadMyProvider();
  const completion = me?.completion ?? EMPTY_COMPLETION;
  const stage = providerStage(me);
  return (
    <ProviderWizardFrame current="review" completion={completion} stage={stage} note={me?.reviewNote ?? null}
      title="مراجعة وإرسال" hint="يراجع فريق Jolt بياناتك وخدماتك قبل تفعيل حسابك.">
      <ul className="divide-y divide-line/70">
        {PROVIDER_STEPS.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-3 py-3">
            <span className="flex items-center gap-2 text-sm font-medium text-ink">
              {completion[s.key] ? <Check className="size-4 text-green-600" aria-hidden /> : <CircleDashed className="size-4 text-muted" aria-hidden />}
              {s.title}{!s.required && <span className="text-xs text-muted">(اختياري)</span>}
            </span>
            <Link href={`/provider/onboarding/${s.key}`} className={completion[s.key] ? "text-sm text-muted hover:text-jolt" : "text-sm font-semibold text-amber-700 hover:underline"}>
              {completion[s.key] ? "تعديل" : s.required ? "ناقص" : "إضافة"}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-6">
        {stage === "draft" ? <ProviderSubmitPanel ready={canSubmit(completion)} />
          : <p className="rounded-control bg-jolt-50 px-4 py-3 text-center text-sm font-semibold text-ink">{stage === "in_review" ? "أرسلت بياناتك للمراجعة." : "حسابك مفعّل."}</p>}
      </div>
    </ProviderWizardFrame>
  );
}
