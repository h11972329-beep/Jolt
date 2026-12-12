import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { loadMySubscription, ownerPlans } from "@/lib/owner/subscription.server";
import { joltBank } from "@/lib/payments/available";
import { SubscriptionPanel } from "@/components/owner/subscription-panel";
import { startTransfer, uploadSubscriptionReceipt } from "./actions";

export const metadata: Metadata = { title: "اشتراكي" };

export default async function OwnerSubscriptionPage() {
  await requireRole("owner");
  const [sub, plans] = await Promise.all([loadMySubscription(), ownerPlans()]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">اشتراكي</h1>
        <p className="mt-1 text-sm text-muted">اشتراك Jolt المميز يفتح سوق الخدمات في شاليهاتك ويزيد أرباحك من كل طلب.</p>
      </div>
      <SubscriptionPanel sub={sub} plans={plans} bank={joltBank()} choose={startTransfer} upload={uploadSubscriptionReceipt} />
    </div>
  );
}
