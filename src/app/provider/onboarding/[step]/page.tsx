import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { listMyServices, loadMyProvider, type ProviderRecord } from "@/lib/provider/data.server";
import { EMPTY_COMPLETION, PROVIDER_STEPS, providerStage, type ProviderStepKey } from "@/lib/provider/steps";
import { ProviderWizardFrame } from "@/components/provider/wizard-frame";
import { BusinessForm } from "@/components/provider/business-form";
import { CoverageForm } from "@/components/provider/coverage-form";
import { PaymentMethodsForm } from "@/components/provider/payments-form";
import { loadDepositTerms } from "@/lib/payments/service-deposit.server";
import { PaymentsForm } from "@/components/onboarding/steps/payments-form";
import { buttonVariants } from "@/components/ui/button";
import { saveProviderStep } from "../actions";

export const metadata: Metadata = { title: "إعداد حساب مقدم الخدمة" };

const HINTS: Record<ProviderStepKey, string> = {
  business: "اسم منشأتك وجوال التواصل ومدينتك الرئيسية.",
  coverage: "المدن التي توصل إليها، ورسوم التوصيل وزمن الوصول لكل مدينة.",
  services: "خدمة واحدة على الأقل بصورها وسعرها.",
  payments: "كيف تقبل الدفع من العملاء.",
  bank: "الحساب الذي تصلك عليه مستحقاتك. يمكنك إضافته لاحقاً.",
};
const back = (k: ProviderStepKey) => {
  const i = PROVIDER_STEPS.findIndex((s) => s.key === k);
  return i > 0 ? `/provider/onboarding/${PROVIDER_STEPS[i - 1].key}` : undefined;
};

async function Body({ step, me, locked }: { step: ProviderStepKey; me: ProviderRecord | null; locked: boolean }) {
  const common = { locked, backHref: back(step) };
  if (step !== "business" && !me) {
    return <p className="text-sm text-muted">ابدأ ببيانات المنشأة أولاً. <Link href="/provider/onboarding/business" className="font-semibold text-jolt underline">بيانات المنشأة</Link></p>;
  }
  switch (step) {
    case "business": {
      const { cities } = await loadReference();
      return <BusinessForm {...common} action={saveProviderStep.bind(null, "business", "wizard")} cities={cities} initial={me} />;
    }
    case "coverage": {
      const { cities, districts } = await loadReference();
      return <CoverageForm {...common} action={saveProviderStep.bind(null, "coverage", "wizard")} cities={cities} districts={districts}
        districtRates={me!.districtRates} initial={me!.coverage} />;
    }
    case "services": {
      const rows = await listMyServices(me!.id);
      const ready = rows.filter((s) => s.status !== "inactive" && s.imageCount > 0).length;
      return (
        <div className="space-y-5">
          <p className="rounded-control bg-canvas px-4 py-3 text-sm text-ink">
            {rows.length ? `لديك ${rows.length} خدمة، منها ${ready} جاهزة للمراجعة (بصورة واحدة على الأقل).` : "لم تضف أي خدمة بعد."}
          </p>
          <Link href="/provider/services" className={buttonVariants({ variant: "outline", className: "w-full" })}>إدارة الخدمات</Link>
          <div className="flex items-center justify-between gap-3 border-t border-line/70 pt-5">
            <Link href={back("services")!} className={buttonVariants({ variant: "ghost" })}><ArrowRight aria-hidden /> السابق</Link>
            <Link href="/provider/onboarding/payments" className={buttonVariants({ size: "lg" })}>متابعة <ArrowLeft aria-hidden /></Link>
          </div>
        </div>
      );
    }
    case "payments":
      return <PaymentMethodsForm {...common} action={saveProviderStep.bind(null, "payments", "wizard")} initial={me!} depositAmount={(await loadDepositTerms())?.amount ?? null} />;
    case "bank":
      return locked ? <p className="text-sm text-muted">{me!.bank ? `${me!.bank.bankName} — ${me!.bank.iban}` : "لم تضف حساباً بنكياً."}</p>
        : <PaymentsForm action={saveProviderStep.bind(null, "bank", "wizard")} storageKey={null} savedAt="" backHref={back("bank")}
            skipHref="/provider/onboarding/review" initial={me!.bank} note="تُحوَّل إليه مستحقاتك من الطلبات الإلكترونية. يمكنك إضافته لاحقاً." />;
  }
}

export default async function ProviderStepPage({ params }: { params: Promise<{ step: string }> }) {
  await requireRole("provider");
  const { step } = await params;
  const meta = PROVIDER_STEPS.find((s) => s.key === step);
  if (!meta) notFound();
  const me = await loadMyProvider();
  const stage = providerStage(me);
  return (
    <ProviderWizardFrame current={meta.key} completion={me?.completion ?? EMPTY_COMPLETION} stage={stage} note={me?.reviewNote ?? null}
      title={meta.title} hint={HINTS[meta.key]}>
      <Body step={meta.key} me={me} locked={stage === "in_review"} />
    </ProviderWizardFrame>
  );
}
