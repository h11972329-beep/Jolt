import { Banknote, Building2, CalendarCheck, Inbox, LifeBuoy, Percent, Sparkles, Store, Users } from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";
import { formatSAR } from "@/lib/money";
import type { DashboardStats } from "@/lib/admin/dashboard";

const SUB: Record<string, string> = { trialing: "تجريبي", active: "نشط", past_due: "متأخر", grace: "مهلة", expired: "منتهٍ", cancelled: "ملغى" };
const num = (v: number) => v.toLocaleString("en-US");

/** The platform at a glance; money counts real payments only (test payments are left out by the database). */
export function DashboardStatsGrid({ s }: { s: DashboardStats }) {
  const subs = Object.entries(s.subscriptions);
  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard label="المحصّل" value={formatSAR(s.collected)} icon={Banknote} />
        <StatCard label="عمولات المنصة" value={formatSAR(s.platformEarnings)} icon={Percent} />
        <StatCard label="شكاوى مفتوحة" value={num(s.complaintsOpen)} icon={LifeBuoy} />
        <StatCard label="الملاك" value={num(s.owners)} icon={Users} />
        <StatCard label="مقدمو الخدمات" value={num(s.providers)} icon={Store} />
        <StatCard label="استفسارات جديدة" value={num(s.inquiriesNew)} icon={Inbox} />
        <StatCard label="الشاليهات النشطة" value={num(s.properties.active)} icon={Building2} />
        <StatCard label="حجوزات آخر 30 يوماً" value={num(s.bookings30d.total)} icon={CalendarCheck} />
        <StatCard label="طلبات خدمات آخر 30 يوماً" value={num(s.orders30d.total)} icon={Sparkles} />
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        <li>{num(s.properties.bookable)} من {num(s.properties.active)} تستقبل حجوزات</li>
        <li>{num(s.properties.pendingReview)} بانتظار المراجعة · {num(s.properties.suspended)} موقوفة · {num(s.properties.draft)} مسودة</li>
        <li>الحجوزات: {num(s.bookings30d.confirmed)} مؤكدة · {num(s.bookings30d.cancelled)} ملغاة أو مرفوضة</li>
        <li>الطلبات المكتملة: {num(s.orders30d.completed)}</li>
        <li>الاشتراكات: {subs.length ? subs.map(([k, v]) => `${SUB[k] ?? k} ${num(v)}`).join(" · ") : "لا اشتراكات بعد"}</li>
      </ul>
    </div>
  );
}
