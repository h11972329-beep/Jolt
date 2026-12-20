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

/** A deposit paid straight to the owner's account: where to send it, until when, and the receipt. Jolt never holds this money. */
export function DepositCard({ d, upload }: { d: DepositView; upload?: (prev: UploadState, fd: FormData) => Promise<UploadState> }) {
  const [state, run, pending] = useActionState<UploadState, FormData>(upload ?? (async () => ({ ok: false })), { ok: false });
  if (d.method !== "deposit" || d.amount === null) return null;
  const rest = Math.max(0, d.total - d.amount);
  return (
    <section aria-labelledby="dep-h" className="space-y-3 rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="dep-h" className="flex items-center gap-1.5 font-bold text-ink"><Landmark className="size-4 text-jolt" aria-hidden />العربون</h2>
      <dl className="divide-y divide-line/70 text-sm">
        <div className="flex justify-between gap-4 py-2"><dt className="text-muted">العربون</dt><dd className="font-bold text-ink">{formatSAR(d.amount)}</dd></div>
        <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الباقي عند الوصول</dt><dd className="text-ink">{formatSAR(rest)}</dd></div>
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
          حوّل العربون إلى حساب المالك وارفع صورة الإيصال قبل {time.format(new Date(d.receiptDue))}، وإلا يُلغى الطلب وتُفتح التواريخ لغيرك.
        </p>
      )}
      {d.receipt && d.status === "pending_approval" && <p role="status" className="rounded-control bg-jolt-50 px-3 py-2 text-sm text-ink">استلمنا الإيصال، والمالك يراجعه ويؤكد حجزك.</p>}
      {d.receipt && d.status === "confirmed" && <p className="rounded-control bg-emerald-50 px-3 py-2 text-sm text-emerald-900">أكّد المالك استلام العربون وحجزك مؤكد.</p>}
      {(d.status === "rejected" || d.status === "cancelled" || d.status === "expired") && d.receipt && (
        <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">العربون حُوّل إلى حساب المالك مباشرة، فتواصل معه لاسترداده.</p>
      )}
      {upload && d.status === "pending_approval" && (
        <form action={run} className="space-y-2">
          <Label htmlFor="dep-receipt">{d.receipt ? "استبدال الإيصال" : "صورة إيصال التحويل"}</Label>
          <input id="dep-receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
            className="block w-full text-sm file:me-3 file:rounded-control file:border-0 file:bg-jolt-50 file:px-3 file:py-2 file:font-semibold file:text-jolt" />
          <Button type="submit" size="sm" loading={pending}>{d.receipt ? "رفع الإيصال الجديد" : "رفع الإيصال"}</Button>
          {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
        </form>
      )}
      <p className="text-xs text-muted">يُحوَّل العربون إلى حساب المالك مباشرة ولا يمر عبر Jolt.</p>
    </section>
  );
}
