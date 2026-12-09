"use client";
import Link from "next/link";
import { useActionState } from "react";
import { DraftForm } from "@/components/onboarding/draft-form";
import { StepFooter, TextField, pick } from "@/components/onboarding/fields";
import { Badge } from "@/components/ui/badge";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { StepFormBase } from "./types";

const VERIFY: Record<string, { label: string; tone: "amber" | "green" | "red" | "gray" }> = {
  unverified: { label: "غير متحقق", tone: "gray" },
  pending: { label: "قيد التحقق", tone: "amber" },
  verified: { label: "متحقق", tone: "green" },
  rejected: { label: "مرفوض", tone: "red" },
};

export function PaymentsForm({ action, savedAt, backHref, skipHref, initial, footerLabel,
  note = "تُحوَّل إليه أرباحك من الحجوزات والعمولات. يمكنك إضافته لاحقاً قبل التفعيل." }: StepFormBase & {
  skipHref?: string; note?: string;
  initial: { bankName: string; iban: string; beneficiaryName: string; nationalIdLast4: string; status: string } | null;
}) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  const e = state.errors ?? {};
  const v = state.values;
  const status = initial ? VERIFY[initial.status] : null;
  return (
    <DraftForm storageKey={null} savedAt={savedAt} action={formAction} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-canvas px-4 py-3 text-sm text-muted">
        <span>{note}</span>
        {status && <Badge tone={status.tone}>{status.label}</Badge>}
      </div>
      <TextField label="اسم البنك" name="bank_name" required maxLength={80} defaultValue={pick(v, "bank_name", initial?.bankName)} error={e.bank_name} />
      <TextField label="رقم الآيبان" name="iban" required dir="ltr" className="text-end" placeholder="SA00 0000 0000 0000 0000 0000"
        autoComplete="off" defaultValue={pick(v, "iban", initial?.iban)} error={e.iban} />
      <TextField label="اسم المستفيد كما في البنك" name="beneficiary_name" required maxLength={120} defaultValue={pick(v, "beneficiary_name", initial?.beneficiaryName)} error={e.beneficiary_name} />
      <TextField label="آخر 4 أرقام من الهوية" name="national_id_last4" required dir="ltr" inputMode="numeric" maxLength={4} className="text-end"
        defaultValue={pick(v, "national_id_last4", initial?.nationalIdLast4)} error={e.national_id_last4}
        hint="نتحقق من تطابق اسم المستفيد مع الهوية قبل أول تحويل." />
      {skipHref && (
        <div className="text-center">
          <Link href={skipHref} className="text-sm font-semibold text-jolt hover:underline">تخطّي الآن</Link>
        </div>
      )}
      <StepFooter backHref={backHref} pending={pending} label={footerLabel} formError={e.form} />
    </DraftForm>
  );
}
