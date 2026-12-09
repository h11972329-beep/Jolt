import { Clock, Lock, Send, Wallet } from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";
import { formatSAR } from "@/lib/money";

export type BalanceFigures = { pending: number; available: number; frozen: number; inPayouts: number };

/** What the beneficiary has earned, split by when it can be paid out. */
export function BalanceCards({ balance }: { balance: BalanceFigures }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="متاح للتحويل" value={formatSAR(Math.max(balance.available, 0))} icon={Wallet} />
        <StatCard label="قيد الانتظار" value={formatSAR(balance.pending)} icon={Clock} />
        <StatCard label="مجمّد" value={formatSAR(balance.frozen)} icon={Lock} />
        {balance.inPayouts > 0 && <StatCard label="قيد التحويل" value={formatSAR(balance.inPayouts)} icon={Send} />}
      </div>
      {balance.available < 0 && (
        <p className="text-sm text-danger">عليك مبلغ {formatSAR(-balance.available)} يُخصم من أرباحك القادمة.</p>
      )}
      <p className="text-sm text-muted">
        تصبح الأرباح متاحة بعد 3 أيام من اكتمال الحجز أو الطلب، وتُحوَّل أسبوعياً إلى حسابك البنكي الموثّق.
        المبالغ المجمّدة مرتبطة باعتراض على دفعة وتُحسم بعد مراجعته.
      </p>
    </div>
  );
}
