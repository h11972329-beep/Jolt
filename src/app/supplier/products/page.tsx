import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Package } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadMySupplier, myProductViews, supplierCategories } from "@/lib/supplier/data.server";
import { listMyProducts } from "@/lib/supplier/products.server";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { ProductRow } from "@/components/supplier/product-row";
import { PRODUCT_STATUS } from "@/components/supplier/product-status";
import { EmptyState } from "@/components/ui/empty-state";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "المنتجات" };

type Search = { q?: string; status?: string; category?: string; deleted?: string };

export default async function SupplierProductsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [me, sp, categories] = await Promise.all([loadMySupplier(), searchParams, supplierCategories()]);
  if (!me) redirect("/supplier/onboarding/profile");
  const q = (sp.q ?? "").trim().slice(0, 80);
  const status = sp.status && sp.status in PRODUCT_STATUS ? sp.status : "";
  const category = /^\d{1,6}$/.test(sp.category ?? "") ? Number(sp.category) : undefined;
  const [products, views] = await Promise.all([listMyProducts(me.id, { q: q || undefined, status: status || undefined, category }), myProductViews()]);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const filtered = !!(q || status || category);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">المنتجات</h1>
        <Link href="/supplier/products/new" className={buttonVariants()}>إضافة منتج</Link>
      </div>
      {sp.deleted && <p role="status" className="rounded-control bg-success-50 px-4 py-3 text-sm font-semibold text-success">تم حذف المنتج</p>}
      <form role="search" className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
        <input name="q" defaultValue={q} placeholder="ابحث باسم المنتج" aria-label="ابحث باسم المنتج" className={cn(fieldClass, "h-11")} />
        <select name="status" defaultValue={status} aria-label="الحالة" className={cn(fieldClass, "h-11")}>
          <option value="">كل الحالات</option>
          {Object.entries(PRODUCT_STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </select>
        <select name="category" defaultValue={category ?? ""} aria-label="القسم" className={cn(fieldClass, "h-11")}>
          <option value="">كل الأقسام</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <Button type="submit" variant="outline">بحث</Button>
      </form>
      {products.length === 0 ? (
        <EmptyState icon={Package} title={filtered ? "لا منتجات مطابقة" : "لا منتجات بعد"}
          description={filtered ? "غيّر البحث أو الفلاتر." : "أضف أول منتج لمتجرك، ثم انشره ليراه المشتركون."}
          action={!filtered && <Link href="/supplier/products/new" className={buttonVariants()}>إضافة منتج</Link>} />
      ) : (
        <ul className="space-y-2">{products.map((p) => <ProductRow key={p.id} p={p} category={p.categoryId ? catName.get(p.categoryId) ?? null : null} views={views.get(p.id) ?? 0} />)}</ul>
      )}
    </div>
  );
}
