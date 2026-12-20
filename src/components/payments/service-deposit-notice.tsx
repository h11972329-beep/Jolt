import { ShieldCheck } from "lucide-react";
import { formatSAR } from "@/lib/money";

/** Before ordering: which services ask for a deposit to Jolt, and that Jolt refunds it when the provider fails. */
export function ServiceDepositNotice({ items }: { items: { name: string; amount: number }[] }) {
  if (items.length === 0) return null;
  return (
    <aside className="flex gap-2 rounded-card border border-jolt/20 bg-jolt-50 p-4 text-sm text-ink">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-jolt" aria-hidden />
      <div className="space-y-1">
        <p className="font-semibold">خدمات تطلب عربوناً يُحوَّل إلى حساب Jolt بعد الطلب، والباقي كاش عند الوصول:</p>
        <ul className="list-inside list-disc">
          {items.map((i) => <li key={i.name}>{i.name}: {formatSAR(i.amount)}</li>)}
        </ul>
        <p className="text-muted">تعيد Jolt العربون إن اعتذر مقدم الخدمة أو تأخر أكثر من ساعة عن الموعد.</p>
      </div>
    </aside>
  );
}
