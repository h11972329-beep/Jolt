import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { defaultCity, hasPartnerAccess, loadPartnerProduct, recordView } from "@/lib/partners/catalogue.server";
import { PartnersLocked } from "@/components/partners/locked";
import { ProductDetail } from "@/components/partners/product-detail";
import { supplierRating } from "@/lib/oversight/oversight.server";
import { reportOffer } from "@/lib/oversight/actions";
import { RatingLine } from "@/components/oversight/rating-line";
import { ReportDialog } from "@/components/oversight/report-dialog";

export const metadata: Metadata = { title: "أسعار شركاء Jolt" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PartnerProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ city?: string }> }) {
  const user = await requireRole("owner");
  if (!(await hasPartnerAccess())) return <PartnersLocked />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const city = (/^\d{1,7}$/.test(sp.city ?? "") ? Number(sp.city) : null) ?? (await defaultCity(user.id)) ?? 0;
  const product = await loadPartnerProduct(id, city);
  if (!product) notFound();
  const supplierId = String(((product.raw.supplier ?? {}) as Record<string, unknown>).id ?? "");
  const [rating] = await Promise.all([supplierId ? supplierRating(supplierId) : null, recordView(id).catch(() => undefined)]);
  return (
    <div className="space-y-4">
      <Link href={`/owner/partners?city=${city}`} className="text-sm font-semibold text-jolt">← أسعار شركاء Jolt</Link>
      <ProductDetail product={product} city={city} rating={rating && <RatingLine rating={rating} />}
        report={<ReportDialog action={reportOffer} product={product.id} />} />
    </div>
  );
}
