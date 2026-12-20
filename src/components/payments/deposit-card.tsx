"use client";
import { useActionState } from "react";
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatSAR } from "@/lib/money";
import type { DepositView } from "@/lib/payments/deposit";
import type { UploadState } from "./transfer-card";

const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", day: "numeric", month: "long" });

/** A transfer straight to the owner's account (deposit or whole amount): where to send it, until when, and the receipt,
 *  which confirms the booking. Jolt never holds this money. */
export function DepositCard({ d, upload }: { d: DepositView; upload?: (prev: UploadState, fd: FormData) => Promise<UploadState> }) {
  const [state, run, pending] = useActionState<UploadState, FormData>(upload ?? (async () => ({ ok: false })), { ok: false });
  if ((d.method !== "deposit" && d.method !== "transfer") || d.amount === null) return null;
  const full = d.method === "transfer";
  const what = full ? "مبلغ الحجز" : "العربون";
  const rest = Math.max(0, d.total - d.amount);
  const replaceable = d.status === "pending_approval" || (d.status === "confirmed" && !d.verified);
  return (
    <section aria-labelledby="dep-h" className="space-y-3 rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="dep-h" className="flex items-center gap-1.5 font-bold text-ink"><Landmark className="size-4 text-jolt" aria-hidden />{full ? "تحويل مبلغ الحجز" : "العربون"}</h2>
      <dl className="divide-y divide-line/70 text-sm">
        <div className="flex justify-between gap-4 py-2"><dt className="text-muted">{full ? "المبلغ المطلوب تحويله" : "العربون"}</dt><dd className="font-bold text-ink">{formatSAR(d.amount)}</dd></div>
        {!full && <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الباقي عند الوصول</dt><dd className="text-ink">{formatSAR(rest)}</dd></div>}
        {d.account && (
          <>
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الآيبان</dt><dd dir="ltr" className="select-all font-mono text-ink">{d.account.iban}</dd></div>
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">المستفيد</dt><dd className="text-ink">{d.account.beneficiary}</dd></div>
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">البنك</dt><dd className="text-ink">{d.account.bank}</dd></div>
          </>
        )}
      </dl>
      {d.status === "pending_approval" && !d.receipt && d.receiptDue && (
        <p className="rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
          حوّل {what} إلى حساب المالك وارفع صورة الإيصال قبل {time.format(new Date(d.receiptDue))}. يتأكد حجزك فور رفع الإيصال، وإلا يُلغى الطلب وتُفتح التواريخ لغيرك.
        </p>
      )}
      {d.receipt && d.status === "confirmed" && !d.verified && (
        <p role="status" className="rounded-control bg-emerald-50 px-3 py-2 text-sm text-emerald-900">حجزك مؤكد. أرسلنا الإيصال للمالك ليتحقق من وصول المبلغ، وقد يتواصل معك بالواتساب إن احتاج.</p>
      )}
      {d.receipt && d.verified && <p className="rounded-control bg-emerald-50 px-3 py-2 text-sm text-emerald-900">تحقق المالك من وصول المبلغ وحجزك مؤكد.</p>}
      {(d.status === "rejected" || d.status === "cancelled" || d.status === "expired") && d.receipt && (
        <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">المبلغ حُوّل إلى حساب المالك مباشرة، فتواصل معه لاسترداده.</p>
      )}
      {upload && replaceable && (
        <form action={run} className="space-y-2">
          <Label htmlFor="dep-receipt">{d.receipt ? "استبدال الإيصال" : "صورة إيصال التحويل"}</Label>
          <input id="dep-receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
            className="block w-full text-sm file:me-3 file:rounded-control file:border-0 file:bg-jolt-50 file:px-3 file:py-2 file:font-semibold file:text-jolt" />
          <Button type="submit" size="sm" loading={pending}>{d.receipt ? "رفع الإيصال الجديد" : "رفع الإيصال"}</Button>
          {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
        </form>
      )}
      <p className="text-xs text-muted">يُحوَّل {what} إلى حساب المالك مباشرة ولا يمر عبر Jolt.</p>
    </section>
  );
}
