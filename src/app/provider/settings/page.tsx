import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { loadMyProvider } from "@/lib/provider/data.server";
import { providerStage } from "@/lib/provider/steps";
import { StageNotice } from "@/components/provider/wizard-frame";
import { BusinessForm } from "@/components/provider/business-form";
import { CoverageForm } from "@/components/provider/coverage-form";
import { PaymentMethodsForm } from "@/components/provider/payments-form";
import { PaymentsForm } from "@/components/onboarding/steps/payments-form";
import { saveProviderStep } from "@/app/provider/onboarding/actions";
import { loadDepositTerms } from "@/lib/payments/service-deposit.server";

export const metadata: Metadata = { title: "الإعدادات" };

export default async function ProviderSettingsPage() {
  await requireRole("provider");
  const [me, { cities, districts }, terms] = await Promise.all([loadMyProvider(), loadReference(), loadDepositTerms()]);
  if (!me) redirect("/provider/onboarding/business");
  const stage = providerStage(me);
  const locked = stage === "in_review";
  const section = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
  const h = "mb-4 text-lg font-bold text-ink";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold text-ink">الإعدادات</h1>
      <StageNotice stage={stage} note={me.reviewNote} />
      <section aria-labelledby="s-business" className={section}>
        <h2 id="s-business" className={h}>بيانات المنشأة</h2>
        <BusinessForm action={saveProviderStep.bind(null, "business", "settings")} cities={cities} initial={me} locked={locked} footerLabel="حفظ" />
      </section>
      <section aria-labelledby="s-coverage" className={section}>
        <h2 id="s-coverage" className={h}>مدن التغطية</h2>
        <CoverageForm action={saveProviderStep.bind(null, "coverage", "settings")} cities={cities} districts={districts} districtRates={me.districtRates} initial={me.coverage} locked={locked} footerLabel="حفظ" />
      </section>
      <section aria-labelledby="s-payments" className={section}>
        <h2 id="s-payments" className={h}>طرق الدفع</h2>
        <PaymentMethodsForm action={saveProviderStep.bind(null, "payments", "settings")} initial={me} locked={locked} footerLabel="حفظ" depositAmount={terms?.amount ?? null} />
      </section>
      <section aria-labelledby="s-bank" className={section}>
        <h2 id="s-bank" className={h}>الحساب البنكي</h2>
        {locked ? <p className="text-sm text-muted">{me.bank ? `${me.bank.bankName} — ${me.bank.iban}` : "لم تضف حساباً بنكياً."}</p>
          : <PaymentsForm action={saveProviderStep.bind(null, "bank", "settings")} storageKey={null} savedAt="" initial={me.bank} footerLabel="حفظ"
              note="تُحوَّل إليه مستحقاتك من الطلبات الإلكترونية." />}
      </section>
    </div>
  );
}
