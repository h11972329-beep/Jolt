import { Clock, Store } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui/empty-state";

export default async function ProviderHome() {
  const user = await requireRole("provider");
  const sb = await createServerSupabase();
  const { data } = await sb.from("service_providers").select("status").eq("user_id", user.id).maybeSingle();
  const approved = data?.status === "approved";
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">أهلاً {user.fullName}</h1>
      {approved ? (
        <EmptyState icon={Store} title="حسابك مفعّل" description="قريباً: أضف خدماتك ومناطق تغطيتك لتبدأ باستقبال الطلبات." />
      ) : (
        <EmptyState icon={Clock} title="حسابك قيد المراجعة" description="سيراجع فريق Jolt بياناتك ونبلغك فور تفعيل حسابك." />
      )}
    </div>
  );
}
