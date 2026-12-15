import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { adminComplaints } from "@/lib/oversight/oversight.server";
import { COMPLAINT_KIND_LABEL, COMPLAINT_SIDE_LABEL, COMPLAINT_STATUS_LABEL, COMPLAINT_STATUS_TONE } from "@/lib/oversight/oversight";
import { PartnersTabs } from "@/components/oversight/admin/partners-tabs";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "الشكاوى" };
const FILTERS = [["active", "المفتوحة"], ["resolved", "تم الحل"], ["rejected", "مرفوضة"], ["all", "الكل"]] as const;

export default async function AdminComplaints({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const status = FILTERS.some(([k]) => k === sp.status) ? sp.status! : "active";
  const rows = await adminComplaints(status);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">شكاوى طلبات الشراء</h1>
      <PartnersTabs current="complaints" />
      <nav aria-label="الحالة" className="flex flex-wrap gap-2">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={`/admin/partners/complaints?status=${k}`} aria-current={k === status ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", k === status ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink")}>{label}</Link>
        ))}
      </nav>
      <section className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted">لا توجد شكاوى.</p> : (
          <ul className="divide-y divide-line">
            {rows.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <Link href={`/admin/partners/complaints/${k.id}`} className="font-semibold text-jolt">{k.reference} · {COMPLAINT_KIND_LABEL[k.kind]}</Link>
                  <p className="text-xs text-muted">{k.productName} · الطلب {k.orderReference} · من {COMPLAINT_SIDE_LABEL[k.side]} · {k.supplierName} / {k.ownerName}</p>
                </div>
                <Badge tone={COMPLAINT_STATUS_TONE[k.status]}>{COMPLAINT_STATUS_LABEL[k.status]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
