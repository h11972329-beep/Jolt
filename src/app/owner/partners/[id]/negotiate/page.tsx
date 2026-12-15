import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { defaultCity, hasPartnerAccess, loadPartnerProduct } from "@/lib/partners/catalogue.server";
import { startNegotiation } from "@/lib/negotiations/actions";
import { buttonVariants } from "@/components/ui/button";
import { PartnersLocked } from "@/components/partners/locked";
import { NegotiationStartForm } from "@/components/negotiations/offer-form";

export const metadata: Metadata = { title: "تفاوض على السعر" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NegotiatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ city?: string }> }) {
  const user = await requireRole("owner");
  if (!(await hasPartnerAccess())) return <PartnersLocked />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const city = (/^\d{1,7}$/.test(sp.city ?? "") ? Number(sp.city) : null) ?? (await defaultCity(user.id)) ?? 0;
  const product = await loadPartnerProduct(id, city);
  if (!product) notFound();
  if (product.negotiationId) redirect(`/owner/partners/negotiations/${product.negotiationId}`);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href={`/owner/partners/${id}?city=${city}`} className="text-sm font-semibold text-jolt">← {product.name}</Link>
      <h1 className="text-2xl font-bold text-ink">تفاوض على السعر</h1>
      {!product.city || !product.canNegotiate ? (
        <div role="alert" className="space-y-3 rounded-control bg-warning-50 px-4 py-3 text-sm">
          <p>{!product.city ? "المورد لا يخدم هذه المدينة. اختر مدينة أخرى من صفحة المنتج." : "التفاوض غير متاح لهذا المنتج حالياً، يمكنك الاستفسار من المورد."}</p>
          <Link href={`/owner/partners/${id}/ask?city=${city}`} className={buttonVariants({ variant: "outline" })}>استفسر عن المنتج</Link>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted">«{product.name}» من {product.supplier.tradeName}. يرد المورد بالقبول أو بعرض مقابل، ويظهر كل عرض هنا وفي رسائلك معه.</p>
          <NegotiationStartForm action={startNegotiation} product={{
            id, minQty: product.minQty, variants: product.variants.map((v) => ({ id: v.id, name: v.name })), cityId: product.city.id,
            cityName: product.city.name, deliveryAvailable: product.city.deliveryAvailable, installationAvailable: product.city.installationAvailable,
            listPrice: product.partnerPrice ?? product.basePrice,
          }} />
        </>
      )}
    </div>
  );
}
