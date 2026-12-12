import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ImageOff, Plus, Sparkles } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { listMyServices, loadCategories, loadMyProvider, myServiceReach } from "@/lib/provider/data.server";
import { formatSAR } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { ResubmitButton, ServiceActiveSwitch } from "@/components/provider/service-controls";
import { ServiceReach } from "@/components/provider/service-reach";

export const metadata: Metadata = { title: "خدماتي" };

export default async function ServicesPage() {
  await requireRole("provider");
  const me = await loadMyProvider();
  if (!me) redirect("/provider/onboarding/business");
  const [rows, categories, reach] = await Promise.all([listMyServices(me.id), loadCategories(), myServiceReach()]);
  const category = new Map(categories.map((c) => [c.id, c.name]));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">خدماتي</h1>
        <Link href="/provider/services/new" className={buttonVariants()}><Plus aria-hidden /> إضافة خدمة</Link>
      </div>
      {!rows.length ? (
        <EmptyState icon={Sparkles} title="لا توجد خدمات بعد" description="أضف أول خدمة مع صورها وسعرها، وسيراجعها فريق Jolt قبل نشرها." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((s) => (
            <li key={s.id} className="overflow-hidden rounded-card border border-line/70 bg-white shadow-soft">
              <Link href={`/provider/services/${s.id}`} className="block">
                {s.coverUrl
                  // eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized
                  ? <img src={s.coverUrl} alt="" className="aspect-[16/9] w-full object-cover" loading="lazy" />
                  : <div className="grid aspect-[16/9] place-items-center bg-canvas text-muted"><ImageOff aria-hidden /><span className="text-xs">بلا صور</span></div>}
              </Link>
              <div className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/provider/services/${s.id}`} className="font-bold text-ink hover:text-jolt">{s.name}</Link>
                  <StatusBadge kind="service" status={s.status} />
                </div>
                <p className="text-sm text-muted">{category.get(s.categoryId) ?? ""} · {formatSAR(s.price)}</p>
                {s.status === "inactive" && s.reviewNote && (
                  <div className="space-y-2 rounded-control bg-red-50 p-3 text-sm text-red-900">
                    <p><span className="font-semibold">ملاحظة فريق Jolt:</span> {s.reviewNote}</p>
                    <ResubmitButton id={s.id} />
                  </div>
                )}
                {s.status === "active" && <ServiceReach rows={reach.get(s.id) ?? []} />}
                <div className="flex items-center justify-between border-t border-line/70 pt-3 text-sm">
                  <span className="text-muted">{s.active ? "متاحة للطلب" : "موقوفة"}</span>
                  <ServiceActiveSwitch id={s.id} name={s.name} active={s.active} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
