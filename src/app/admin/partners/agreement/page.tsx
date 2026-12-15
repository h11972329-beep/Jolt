import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { adminAgreementState } from "@/lib/oversight/oversight.server";
import { publishAgreement } from "@/lib/oversight/actions";
import { PartnersTabs } from "@/components/oversight/admin/partners-tabs";
import { AgreementForm } from "@/components/oversight/admin/agreement-form";

export const metadata: Metadata = { title: "اتفاقية الموردين" };

export default async function AdminAgreement() {
  await requireRole("admin");
  const state = await adminAgreementState();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">اتفاقية موردي Jolt</h1>
      <PartnersTabs current="agreement" />
      <AgreementForm state={state} action={publishAgreement} />
    </div>
  );
}
