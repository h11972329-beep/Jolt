import { BadgeCheck, BadgeX } from "lucide-react";
import { formatSAR } from "@/lib/money";
import type { Benefit, ProductStatus } from "@/lib/supplier/products.server";

/** Whether the «سعر شريك Jolt» badge shows for this product, and why not. */
export function BadgeState({ benefit, status, note }: { benefit: Benefit | null; status: ProductStatus | string; note: string | null }) {
  if (!benefit) return null;
  let text: string;
  let on = false;
  if (benefit.blocked) text = `أوقف فريق Jolt الشارة: ${note ?? ""}`.trim();
  else if (benefit.expired) text = "انتهت صلاحية الأسعار والعروض";
  else if (!benefit.badge) text = "لا شارة: لا يوجد سعر أقل للمشترك أو عرض فعّال";
  else if (status !== "published") text = "ستظهر شارة شريك Jolt بعد النشر";
  else { text = "شارة شريك Jolt فعّالة"; on = true; }
  const saving = benefit.badge && !benefit.blocked && benefit.saving_amount
    ? `${benefit.up_to ? "وفّر حتى" : "وفّر"} ${formatSAR(benefit.saving_amount)}${benefit.saving_pct ? ` (${benefit.saving_pct}%)` : ""}` : null;
  const Icon = on ? BadgeCheck : BadgeX;
  return (
    <div className="space-y-1 text-sm">
      <p className={`flex items-center gap-1.5 font-semibold ${on ? "text-success" : "text-muted"}`}><Icon className="size-4" aria-hidden /><span>{text}</span></p>
      {saving && <p className="text-ink">{saving}</p>}
      {benefit.badge && !benefit.blocked && benefit.quantity && (
        <p className="text-ink">{`وفّر ${formatSAR(benefit.quantity.saving_amount)} للقطعة عند شراء ${benefit.quantity.min_qty} فأكثر`}</p>
      )}
      {benefit.badge && !benefit.blocked && benefit.labels.length > 0 && <p className="text-ink">{benefit.labels.join(" · ")}</p>}
    </div>
  );
}
