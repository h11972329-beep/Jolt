import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { PropertySwitcher } from "@/components/owner/property-switcher";
import type { OnboardingProperty, OwnerPropertyRow } from "@/lib/onboarding/data.server";

/** Title, property switcher, status, and a nudge back to the wizard while the property is a draft. */
export function ManageHeader({ title, hint, property, all }: {
  title: string; hint?: string; property: OnboardingProperty; all: OwnerPropertyRow[];
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-ink">{title}</h1>
          <p className="mt-1 truncate text-sm text-muted">{property.name}{hint ? ` · ${hint}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PropertySwitcher current={property.id} all={all} />
          <StatusBadge kind="property" status={property.status} />
        </div>
      </div>
      {property.status === "draft" && (
        <p className="rounded-control bg-amber-50 px-4 py-3 text-sm text-ink">
          شاليهك ما زال مسودة.{" "}
          <Link href={`/owner/onboarding/${property.id}`} className="font-semibold text-jolt hover:underline">أكمل التسجيل وأرسله للمراجعة</Link>
        </p>
      )}
    </div>
  );
}
