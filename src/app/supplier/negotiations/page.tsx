import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { listMyNegotiations, supplierNegotiationCounts } from "@/lib/negotiations/negotiations.server";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { NegotiationList } from "@/components/negotiations/negotiation-list";
import { NegotiationTabs, parseNegotiationFilter } from "@/components/negotiations/negotiation-tabs";
import { SupplierCentreTabs } from "@/components/purchases/supplier-tabs";
import { fieldClass } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "التفاوض" };

export default async function SupplierNegotiationsPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string }> }) {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [me, sp] = await Promise.all([loadMySupplier(), searchParams]);
  if (!me) return <NotSupplier />;
  const filter = parseNegotiationFilter(sp.filter);
  const q = (sp.q ?? "").trim().slice(0, 60);
  const [rows, counts] = await Promise.all([listMyNegotiations(filter, q || null), supplierNegotiationCounts()]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold text-ink">مركز العملاء والطلبات</h1>
      <SupplierCentreTabs current="negotiations" myTurn={counts.myTurn} />
      <form role="search" className="flex gap-2">
        <input type="hidden" name="filter" value={filter} />
        <input name="q" defaultValue={q} placeholder="ابحث باسم المالك أو المنتج أو رقم التفاوض" aria-label="ابحث في المفاوضات" className={cn(fieldClass, "h-11 flex-1")} />
        <Button type="submit" variant="outline">بحث</Button>
      </form>
      <NegotiationTabs base="/supplier/negotiations" current={filter} />
      <p className="text-xs text-muted">ردّ خلال 72 ساعة من آخر عرض، وإلا ينتهي التفاوض تلقائياً.</p>
      <NegotiationList rows={rows} base="/supplier/negotiations" />
    </div>
  );
}
