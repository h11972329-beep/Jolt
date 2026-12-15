import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { suggestSlug } from "@/lib/onboarding/slug";
import { WizardFrame } from "@/components/onboarding/wizard-frame";
import { DetailsForm } from "@/components/onboarding/steps/details-form";
import { createProperty } from "../actions";

export const metadata: Metadata = { title: "أضف شاليهك" };

export default async function NewProperty() {
  const user = await requireRole("owner");
  const ref = await loadReference();
  return (
    <WizardFrame propertyId={null} current="details" completed={[]} progress={0} title="بيانات الشاليه" hint="ابدأ بالأساسيات، ويمكنك تعديلها لاحقاً.">
      <DetailsForm
        action={createProperty} storageKey={`jolt:onb:new:${user.id}:details`} savedAt="" cities={ref.cities} districts={ref.districts}
        initial={{ name: "", type: "chalet", cityId: null, address: "", description: "", location: "", slug: suggestSlug("") }}
      />
    </WizardFrame>
  );
}
