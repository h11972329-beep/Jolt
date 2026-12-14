import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { getFlags } from "@/lib/flags.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { loadMySupplier, supplierCategories } from "@/lib/supplier/data.server";
import { loadMyProduct } from "@/lib/supplier/products.server";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { ProductForm } from "@/components/supplier/product-form";
import { PublishBar } from "@/components/supplier/publish-bar";
import { BadgeState } from "@/components/supplier/badge-state";
import { ProductPhotos } from "@/components/supplier/product-photos";
import { ProductVariants } from "@/components/supplier/product-variants";
import { ProductRates } from "@/components/supplier/product-rates";
import { ProductOffers } from "@/components/supplier/product-offers";
import { saveOffer, saveProduct, saveRates, saveVariants } from "@/app/supplier/products/actions";

export const metadata: Metadata = { title: "تعديل المنتج" };

export default async function EditProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [{ id }, { created }] = await Promise.all([params, searchParams]);
  const [me, product, categories, { cities }, flags] = await Promise.all([loadMySupplier(), loadMyProduct(id), supplierCategories(), loadReference(), getFlags()]);
  if (!me) redirect("/supplier/onboarding/profile");
  if (!product) notFound();
  const served = new Set(me.areas.map((a) => a.cityId));
  const section = "space-y-4 rounded-card border border-line/70 bg-white p-5 shadow-soft";
  const h = "text-lg font-bold text-ink";
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/supplier/products" className="inline-flex items-center gap-1 text-sm text-muted hover:text-jolt"><ArrowRight className="size-4" aria-hidden /> المنتجات</Link>
      <h1 className="text-2xl font-bold text-ink">{product.name}</h1>
      {created && <p role="status" className="rounded-control bg-success-50 px-4 py-3 text-sm font-semibold text-success">تم إنشاء المنتج. أضف صوره الآن.</p>}
      <PublishBar productId={product.id} status={product.status} missing={product.missing} reviewNote={product.reviewNote} prereview={flags.supplier_product_prereview} />
      <section aria-labelledby="s-badge" className={section}>
        <h2 id="s-badge" className={h}>شارة شريك Jolt</h2>
        <BadgeState benefit={product.benefit} status={product.status} note={product.badgeNote} />
      </section>
      <section aria-labelledby="s-photos" className={section}>
        <h2 id="s-photos" className={h}>الصور</h2>
        <ProductPhotos productId={product.id} supplierId={product.supplierId} images={product.images} />
      </section>
      <ProductForm action={saveProduct.bind(null, product.id)} categories={categories} cities={cities.filter((c) => served.has(c.id))}
        initial={product} vatRegistered={!!me.vatNumber} />
      <section aria-labelledby="s-variants" className={section}>
        <h2 id="s-variants" className={h}>الخيارات (مقاسات، ألوان…)</h2>
        <ProductVariants action={saveVariants.bind(null, product.id)} variants={product.variants} />
      </section>
      <section aria-labelledby="s-rates" className={section}>
        <h2 id="s-rates" className={h}>رسوم التوصيل والتركيب لهذا المنتج</h2>
        <ProductRates action={saveRates.bind(null, product.id)} product={product} />
      </section>
      <section aria-labelledby="s-offers" className={section}>
        <h2 id="s-offers" className={h}>العروض</h2>
        <ProductOffers productId={product.id} offers={product.offers} installation={product.installationAvailable} action={saveOffer.bind(null, product.id)} />
      </section>
    </div>
  );
}
