import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { currentAgreement } from "@/lib/oversight/oversight.server";
import { acceptAgreement } from "@/lib/oversight/actions";
import { AgreementAccept } from "@/components/oversight/agreement";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "اتفاقية الموردين" };

export default async function SupplierAgreementPage() {
  await requireRole("supplier");
  const agreement = await currentAgreement();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/supplier" className="text-sm font-semibold text-jolt">← الرئيسية</Link>
      <h1 className="text-2xl font-bold text-ink">اتفاقية موردي Jolt</h1>
      {agreement ? <AgreementAccept agreement={agreement} action={acceptAgreement} />
        : <EmptyState title="لا توجد اتفاقية منشورة" description="ستصلك رسالة عند نشر إدارة Jolt للاتفاقية." />}
    </div>
  );
}
