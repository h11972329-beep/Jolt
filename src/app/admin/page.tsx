import { ClipboardList, Inbox, Store, Users } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { StatCard } from "@/components/ui/stat-card";
import { OutboxCard } from "@/components/admin/outbox-card";
import { loadOutbox } from "@/lib/admin/outbox.server";
import { env } from "@/lib/env";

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
  const outbox = await loadOutbox();
  const { count: pendingCount } = await sb.from("properties").select("id", { count: "exact", head: true }).eq("status", "pending_review");
  const { data: pending } = await sb.from("properties")
    .select("id, name, updated_at, owner:users!properties_owner_id_fkey(full_name), city:cities(name_ar)")
    .eq("status", "pending_review").order("updated_at", { ascending: true }).limit(50);
  const queue = (pending ?? []) as unknown as {
    id: string; name: string; updated_at: string; owner: { full_name: string } | null; city: { name_ar: string } | null;
  }[];
  const date = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium" });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="الملاك" value={String(owners)} icon={Users} />
        <StatCard label="مقدمو الخدمات" value={String(providers)} icon={Store} />
        <StatCard label="استفسارات جديدة" value={String(inquiries)} icon={Inbox} />
        <StatCard label="بانتظار المراجعة" value={String(pendingCount ?? 0)} icon={ClipboardList} />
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
      <OutboxCard rows={outbox} showCodes={env().APP_ENV === "development"} />
    </div>
  );
}
