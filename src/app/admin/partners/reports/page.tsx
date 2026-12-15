import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { adminReports } from "@/lib/oversight/oversight.server";
import { resolveReport } from "@/lib/oversight/actions";
import { PartnersTabs } from "@/components/oversight/admin/partners-tabs";
import { ReportReview } from "@/components/oversight/admin/report-review";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "بلاغات العروض" };
const FILTERS = [["open", "بانتظار المراجعة"], ["actioned", "اتُّخذ إجراء"], ["dismissed", "لا مخالفة"], ["all", "الكل"]] as const;

export default async function AdminReports({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const status = FILTERS.some(([k]) => k === sp.status) ? sp.status! : "open";
  const rows = await adminReports(status);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">بلاغات العروض المضللة</h1>
      <PartnersTabs current="reports" />
      <nav aria-label="الحالة" className="flex flex-wrap gap-2">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={`/admin/partners/reports?status=${k}`} aria-current={k === status ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", k === status ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink")}>{label}</Link>
        ))}
      </nav>
      <section className="divide-y divide-line rounded-card border border-line/70 bg-white px-5 shadow-soft">
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted">لا توجد بلاغات.</p>
          : rows.map((r) => <ReportReview key={r.id} report={r} action={resolveReport} />)}
      </section>
    </div>
  );
}
