import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, CircleDashed } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { SUPPLIER_STEPS } from "@/lib/supplier/steps";
import { SupplierWizardFrame } from "@/components/supplier/wizard-frame";
import { SupplierSubmitPanel } from "@/components/supplier/submit-panel";
import { NotSupplier } from "@/components/supplier/not-supplier";

export const metadata: Metadata = { title: "مراجعة وإرسال المتجر" };

export default async function SupplierReviewPage() {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const me = await loadMySupplier();
  if (me && (me.status === "approved" || me.status === "suspended")) redirect("/supplier/settings");
  const missing = me ? me.missing : ["profile", "areas", "terms"];
  const done = (k: string) => !!me && !missing.includes(k);
  return (
    <SupplierWizardFrame current="review" missing={missing} hasStore={!!me} status={me?.status ?? null} note={me?.reviewNote ?? null}
      title="مراجعة وإرسال" hint="يراجع فريق Jolt بيانات متجرك قبل اعتماده. يمكنك إضافة منتجاتك أثناء المراجعة ونشرها بعد الاعتماد.">
      <ul className="divide-y divide-line/70">
        {SUPPLIER_STEPS.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-3 py-3">
            <span className="flex items-center gap-2 text-sm font-medium text-ink">
              {done(s.key) ? <Check className="size-4 text-success" aria-hidden /> : <CircleDashed className="size-4 text-muted" aria-hidden />}
              {s.title}
            </span>
            <Link href={`/supplier/onboarding/${s.key}`} className={done(s.key) ? "text-sm text-muted hover:text-jolt" : "text-sm font-semibold text-amber-700 hover:underline"}>
              {done(s.key) ? "تعديل" : "ناقص"}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-6">
        {me?.status === "pending_review"
          ? <p className="rounded-control bg-jolt-50 px-4 py-3 text-center text-sm font-semibold text-ink">أرسلت متجرك للمراجعة.</p>
          : <SupplierSubmitPanel ready={!!me && missing.length === 0} />}
      </div>
    </SupplierWizardFrame>
  );
}
