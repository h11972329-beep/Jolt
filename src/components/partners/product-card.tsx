import Link from "next/link";
import { BadgeCheck, Package } from "lucide-react";
import { formatSAR } from "@/lib/money";
import { STOCK_LABEL } from "@/lib/supplier/product-schemas";
import type { CatalogueCard } from "@/lib/partners/catalogue";
import { PriceBlock } from "./price-block";
import { OfficialBadge } from "./official-badge";

export function ProductCard({ card, city }: { card: CatalogueCard; city: number }) {
  return (
    <li className="overflow-hidden rounded-card border border-line bg-white shadow-soft">
      <Link href={`/owner/partners/${card.id}?city=${city}`} className="block focus-visible:outline-2 focus-visible:outline-jolt">
        <div className="aspect-[4/3] bg-ink/[0.04]">
          {card.coverUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={card.coverUrl} alt="" className="size-full object-cover" loading="lazy" />
            : <span className="grid size-full place-items-center text-muted"><Package className="size-8" aria-hidden /></span>}
        </div>
        <div className="space-y-2 p-4">
          <h2 className="line-clamp-2 font-semibold text-ink">{card.name}</h2>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted"><span>{card.supplierName}{card.brand ? ` · ${card.brand}` : ""}</span><OfficialBadge /></p>
          <PriceBlock sub={card.subPrice} base={card.basePrice} strike={card.strike} priceType={card.priceType} negotiable={card.negotiable} />
          {card.badge && (
            <div className="space-y-0.5">
              <p className="flex items-center gap-1 text-xs font-bold text-success"><BadgeCheck className="size-4" aria-hidden /><span>سعر شريك Jolt</span></p>
              {card.savingText && <p className="text-xs text-ink">{card.savingText}</p>}
            </div>
          )}
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
            {card.stock && <span>{STOCK_LABEL[card.stock]}</span>}
            {card.freeDelivery ? <span className="font-semibold text-success">توصيل مجاني</span>
              : card.deliveryFee !== null ? <span>{card.deliveryFee === 0 ? "التوصيل مجاني" : `التوصيل ${formatSAR(card.deliveryFee)}`}</span>
              : <span>بدون توصيل لهذه المدينة</span>}
          </p>
        </div>
      </Link>
    </li>
  );
}
