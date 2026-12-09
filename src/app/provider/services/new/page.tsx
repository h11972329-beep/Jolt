import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadCategories, loadMyProvider } from "@/lib/provider/data.server";
import { ServiceForm } from "@/components/provider/service-form";
import { createService } from "@/app/provider/services/actions";

export const metadata: Metadata = { title: "إضافة خدمة" };

export default async function NewServicePage() {
  await requireRole("provider");
  const [me, categories] = await Promise.all([loadMyProvider(), loadCategories()]);
  if (!me) redirect("/provider/onboarding/business");
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold text-ink">إضافة خدمة</h1>
      <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <ServiceForm action={createService} categories={categories} initial={null} footerLabel="حفظ ومتابعة للصور" backHref="/provider/services"
          note="تُراجع كل خدمة جديدة من فريق Jolt قبل نشرها. بعد الحفظ أضف صورها." />
      </section>
    </div>
  );
}
