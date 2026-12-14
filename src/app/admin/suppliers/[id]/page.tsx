import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadAdminSupplier } from "@/lib/admin/suppliers.server";
import { SupplierActions } from "@/components/admin/suppliers/supplier-actions";
import { SupplierStatusBadge } from "@/components/admin/suppliers/supplier-status";
import { formatSAR } from "@/lib/money";
import { reviewSupplier } from "@/app/admin/suppliers/actions";

export const metadata: Metadata = { title: "بيانات المورد" };
const day = (iso: string) => new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(new Date(iso));

/** Read-only: the admin decides, the supplier edits. */
export default async function AdminSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const s = await loadAdminSupplier((await params).id);
  if (!s) notFound();
  const section = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
  const facts: [string, string | null][] = [
    ["الاسم النظامي", s.legalName], ["السجل التجاري", s.crNumber], ["الرقم الضريبي", s.vatNumber ?? "غير مسجل"],
    ["الجوال", s.contactPhone], ["البريد", s.email], ["المدينة الرئيسية", s.city],
    ["الموافقة على الشروط", s.agreementAcceptedAt ? `${s.agreementVersion ?? ""} · ${day(s.agreementAcceptedAt)}` : null],
    ["أُرسل للمراجعة", s.submittedAt && day(s.submittedAt)], ["اعتُمد", s.approvedAt && day(s.approvedAt)],
  ];
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/admin/suppliers" className="inline-flex items-center gap-1 text-sm text-muted hover:text-jolt"><ArrowRight className="size-4" aria-hidden /> الموردون</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL */}
          {s.logoUrl && <img src={s.logoUrl} alt="" className="size-14 rounded-control border border-line object-contain" />}
          <h1 className="text-2xl font-bold text-ink">{s.tradeName}</h1>
          <SupplierStatusBadge status={s.status} />
        </div>
        <SupplierActions id={s.id} name={s.tradeName} status={s.status} review={reviewSupplier} />
      </div>
      {s.reviewNote && <p className="rounded-control bg-amber-50 px-4 py-3 text-sm text-amber-900">{`آخر ملاحظة: ${s.reviewNote}`}</p>}
      <section aria-label="بيانات المنشأة" className={section}>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-ink" dir="auto">{v}</dd></div>)}
        </dl>
        {s.about && <p className="mt-4 whitespace-pre-line text-sm text-ink">{s.about}</p>}
      </section>
      <section aria-labelledby="a-areas" className={section}>
        <h2 id="a-areas" className="mb-3 font-bold text-ink">المدن</h2>
        {s.areas.length === 0 ? <p className="text-sm text-muted">لا مدن.</p> : (
          <ul className="space-y-1 text-sm">
            {s.areas.map((a) => (
              <li key={a.city}>
                <span className="font-semibold text-ink">{a.city}: </span>
                {[a.delivery ? `توصيل ${formatSAR(a.deliveryFee)} خلال ${a.leadDaysMin}–${a.leadDaysMax} يوم` : "بدون توصيل",
                  a.installation ? `تركيب ${formatSAR(a.installationFee)}` : "بدون تركيب"].join(" · ")}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="a-terms" className={section}>
        <h2 id="a-terms" className="mb-3 font-bold text-ink">الضمان والشروط الافتراضية</h2>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          {([["الضمان", s.warranty], ["شروط البيع", s.saleTerms], ["الاسترجاع", s.returnPolicy]] as const).map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line text-ink">{v ?? "—"}</dd></div>
          ))}
        </dl>
      </section>
      <Link href={`/admin/suppliers/products?tab=published&supplier=${s.id}`} className="inline-block text-sm font-semibold text-jolt hover:underline">
        {`منتجات المورد (${s.products})`}
      </Link>
    </div>
  );
}
