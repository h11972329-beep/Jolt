import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadCategories, loadMyService } from "@/lib/provider/data.server";
import { StatusBadge } from "@/components/ui/status-badge";
import { ServiceForm } from "@/components/provider/service-form";
import { ServicePhotos } from "@/components/provider/service-photos";
import { AvailabilityForm } from "@/components/provider/availability-form";
import { ResubmitButton, ServiceActiveSwitch } from "@/components/provider/service-controls";
import { saveAvailability, updateService } from "@/app/provider/services/actions";

export const metadata: Metadata = { title: "الخدمة" };

export default async function ServicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  await requireRole("provider");
  const [{ id }, { new: fresh }] = await Promise.all([params, searchParams]);
  const [s, categories] = await Promise.all([loadMyService(id), loadCategories()]);
  if (!s) notFound();
  const section = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/provider/services" className="inline-flex items-center gap-1 text-sm text-muted hover:text-jolt"><ArrowRight className="size-4" aria-hidden /> خدماتي</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-3 text-2xl font-bold text-ink">{s.name} <StatusBadge kind="service" status={s.status} /></h1>
        <label className="flex items-center gap-2 text-sm text-muted">{s.active ? "متاحة للطلب" : "موقوفة"} <ServiceActiveSwitch id={s.id} name={s.name} active={s.active} /></label>
      </div>
      {fresh && !s.imageCount && <p role="status" className="rounded-control bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">حُفظت الخدمة. أضف صورها الآن ليراجعها فريق Jolt.</p>}
      {s.status === "inactive" && s.reviewNote && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-red-50 px-4 py-3 text-sm text-red-900">
          <p><span className="font-semibold">أعاد فريق Jolt الخدمة للتعديل:</span> {s.reviewNote}</p>
          <ResubmitButton id={s.id} />
        </div>
      )}
      {s.status === "active" && <p className="text-sm text-muted">تعديل الاسم أو القسم أو الوصف أو الصور يعيد الخدمة للمراجعة.</p>}
      <section aria-labelledby="photos-h" className={section}>
        <h2 id="photos-h" className="mb-4 text-lg font-bold text-ink">الصور</h2>
        <ServicePhotos serviceId={s.id} images={s.images.map((i) => ({ id: i.id, url: i.url }))} />
      </section>
      <section aria-labelledby="details-h" className={section}>
        <h2 id="details-h" className="mb-4 text-lg font-bold text-ink">التفاصيل والسعر</h2>
        <ServiceForm action={updateService.bind(null, s.id)} categories={categories}
          initial={{ name: s.name, categoryId: s.categoryId, description: s.description, price: s.price, durationMinutes: s.durationMinutes, deliveryTerms: s.deliveryTerms, setupTerms: s.setupTerms }} />
      </section>
      <section aria-labelledby="hours-h" className={section}>
        <h2 id="hours-h" className="mb-4 text-lg font-bold text-ink">أوقات التوفر</h2>
        <AvailabilityForm action={saveAvailability.bind(null, s.id)} initial={s.availability} />
      </section>
    </div>
  );
}
