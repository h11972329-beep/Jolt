import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { listPlansForAdmin } from "@/lib/admin/plans.server";
import { PlanSwitches } from "@/components/admin/plan-switches";
import { setPlanPartnerPricing } from "./actions";

export const metadata: Metadata = { title: "الباقات" };

export default async function AdminPlans() {
  await requireRole("admin");
  const plans = await listPlansForAdmin();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الباقات</h1>
      <section aria-label="أسعار شركاء Jolt" className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <p className="pt-4 text-sm text-muted">حدّد الباقات التي تشمل «أسعار شركاء Jolt». يرى القسم المشتركون في التجربة أو الاشتراك المدفوع على باقة مفعّلة.</p>
        <PlanSwitches plans={plans} action={setPlanPartnerPricing} />
      </section>
    </div>
  );
}
