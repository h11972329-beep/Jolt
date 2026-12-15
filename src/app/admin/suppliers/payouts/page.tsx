import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { loadPayoutQueue } from "@/lib/purchases/payments.server";
import { SuppliersTabs } from "@/components/admin/suppliers/suppliers-tabs";
import { PayoutReview } from "@/components/admin/payout-review";
import { reviewPayout } from "@/app/admin/suppliers/actions";

export const metadata: Metadata = { title: "بيانات الدفع للمراجعة" };

export default async function AdminPayouts() {
  await requireRole("admin");
  const rows = await loadPayoutQueue();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الموردون (شركاء Jolt)</h1>
      <SuppliersTabs current="payouts" />
      <p className="text-sm text-muted">يدفع العملاء للمورد مباشرة. راجع أن اسم المستفيد يطابق المنشأة قبل الاعتماد؛ لا تظهر أي بيانات للعملاء قبل اعتمادها.</p>
      <section aria-label="بيانات الدفع للمراجعة" className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <PayoutReview rows={rows} review={reviewPayout} />
      </section>
    </div>
  );
}
