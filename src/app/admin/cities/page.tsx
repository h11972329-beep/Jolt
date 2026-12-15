import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { adminCities } from "@/lib/oversight/oversight.server";
import { saveCity } from "@/lib/oversight/actions";
import { CityRow, NewCityForm } from "@/components/oversight/admin/city-form";

export const metadata: Metadata = { title: "المدن" };

/** Cities are added or switched off, never deleted: an inactive city leaves new choices and stays on existing records. */
export default async function AdminCities() {
  await requireRole("admin");
  const cities = await adminCities();
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <h1 className="text-2xl font-bold text-ink">المدن</h1>
      <p className="text-sm text-muted">إيقاف مدينة يخفيها من الاختيارات الجديدة (الكتالوج، تغطية الموردين، الطلبات والتفاوض)، وتبقى في السجلات الحالية.</p>
      <NewCityForm action={saveCity} />
      <section aria-label="المدن الحالية" className="divide-y divide-line rounded-card border border-line/70 bg-white px-5 shadow-soft">
        {cities.map((c) => <CityRow key={c.id} city={c} action={saveCity} />)}
      </section>
    </div>
  );
}
