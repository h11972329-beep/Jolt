import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { adminCities, adminPartnerCounts, adminPartnerList } from "@/lib/oversight/oversight.server";
import { PARTNER_LIST_KINDS, type PartnerListKind } from "@/lib/oversight/oversight";
import { PartnersTabs } from "@/components/oversight/admin/partners-tabs";
import { PartnerCounters } from "@/components/oversight/admin/partner-counters";
import { PartnerKindTabs, PartnerListTable, STATUS_OPTIONS } from "@/components/oversight/admin/partner-list";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";

export const metadata: Metadata = { title: "أسعار الشركاء" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type SP = { kind?: string; status?: string; city?: string; supplier?: string; q?: string };

/** Read-only monitoring of the partner marketplace: counters, then orders / negotiations / inquiries with filters. */
export default async function AdminPartners({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const kind: PartnerListKind = (PARTNER_LIST_KINDS as readonly string[]).includes(sp.kind ?? "") ? (sp.kind as PartnerListKind) : "orders";
  const status = STATUS_OPTIONS[kind].some((o) => o.value === sp.status) ? sp.status! : null;
  const city = /^\d{1,7}$/.test(sp.city ?? "") ? Number(sp.city) : null;
  const supplier = UUID.test(sp.supplier ?? "") ? sp.supplier! : null;
  const q = (sp.q ?? "").trim().slice(0, 60) || null;
  const [counts, rows, cities] = await Promise.all([adminPartnerCounts(), adminPartnerList(kind, { status, city, supplier, q }), adminCities()]);
  const keep = new URLSearchParams(Object.entries({ city: city ? String(city) : "", supplier: supplier ?? "", q: q ?? "" }).filter(([, v]) => v)).toString();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">أسعار شركاء Jolt</h1>
      <PartnersTabs current="monitor" />
      <PartnerCounters counts={counts} />
      <PartnerKindTabs current={kind} query={keep} />
      <form method="get" className="flex flex-wrap items-end gap-2" role="search" aria-label="تصفية السجلات">
        <input type="hidden" name="kind" value={kind} />
        {supplier && <input type="hidden" name="supplier" value={supplier} />}
        <select name="status" defaultValue={status ?? ""} aria-label="الحالة" className={`${fieldClass} w-auto`}>
          <option value="">كل الحالات</option>
          {STATUS_OPTIONS[kind].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select name="city" defaultValue={city ? String(city) : ""} aria-label="المدينة" className={`${fieldClass} w-auto`}>
          <option value="">كل المدن</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
        </select>
        <input name="q" defaultValue={q ?? ""} placeholder="رقم الطلب، المنتج، المورد أو المالك" aria-label="بحث" className={`${fieldClass} w-64`} />
        <Button type="submit" variant="outline">تصفية</Button>
      </form>
      <section aria-label="السجلات" className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <PartnerListTable kind={kind} rows={rows} />
      </section>
    </div>
  );
}
