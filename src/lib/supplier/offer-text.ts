import { formatSAR } from "@/lib/money";
import { OFFER_LABEL, type OfferKind } from "@/lib/supplier/product-schemas";

type OfferLike = { kind: OfferKind; value: number | null; valueKind: "percent" | "amount" | null; minQty: number | null };

/** One offer in Arabic, e.g. «خصم 10%» or «عند شراء 5 فأكثر: خصم 50 ر.س للقطعة». */
export function offerText(o: OfferLike): string {
  switch (o.kind) {
    case "percent": return `خصم ${o.value}%`;
    case "amount": return `خصم ${formatSAR(o.value ?? 0)}`;
    case "special_price": return `سعر خاص ${formatSAR(o.value ?? 0)}`;
    case "quantity": return `عند شراء ${o.minQty} فأكثر: خصم ${o.valueKind === "amount" ? formatSAR(o.value ?? 0) : `${o.value}%`} للقطعة`;
    default: return OFFER_LABEL[o.kind];
  }
}
