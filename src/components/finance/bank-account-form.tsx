"use client";
import { useActionState } from "react";
import { TextField, pick } from "@/components/onboarding/fields";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BankAccountView, BankState, DocState } from "@/lib/finance/schemas";

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  unverified: { label: "غير موثّق", tone: "gray" },
  pending: { label: "قيد المراجعة", tone: "amber" },
  verified: { label: "موثّق", tone: "green" },
  rejected: { label: "مرفوض", tone: "red" },
};

type Save = (prev: BankState, fd: FormData) => Promise<BankState>;
type Upload = (prev: DocState, fd: FormData) => Promise<DocState>;

/** The payout bank account, its verification state, and the proof document (IBAN certificate) for review. */
export function BankAccountForm({ save, upload, initial }: { save: Save; upload: Upload; initial: BankAccountView | null }) {
  const [state, saveAction, saving] = useActionState<BankState, FormData>(save, { ok: false });
  const [doc, uploadAction, uploading] = useActionState<DocState, FormData>(upload, { ok: false });
  const e = state.errors ?? {};
  const v = state.values;
  const saved = !!initial || state.ok;
  const statusKey = state.status ?? initial?.status;
  const status = statusKey ? STATUS[statusKey] : null;
  return (
    <div className="space-y-6">
      <form action={saveAction} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-canvas px-4 py-3 text-sm text-muted">
          <span>تُحوَّل أرباحك إلى هذا الحساب بعد توثيقه. أي تعديل على الآيبان أو اسم المستفيد يعيده للمراجعة.</span>
          {status && <Badge tone={status.tone}>{status.label}</Badge>}
        </div>
        <TextField label="اسم البنك" name="bank_name" required maxLength={80} defaultValue={pick(v, "bank_name", initial?.bankName)} error={e.bank_name} />
        <TextField label="رقم الآيبان" name="iban" required dir="ltr" className="text-end" placeholder="SA00 0000 0000 0000 0000 0000"
          autoComplete="off" defaultValue={pick(v, "iban", initial?.iban)} error={e.iban} />
        <TextField label="اسم المستفيد كما في البنك" name="beneficiary_name" required maxLength={120}
          defaultValue={pick(v, "beneficiary_name", initial?.beneficiaryName)} error={e.beneficiary_name} />
        <TextField label="آخر 4 أرقام من الهوية (اختياري)" name="national_id_last4" dir="ltr" inputMode="numeric" maxLength={4} className="text-end"
          defaultValue={pick(v, "national_id_last4", initial?.nationalIdLast4)} error={e.national_id_last4} />
        {e.form && <FieldError>{e.form}</FieldError>}
        <Button type="submit" disabled={saving}>{saving ? "جارٍ الحفظ…" : "حفظ الحساب"}</Button>
        {state.ok && <p role="status" className="text-sm text-success">حُفظ الحساب.</p>}
      </form>

      <form action={uploadAction} className="space-y-3 border-t border-line/70 pt-5">
        <h3 className="font-semibold text-ink">مستند إثبات الحساب</h3>
        {!saved ? (
          <p className="text-sm text-muted">احفظ الحساب أولاً ثم أرفق شهادة الآيبان.</p>
        ) : (
          <>
            <p className="text-sm text-muted">
              {initial?.hasDoc || doc.ok ? "أُرفق مستند. يمكنك استبداله برفع ملف جديد." : "أرفق شهادة الآيبان من البنك (PDF أو صورة، حتى 5 ميجابايت)."}
            </p>
            <Label htmlFor="bank-doc">مستند إثبات (شهادة الآيبان)</Label>
            <input id="bank-doc" name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" className="block text-sm" />
            {doc.error && <FieldError>{doc.error}</FieldError>}
            <Button type="submit" variant="outline" disabled={uploading}>{uploading ? "جارٍ الرفع…" : "رفع المستند"}</Button>
            {doc.ok && <p role="status" className="text-sm text-success">رُفع المستند وسيُراجع.</p>}
          </>
        )}
      </form>
    </div>
  );
}
