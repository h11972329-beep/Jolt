import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { adminCities, adminDistricts } from "@/lib/oversight/oversight.server";
import { saveDistrict } from "@/lib/oversight/actions";
import { DistrictRow, NewDistrictForm } from "@/components/oversight/admin/district-form";

export const metadata: Metadata = { title: "أحياء المدينة" };

/** A city's districts: chalets pick one, and service providers may price delivery and arrival time per district. */
export default async function AdminCityDistricts({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [cities, districts] = await Promise.all([adminCities(), adminDistricts(Number(id))]);
  const city = cities.find((c) => c.id === Number(id));
  if (!city) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/admin/cities" className="text-sm font-medium text-jolt hover:underline">← المدن</Link>
      <h1 className="text-2xl font-bold text-ink">{`أحياء ${city.nameAr}`}</h1>
      <p className="text-sm text-muted">يختار صاحب الشاليه حيّه من هذه القائمة، ويحدد مقدم الخدمة رسوم التوصيل وزمن الوصول لكل حي إن أراد. إيقاف حي يعيد أسعاره إلى أسعار المدينة.</p>
      <NewDistrictForm cityId={city.id} action={saveDistrict} />
      {districts.length === 0 ? <p className="text-sm text-muted">لا توجد أحياء بعد.</p> : (
        <section aria-label="الأحياء الحالية" className="divide-y divide-line rounded-card border border-line/70 bg-white px-5 shadow-soft">
          {districts.map((d) => <DistrictRow key={d.id} district={d} action={saveDistrict} />)}
        </section>
      )}
    </div>
  );
}
