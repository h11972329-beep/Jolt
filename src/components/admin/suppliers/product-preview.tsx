import Link from "next/link";
import { ActionDialog, type AdminAction } from "@/components/admin/action-dialog";
import { BadgeState } from "@/components/supplier/badge-state";
import { ProductStatusBadge } from "@/components/supplier/product-status";
import { Badge } from "@/components/ui/badge";
import { formatSAR } from "@/lib/money";
import { offerText } from "@/lib/supplier/offer-text";
import { PRICE_TYPE_LABEL, STOCK_LABEL } from "@/lib/supplier/product-schemas";
import type { AdminProduct } from "@/lib/admin/suppliers.server";

const NOTE = { label: "الملاحظة للمورد", required: true, min: 3, max: 500 };
const day = (iso: string) => new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(new Date(iso));

/** Everything a subscriber would see of the product, with the admin's decisions. */
export function ProductPreview({ product: p, actions }: { product: AdminProduct; actions: { review: AdminAction; badge: AdminAction; flag: AdminAction } }) {
  const now = new Date().toISOString();
  const rows: [string, string | null][] = [
    ["القسم", p.category], ["نوع السعر", PRICE_TYPE_LABEL[p.priceType]],
    ["المخزون", [p.stockStatus && STOCK_LABEL[p.stockStatus], p.quantity !== null && `${p.quantity} قطعة`].filter(Boolean).join(" · ") || null],
    ["المدن", p.cities.join("، ") || null], ["الضمان", p.warranty], ["شروط البيع", p.saleTerms], ["الاسترجاع والاستبدال", p.returnPolicy],
  ];
  return (
    <article aria-label={p.name} className="space-y-4 rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-ink">{p.name}</h3>
          <p className="text-xs text-muted">
            <Link href={`/admin/suppliers/${p.supplierId}`} className="hover:text-jolt">{p.supplierName}</Link>
            {p.submittedAt && ` · آخر تعديل ${day(p.submittedAt)}`}
          </p>
        </div>
        <ProductStatusBadge status={p.status} />
      </header>
      {p.images.length > 0 && (
        <div className="flex gap-2 overflow-x-auto">
          {/* eslint-disable-next-line @next/next/no-img-element -- public storage URLs, already resized */}
          {p.images.map((src, i) => <img key={src} src={src} alt={`صورة ${i + 1}`} className="size-24 shrink-0 rounded-control object-cover" />)}
        </div>
      )}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {p.basePrice !== null && <span><span className="text-xs text-muted">السعر الأساسي </span><span className={p.partnerPrice !== null ? "text-muted line-through" : "font-semibold"}>{formatSAR(p.basePrice)}</span></span>}
        {p.partnerPrice !== null && <span><span className="text-xs text-muted">سعر المشترك </span><span className="font-bold text-ink">{formatSAR(p.partnerPrice)}</span></span>}
      </div>
      {p.variants.length > 0 && (
        <section aria-label="الخيارات" className="space-y-2">
          <h4 className="text-sm font-semibold text-ink">الخيارات</h4>
          <ul className="divide-y divide-line/70 rounded-control border border-line text-sm">
            {p.variants.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-2.5">
                <span className="font-semibold text-ink">{v.name}</span>
                {v.basePrice !== null && <span className="text-muted line-through">{formatSAR(v.basePrice)}</span>}
                {v.partnerPrice !== null && <span className="font-semibold text-ink">{formatSAR(v.partnerPrice)}</span>}
                {(v.basePrice === null && v.partnerPrice === null) && <span className="text-muted">بسعر المنتج</span>}
                <span className="text-xs text-muted">{[v.stockStatus && STOCK_LABEL[v.stockStatus], v.quantity !== null && `${v.quantity} قطعة`].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <BadgeState benefit={p.benefit} status={p.status} note={p.badgeNote} />
      {p.description && <p className="whitespace-pre-line text-sm text-ink">{p.description}</p>}
      {p.specs.length > 0 && (
        <ul className="text-sm text-ink">{p.specs.map((s) => <li key={s.label}><span className="text-muted">{s.label}: </span>{s.value}</li>)}</ul>
      )}
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line text-ink">{v}</dd></div>
        ))}
      </dl>
      <section aria-label="العروض" className="space-y-2">
        <h4 className="text-sm font-semibold text-ink">العروض</h4>
        {p.offers.length === 0 ? <p className="text-sm text-muted">لا عروض.</p> : (
          <ul className="divide-y divide-line/70 rounded-control border border-line">
            {p.offers.map((o) => {
              const ended = o.endsAt !== null && o.endsAt < now;
              return (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm">
                  <span>
                    <span className="font-semibold text-ink">{offerText(o)}</span>
                    <span className="block text-xs text-muted">{`من ${day(o.startsAt)}${o.endsAt ? ` إلى ${day(o.endsAt)}` : ""}`}</span>
                    {o.adminFlag && o.adminNote && <span className="block text-xs text-red-700">{o.adminNote}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    {ended ? <Badge tone="gray">منتهٍ</Badge> : o.adminFlag ? <Badge tone="red">أوقفته الإدارة</Badge> : o.active ? <Badge tone="green">فعّال</Badge> : <Badge tone="gray">أوقفه المورد</Badge>}
                    {o.adminFlag
                      ? <ActionDialog label="إعادة العرض" title="إعادة العرض للظهور؟" fields={{ id: o.id, flag: "false" }} action={actions.flag} variant="outline" />
                      : !ended && <ActionDialog label="إيقاف العرض" title={`إيقاف «${offerText(o)}»؟`} description="لا يُحسب العرض في الشارة ويرى المورد ملاحظتك."
                          fields={{ id: o.id, flag: "true" }} action={actions.flag} note={NOTE} confirm="إيقاف العرض" variant="danger" />}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <footer className="flex flex-wrap gap-2 border-t border-line/70 pt-4">
        {p.status === "pending_review" && (
          <>
            <ActionDialog label="نشر المنتج" title={`نشر «${p.name}»؟`} description="يظهر المنتج للمشتركين فوراً." fields={{ id: p.id, decision: "approve" }} action={actions.review} confirm="نشر" />
            <ActionDialog label="رفض" title={`رفض «${p.name}»؟`} description="يعود المنتج للمورد مع ملاحظتك ليعدّله." fields={{ id: p.id, decision: "reject" }}
              action={actions.review} note={NOTE} confirm="إعادة للمورد" variant="outline" />
          </>
        )}
        {(p.status === "published" || p.status === "hidden" || p.status === "pending_review") && (
          <ActionDialog label="إيقاف المنتج" title={`إيقاف «${p.name}»؟`} description="يختفي المنتج ولا يستطيع المورد إعادته." fields={{ id: p.id, decision: "suspend" }}
            action={actions.review} note={NOTE} confirm="إيقاف" variant="danger" />
        )}
        {p.status === "suspended" && (
          <ActionDialog label="إعادة النشر" title={`إعادة نشر «${p.name}»؟`} fields={{ id: p.id, decision: "reinstate" }} action={actions.review} confirm="إعادة النشر" />
        )}
        {p.badgeBlocked
          ? <ActionDialog label="إعادة الشارة" title="إعادة شارة شريك Jolt؟" fields={{ id: p.id, blocked: "false" }} action={actions.badge} variant="outline" />
          : <ActionDialog label="إيقاف الشارة" title="إيقاف شارة شريك Jolt لهذا المنتج؟" description="يبقى المنتج منشوراً بلا شارة ولا توفير معروض."
              fields={{ id: p.id, blocked: "true" }} action={actions.badge} note={NOTE} confirm="إيقاف الشارة" variant="danger" />}
      </footer>
    </article>
  );
}
