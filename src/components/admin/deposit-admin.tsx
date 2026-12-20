"use client";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { formatSAR } from "@/lib/money";
import { DEPOSIT_STATUS_LABEL, type DepositStatus } from "@/lib/payments/service-deposit";
import type { AdminDepositRow } from "@/lib/payments/service-deposit.server";

const when = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const TONE: Record<DepositStatus, "amber" | "green" | "gray" | "red" | "blue"> = {
  awaiting_receipt: "gray", received: "amber", refund_requested: "red", refund_due: "red", refunded: "green",
  release_due: "blue", released: "green", void: "gray",
};

/** Jolt's deposit for service providers who ask for one, and the account guests transfer it to. */
export function DepositSettingsForm({ action, initial }: {
  action: OrderAction; initial: { active: boolean; amount: number; iban: string; beneficiary: string; bank: string };
}) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-3 rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 className="font-bold text-ink">إعدادات العربون</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="dep-amount">مبلغ العربون (ريال)</Label>
          <Input id="dep-amount" name="amount" inputMode="decimal" defaultValue={String(initial.amount / 100)} required />
        </div>
        <div>
          <Label htmlFor="dep-iban">الآيبان</Label>
          <Input id="dep-iban" name="iban" dir="ltr" defaultValue={initial.iban} required />
        </div>
        <div>
          <Label htmlFor="dep-ben">اسم المستفيد</Label>
          <Input id="dep-ben" name="beneficiary" defaultValue={initial.beneficiary} maxLength={80} required />
        </div>
        <div>
          <Label htmlFor="dep-bank">اسم البنك</Label>
          <Input id="dep-bank" name="bank" defaultValue={initial.bank} maxLength={60} required />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={initial.active} />مفعّل لمقدمي الخدمات الذين يطلبون عربوناً</label>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" loading={pending}>حفظ الإعدادات</Button>
        {state.ok && state.message && <span role="status" className="text-sm text-success">{state.message}</span>}
      </div>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}

/** One deposit and what Jolt can do with it now: confirm the money arrived, refund the guest, pay the provider. */
export function DepositQueueRow({ row, receiptUrl, act }: { row: AdminDepositRow; receiptUrl: string | null; act: OrderAction }) {
  const { state, run, pending } = useOrderAction(act);
  const confirmed = !!row.confirmedAt;
  const s = row.status;
  const canConfirm = !!row.receiptAt && !confirmed;
  const canRejectReceipt = canConfirm && (s === "received" || s === "refund_due");
  const canRefund = confirmed && ["received", "refund_requested", "refund_due", "release_due"].includes(s);
  const canDeny = s === "refund_requested";
  const canRelease = confirmed && s === "release_due";
  const open = canConfirm || canRefund || canDeny || canRelease;
  return (
    <form action={run} className="space-y-2 py-4">
      <input type="hidden" name="order" value={row.orderId} />
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-ink">{row.service}</p>
        <Badge tone={TONE[s]}>{DEPOSIT_STATUS_LABEL[s]}</Badge>
        {confirmed && <Badge tone="green">المبلغ مؤكد</Badge>}
        <span dir="ltr" className="text-xs text-muted">{row.reference}</span>
      </div>
      <p className="text-sm text-muted">
        {row.provider} · العميل {row.guest} (<span dir="ltr">{row.phone}</span>) · الموعد {when.format(new Date(row.scheduledAt))}
        {row.arrivedAt && ` · وصل ${when.format(new Date(row.arrivedAt))}`}
      </p>
      <p className="text-sm text-ink">العربون <strong>{formatSAR(row.amount)}</strong> من إجمالي {formatSAR(row.total)}</p>
      {row.refundReason && <p className="text-sm text-red-800">سبب طلب الاسترداد: {row.refundReason}</p>}
      {row.adminNote && <p className="text-xs text-muted">ملاحظة Jolt: {row.adminNote}</p>}
      {receiptUrl && <a href={receiptUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-jolt hover:underline">عرض الإيصال</a>}
      {open && (
        <div className="space-y-2">
          <Input name="note" aria-label="ملاحظة" placeholder="ملاحظة (مطلوبة لرفض الإيصال أو رفض الاسترداد)" maxLength={300} />
          <div className="flex flex-wrap gap-2">
            {canConfirm && <Button type="submit" name="action" value="confirm" size="sm" loading={pending}>تأكيد وصول المبلغ</Button>}
            {canRejectReceipt && <Button type="submit" name="action" value="reject_receipt" size="sm" variant="outline">رفض الإيصال</Button>}
            {canRefund && <Button type="submit" name="action" value="refund" size="sm" variant="outline">أُعيد للعميل</Button>}
            {canDeny && <Button type="submit" name="action" value="deny_refund" size="sm" variant="outline">رفض طلب الاسترداد</Button>}
            {canRelease && <Button type="submit" name="action" value="release" size="sm">حُوّل لمقدم الخدمة</Button>}
          </div>
        </div>
      )}
      {state.ok && state.message && <p role="status" className="text-sm text-success">{state.message}</p>}
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}
