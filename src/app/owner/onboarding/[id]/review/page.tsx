import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadProperty } from "@/lib/onboarding/data.server";
import { STEPS, completedSteps, progressFor } from "@/lib/onboarding/steps";
import { HexCheck } from "@/components/ui/hex-check";
import { WizardFrame } from "@/components/onboarding/wizard-frame";
import { SubmitPanel } from "@/components/onboarding/submit-panel";

export const metadata: Metadata = { title: "مراجعة وإرسال" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const { id } = await params;
  const p = await loadProperty(id);
  if (!p) notFound();
  const done = completedSteps(p.snapshot);
  const missing = STEPS.filter((s) => s.required && !done.has(s.key));
  return (
    <WizardFrame propertyId={p.id} current="review" completed={[...done]} progress={progressFor(p.snapshot)}
      title="مراجعة وإرسال" hint="تأكد من اكتمال كل الخطوات ثم أرسل شاليهك لفريق Jolt." status={p.status}>
      <ul className="divide-y divide-line/70">
        {STEPS.map((s) => {
          const ok = done.has(s.key);
          return (
            <li key={s.key} className="flex items-center justify-between gap-3 py-3">
              <span className="flex items-center gap-3 text-sm font-medium text-ink">
                {ok ? <HexCheck className="size-5" /> : <CircleAlert className={`size-5 ${s.required ? "text-amber-500" : "text-muted"}`} aria-hidden />}
                {s.title}
                {!ok && <span className="text-xs text-muted">{s.required ? "غير مكتملة" : "اختيارية"}</span>}
              </span>
              <Link href={`/owner/onboarding/${p.id}/${s.key}`} className="text-sm font-semibold text-jolt hover:underline">
                {ok ? "تعديل" : "إكمال"}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-6">
        <SubmitPanel propertyId={p.id} status={p.status} ready={missing.length === 0} />
      </div>
    </WizardFrame>
  );
}
