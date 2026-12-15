import type { Metadata } from "next";
import Link from "next/link";
import { BadgePercent } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { supplierCategories } from "@/lib/supplier/data.server";
import { catalogueCities, defaultCity, hasPartnerAccess, loadCatalogue } from "@/lib/partners/catalogue.server";
import { PartnersLocked } from "@/components/partners/locked";
import { ProductCard } from "@/components/partners/product-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "أسعار شركاء Jolt" };

type Search = { city?: string; cat?: string; q?: string; sort?: string; page?: string };
const int = (v: string | undefined, max = 1_000_000) => (/^\d{1,7}$/.test(v ?? "") && Number(v) <= max ? Number(v) : undefined);

export default async function PartnersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireRole("owner");
  if (!(await hasPartnerAccess())) return <PartnersLocked />;
  const [sp, cities, categories] = await Promise.all([searchParams, catalogueCities(), supplierCategories()]);
  const city = int(sp.city) ?? (await defaultCity(user.id)) ?? cities[0]?.id;
  const category = int(sp.cat);
  const q = (sp.q ?? "").trim().slice(0, 60);
  const sort = sp.sort === "price" ? "price" : "newest";
  const page = Math.min(int(sp.page) ?? 0, 100);
  const { cards, more } = city ? await loadCatalogue({ city, category, q: q || undefined, sort, page }) : { cards: [], more: false };
  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const all = { city, cat: category, q: q || undefined, sort: sort === "price" ? "price" : undefined, ...patch };
    for (const [k, v] of Object.entries(all)) if (v !== undefined && v !== "") p.set(k, String(v));
    return `/owner/partners?${p}`;
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">أسعار شركاء Jolt</h1>
          <p className="mt-1 text-sm text-muted">منتجات من موردين معتمدين بأسعار خاصة لمشتركي Jolt.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/owner/partners/orders" className={buttonVariants({ variant: "outline" })}>طلباتي</Link>
          <Link href="/owner/partners/negotiations" className={buttonVariants({ variant: "outline" })}>مفاوضاتي</Link>
          <Link href="/owner/partners/inquiries" className={buttonVariants({ variant: "outline" })}>استفساراتي</Link>
        </div>
      </div>
      <form role="search" className="grid gap-2 sm:grid-cols-[auto_1fr_auto_auto]">
        <select name="city" defaultValue={city} aria-label="المدينة" className={cn(fieldClass, "h-11")}>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input name="q" defaultValue={q} placeholder="ابحث باسم المنتج أو الماركة" aria-label="ابحث باسم المنتج أو الماركة" className={cn(fieldClass, "h-11")} />
        <select name="sort" defaultValue={sort} aria-label="الترتيب" className={cn(fieldClass, "h-11")}>
          <option value="newest">الأحدث</option>
          <option value="price">الأقل سعراً</option>
        </select>
        {category !== undefined && <input type="hidden" name="cat" value={category} />}
        <Button type="submit" variant="outline">عرض</Button>
      </form>
      <nav aria-label="الأقسام" className="flex gap-2 overflow-x-auto pb-1">
        <Link href={qs({ cat: undefined, page: undefined })} className={chip(category === undefined)}>الكل</Link>
        {categories.map((c) => <Link key={c.id} href={qs({ cat: c.id, page: undefined })} className={chip(category === c.id)}>{c.name}</Link>)}
      </nav>
      {cards.length === 0 ? (
        <EmptyState icon={BadgePercent} title="لا توجد منتجات هنا بعد" description="جرّب مدينة أو قسماً آخر، فالموردون يضيفون منتجاتهم باستمرار." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{cards.map((c) => <ProductCard key={c.id} card={c} city={city!} />)}</ul>
      )}
      {more && <div className="text-center"><Link href={qs({ page: page + 1 })} className={buttonVariants({ variant: "outline" })}>عرض المزيد</Link></div>}
    </div>
  );
}

const chip = (on: boolean) => cn("shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium",
  on ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink hover:border-jolt");
