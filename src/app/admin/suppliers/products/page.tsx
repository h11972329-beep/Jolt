import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { countAdminProducts, listAdminProducts, PRODUCT_TABS, type ProductTab } from "@/lib/admin/suppliers.server";
import { ProductPreview } from "@/components/admin/suppliers/product-preview";
import { StatusPills, SuppliersTabs } from "@/components/admin/suppliers/suppliers-tabs";
import { flagOffer, reviewProduct, setBadgeBlock } from "@/app/admin/suppliers/actions";

export const metadata: Metadata = { title: "مراجعة المنتجات" };
const LABELS: Record<ProductTab, string> = { pending_review: "بانتظار المراجعة", published: "منشورة", suspended: "موقوفة" };

export default async function AdminProducts({ searchParams }: { searchParams: Promise<{ tab?: string; supplier?: string }> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const tab: ProductTab = (PRODUCT_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as ProductTab) : "pending_review";
  const supplier = /^[0-9a-f-]{36}$/i.test(sp.supplier ?? "") ? sp.supplier : undefined;
  const [rows, counts] = await Promise.all([listAdminProducts(tab, supplier), countAdminProducts()]);
  const actions = { review: reviewProduct, badge: setBadgeBlock, flag: flagOffer };
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الموردون (شركاء Jolt)</h1>
      <SuppliersTabs current="products" />
      <StatusPills base="/admin/suppliers/products" tabs={PRODUCT_TABS} current={tab} labels={LABELS} counts={counts} extra={supplier ? `&supplier=${supplier}` : ""} />
      {supplier && rows[0] && <p className="text-sm text-muted">{`منتجات ${rows[0].supplierName} فقط`}</p>}
      {rows.length === 0 ? <p className="rounded-card border border-line/70 bg-white p-5 text-sm text-muted shadow-soft">لا منتجات في هذه القائمة.</p>
        : <div className="space-y-4">{rows.map((p) => <ProductPreview key={p.id} product={p} actions={actions} />)}</div>}
    </div>
  );
}
