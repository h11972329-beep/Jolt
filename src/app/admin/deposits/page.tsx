import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { depositReceiptUrl, loadAdminDeposits, loadAdminDepositSettings } from "@/lib/payments/service-deposit.server";
import { DepositQueueRow, DepositSettingsForm } from "@/components/admin/deposit-admin";
import { depositAction, saveDepositSettings } from "./actions";

export const metadata: Metadata = { title: "عرابين الخدمات" };

const PENDING = ["received", "refund_requested", "refund_due", "release_due"];

/** Deposits guests transfer to Jolt for service providers who ask for one: confirm, refund, or pay the provider. */
export default async function AdminDeposits() {
  await requireRole("admin");
  const [settings, rows] = await Promise.all([loadAdminDepositSettings(), loadAdminDeposits()]);
  const urls = await Promise.all(rows.map((r) => (r.receiptPath && PENDING.includes(r.status) ? depositReceiptUrl(r.receiptPath) : null)));
  const waiting = rows.filter((r) => PENDING.includes(r.status)).length;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">عرابين الخدمات</h1>
      <p className="text-sm text-muted">
        يحوّل الضيف العربون إلى حساب Jolt عند طلب خدمة من مقدم يطلب عربوناً، والباقي كاش عند الوصول. تُعيده Jolt للضيف إن اعتذر مقدم الخدمة
        أو انتهت المهلة أو تأخر أكثر من ساعة، وتحوّله لمقدم الخدمة مع مستحقاته بعد إتمام الخدمة.
      </p>
      {settings && <DepositSettingsForm action={saveDepositSettings} initial={settings} />}
      <section aria-labelledby="dq-h" className="rounded-card border border-line/70 bg-white px-5 pt-4 shadow-soft">
        <h2 id="dq-h" className="font-bold text-ink">العرابين {waiting > 0 && <span className="text-sm font-normal text-muted">({waiting} بانتظار إجراء)</span>}</h2>
        {rows.length === 0
          ? <p className="py-6 text-sm text-muted">لا توجد عرابين في آخر 90 يوماً.</p>
          : <div className="divide-y divide-line">{rows.map((r, i) => <DepositQueueRow key={r.orderId} row={r} receiptUrl={urls[i]} act={depositAction} />)}</div>}
      </section>
    </div>
  );
}
