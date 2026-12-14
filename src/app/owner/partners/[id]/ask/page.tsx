import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { defaultCity, hasPartnerAccess, loadPartnerProduct } from "@/lib/partners/catalogue.server";
import { inquiryForProduct } from "@/lib/partners/inquiries.server";
import { askAboutProduct } from "@/lib/partners/actions";
import { PartnersLocked } from "@/components/partners/locked";
import { MessageForm } from "@/components/partners/message-form";

export const metadata: Metadata = { title: "استفسر عن المنتج" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ city?: string }> }) {
  const user = await requireRole("owner");
  if (!(await hasPartnerAccess())) return <PartnersLocked />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const existing = await inquiryForProduct(id);
  if (existing) redirect(`/owner/partners/inquiries/${existing}`);
  const city = (/^\d{1,7}$/.test(sp.city ?? "") ? Number(sp.city) : null) ?? (await defaultCity(user.id)) ?? 0;
  const product = await loadPartnerProduct(id, city);
  if (!product) notFound();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href={`/owner/partners/${id}?city=${city}`} className="text-sm font-semibold text-jolt">← {product.name}</Link>
      <h1 className="text-2xl font-bold text-ink">استفسر عن المنتج</h1>
      <p className="text-sm text-muted">رسالتك تصل إلى {product.supplier.tradeName} ويرد عليك هنا. الاستفسار لا يتضمن أي دفع.</p>
      {!product.city ? (
        <p role="alert" className="rounded-control bg-warning-50 px-4 py-3 text-sm">المورد لا يخدم هذه المدينة. اختر مدينة أخرى من صفحة المنتج.</p>
      ) : (
        <div className="rounded-card border border-line bg-white p-4">
          <MessageForm action={askAboutProduct} hidden={{ product: id, city }} label={`سؤالك عن «${product.name}» (التوصيل إلى ${product.city.name})`}
            placeholder="مثلاً: هل يتوفر باللون الرمادي؟ ومتى يمكن التوصيل؟" />
        </div>
      )}
    </div>
  );
}
