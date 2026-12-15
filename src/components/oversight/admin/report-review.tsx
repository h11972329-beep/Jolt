"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { REPORT_STATUS_LABEL, type OfferReport } from "@/lib/oversight/oversight";

/** A misleading-offer report: the product, its supplier, the reporter (admins only) and the decision. */
export function ReportReview({ report: r, action }: { report: OfferReport; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  const id = `report-note-${r.id}`;
  return (
    <article className="space-y-3 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">{r.productName} · <Link href={`/admin/partners/suppliers/${r.supplierId}`} className="text-jolt">{r.supplierName}</Link></p>
        <Badge tone={r.status === "open" ? "amber" : r.status === "actioned" ? "green" : "gray"}>{REPORT_STATUS_LABEL[r.status]}</Badge>
      </div>
      <p className="text-xs text-muted">المُبلِّغ: {r.reporterName || "—"} (لا يظهر للمورد)</p>
      <p className="whitespace-pre-line leading-7">{r.reason}</p>
      <Link href={`/admin/suppliers/products?supplier=${r.supplierId}`} className="text-xs font-semibold text-jolt">مراجعة منتجات المورد وعروضه ←</Link>
      {r.adminNote && <p className="rounded-control bg-ink/[0.04] px-3 py-2 text-xs">ملاحظة الإدارة: {r.adminNote}</p>}
      {r.status === "open" && (
        <form action={run} className="space-y-2">
          <input type="hidden" name="report" value={r.id} />
          <Label htmlFor={id}>ملاحظة (اختيارية)</Label>
          <Textarea id={id} name="note" rows={2} maxLength={500} />
          {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
          <div className="flex gap-2">
            <Button type="submit" name="decision" value="actioned" size="sm" loading={pending}>اتُّخذ إجراء</Button>
            <Button type="submit" name="decision" value="dismissed" size="sm" variant="outline" loading={pending}>لا مخالفة</Button>
          </div>
        </form>
      )}
    </article>
  );
}
