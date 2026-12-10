import { requireRole } from "@/lib/auth/session.server";
import { loadAdminFlags } from "@/lib/admin/users.server";
import { FlagsList } from "@/components/admin/flags-list";
import { setFlag } from "@/app/admin/flags/actions";

export default async function AdminFlags() {
  await requireRole("admin");
  const rows = await loadAdminFlags();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-ink">مفاتيح التشغيل</h1>
        <p className="text-sm text-muted">كل تغيير يُسجَّل في سجل العمليات ويظهر أثره في الموقع فوراً.</p>
      </div>
      <section aria-label="المفاتيح" className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <FlagsList rows={rows} setFlag={setFlag} />
      </section>
    </div>
  );
}
