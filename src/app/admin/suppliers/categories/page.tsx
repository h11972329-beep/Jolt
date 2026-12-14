import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { listAdminCategories } from "@/lib/admin/suppliers.server";
import { CategoryManager } from "@/components/admin/suppliers/category-manager";
import { SuppliersTabs } from "@/components/admin/suppliers/suppliers-tabs";
import { saveCategory } from "@/app/admin/suppliers/actions";

export const metadata: Metadata = { title: "أقسام المنتجات" };

export default async function AdminCategories() {
  await requireRole("admin");
  const categories = await listAdminCategories();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الموردون (شركاء Jolt)</h1>
      <SuppliersTabs current="categories" />
      <section aria-label="الأقسام" className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <p className="pt-4 text-sm text-muted">الأقسام تظهر للموردين عند إضافة منتج. الرقم الأصغر يظهر أولاً. القسم المخفي يبقي منتجاته.</p>
        <CategoryManager categories={categories} action={saveCategory} />
      </section>
    </div>
  );
}
