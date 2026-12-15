import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { DashboardStatsGrid } from "@/components/admin/dashboard-stats";
import { loadDashboardStats } from "@/lib/admin/dashboard.server";
import { ADMIN_LINKS } from "@/lib/admin/links";
import { OutboxCard } from "@/components/admin/outbox-card";
import { loadOutbox } from "@/lib/admin/outbox.server";
import { env } from "@/lib/env";
import { loadReviewQueues } from "@/lib/admin/review.server";
import { ReviewQueue } from "@/components/admin/review-queue";
import { reviewProvider, reviewService } from "@/app/admin/actions";
import { formatSAR } from "@/lib/money";
import { loadStuckOrders } from "@/lib/admin/stuck.server";
import { StuckOrders } from "@/components/admin/stuck-orders";
import { GrowthCharts } from "@/components/admin/growth-charts";
import type { TrendRow } from "@/components/admin/trend-chart";

export default async function AdminHome() {
  const user = await requireRole("admin");
  const sb = await createServerSupabase();
  const stats = await loadDashboardStats();
  const [outbox, queues, stuck, growth] = await Promise.all([loadOutbox(), loadReviewQueues(), loadStuckOrders(), sb.rpc("admin_growth")]);
  const growthRows = ((growth.data ?? []) as TrendRow[]);
  const { data: pending } = await sb.from("properties")
    .select("id, name, updated_at, owner:users!properties_owner_id_fkey(full_name), city:cities(name_ar)")
    .eq("status", "pending_review").order("updated_at", { ascending: true }).limit(50);
  const queue = (pending ?? []) as unknown as {
    id: string; name: string; updated_at: string; owner: { full_name: string } | null; city: { name_ar: string } | null;
  }[];
  const date = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium" });
  const providerItems = queues.providers.map((p) => ({
    id: p.id, title: p.businessName, subtitle: `${p.city ?? "—"} · أُرسل ${date.format(new Date(p.submittedAt))}`, images: [],
    details: [
      { label: "جوال التواصل", value: p.phone }, { label: "السجل التجاري", value: p.crNumber ?? "—" },
      { label: "مدن التغطية", value: p.coverageCities.join("، ") || "—" }, { label: "عدد الخدمات", value: String(p.serviceCount) },
      ...(p.description ? [{ label: "نبذة", value: p.description }] : []),
    ],
  }));
  const serviceItems = queues.services.map((s) => ({
    id: s.id, title: s.name, subtitle: `${s.providerName} · ${s.category} · ${formatSAR(s.price)}`, images: s.imageUrls,
    details: [{ label: "المورد", value: s.providerName }, { label: "الوصف", value: s.description ?? "—" }, { label: "عدد الصور", value: String(s.imageUrls.length) }],
  }));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
      <DashboardStatsGrid s={stats} />
      <GrowthCharts rows={growthRows} />
      <nav aria-label="أقسام الإدارة" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ADMIN_LINKS.filter((l) => l.href !== "/admin").map((l) => (
          <Link key={l.href} href={l.href} className="flex items-center gap-2 rounded-control border border-line/70 bg-white px-3 py-2.5 text-sm font-semibold text-ink hover:bg-jolt-50">
            <l.icon className="size-4 text-jolt" aria-hidden /> {l.label}
          </Link>
        ))}
      </nav>
      <div className="grid gap-6 lg:grid-cols-2">
        <ReviewQueue heading="موردون بانتظار المراجعة" kind="provider" items={providerItems} action={reviewProvider} />
        <ReviewQueue heading="خدمات بانتظار المراجعة" kind="service" items={serviceItems} action={reviewService} />
      </div>
      <section aria-labelledby="queue-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="queue-h" className="text-lg font-bold text-ink">شاليهات بانتظار المراجعة</h2>
          <Link href="/admin/properties" className="text-sm font-semibold text-jolt hover:underline">مراجعة الشاليهات</Link>
        </div>
        {queue.length === 0 ? (
          <p className="mt-3 text-sm text-muted">لا شيء بانتظار المراجعة الآن.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[480px] text-start text-sm">
              <thead className="text-muted">
                <tr><th className="py-2 text-start font-medium">الشاليه</th><th className="py-2 text-start font-medium">المالك</th>
                  <th className="py-2 text-start font-medium">المدينة</th><th className="py-2 text-start font-medium">تاريخ الإرسال</th></tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {queue.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 font-medium text-ink">{p.name}</td>
                    <td className="py-2.5">{p.owner?.full_name || "—"}</td>
                    <td className="py-2.5">{p.city?.name_ar ?? "—"}</td>
                    <td className="py-2.5">{date.format(new Date(p.updated_at))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <StuckOrders rows={stuck} />
      <OutboxCard rows={outbox.rows} counts={outbox.counts} showCodes={env().APP_ENV === "development"} />
    </div>
  );
}
