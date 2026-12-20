import Link from "next/link";
import { CreditCard } from "lucide-react";

/** A chalet whose owner has not chosen payment methods yet: guests then see cash on arrival only. */
export function PaySetupCard({ property }: { property: { id: string; name: string } | null }) {
  if (!property) return null;
  return (
    <Link href={`/owner/payments?p=${encodeURIComponent(property.id)}`}
      className="flex items-center gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-ink hover:border-amber-300">
      <CreditCard className="size-5 shrink-0 text-amber-600" aria-hidden />
      <span><span className="block font-semibold">اضبط طرق الدفع لـ{property.name}</span>
        <span className="block text-sm text-muted">ضيوفك يرون الآن «الدفع عند الوصول» فقط. فعّل التحويل الكامل أو العربون لحسابك ليتأكد الحجز فور رفع الإيصال.</span></span>
    </Link>
  );
}
