import Link from "next/link";
import { ClipboardList, Clock, ShieldOff, Sparkles } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { listMyServices, loadMyProvider } from "@/lib/provider/data.server";
import { EMPTY_COMPLETION, providerHomeHint, providerProgress, providerStage } from "@/lib/provider/steps";
import { StageNotice } from "@/components/provider/wizard-frame";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { loadProviderOrders } from "@/lib/orders/data.server";
import { LiveRefresh } from "@/components/orders/live-refresh";
import { NewOrdersAlert } from "@/components/provider/new-orders-alert";
import { PushPrompt } from "@/components/app/push-prompt";

export default async function ProviderHome({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const user = await requireRole("provider");
  const [me, { sent }] = await Promise.all([loadMyProvider(), searchParams]);
  const stage = providerStage(me);
  const progress = providerProgress(me?.completion ?? EMPTY_COMPLETION);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
      <PushPrompt />
      {sent && stage === "in_review" && <p role="status" className="rounded-control bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">أرسلنا بياناتك للمراجعة، سنبلغك فور اعتماد حسابك.</p>}
      {stage !== "in_review" && <StageNotice stage={stage} note={me?.reviewNote ?? null} />}
      {stage === "draft" && (
        <section aria-labelledby="setup-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
          <h2 id="setup-h" className="text-lg font-bold text-ink">أكمل إعداد حسابك</h2>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="نسبة الإكمال">
            <div className="h-full rounded-full bg-jolt" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-sm text-muted">{providerHomeHint(progress)}</p>
          <Link href={me ? "/provider/onboarding/review" : "/provider/onboarding/business"} className={buttonVariants({ className: "mt-4" })}>أكمل الإعداد</Link>
        </section>
      )}
      {stage === "in_review" && <EmptyState icon={Clock} title="حسابك قيد المراجعة" description="سيراجع فريق Jolt بياناتك ونبلغك فور تفعيل حسابك." />}
      {stage === "suspended" && <EmptyState icon={ShieldOff} title="حسابك موقوف" description="تواصل مع فريق Jolt لمعرفة التفاصيل." />}
      {stage === "approved" && me && <ApprovedHome providerId={me.id} />}
    </div>
  );
}

async function ApprovedHome({ providerId }: { providerId: string }) {
  const [rows, waiting] = await Promise.all([listMyServices(providerId), loadProviderOrders("new")]);
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  return (
    <>
      <LiveRefresh />
      {waiting.length > 0
        ? <NewOrdersAlert orders={waiting} />
        : <EmptyState icon={ClipboardList} title="لا طلبات جديدة الآن" description="تصلك طلبات الضيوف هنا مع تنبيه صوتي، ولك 15 دقيقة للرد على كل طلب." />}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="خدمات منشورة" value={String(count("active"))} icon={Sparkles} />
        <StatCard label="قيد المراجعة" value={String(count("pending_review"))} icon={Clock} />
        <StatCard label="معادة للتعديل" value={String(count("inactive"))} icon={ClipboardList} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/provider/orders?tab=active" className={buttonVariants()}>الطلبات الجارية</Link>
        <Link href="/provider/services" className={buttonVariants({ variant: "outline" })}>إدارة الخدمات</Link>
      </div>
    </>
  );
}
