import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadProperty, loadReference, type OnboardingProperty, type Reference } from "@/lib/onboarding/data.server";
import { STEPS, STEP_KEYS, completedSteps, isStepKey, nextStep, progressFor, type StepKey } from "@/lib/onboarding/steps";
import { WizardFrame } from "@/components/onboarding/wizard-frame";
import { DetailsForm } from "@/components/onboarding/steps/details-form";
import { FacilitiesForm } from "@/components/onboarding/steps/facilities-form";
import { PhotosManager } from "@/components/onboarding/steps/photos-manager";
import { PricingForm } from "@/components/onboarding/steps/pricing-form";
import { PoliciesForm } from "@/components/onboarding/steps/policies-form";
import { PlanForm } from "@/components/onboarding/steps/plan-form";
import { PaymentsForm } from "@/components/onboarding/steps/payments-form";
import { saveStep } from "../../actions";

export const metadata: Metadata = { title: "إعداد الشاليه" };

const HINTS: Record<StepKey, string> = {
  details: "الاسم والموقع ورابط صفحة الحجز.",
  facilities: "السعة والمميزات التي يبحث عنها الضيوف.",
  photos: "3 صور على الأقل. الصور الواضحة تضاعف الحجوزات.",
  pricing: "السعر بالريال السعودي، ويمكنك إضافة سعر خاص لنهاية الأسبوع.",
  policies: "كيف تستقبل الحجوزات وماذا يحدث عند الإلغاء.",
  plan: "اختر خطة الاشتراك المناسبة لك.",
  payments: "الحساب البنكي الذي تصلك عليه أرباحك.",
};

function StepBody({ step, p, reference: ref }: { step: StepKey; p: OnboardingProperty; reference: Reference }) {
  const base = `/owner/onboarding/${p.id}`;
  const i = STEP_KEYS.indexOf(step);
  const common = {
    action: saveStep.bind(null, p.id, step),
    storageKey: `jolt:onb:${p.id}:${step}`,
    savedAt: p.updatedAt,
    backHref: i > 0 ? `${base}/${STEP_KEYS[i - 1]}` : undefined,
  };
  switch (step) {
    case "details":
      return <DetailsForm {...common} cities={ref.cities} districts={ref.districts} initial={{
        name: p.name, type: p.type, cityId: p.cityId, districtId: p.districtId, address: p.address ?? "", description: p.description ?? "",
        location: p.lat !== null && p.lng !== null ? `${p.lat}, ${p.lng}` : "", slug: p.slug,
      }} />;
    case "facilities":
      return <FacilitiesForm {...common} amenities={ref.amenities} initial={p} />;
    case "photos":
      return <PhotosManager propertyId={p.id} images={p.images} backHref={common.backHref!} nextHref={`${base}/${nextStep("photos")}`} />;
    case "pricing":
      return <PricingForm {...common} initial={p} />;
    case "policies":
      return <PoliciesForm {...common} policies={ref.policies} initial={p} />;
    case "plan":
      return <PlanForm {...common} plans={ref.plans} selected={p.selectedPlanId} />;
    case "payments":
      return <PaymentsForm {...common} skipHref={`${base}/review`} initial={p.bank} />;
  }
}

export default async function StepPage({ params }: { params: Promise<{ id: string; step: string }> }) {
  await requireRole("owner");
  const { id, step } = await params;
  if (!isStepKey(step)) notFound();
  const [p, ref] = await Promise.all([loadProperty(id), loadReference()]);
  if (!p) notFound();
  const meta = STEPS.find((s) => s.key === step)!;
  return (
    <WizardFrame
      propertyId={p.id} current={step} completed={[...completedSteps(p.snapshot)]} progress={progressFor(p.snapshot)}
      title={meta.title} hint={HINTS[step]} status={p.status}
    >
      <StepBody step={step} p={p} reference={ref} />
    </WizardFrame>
  );
}
