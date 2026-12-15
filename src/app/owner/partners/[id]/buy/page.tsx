import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { defaultCity, hasPartnerAccess, loadPartnerProduct } from "@/lib/partners/catalogue.server";
import { quoteOrder } from "@/lib/purchases/checkout.server";
import { getQuote, placeOrder } from "@/lib/purchases/actions";
import type { PaymentMethod } from "@/lib/purchases/payments";
import { buttonVariants } from "@/components/ui/button";
import { PartnersLocked } from "@/components/partners/locked";
import { CheckoutForm } from "@/components/purchases/checkout-form";

export const metadata: Metadata = { title: "اشترِ المنتج" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BuyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ city?: string }> }) {
  const user = await requireRole("owner");
  if (!(await hasPartnerAccess())) return <PartnersLocked />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const city = (/^\d{1,7}$/.test(sp.city ?? "") ? Number(sp.city) : null) ?? (await defaultCity(user.id)) ?? 0;
  const product = await loadPartnerProduct(id, city);
  if (!product) notFound();
  const back = <Link href={`/owner/partners/${id}?city=${city}`} className="text-sm font-semibold text-jolt">← {product.name}</Link>;
  const ask = <Link href={`/owner/partners/${id}/ask?city=${city}`} className={buttonVariants({ variant: "outline" })}>استفسر عن المنتج</Link>;
  const initial = {
    variant: product.variants[0]?.id ?? null, quantity: product.minQty, delivery: !!product.city?.deliveryAvailable, installation: false,
    method: (product.methods[0] ?? "bank_transfer") as PaymentMethod,
  };
  const quote = product.buyable && product.city ? await quoteOrder({ product: id, city, ...initial }) : null;
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {back}
      <h1 className="text-2xl font-bold text-ink">اشترِ المنتج</h1>
      {!product.city || !quote ? (
        <div role="alert" className="space-y-3 rounded-control bg-warning-50 px-4 py-3 text-sm">
          <p>{!product.city ? "المورد لا يخدم هذه المدينة. اختر مدينة أخرى من صفحة المنتج." : "الشراء المباشر غير متاح لهذا المنتج حالياً، يمكنك الاستفسار من المورد."}</p>
          {ask}
        </div>
      ) : !quote.ok ? (
        <div role="alert" className="space-y-3 rounded-control bg-warning-50 px-4 py-3 text-sm"><p>{quote.message}</p>{ask}</div>
      ) : (
        <>
          <p className="text-sm text-muted">«{product.name}» من {product.supplier.tradeName}. الأسعار محسوبة من بيانات المورد الحالية.</p>
          <CheckoutForm quote={quote.quote} initial={initial} getQuote={getQuote} action={placeOrder} product={{
            id, name: product.name, minQty: product.minQty, warranty: product.warranty, saleTerms: product.saleTerms, returnPolicy: product.returnPolicy,
            variants: product.variants.map((v) => ({ id: v.id, name: v.name })), city: product.city, supplierName: product.supplier.tradeName,
          }} />
        </>
      )}
    </div>
  );
}
