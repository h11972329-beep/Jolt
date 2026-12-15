import type { Metadata } from "next";
import { requireOwnerProperty } from "@/lib/owner/current-property.server";
import { loadReference } from "@/lib/onboarding/data.server";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ManageHeader } from "@/components/owner/manage-header";
import { DetailsForm } from "@/components/onboarding/steps/details-form";
import { FacilitiesForm } from "@/components/onboarding/steps/facilities-form";
import { PricingForm } from "@/components/onboarding/steps/pricing-form";
import { PoliciesForm } from "@/components/onboarding/steps/policies-form";
import { saveSection } from "@/app/owner/onboarding/actions";

export const metadata: Metadata = { title: "بيانات العقار" };

export default async function PropertyPage({ searchParams }: { searchParams: Promise<{ p?: string; tab?: string }> }) {
  const sp = await searchParams;
  const { property: p, all } = await requireOwnerProperty(sp.p);
  const ref = await loadReference();
  const common = (step: "details" | "facilities" | "pricing" | "policies") => ({
    action: saveSection.bind(null, p.id, step), storageKey: null, savedAt: p.updatedAt, footerLabel: "حفظ التغييرات",
  });
  const tabs = ["details", "facilities", "pricing", "policies"];
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <ManageHeader title="بيانات العقار" property={p} all={all} />
      <Tabs defaultValue={tabs.includes(sp.tab ?? "") ? sp.tab : "details"}>
        <div className="-mx-4 overflow-x-auto px-4 pb-1">
          <TabsList>
            <TabsTrigger value="details">البيانات</TabsTrigger>
            <TabsTrigger value="facilities">المرافق</TabsTrigger>
            <TabsTrigger value="pricing">الأسعار الأساسية</TabsTrigger>
            <TabsTrigger value="policies">السياسات</TabsTrigger>
          </TabsList>
        </div>
        <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft sm:p-7">
          <TabsContent value="details" className="mt-0">
            <DetailsForm {...common("details")} cities={ref.cities} districts={ref.districts} slugLocked={p.status !== "draft"} initial={{
              name: p.name, type: p.type, cityId: p.cityId, districtId: p.districtId, address: p.address ?? "", description: p.description ?? "",
              location: p.lat !== null && p.lng !== null ? `${p.lat}, ${p.lng}` : "", slug: p.slug,
            }} />
          </TabsContent>
          <TabsContent value="facilities" className="mt-0">
            <FacilitiesForm {...common("facilities")} amenities={ref.amenities} initial={p} />
          </TabsContent>
          <TabsContent value="pricing" className="mt-0">
            <PricingForm {...common("pricing")} initial={p} />
          </TabsContent>
          <TabsContent value="policies" className="mt-0">
            <PoliciesForm {...common("policies")} policies={ref.policies} initial={p} />
          </TabsContent>
        </section>
      </Tabs>
    </div>
  );
}
