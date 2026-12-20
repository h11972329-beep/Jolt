import Link from "next/link";
import { ReviewNote } from "@/components/owner/review-note";
import { BadgePercent, BellRing, CalendarCheck, CalendarClock, CheckCircle2, Coins, Gauge, HandCoins, Home, Plus, ShoppingBag, Wallet } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { listOwnerProperties } from "@/lib/onboarding/data.server";
import { ownerStats } from "@/lib/owner/stats.server";
import { countOpenRequests } from "@/lib/owner/bookings.server";
import { formatSAR } from "@/lib/money";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { MonthlyChart } from "@/components/owner/monthly-chart";
import { SubscriptionBanner } from "@/components/owner/subscription-banner";
import { loadMySubscription } from "@/lib/owner/subscription.server";
import { PushPrompt } from "@/components/app/push-prompt";
import { PaySetupCard } from "@/components/owner/pay-setup-card";
import { createServerSupabase } from "@/lib/supabase/server";

export default async function OwnerHome() {
  const user = await requireRole("owner");
  const properties = await listOwnerProperties(user.id);

  if (properties.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
        <EmptyState icon={Home} title="ابدأ بإضافة شاليهك"
          description="أضف بيانات شاليهك وصوره وأسعاره، ثم أرسله للمراجعة لتحصل على رابط الحجز الخاص بك."
          action={<Link href="/owner/onboarding/new" className={buttonVariants({ size: "lg" })}><Plus aria-hidden /> أضف شاليهك</Link>} />
      </div>
    );
  }

  const [s, open, sub, paid] = await Promise.all([ownerStats(), countOpenRequests(), loadMySubscription(),
    createServerSupabase().then((sb) => sb.from("property_payment_settings").select("property_id").in("property_id", properties.map((p) => p.id)))]);
  const configured = new Set((paid.data ?? []).map((r) => r.property_id as string));
  const unpaid = properties.find((p) => !configured.has(p.id));
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
        <Link href="/owner/onboarding/new" className={buttonVariants({ variant: "outline" })}><Plus aria-hidden /> إضافة شاليه</Link>
      </div>

      <SubscriptionBanner sub={sub} />
      <PushPrompt />
      <PaySetupCard property={unpaid ? { id: unpaid.id, name: unpaid.name } : null} />

      <Link href="/owner/partners" className="flex items-center gap-3 rounded-card border border-jolt/20 bg-jolt-50 px-4 py-3 text-ink hover:border-jolt/40">
        <BadgePercent className="size-5 shrink-0 text-jolt" aria-hidden />
        <span><span className="block font-semibold">مستلزماتك</span>
          <span className="block text-sm text-muted">مستلزمات شاليهك من موردين رسميين بأسعار شركاء Jolt الخاصة بالمشتركين</span></span>
      </Link>

      {open > 0 && (
        <Link href="/owner/bookings?f=open" className="flex items-center gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 font-semibold text-ink hover:border-amber-300">
          <BellRing className="size-5 text-amber-600" aria-hidden /> طلبات بانتظار ردك ({open})
          <span className="ms-auto text-sm font-normal text-muted">ردّ خلال 24 ساعة</span>
        </Link>
      )}

      <section aria-labelledby="props-h" className="space-y-3">
        <h2 id="props-h" className="text-lg font-bold text-ink">شاليهاتي</h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {properties.map((p) => (
            <li key={p.id} className="overflow-hidden rounded-card border border-line/70 bg-white shadow-soft">
              {p.coverUrl
                // eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized
                ? <img src={p.coverUrl} alt="" className="aspect-[16/7] w-full object-cover" />
                : <div className="grid aspect-[16/7] place-items-center bg-canvas text-muted"><Home className="size-8" aria-hidden /></div>}
              <div className="space-y-3 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate font-bold text-ink">{p.name}</h3>
                  <StatusBadge kind="property" status={p.status} />
                </div>
                <ReviewNote status={p.status} note={p.reviewNote} />
                {p.status === "draft" && (
                  <>
                    <div className="flex items-center gap-3 text-xs text-muted">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.06]" role="progressbar" aria-valuemin={0} aria-valuemax={100}
                        aria-valuenow={p.progress} aria-label={`اكتمال ${p.name}`}>
                        <div className="h-full rounded-full bg-jolt" style={{ width: `${p.progress}%` }} />
                      </div>
                      ٪{p.progress}
                    </div>
                    <Link href={`/owner/onboarding/${p.id}/${p.resumeStep ?? "review"}`} className={buttonVariants({ size: "sm" })}>أكمل التسجيل</Link>
                  </>
                )}
                {p.status === "pending_review" && <p className="text-sm text-muted">يراجعه فريق Jolt، سنبلغك فور اعتماده.</p>}
                {p.status !== "draft" && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-jolt">
                    <Link href={`/owner/property?p=${p.id}`} className="hover:underline">تعديل البيانات</Link>
                    <Link href={`/owner/bookings?p=${p.id}`} className="hover:underline">الحجوزات</Link>
                    <Link href={`/owner/calendar?p=${p.id}`} className="hover:underline">التقويم والأسعار</Link>
                    <Link href={`/owner/photos?p=${p.id}`} className="hover:underline">الصور</Link>
                    <Link href={`/owner/share?p=${p.id}`} className="hover:underline">المشاركة و QR</Link>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="stats-h" className="space-y-3">
        <h2 id="stats-h" className="text-lg font-bold text-ink">الأداء</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="إجمالي الحجوزات" value={String(s.bookingsTotal)} icon={CalendarCheck} />
          <StatCard label="الحجوزات القادمة" value={String(s.upcoming)} icon={CalendarClock} />
          <StatCard label="الحجوزات المكتملة" value={String(s.completed)} icon={CheckCircle2} />
          <StatCard label="الإيرادات" value={formatSAR(s.revenue)} icon={Coins} />
          <StatCard label="طلبات الخدمات" value={String(s.serviceOrders)} icon={ShoppingBag} />
          <StatCard label="العمولات المكتسبة" value={formatSAR(s.commissionsEarned)} icon={HandCoins} />
          <StatCard label="المستحقات" value={formatSAR(s.payoutsDue)} icon={Wallet} />
          <StatCard label="نسبة الإشغال (30 يوماً)" value={`٪${s.occupancyPct}`} icon={Gauge} />
        </div>
        <MonthlyChart data={s.monthly} />
      </section>
    </div>
  );
}
