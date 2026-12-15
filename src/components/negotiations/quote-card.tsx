import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import type { Quote } from "@/lib/negotiations/negotiations";

const when = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 ${strong ? "border-t border-line pt-2 text-base font-bold text-ink" : "text-sm"}`}>
      <dt className={strong ? "" : "text-muted"}>{label}</dt><dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** The binding quote issued when both sides agreed: every amount is fixed until its date. */
export function QuoteCard({ quote: q, canBuy, orderHref }: { quote: Quote; canBuy: boolean; orderHref?: string | null }) {
  return (
    <section aria-label="عرض السعر" className="space-y-2 rounded-card border-2 border-success/40 bg-success-50/40 p-4">
      <h2 className="font-bold text-ink">عرض سعر نهائي ملزم — صالح حتى {when.format(new Date(q.validUntil))}</h2>
      <dl>
        <Line label={`${q.quantity} × ${formatSAR(q.unitPrice)}`} value={formatSAR(q.itemsTotal)} />
        {q.discountTotal > 0 && <Line label="وفّرت مقارنة بالسعر الأساسي" value={formatSAR(q.discountTotal)} />}
        {q.deliveryFee > 0 && <Line label="التوصيل" value={formatSAR(q.deliveryFee)} />}
        {q.installationFee > 0 && <Line label="التركيب" value={formatSAR(q.installationFee)} />}
        {q.vatRate > 0 && <Line label={`ضريبة القيمة المضافة ${q.vatRate}%`} value={formatSAR(q.vatAmount)} />}
        <Line label="الإجمالي" value={formatSAR(q.total)} strong />
      </dl>
      <p className="text-xs text-muted">التسليم خلال {q.leadMin === q.leadMax ? `${q.leadMin} يوم` : `${q.leadMin}–${q.leadMax} أيام`} من تأكيد الطلب{q.warranty ? ` · الضمان: ${q.warranty}` : ""}.</p>
      {canBuy && <Link href="#buy" className={buttonVariants({ size: "lg" })}>تأكيد الشراء</Link>}
      {orderHref && <Link href={orderHref} className={buttonVariants({ variant: "outline" })}>عرض الطلب</Link>}
    </section>
  );
}
