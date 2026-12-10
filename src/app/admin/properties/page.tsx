import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { countAdminProperties, loadAdminProperties, PROPERTY_TABS, type PropertyTab } from "@/lib/admin/properties.server";
import { PropertiesTable } from "@/components/admin/properties-table";
import { reviewProperty, setPropertyBookings } from "@/app/admin/properties/actions";
import { cn } from "@/lib/cn";

const LABEL: Record<PropertyTab, string> = { pending: "بانتظار المراجعة", active: "نشطة", suspended: "موقوفة", draft: "مسودات" };

export default async function AdminProperties({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const tab: PropertyTab = (PROPERTY_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as PropertyTab) : "pending";
  const [rows, counts] = await Promise.all([loadAdminProperties(tab), countAdminProperties()]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الشاليهات</h1>
      <nav aria-label="حالة الشاليه" className="flex flex-wrap gap-2">
        {PROPERTY_TABS.map((t) => (
          <Link key={t} href={`/admin/properties?tab=${t}`} aria-current={t === tab ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", t === tab ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink hover:bg-jolt-50")}>
            {LABEL[t]} ({counts[t]})
          </Link>
        ))}
      </nav>
      <section aria-label={LABEL[tab]} className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <PropertiesTable rows={rows} review={reviewProperty} setBookings={setPropertyBookings} />
      </section>
    </div>
  );
}
