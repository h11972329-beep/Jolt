"use client";
import { useActionState } from "react";
import { StepFooter, TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import { formatIban, type PayoutDetails, type PayoutStatus } from "@/lib/purchases/payments";
import type { StepState } from "@/app/owner/onboarding/actions";

type Props = {
  action: (prev: StepState, fd: FormData) => Promise<StepState>;
  approved: PayoutDetails | null; pending: PayoutDetails | null; status: PayoutStatus; note: string | null;
};

function Details({ d }: { d: PayoutDetails }) {
  return (
    <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
      {d.iban && <><dt className="text-muted">الآيبان</dt><dd dir="ltr" className="text-end font-mono sm:text-start">{formatIban(d.iban)}</dd></>}
      {d.beneficiary && <><dt className="text-muted">المستفيد</dt><dd>{d.beneficiary}</dd></>}
      {d.bankName && <><dt className="text-muted">البنك</dt><dd>{d.bankName}</dd></>}
      {d.paymentLink && <><dt className="text-muted">رابط الدفع</dt><dd dir="ltr" className="break-all text-end sm:text-start">{d.paymentLink}</dd></>}
    </dl>
  );
}

/** Bank account and payment link owners pay to; every change goes to Jolt's review before owners see it. */
export function PayoutForm({ action, approved, pending, status, note }: Props) {
  const [state, formAction, busy] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const e = state.errors ?? {};
  const live = approved?.iban || approved?.paymentLink ? approved : null;
  const base = (status !== "none" ? pending : null) ?? live;
  return (
    <div className="space-y-4">
      {status === "pending" && (
        <p role="status" className="rounded-control bg-amber-50 p-3 text-sm text-amber-900">
          بانتظار مراجعة Jolt. {live ? "تبقى البيانات السابقة ظاهرة للعملاء حتى الاعتماد." : "تظهر طرق الدفع المرتبطة بها للعملاء بعد الاعتماد."}
        </p>
      )}
      {status === "returned" && (
        <p role="alert" className="rounded-control bg-red-50 p-3 text-sm text-red-900">أعادت Jolt البيانات للتعديل: {note}</p>
      )}
      {live && (
        <div className="rounded-control border border-line bg-jolt-50/40 p-3">
          <p className="text-sm font-semibold text-ink">بيانات الدفع معتمدة ويراها العملاء عند الطلب</p>
          <Details d={live} />
        </div>
      )}
      <form action={formAction} className="space-y-4" noValidate>
        <TextField label="رقم الآيبان" name="iban" dir="ltr" className="text-end font-mono" placeholder="SA00 0000 0000 0000 0000 0000" maxLength={34}
          defaultValue={pick(state.values, "iban", base?.iban ? formatIban(base.iban) : "")} error={e.iban} />
        <TextField label="اسم المستفيد" name="beneficiary" maxLength={120} defaultValue={pick(state.values, "beneficiary", base?.beneficiary)} error={e.beneficiary} />
        <TextField label="اسم البنك" name="bank_name" maxLength={80} defaultValue={pick(state.values, "bank_name", base?.bankName)} error={e.bank_name} />
        <TextField label="رابط الدفع الإلكتروني (اختياري)" name="payment_link" dir="ltr" className="text-end" placeholder="https://" maxLength={500}
          hint="رابط من بوابة الدفع الخاصة بك؛ يفتحه العميل ليدفع لك مباشرة."
          defaultValue={pick(state.values, "payment_link", base?.paymentLink)} error={e.payment_link} />
        <StepFooter pending={busy} label="إرسال للمراجعة" formError={e.form} />
      </form>
    </div>
  );
}
