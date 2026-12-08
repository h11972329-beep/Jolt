import { Inbox, Store, Users } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { StatCard } from "@/components/ui/stat-card";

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
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="الملاك" value={String(owners)} icon={Users} />
        <StatCard label="مقدمو الخدمات" value={String(providers)} icon={Store} />
        <StatCard label="استفسارات جديدة" value={String(inquiries)} icon={Inbox} />
      </div>
    </div>
  );
}
