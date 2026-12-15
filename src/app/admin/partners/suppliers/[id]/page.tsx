import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { adminPartnerList, supplierPerformance, supplierReviews } from "@/lib/oversight/oversight.server";
import { loadAdminSupplier } from "@/lib/admin/suppliers.server";
import { hideReview } from "@/lib/oversight/actions";
import { PerformanceCards } from "@/components/oversight/performance-cards";
import { HideReview } from "@/components/oversight/admin/hide-review";
import { PartnerListTable } from "@/components/oversight/admin/partner-list";

export const metadata: Metadata = { title: "أداء المورد" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminSupplierPerformance({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [s, p, reviews, orders] = await Promise.all([loadAdminSupplier(id), supplierPerformance(id), supplierReviews(id), adminPartnerList("orders", { supplier: id })]);
  if (!s || !p) notFound();
  return (
    <div className="space-y-5">
      <Link href="/admin/partners" className="text-sm font-semibold text-jolt">← أسعار الشركاء</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-ink">{s.tradeName}</h1>
        <Link href={`/admin/suppliers/${id}`} className="text-sm font-semibold text-jolt">بيانات المتجر ←</Link>
      </div>
      <PerformanceCards p={p} />
      <p className="text-sm text-muted">البلاغات على منتجاته: {p.reports} · <Link href={`/admin/suppliers/products?supplier=${id}`} className="text-jolt">منتجاته وعروضه</Link></p>
      <section aria-labelledby="sup-reviews" className="rounded-card border border-line/70 bg-white px-5 py-3 shadow-soft">
        <h2 id="sup-reviews" className="text-lg font-bold text-ink">التقييمات</h2>
        {reviews.length === 0 ? <p className="py-4 text-sm text-muted">لا توجد تقييمات.</p>
          : <ul className="divide-y divide-line">{reviews.map((r) => <HideReview key={r.id} review={r} supplier={id} action={hideReview} />)}</ul>}
      </section>
      <section aria-labelledby="sup-orders" className="rounded-card border border-line/70 bg-white px-5 py-3 shadow-soft">
        <h2 id="sup-orders" className="text-lg font-bold text-ink">آخر الطلبات</h2>
        <PartnerListTable kind="orders" rows={orders.slice(0, 20)} />
      </section>
    </div>
  );
}
