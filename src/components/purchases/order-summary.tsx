import { Badge } from "@/components/ui/badge";
import { formatSAR } from "@/lib/money";
import { PAYMENT_METHOD_LABEL } from "@/lib/purchases/payments";
import { PAYMENT_STATE_LABEL, STATUS_LABEL, STATUS_TONE, type OrderView } from "@/lib/purchases/orders";

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 ${strong ? "border-t border-line pt-2 font-bold text-ink" : "text-sm"}`}>
      <dt className={strong ? "" : "text-muted"}>{label}</dt><dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** The order as placed: product, the agreed amounts, payment method and state, delivery. */
export function OrderSummary({ view: v }: { view: OrderView }) {
  return (
    <section aria-label="تفاصيل الطلب" className="space-y-4 rounded-card border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">طلب رقم <span dir="ltr" className="font-mono font-semibold text-ink">{v.reference}</span></p>
        <div className="flex flex-wrap gap-2">
          <Badge tone={STATUS_TONE[v.status]}>{STATUS_LABEL[v.status]}</Badge>
          <Badge tone={v.paymentState === "paid" ? "green" : v.paymentState === "unpaid" ? "gray" : "amber"}>{PAYMENT_STATE_LABEL[v.paymentState]}</Badge>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {v.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={v.coverUrl} alt="" className="size-16 rounded-control object-cover" />
        )}
        <div>
          <p className="font-bold text-ink">{v.productName}{v.variantName && ` — ${v.variantName}`}</p>
          <p className="text-sm text-muted">الكمية {v.quantity} · {v.role === "supplier" ? `${v.ownerName} · ${v.city}` : `${v.supplierName} · ${v.city}`}</p>
        </div>
      </div>
      <dl>
        <Line label={`المنتجات (${v.quantity} × ${formatSAR(v.unitPrice)})`} value={formatSAR(v.itemsTotal)} />
        {v.discountTotal > 0 && <Line label="الخصم" value={`− ${formatSAR(v.discountTotal)}`} />}
        {v.withDelivery && <Line label="التوصيل" value={v.deliveryFee ? formatSAR(v.deliveryFee) : "مجاني"} />}
        {v.withInstallation && <Line label="التركيب" value={v.installationFee ? formatSAR(v.installationFee) : "مجاني"} />}
        {v.vatRate > 0 && <Line label={`ضريبة القيمة المضافة ${v.vatRate}%`} value={formatSAR(v.vatAmount)} />}
        <Line label="الإجمالي" value={formatSAR(v.total)} strong />
        {v.depositAmount !== null && <Line label={`العربون (${v.depositPct}%)`} value={formatSAR(v.depositAmount)} />}
        {v.dueOnDelivery > 0 && <Line label="المتبقي عند الاستلام" value={formatSAR(v.dueOnDelivery)} />}
      </dl>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">طريقة الدفع</dt><dd>{PAYMENT_METHOD_LABEL[v.paymentMethod]}</dd>
        {v.etaFrom && <><dt className="text-muted">التسليم المتوقع</dt><dd>{v.etaFrom} – {v.etaTo}</dd></>}
        <dt className="text-muted">العنوان</dt><dd className="whitespace-pre-line">{v.address}</dd>
        {v.note && <><dt className="text-muted">ملاحظة</dt><dd className="whitespace-pre-line">{v.note}</dd></>}
        {v.warranty && <><dt className="text-muted">الضمان</dt><dd>{v.warranty}</dd></>}
        {v.cancelReason && <><dt className="text-muted">السبب</dt><dd>{v.cancelReason}</dd></>}
        {v.role !== "supplier" && v.supplierPhone && <><dt className="text-muted">جوال المورد</dt><dd dir="ltr" className="text-end">{v.supplierPhone}</dd></>}
      </dl>
      {v.receipts.length > 0 && (
        <div>
          <p className="mb-1 text-sm font-semibold text-ink">إيصالات الدفع</p>
          <ul className="flex flex-wrap gap-3">
            {v.receipts.map((r, i) => (
              <li key={r.path}>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-jolt underline">إيصال {i + 1}</a> : <span className="text-xs text-muted">إيصال {i + 1}</span>}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
