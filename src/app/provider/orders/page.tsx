import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadProviderOrders, type ProviderTab } from "@/lib/orders/data.server";
import { formatSAR } from "@/lib/money";
import { formatDateAr } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Countdown } from "@/components/orders/countdown";
import { LiveRefresh } from "@/components/orders/live-refresh";

export const metadata: Metadata = { title: "الطلبات" };

const TABS: { key: ProviderTab; label: string; empty: string }[] = [
  { key: "new", label: "جديدة", empty: "لا توجد طلبات تنتظر ردك." },
  { key: "active", label: "الجارية", empty: "لا توجد طلبات جارية." },
  { key: "done", label: "المكتملة", empty: "لم تكتمل طلبات بعد." },
  { key: "closed", label: "الملغاة", empty: "لا توجد طلبات ملغاة." },
];
const clock = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" });

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("provider");
  const { tab: raw } = await searchParams;
  const tab = TABS.find((t) => t.key === raw) ?? TABS[0];
  const rows = await loadProviderOrders(tab.key);
  return (
    <div className="space-y-5">
      <LiveRefresh />
      <h1 className="text-2xl font-bold text-ink">الطلبات</h1>
      <nav aria-label="حالة الطلبات" className="flex gap-1 overflow-x-auto rounded-control bg-ink/5 p-1">
        {TABS.map((t) => (
          <Link key={t.key} href={`/provider/orders?tab=${t.key}`} aria-current={t.key === tab.key ? "page" : undefined}
            className={cn("flex-1 whitespace-nowrap rounded-control px-3 py-2 text-center text-sm font-semibold",
              t.key === tab.key ? "bg-white text-ink shadow-soft" : "text-muted hover:text-ink")}>
            {t.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title={tab.label} description={tab.empty} />
      ) : (
        <ul className="space-y-3">
          {rows.map((o) => (
            <li key={o.id}>
              <Link href={`/provider/orders/${o.id}`} className="block rounded-card border border-line/70 bg-white p-4 shadow-soft hover:border-jolt/40">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-ink">{o.service_name}</p>
                    <p className="truncate text-sm text-muted">{o.property_name}</p>
                  </div>
                  <StatusBadge kind="order" status={o.status} />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-muted">{formatDateAr(o.scheduled_at)} · {clock.format(new Date(o.scheduled_at))}</span>
                  <span className="font-semibold text-ink">{formatSAR(o.total)}</span>
                </div>
                {o.status === "awaiting_provider" && o.respond_by && (
                  <p className="mt-2 flex items-center justify-between rounded-control bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
                    <span>المهلة المتبقية للرد</span>
                    <Countdown until={o.respond_by} expiredLabel="انتهت المهلة" className="font-bold" />
                  </p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
