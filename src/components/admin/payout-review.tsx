import { ActionDialog, type AdminAction } from "@/components/admin/action-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { formatIban, type PayoutDetails } from "@/lib/purchases/payments";
import type { PayoutQueueRow } from "@/lib/purchases/payments.server";

function Block({ title, d }: { title: string; d: PayoutDetails | null }) {
  return (
    <div className="rounded-control border border-line p-3">
      <p className="mb-2 text-xs font-semibold text-muted">{title}</p>
      {d ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">الآيبان</dt><dd dir="ltr" className="text-end font-mono">{d.iban ? formatIban(d.iban) : "—"}</dd>
          <dt className="text-muted">المستفيد</dt><dd>{d.beneficiary ?? "—"}</dd>
          <dt className="text-muted">البنك</dt><dd>{d.bankName ?? "—"}</dd>
          <dt className="text-muted">رابط الدفع</dt><dd dir="ltr" className="break-all text-end">{d.paymentLink ?? "—"}</dd>
        </dl>
      ) : <p className="text-sm text-muted">لا توجد بيانات معتمدة سابقاً</p>}
    </div>
  );
}

/** Suppliers' new bank details and payment links, approved or returned by Jolt before owners see them. */
export function PayoutReview({ rows, review }: { rows: PayoutQueueRow[]; review: AdminAction }) {
  if (rows.length === 0) return <EmptyState title="لا توجد بيانات دفع بانتظار المراجعة" />;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.supplierId} className="space-y-3 py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="font-bold text-ink">{r.tradeName}</p>
              <p className="text-xs text-muted">{r.legalName} · أُرسلت {new Date(r.submittedAt).toLocaleDateString("ar-SA-u-nu-latn")}</p>
            </div>
            <div className="flex gap-2">
              <ActionDialog label="اعتماد" title={`اعتماد بيانات الدفع لـ ${r.tradeName}`} confirm="اعتماد"
                description="تأكد أن اسم المستفيد يطابق السجل التجاري للمورد. بعد الاعتماد تظهر البيانات للعملاء في الطلبات الجديدة."
                fields={{ id: r.supplierId, decision: "approve" }} action={review} />
              <ActionDialog label="إعادة للمورد" title="إعادة بيانات الدفع للمورد" confirm="إعادة" variant="outline"
                fields={{ id: r.supplierId, decision: "return" }} action={review} note={{ label: "سبب الإعادة", required: true }} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Block title="البيانات الجديدة" d={r.pending} />
            <Block title="المعتمدة حالياً" d={r.approved} />
          </div>
        </li>
      ))}
    </ul>
  );
}
