import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { listPlansForAdmin } from "@/lib/admin/plans.server";
import { NewPlanForm, PlanRow } from "@/components/admin/plan-form";
import { savePlan } from "./actions";

export const metadata: Metadata = { title: "الباقات" };

export default async function AdminPlans() {
  await requireRole("admin");
  const plans = await listPlansForAdmin();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">باقات الاشتراك</h1>
      <p className="text-sm text-muted">
        أضف باقة أو عدّل سعرها ومزاياها. إيقاف الباقة يخفيها عن المشتركين الجدد، ويبقى المشتركون الحاليون عليها حتى نهاية مدتهم. لا تُحذف الباقات.
      </p>
      <section aria-label="الباقات الحالية" className="divide-y divide-line rounded-card border border-line/70 bg-white px-5 shadow-soft">
        {plans.map((p) => <PlanRow key={p.key} plan={p} action={savePlan} />)}
      </section>
      <NewPlanForm action={savePlan} />
    </div>
  );
}
