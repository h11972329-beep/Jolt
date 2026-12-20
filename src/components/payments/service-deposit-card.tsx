"use client";
import { useActionState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSAR } from "@/lib/money";
import type { ServiceDepositView } from "@/lib/payments/service-deposit";
import type { UploadState } from "./transfer-card";

type Act = (prev: UploadState, fd: FormData) => Promise<UploadState>;
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit" });
const noop: Act = async () => ({ ok: false });

/** A service order's deposit, paid to Jolt: where to send it, the receipt, and the refund when the provider fails. */
export function ServiceDepositCard({ d, upload, report }: { d: ServiceDepositView; upload?: Act; report?: Act }) {
  const [up, runUp, upPending] = useActionState<UploadState, FormData>(upload ?? noop, { ok: false });
  const [rep, runRep, repPending] = useActionState<UploadState, FormData>(report ?? noop, { ok: false });
  const rest = Math.max(0, d.total - d.amount);
  const canUpload = upload && !d.confirmed && (d.status === "awaiting_receipt" || d.status === "received") && d.account;
  return (
    <section aria-labelledby="sdep-h" className="space-y-3 rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="sdep-h" className="flex items-center gap-1.5 font-bold text-ink"><ShieldCheck className="size-4 text-jolt" aria-hidden />عربون الخدمة</h2>
      <dl className="divide-y divide-line/70 text-sm">
        <div className="flex justify-between gap-4 py-2"><dt className="text-muted">العربون (يُحوَّل إلى Jolt)</dt><dd className="font-bold text-ink">{formatSAR(d.amount)}</dd></div>
        <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الباقي كاش عند الوصول</dt><dd className="text-ink">{formatSAR(rest)}</dd></div>
        {d.account && (
          <>
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الآيبان</dt><dd dir="ltr" className="select-all font-mono text-ink">{d.account.iban}</dd></div>
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">المستفيد</dt><dd className="text-ink">{d.account.beneficiary}</dd></div>
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">البنك</dt><dd className="text-ink">{d.account.bank}</dd></div>
          </>
        )}
      </dl>

      {d.status === "awaiting_receipt" && d.account && (
        <p className="rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">حوّل العربون إلى حساب Jolt وارفع صورة الإيصال ليطمئن مقدم الخدمة.</p>
      )}
      {d.adminNote && d.status === "awaiting_receipt" && <p className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-900">لم نتمكن من تأكيد الإيصال: {d.adminNote}</p>}
      {d.status === "received" && <p role="status" className="rounded-control bg-jolt-50 px-3 py-2 text-sm text-ink">{d.confirmed ? "أكّدت Jolt استلام العربون." : "استلمنا الإيصال، وتراجعه Jolt."}</p>}
      {d.status === "refund_requested" && <p role="status" className="rounded-control bg-jolt-50 px-3 py-2 text-sm text-ink">استلمنا طلب الاسترداد، وتراجعه Jolt وتعيد العربون إلى حسابك.</p>}
      {d.status === "refund_due" && <p className="rounded-control bg-jolt-50 px-3 py-2 text-sm text-ink">لم تتم الخدمة، وستعيد Jolt العربون إليك. تواصل معنا من الدعم بالأسفل لإرسال رقم الآيبان إن لزم.</p>}
      {d.status === "refunded" && <p className="rounded-control bg-emerald-50 px-3 py-2 text-sm text-emerald-900">أعادت Jolt العربون إليك.</p>}
      {(d.status === "release_due" || d.status === "released") && <p className="text-sm text-muted">اكتملت الخدمة، ويُحسب العربون من المبلغ.</p>}

      {canUpload && (
        <form action={runUp} className="space-y-2">
          <Label htmlFor="sdep-receipt">{d.receipt ? "استبدال الإيصال" : "صورة إيصال التحويل"}</Label>
          <input id="sdep-receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
            className="block w-full text-sm file:me-3 file:rounded-control file:border-0 file:bg-jolt-50 file:px-3 file:py-2 file:font-semibold file:text-jolt" />
          <Button type="submit" size="sm" loading={upPending}>{d.receipt ? "رفع الإيصال الجديد" : "رفع الإيصال"}</Button>
          {!up.ok && up.message && <FieldError>{up.message}</FieldError>}
        </form>
      )}

      {report && d.canReport && (
        <form action={runRep} className="space-y-2 border-t border-line/70 pt-3">
          <Label htmlFor="sdep-why">تأخر مقدم الخدمة أكثر من ساعة عن موعدك ({time.format(new Date(d.lateAfter))}) أو لم يحضر؟</Label>
          <Textarea id="sdep-why" name="reason" rows={2} maxLength={300} placeholder="اكتب ما حدث باختصار (اختياري)" />
          <Button type="submit" size="sm" variant="outline" loading={repPending}>اطلب استرداد العربون</Button>
          {!rep.ok && rep.message && <FieldError>{rep.message}</FieldError>}
        </form>
      )}
      <p className="text-xs text-muted">تضمن Jolt عربونك: يُعاد إليك إن اعتذر مقدم الخدمة أو تأخر أكثر من ساعة عن الموعد.</p>
    </section>
  );
}
