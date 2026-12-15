import { CheckCircle2, MessageSquareWarning, Package, Star, Timer, XCircle } from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";
import type { Performance } from "@/lib/oversight/oversight";

const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const minutes = (v: number | null) => (v === null ? "—" : v < 60 ? `${v} دقيقة` : `${Math.round(v / 6) / 10} ساعة`);

/** A supplier's figures from its own records: orders, completion, its cancellations, reply time, rating, complaints. */
export function PerformanceCards({ p }: { p: Performance }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatCard label="طلبات الشراء" value={String(p.orders)} icon={Package} />
      <StatCard label="نسبة الإكمال" value={pct(p.completedPct)} icon={CheckCircle2} />
      <StatCard label="إلغاء من المورد" value={pct(p.supplierCancelPct)} icon={XCircle} />
      <StatCard label="متوسط زمن الرد" value={minutes(p.replyMinutes)} icon={Timer} />
      <StatCard label="التقييم" value={p.rating.count >= 3 && p.rating.avg !== null ? `${p.rating.avg.toFixed(1)} من 5` : `${p.rating.count} تقييم`} icon={Star} />
      <StatCard label="الشكاوى المفتوحة" value={`${p.complaintsOpen} من ${p.complaintsTotal}`} icon={MessageSquareWarning} />
    </div>
  );
}
