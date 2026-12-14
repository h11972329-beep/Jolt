import Link from "next/link";
import { BadgeCheck, Package } from "lucide-react";
import { formatSAR } from "@/lib/money";
import { ProductStatusBadge } from "@/components/supplier/product-status";
import type { ProductRow as Row } from "@/lib/supplier/products.server";

export function ProductRow({ p, category, views }: { p: Row; category: string | null; views?: number }) {
  const badge = p.benefit?.badge && !p.benefit.blocked && p.status === "published";
  return (
    <li>
      <Link href={`/supplier/products/${p.id}`} className="flex items-center gap-3 rounded-card border border-line/70 bg-white p-3 shadow-soft hover:border-jolt">
        {p.coverUrl
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized
          ? <img src={p.coverUrl} alt="" className="size-16 shrink-0 rounded-control object-cover" />
          : <span className="flex size-16 shrink-0 items-center justify-center rounded-control bg-ink/5 text-muted"><Package aria-hidden /></span>}
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block truncate font-semibold text-ink">{p.name}</span>
          <span className="block text-xs text-muted">{category ?? "بدون قسم"}{views !== undefined && ` · المشاهدات (30 يوماً): ${views}`}</span>
          <span className="flex flex-wrap items-center gap-2 text-sm">
            {p.basePrice !== null && <span className={p.partnerPrice !== null ? "text-muted line-through" : "text-ink"}>{formatSAR(p.basePrice)}</span>}
            {p.partnerPrice !== null && <span className="font-semibold text-ink">{formatSAR(p.partnerPrice)}</span>}
            {badge && <span className="inline-flex items-center gap-1 text-xs font-semibold text-success"><BadgeCheck className="size-3.5" aria-hidden /> سعر شريك Jolt</span>}
          </span>
        </span>
        <ProductStatusBadge status={p.status} />
      </Link>
    </li>
  );
}
