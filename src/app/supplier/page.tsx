import Link from "next/link";
import { Clock, EyeOff, Package, PackageCheck } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadMySupplier, myEngagement, myProductCounts } from "@/lib/supplier/data.server";
import { EngagementStats, NegotiationStats, OrderStats } from "@/components/supplier/engagement-stats";
import { supplierOrderCounts } from "@/lib/purchases/orders.server";
import { supplierNegotiationCounts } from "@/lib/negotiations/negotiations.server";
import { supplierChecklist } from "@/lib/supplier/steps";
import { SetupChecklist, StoreState } from "@/components/supplier/store-state";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { StatCard } from "@/components/ui/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { currentAgreement, supplierPerformance } from "@/lib/oversight/oversight.server";
import { AgreementBanner } from "@/components/oversight/agreement";
import { PerformanceCards } from "@/components/oversight/performance-cards";
import { PushPrompt } from "@/components/app/push-prompt";

export default async function SupplierHome({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const user = await requireRole("supplier");
  const [me, { sent }] = await Promise.all([loadMySupplier(), searchParams]);
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [counts, engagement, orders, negotiations, agreement, performance] = me
    ? await Promise.all([myProductCounts(me.id), myEngagement(), supplierOrderCounts(), supplierNegotiationCounts(), currentAgreement(), supplierPerformance(me.id)])
    : [{ total: 0, published: 0, unpublished: 0, review: 0 }, null, null, null, null, null];
  const items = supplierChecklist({ hasStore: !!me, missing: me?.missing ?? ["profile", "areas", "terms"], products: counts.total, published: counts.published });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">{me ? me.tradeName : `أهلاً ${user.fullName}`}</h1>
      <PushPrompt />
      {sent && me?.status === "pending_review" && (
        <p role="status" className="rounded-control bg-success-50 px-4 py-3 text-sm font-semibold text-success">أرسلنا متجرك للمراجعة، سنبلغك فور اعتماده.</p>
      )}
      <StoreState status={me?.status ?? "draft"} note={me?.reviewNote ?? null} />
      <AgreementBanner agreement={agreement} />
      {items.some((i) => !i.done) && <SetupChecklist items={items} />}
      {me && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="كل المنتجات" value={String(counts.total)} icon={Package} />
          <StatCard label="منشورة" value={String(counts.published)} icon={PackageCheck} />
          <StatCard label="غير منشورة" value={String(counts.unpublished)} icon={EyeOff} />
          <StatCard label="بانتظار المراجعة" value={String(counts.review)} icon={Clock} />
        </div>
      )}
      {orders && <OrderStats counts={orders} />}
      {negotiations && <NegotiationStats myTurn={negotiations.myTurn} open={negotiations.open} />}
      {performance && performance.orders > 0 && (
        <section aria-labelledby="performance" className="space-y-3">
          <h2 id="performance" className="text-lg font-bold text-ink">أداء متجرك</h2>
          <PerformanceCards p={performance} />
        </section>
      )}
      {engagement && <EngagementStats views={engagement.views30} open={engagement.open} waiting={engagement.waiting} />}
      <div className="flex flex-wrap gap-2">
        {me ? (
          <>
            <Link href="/supplier/products/new" className={buttonVariants()}>إضافة منتج</Link>
            <Link href="/supplier/products" className={buttonVariants({ variant: "outline" })}>إدارة المنتجات</Link>
          </>
        ) : <Link href="/supplier/onboarding/profile" className={buttonVariants()}>ابدأ بإعداد متجرك</Link>}
      </div>
    </div>
  );
}
