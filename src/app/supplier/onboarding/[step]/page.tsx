import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { loadMySupplier, type MySupplier } from "@/lib/supplier/data.server";
import { SUPPLIER_STEPS, type SupplierStepKey } from "@/lib/supplier/steps";
import { SupplierWizardFrame } from "@/components/supplier/wizard-frame";
import { ProfileForm } from "@/components/supplier/profile-form";
import { AreasForm } from "@/components/supplier/areas-form";
import { TermsForm } from "@/components/supplier/terms-form";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { saveSupplierStep } from "../actions";

export const metadata: Metadata = { title: "إعداد متجر المورد" };

const HINTS: Record<SupplierStepKey, string> = {
  profile: "بيانات منشأتك كما في السجل التجاري، وطريقة التواصل معك.",
  areas: "المدن التي توصل إليها، ورسوم التوصيل والتركيب ومددها.",
  terms: "الضمان وشروط البيع والاسترجاع التي تبدأ منها منتجاتك.",
};
const back = (k: SupplierStepKey) => {
  const i = SUPPLIER_STEPS.findIndex((s) => s.key === k);
  return i > 0 ? `/supplier/onboarding/${SUPPLIER_STEPS[i - 1].key}` : undefined;
};

async function Body({ step, me, locked }: { step: SupplierStepKey; me: MySupplier | null; locked: boolean }) {
  const common = { locked, backHref: back(step) };
  if (step !== "profile" && !me) {
    return <p className="text-sm text-muted">ابدأ ببيانات المنشأة أولاً. <Link href="/supplier/onboarding/profile" className="font-semibold text-jolt underline">بيانات المنشأة</Link></p>;
  }
  const { cities } = await loadReference();
  switch (step) {
    case "profile":
      return <ProfileForm {...common} action={saveSupplierStep.bind(null, "profile", "wizard")} cities={cities} initial={me} />;
    case "areas":
      return <AreasForm {...common} action={saveSupplierStep.bind(null, "areas", "wizard")} cities={cities} initial={me!.areas} />;
    case "terms":
      return <TermsForm {...common} action={saveSupplierStep.bind(null, "terms", "wizard")} initial={me} />;
  }
}

export default async function SupplierStepPage({ params }: { params: Promise<{ step: string }> }) {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const { step } = await params;
  const meta = SUPPLIER_STEPS.find((s) => s.key === step);
  if (!meta) notFound();
  const me = await loadMySupplier();
  // Once approved (or suspended), the store is edited from settings.
  if (me && (me.status === "approved" || me.status === "suspended")) redirect("/supplier/settings");
  return (
    <SupplierWizardFrame current={meta.key} missing={me?.missing ?? []} hasStore={!!me} status={me?.status ?? null} note={me?.reviewNote ?? null}
      title={meta.title} hint={HINTS[meta.key]}>
      <Body step={meta.key} me={me} locked={me?.status === "pending_review"} />
    </SupplierWizardFrame>
  );
}
