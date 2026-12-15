import { AlarmClock, Flag, Handshake, MessageCircle, MessageSquareWarning, ShoppingBag } from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";
import type { PartnerCounts } from "@/lib/oversight/oversight";

export function PartnerCounters({ counts: c }: { counts: PartnerCounts }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatCard label="طلبات مفتوحة" value={String(c.openOrders)} icon={ShoppingBag} />
      <StatCard label="متأخرة أكثر من 48 ساعة" value={String(c.staleOrders)} icon={AlarmClock} className={c.staleOrders > 0 ? "border-amber-300" : undefined} />
      <StatCard label="مفاوضات مفتوحة" value={String(c.openNegotiations)} icon={Handshake} />
      <StatCard label="استفسارات مفتوحة" value={String(c.openInquiries)} icon={MessageCircle} />
      <StatCard label="شكاوى مفتوحة" value={String(c.openComplaints)} icon={MessageSquareWarning} />
      <StatCard label="بلاغات بانتظار المراجعة" value={String(c.openReports)} icon={Flag} />
    </div>
  );
}
