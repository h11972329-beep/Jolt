import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, MapPin, Navigation, Phone } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadProviderOrder } from "@/lib/orders/data.server";
import { formatSAR } from "@/lib/money";
import { providerMoney } from "@/lib/orders/provider-money";
import { formatDateAr } from "@/lib/dates";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Countdown } from "@/components/orders/countdown";
import { LiveRefresh } from "@/components/orders/live-refresh";
import { MessageThread } from "@/components/orders/message-thread";
import { OrderActions } from "@/components/provider/order-actions";
import { sendProviderMessage } from "../actions";
import type { OrderStatus } from "@/lib/status";
import { formatDuration } from "@/lib/duration";
import { loadProviderOrderDeposit } from "@/lib/payments/service-deposit.server";
import { DEPOSIT_STATUS_LABEL } from "@/lib/payments/service-deposit";

export const metadata: Metadata = { title: "تفاصيل الطلب" };

const OPEN: OrderStatus[] = ["awaiting_provider", "accepted", "on_the_way", "arrived"];
const CALLABLE: OrderStatus[] = ["accepted", "on_the_way", "arrived"];
const clock = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" });
const card = "rounded-card border border-line/70 bg-white p-5 shadow-soft";

export default async function ProviderOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("provider");
  const { id } = await params;
  const o = await loadProviderOrder(id);
  if (!o) notFound();
  const pr = o.property;
  const at = pr?.lat != null && pr?.lng != null ? `${pr.lat},${pr.lng}` : null;
  const money = providerMoney(o);
  const deposit = await loadProviderOrderDeposit(o.id);
  const paidToJolt = deposit && deposit.receipt && ["received", "release_due", "released", "refund_requested"].includes(deposit.status);
  const open = OPEN.includes(o.status);
  return (
    <div className="space-y-4">
      {open && <LiveRefresh />}
      <Link href="/provider/orders" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowRight className="size-4" aria-hidden /> الطلبات</Link>
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-ink">{o.service_name}</h1>
            <p className="text-sm text-muted" dir="ltr">{o.reference}</p>
          </div>
          <StatusBadge kind="order" status={o.status} />
        </div>
        {o.status === "awaiting_provider" && o.respond_by && (
          <p className="mt-3 flex items-center justify-between rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>المهلة المتبقية للرد</span>
            <Countdown until={o.respond_by} expiredLabel="انتهت المهلة" className="font-bold" />
          </p>
        )}
        <dl className="mt-3 divide-y divide-line/70 text-sm">
          <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الموعد</dt><dd className="text-end text-ink">{formatDateAr(o.scheduled_at)} · {clock.format(new Date(o.scheduled_at))}</dd></div>
          {o.eta_minutes && <div className="flex justify-between gap-4 py-2"><dt className="text-muted">زمن الوصول المقدر</dt><dd className="text-ink">{formatDuration(o.eta_minutes)}</dd></div>}
          <div className="flex justify-between gap-4 py-2"><dt className="text-muted">العميل</dt><dd className="text-ink">{o.guest_name}</dd></div>
        </dl>
        <div className="mt-4"><OrderActions orderId={o.id} status={o.status} completeNote={money.completeNote} /></div>
      </section>

      <section aria-labelledby="loc-h" className={card}>
        <h2 id="loc-h" className="font-bold text-ink">{pr?.name ?? "الشاليه"}</h2>
        {pr?.address && <p className="mt-1 flex items-start gap-1.5 text-sm text-muted"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {pr.address}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {at && <a href={`https://www.google.com/maps?q=${at}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}><Navigation aria-hidden /> خرائط Google</a>}
          {at && <a href={`https://maps.apple.com/?q=${at}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}><Navigation aria-hidden /> خرائط Apple</a>}
          {CALLABLE.includes(o.status) && <a href={`tel:${o.guest_phone}`} className={buttonVariants({ variant: "outline", size: "sm" })}><Phone aria-hidden /> اتصل بالعميل</a>}
        </div>
      </section>

      <section aria-labelledby="money-h" className={card}>
        <h2 id="money-h" className="font-bold text-ink">المبلغ</h2>
        <dl className="mt-3 divide-y divide-line/70 text-sm">
          {money.rows.map((r) => (
            <div key={r.label} className="flex justify-between gap-4 py-2">
              <dt className={r.strong ? "text-ink" : "text-muted"}>{r.label}</dt>
              <dd className={r.strong ? "font-bold text-ink" : "text-ink"}>{formatSAR(r.amount)}</dd>
            </div>
          ))}
        </dl>
        {deposit && (
          <div className="mt-3 space-y-1 rounded-control bg-jolt-50 px-3 py-2 text-sm text-ink">
            <p className="flex justify-between gap-4"><span>عربون عبر Jolt ({DEPOSIT_STATUS_LABEL[deposit.status]}{deposit.confirmed ? "، مؤكد" : ""})</span><span className="font-bold">{formatSAR(deposit.amount)}</span></p>
            {paidToJolt
              ? <p className="flex justify-between gap-4"><span>حصّل من العميل كاش</span><span className="font-bold">{formatSAR(Math.max(0, o.total - deposit.amount))}</span></p>
              : deposit.status === "awaiting_receipt" && <p className="text-muted">لم يرفع العميل إيصال العربون بعد، فحصّل المبلغ كاملاً إن لم يصل.</p>}
            <p className="text-xs text-muted">تحوّل لك Jolt العربون مع مستحقاتك بعد إتمام الخدمة. إن تأخرت أكثر من ساعة عن الموعد قد يُعاد للعميل.</p>
          </div>
        )}
      </section>

      <section aria-labelledby="msg-h" className={card}>
        <h2 id="msg-h" className="font-bold text-ink">المراسلة مع العميل</h2>
        <div className="mt-3"><MessageThread messages={o.messages} me="provider" send={sendProviderMessage.bind(null, o.id)} closed={!open} /></div>
      </section>
    </div>
  );
}
