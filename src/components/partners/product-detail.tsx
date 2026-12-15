import Link from "next/link";
import { BadgeCheck, Info } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import { STOCK_LABEL } from "@/lib/supplier/product-schemas";
import { savingText, type PartnerProduct } from "@/lib/partners/catalogue";
import { PriceBlock } from "./price-block";
import { OfficialBadge } from "./official-badge";

const days = (a: number, b: number) => (a === b ? `${a} أيام` : `${a}–${b} أيام`);

/** `rating` and `report` come from the page (the supplier's verified reviews; the misleading-offer dialog). */
export function ProductDetail({ product: p, city, rating, report }: { product: PartnerProduct; city: number; rating?: React.ReactNode; report?: React.ReactNode }) {
  const saving = savingText(p.benefit);
  const badge = !!p.benefit?.badge && !p.benefit.blocked && !p.benefit.expired;
  const sub = p.partnerPrice ?? p.basePrice;
  return (
    <article className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid grid-cols-2 gap-2">
          {p.images.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={src} src={src} alt={i === 0 ? p.name : ""} className={`w-full rounded-card object-cover ${i === 0 ? "col-span-2 aspect-[4/3]" : "aspect-square"}`} />
          ))}
        </div>
        <div className="space-y-4">
          <div>
            <p className="text-xs text-muted">{[p.category, p.brand].filter(Boolean).join(" · ")}</p>
            <h1 className="mt-1 text-2xl font-bold text-ink">{p.name}</h1>
          </div>
          {p.variants.length === 0 && (
            <PriceBlock sub={sub} base={p.basePrice} strike={badge && (p.benefit?.saving_amount ?? 0) > 0 && p.partnerPrice !== null}
              priceType={p.priceType} negotiable={p.negotiable} size="lg" />
          )}
          {badge && (
            <div className="rounded-control bg-success-50 px-3 py-2 text-sm">
              <p className="flex items-center gap-1 font-bold text-success"><BadgeCheck className="size-4" aria-hidden /><span>سعر شريك Jolt</span></p>
              {saving && <p className="text-ink">{saving}</p>}
            </div>
          )}
          {p.offers.length > 0 && (
            <ul className="flex flex-wrap gap-2">{p.offers.map((o) => <li key={o} className="rounded-full bg-jolt-50 px-3 py-1 text-xs font-semibold text-jolt">{o}</li>)}</ul>
          )}
          <p className="flex items-start gap-2 rounded-control bg-ink/[0.04] px-3 py-2 text-xs leading-6 text-muted">
            <Info className="mt-1 size-4 shrink-0" aria-hidden />
            <span>السعر لا يشمل التوصيل والتركيب. {p.vatNote}.</span>
          </p>
          {p.variants.length > 0 && (
            <table className="w-full text-sm">
              <caption className="pb-2 text-start font-semibold text-ink">الأنواع</caption>
              <tbody>
                {p.variants.map((v) => (
                  <tr key={v.id} className="border-t border-line">
                    <td className="py-2">{v.name}</td>
                    <td className="py-2 font-semibold">{(v.partnerPrice ?? p.partnerPrice ?? v.basePrice ?? p.basePrice) !== null
                      ? formatSAR((v.partnerPrice ?? p.partnerPrice ?? v.basePrice ?? p.basePrice) as number) : "عند الاستفسار"}</td>
                    <td className="py-2 text-muted">{v.stock ? STOCK_LABEL[v.stock] : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {p.variants.length === 0 && p.stock?.status && <><dt className="text-muted">التوفر</dt><dd>{STOCK_LABEL[p.stock.status]}</dd></>}
            <dt className="text-muted">أقل كمية للطلب</dt><dd>{p.minQty}</dd>
            {p.city ? (
              <>
                <dt className="text-muted">التوصيل إلى {p.city.name}</dt>
                <dd>{!p.city.deliveryAvailable ? "غير متاح" : p.freeDelivery || p.city.deliveryFee === 0 ? "مجاني" : `${formatSAR(p.city.deliveryFee)} للطلب`}
                  {p.city.deliveryAvailable && ` · خلال ${days(p.city.leadMin, p.city.leadMax)}`}</dd>
                <dt className="text-muted">التركيب</dt>
                <dd>{!p.city.installationAvailable ? "غير متاح" : p.freeInstallation || p.city.installationFee === 0 ? "مجاني" : `${formatSAR(p.city.installationFee)} للقطعة`}</dd>
              </>
            ) : <><dt className="text-muted">التوصيل</dt><dd>المورد لا يخدم هذه المدينة</dd></>}
            <dt className="text-muted">الضمان</dt><dd>{p.warranty ?? "—"}</dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            {p.buyable && p.city && (
              <Link href={`/owner/partners/${p.id}/buy?city=${city}`} className={buttonVariants({ size: "lg" })}>اشترِ المنتج</Link>
            )}
            {p.negotiationId ? (
              <Link href={`/owner/partners/negotiations/${p.negotiationId}`} className={buttonVariants({ size: "lg", variant: "outline" })}>متابعة التفاوض</Link>
            ) : p.canNegotiate && p.city && (
              <Link href={`/owner/partners/${p.id}/negotiate?city=${city}`} className={buttonVariants({ size: "lg", variant: "outline" })}>تفاوض على السعر</Link>
            )}
            <Link href={`/owner/partners/${p.id}/ask?city=${city}`} className={buttonVariants({ size: "lg", variant: p.buyable && p.city ? "outline" : "primary" })}>استفسر عن المنتج</Link>
          </div>
        </div>
      </div>
      {p.description && <section><h2 className="mb-2 font-semibold text-ink">الوصف</h2><p className="whitespace-pre-line text-sm leading-7">{p.description}</p></section>}
      {p.specs.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold text-ink">المواصفات</h2>
          <dl className="grid grid-cols-2 gap-2 text-sm">{p.specs.map((s) => <div key={s.label} className="contents"><dt className="text-muted">{s.label}</dt><dd>{s.value}</dd></div>)}</dl>
        </section>
      )}
      {p.videoUrl && <p><a href={p.videoUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-jolt underline">شاهد فيديو المنتج</a></p>}
      <section className="grid gap-4 sm:grid-cols-2">
        <div><h2 className="mb-2 font-semibold text-ink">شروط البيع</h2><p className="whitespace-pre-line text-sm leading-7">{p.saleTerms}</p></div>
        <div><h2 className="mb-2 font-semibold text-ink">الاسترجاع والاستبدال</h2><p className="whitespace-pre-line text-sm leading-7">{p.returnPolicy}</p></div>
      </section>
      <section className="flex items-start gap-3 rounded-card border border-line bg-white p-4">
        {p.supplier.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.supplier.logoUrl} alt="" className="size-12 rounded-full object-cover" />
        )}
        <div>
          <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">{p.supplier.tradeName}<OfficialBadge /></p>
          {p.supplier.mainCity && <p className="text-xs text-muted">{p.supplier.mainCity}</p>}
          {rating}
          {p.supplier.about && <p className="mt-1 text-sm leading-6">{p.supplier.about}</p>}
        </div>
      </section>
      {report && <div className="flex justify-end">{report}</div>}
    </article>
  );
}
