import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { adminCommissionState } from "@/lib/oversight/oversight.server";
import { saveCommission } from "@/lib/oversight/actions";
import { supplierCategories } from "@/lib/supplier/data.server";
import { PartnersTabs } from "@/components/oversight/admin/partners-tabs";
import { CommissionForm } from "@/components/oversight/admin/commission-form";

export const metadata: Metadata = { title: "عمولة أسعار الشركاء" };

export default async function AdminCommission() {
  await requireRole("admin");
  const [state, categories] = await Promise.all([adminCommissionState(), supplierCategories()]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">عمولة أسعار الشركاء (تسجيل فقط)</h1>
      <PartnersTabs current="commission" />
      <CommissionForm state={state} categories={categories} action={saveCommission} />
    </div>
  );
}
