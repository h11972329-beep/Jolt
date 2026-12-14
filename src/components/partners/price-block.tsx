import { formatSAR } from "@/lib/money";
import type { PriceType } from "@/lib/supplier/product-schemas";

/** The subscriber price as the price type says, with the base price struck through only when the saving is real. */
export function PriceBlock({ sub, base, strike, priceType, negotiable, size = "md" }: {
  sub: number | null; base: number | null; strike: boolean; priceType: PriceType; negotiable: boolean; size?: "md" | "lg";
}) {
  const big = size === "lg" ? "text-2xl" : "text-lg";
  return (
    <div className="space-y-1">
      {sub === null ? (
        <p className={`${big} font-bold text-ink`}>السعر عند الاستفسار</p>
      ) : (
        <p className="flex flex-wrap items-baseline gap-2">
          <span className={`${big} font-bold text-ink`}>{priceType === "from" ? `يبدأ من ${formatSAR(sub)}` : formatSAR(sub)}</span>
          {strike && base !== null && <s className="text-sm text-muted">{formatSAR(base)}</s>}
        </p>
      )}
      {negotiable && <p className="text-xs font-semibold text-jolt">قابل للتفاوض</p>}
    </div>
  );
}
