import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { loadMySupplier, supplierCategories } from "@/lib/supplier/data.server";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { ProductForm } from "@/components/supplier/product-form";
import { saveProduct } from "@/app/supplier/products/actions";

export const metadata: Metadata = { title: "إضافة منتج" };

export default async function NewProductPage() {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [me, categories, { cities }] = await Promise.all([loadMySupplier(), supplierCategories(), loadReference()]);
  if (!me) redirect("/supplier/onboarding/profile");
  const served = new Set(me.areas.map((a) => a.cityId));
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-ink">إضافة منتج</h1>
        <p className="mt-1 text-sm text-muted">احفظ البيانات أولاً، ثم أضف الصور والخيارات والعروض وانشر المنتج.</p>
      </div>
      <ProductForm action={saveProduct.bind(null, null)} categories={categories} cities={cities.filter((c) => served.has(c.id))}
        initial={null} vatRegistered={!!me.vatNumber} />
    </div>
  );
}
