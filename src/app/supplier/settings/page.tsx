import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { StoreState } from "@/components/supplier/store-state";
import { ProfileForm } from "@/components/supplier/profile-form";
import { AreasForm } from "@/components/supplier/areas-form";
import { TermsForm } from "@/components/supplier/terms-form";
import { LogoForm } from "@/components/supplier/logo-form";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { saveSupplierStep } from "@/app/supplier/onboarding/actions";
import { PaymentSettingsForm } from "@/components/supplier/payment-settings-form";
import { PayoutForm } from "@/components/supplier/payout-form";
import { loadMyPaymentSettings } from "@/lib/purchases/payments.server";
import { savePaymentMethods, submitPayout } from "@/app/supplier/settings/actions";

export const metadata: Metadata = { title: "إعدادات المتجر" };

export default async function SupplierSettingsPage() {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [me, { cities }] = await Promise.all([loadMySupplier(), loadReference()]);
  if (!me) redirect("/supplier/onboarding/profile");
  const pay = await loadMyPaymentSettings();
  const locked = me.status === "pending_review";
  const section = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
  const h = "mb-4 text-lg font-bold text-ink";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold text-ink">إعدادات المتجر</h1>
      <StoreState status={me.status} note={me.reviewNote} />
      <section aria-labelledby="s-logo" className={section}>
        <h2 id="s-logo" className={h}>شعار المتجر (اختياري)</h2>
        <LogoForm supplierId={me.id} url={me.logoUrl} />
      </section>
      <section aria-labelledby="s-profile" className={section}>
        <h2 id="s-profile" className={h}>بيانات المنشأة</h2>
        <ProfileForm action={saveSupplierStep.bind(null, "profile", "settings")} cities={cities} initial={me} locked={locked} footerLabel="حفظ" />
      </section>
      <section aria-labelledby="s-areas" className={section}>
        <h2 id="s-areas" className={h}>المدن والتوصيل والتركيب</h2>
        <AreasForm action={saveSupplierStep.bind(null, "areas", "settings")} cities={cities} initial={me.areas} locked={locked} footerLabel="حفظ" />
      </section>
      <section aria-labelledby="s-terms" className={section}>
        <h2 id="s-terms" className={h}>الضمان والشروط الافتراضية</h2>
        <TermsForm action={saveSupplierStep.bind(null, "terms", "settings")} initial={me} locked={locked} footerLabel="حفظ" />
      </section>
      <section id="payments" aria-labelledby="s-payments" className={section}>
        <h2 id="s-payments" className={h}>طرق الدفع</h2>
        <PaymentSettingsForm action={savePaymentMethods} initial={pay.methods} depositPct={pay.depositPct} />
      </section>
      <section aria-labelledby="s-payout" className={section}>
        <h2 id="s-payout" className={h}>الحساب البنكي ورابط الدفع</h2>
        <PayoutForm action={submitPayout} approved={pay.approved} pending={pay.pending} status={pay.reviewStatus} note={pay.reviewNote} />
      </section>
    </div>
  );
}
