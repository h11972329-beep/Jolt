import Link from "next/link";
import { ClipboardList, Inbox, Store, UserCheck, Users, Wallet } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { StatCard } from "@/components/ui/stat-card";
import { OutboxCard } from "@/components/admin/outbox-card";
import { loadOutbox } from "@/lib/admin/outbox.server";
import { env } from "@/lib/env";
import { loadReviewQueues } from "@/lib/admin/review.server";
import { ReviewQueue } from "@/components/admin/review-queue";
import { reviewProvider, reviewService } from "@/app/admin/actions";
import { formatSAR } from "@/lib/money";
import { loadStuckOrders } from "@/lib/admin/stuck.server";
import { StuckOrders } from "@/components/admin/stuck-orders";

async function countRole(sb: Awaited<ReturnType<typeof createServerSupabase>>, key: "owner" | "provider") {
  const { count } = await sb.from("user_roles").select("user_id, roles!inner(key)", { count: "exact", head: true }).eq("roles.key", key);
  return count ?? 0;
}

export default async function AdminHome() {
  const user = await requireRole("admin");
  const sb = await createServerSupabase();
  const [owners, providers, inquiries] = await Promise.all([
    countRole(sb, "owner"),
    countRole(sb, "provider"),
    sb.from("inquiries").select("id", { count: "exact", head: true }).eq("status", "new").then((r) => r.count ?? 0),
  ]);
  const [outbox, queues, stuck] = await Promise.all([loadOutbox(), loadReviewQueues(), loadStuckOrders()]);
  const { count: pendingCount } = await sb.from("properties").select("id", { count: "exact", head: true }).eq("status", "pending_review");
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
        <Link href="/admin/finance" className="inline-flex items-center gap-1.5 font-semibold text-jolt hover:underline">
          <Wallet className="size-4" aria-hidden /> المالية
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="الملاك" value={String(owners)} icon={Users} />
        <StatCard label="مقدمو الخدمات" value={String(providers)} icon={Store} />
        <StatCard label="استفسارات جديدة" value={String(inquiries)} icon={Inbox} />
        <StatCard label="بانتظار المراجعة" value={String(pendingCount ?? 0)} icon={ClipboardList} />
        <StatCard label="موردون بانتظار المراجعة" value={String(providerItems.length)} icon={UserCheck} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <ReviewQueue heading="موردون بانتظار المراجعة" kind="provider" items={providerItems} action={reviewProvider} />
        <ReviewQueue heading="خدمات بانتظار المراجعة" kind="service" items={serviceItems} action={reviewService} />
      </div>
      <section aria-labelledby="queue-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <h2 id="queue-h" className="text-lg font-bold text-ink">شاليهات بانتظار المراجعة</h2>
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
        <p className="mt-3 text-xs text-muted">الاعتماد والرفض قريباً.</p>
      </section>
      <StuckOrders rows={stuck} />
      <OutboxCard rows={outbox} showCodes={env().APP_ENV === "development"} />
    </div>
  );
}
