import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Phone } from "lucide-react";
import { loadOrderByToken } from "@/lib/orders/data.server";
import { etaDeadline } from "@/lib/orders/time";
import { formatSAR } from "@/lib/money";
import { formatDateAr } from "@/lib/dates";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { CopyReference } from "@/components/booking/copy-reference";
import { Countdown } from "@/components/orders/countdown";
import { LiveRefresh } from "@/components/orders/live-refresh";
import { MessageThread } from "@/components/orders/message-thread";
import type { OrderStatus } from "@/lib/status";
import { PaymentCard } from "@/components/payments/payment-card";
import { loadPaymentSummary } from "@/lib/payments/guest.server";
import { refreshTarget } from "@/lib/payments/service.server";
import { paymentsAvailable } from "@/lib/payments/available";
import { askDepositRefund, fileGuestComplaint, sendGuestMessage, uploadOrderDeposit } from "./actions";
import { ServiceDepositCard } from "@/components/payments/service-deposit-card";
import { loadOrderDeposit } from "@/lib/payments/service-deposit.server";
import { GuestSupport } from "@/components/support/guest-support";
import { loadGuestComplaints } from "@/lib/support/support.server";
import { payOrder } from "./pay";
import { formatDuration } from "@/lib/duration";

export const metadata: Metadata = { title: "متابعة الطلب", robots: { index: false, follow: false }, referrer: "no-referrer" };

const NEXT: Record<OrderStatus, string> = {
  pending_payment: "ادفع خلال المهلة ليصل طلبك لمقدم الخدمة.",
  awaiting_provider: "أرسلنا طلبك لمقدم الخدمة، وسيرد خلال 15 دقيقة.",
  accepted: "قبل مقدم الخدمة طلبك، وسيبلغك حين ينطلق إليك.",
  on_the_way: "مقدم الخدمة في الطريق إليك.",
  arrived: "وصل مقدم الخدمة إلى الشاليه.",
  completed: "اكتملت الخدمة، نتمنى أنها أسعدتك.",
  rejected: "اعتذر مقدم الخدمة عن هذا الطلب، ويمكنك طلب خدمة أخرى.",
  expired: "انتهت المهلة، فأُلغي الطلب تلقائياً.",
  cancelled: "أُلغي هذا الطلب.",
  refunded: "استُرد مبلغ هذا الطلب.",
};
const OPEN: OrderStatus[] = ["awaiting_provider", "accepted", "on_the_way", "arrived"];
const clock = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" });
const when = (iso: string) => `${formatDateAr(iso)} · ${clock.format(new Date(iso))}`;
const card = "rounded-card border border-line/70 bg-white p-5 shadow-soft";

type PageProps = { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string }> };

export default async function OrderPage({ params, searchParams }: PageProps) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  await refreshTarget("service_order", token);
  const o = await loadOrderByToken(token);
  if (!o) notFound();
  const online = o.payment_method === "online";
  const payment = online ? await loadPaymentSummary(token) : null;
  const canPay = o.status === "pending_payment" && (await paymentsAvailable());
  const eta = etaDeadline(o);
  const open = OPEN.includes(o.status);
  const [complaints, deposit] = await Promise.all([loadGuestComplaints(token), online ? null : loadOrderDeposit(token)]);
  const steps = [
    { label: "أُرسل الطلب", at: o.created_at },
    { label: "قبول الطلب", at: o.accepted_at },
    { label: "في الطريق", at: o.on_the_way_at },
    { label: "وصل", at: o.arrived_at },
    { label: "اكتمل", at: o.completed_at },
  ].filter((s): s is { label: string; at: string } => !!s.at);
  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 py-6">
      {open && <LiveRefresh />}
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-ink">متابعة الطلب</h1>
          <StatusBadge kind="order" status={o.status} />
        </div>
        {sp.paid === "1" && (payment?.status === "paid"
          ? <p role="status" className="mt-3 rounded-control bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900">تم الدفع بنجاح، وأرسلنا طلبك لمقدم الخدمة.</p>
          : o.status === "pending_payment" && <p role="status" className="mt-3 rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">لم يكتمل الدفع بعد. إن دفعت للتو فقد يتأخر التأكيد قليلاً، حدّث الصفحة بعد دقيقة.</p>)}
        <p className="mt-3 text-sm text-ink/90">{NEXT[o.status]}</p>
        {o.status === "awaiting_provider" && o.respond_by && (
          <p className="mt-3 flex items-center justify-between rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>ينتظر رد مقدم الخدمة</span>
            <Countdown until={o.respond_by} expiredLabel="انتهت المهلة" className="font-bold" />
          </p>
        )}
        {o.status === "on_the_way" && eta && (
          <p className="mt-3 flex items-center justify-between rounded-control bg-jolt-50 px-3 py-2 text-sm text-ink">
            <span>الوصول المتوقع</span>
            <Countdown until={eta.toISOString()} expiredLabel="قريباً" className="font-bold" />
          </p>
        )}
        {o.status === "accepted" && o.eta_minutes && <p className="mt-2 text-xs text-muted">زمن الوصول المقدر بعد انطلاقه نحو {formatDuration(o.eta_minutes)}.</p>}
        <CopyReference reference={o.reference} />
      </section>

      <section aria-labelledby="svc-h" className={card}>
        <h2 id="svc-h" className="font-bold text-ink">{o.service.name}</h2>
        <p className="mt-1 text-sm text-muted">
          <Link href={o.booking_token ? `/t/${o.booking_token}` : `/c/${o.property.slug}/services`} className="hover:underline">{o.property.name}</Link>
          {" · "}{when(o.scheduled_at)}
        </p>
        <dl className="mt-3 divide-y divide-line/70 text-sm">
          <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الخدمة</dt><dd className="text-ink">{formatSAR(o.price)}</dd></div>
          <div className="flex justify-between gap-4 py-2"><dt className="text-muted">التوصيل</dt><dd className="text-ink">{formatSAR(o.delivery_fee)}</dd></div>
          <div className="flex justify-between gap-4 py-2"><dt className="text-muted">الإجمالي</dt><dd className="font-bold text-ink">{formatSAR(o.total)}</dd></div>
        </dl>
        <p className="mt-2 text-xs text-muted">{online ? "دفع إلكتروني عبر ميسّر." : deposit ? "عربون يُحوَّل إلى Jolt، والباقي نقداً لمقدم الخدمة عند الوصول." : "يُدفع نقداً لمقدم الخدمة عند الوصول."}</p>
        {steps.length > 1 && (
          <ol className="mt-3 space-y-1 border-t border-line/70 pt-3 text-sm">
            {steps.map((s) => <li key={s.label} className="flex justify-between gap-4"><span className="text-ink">{s.label}</span><span className="text-muted">{clock.format(new Date(s.at))}</span></li>)}
          </ol>
        )}
      </section>

      {online && (
        <PaymentCard amount={o.total} payment={payment} holdUntil={o.status === "pending_payment" ? o.pay_by : null}
          pay={canPay ? payOrder.bind(null, token) : undefined} />
      )}

      {deposit && <ServiceDepositCard d={deposit} upload={uploadOrderDeposit.bind(null, token)} report={askDepositRefund.bind(null, token)} />}

      <section aria-labelledby="msg-h" className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="msg-h" className="font-bold text-ink">المراسلة</h2>
          {o.provider_phone && (
            <a href={`tel:${o.provider_phone}`} className={buttonVariants({ variant: "outline", size: "sm" })}><Phone aria-hidden /> اتصال</a>
          )}
        </div>
        <div className="mt-3">
          <MessageThread messages={o.messages} me="guest" send={sendGuestMessage.bind(null, token)} closed={!open} />
        </div>
      </section>
      <GuestSupport rows={complaints} submit={fileGuestComplaint.bind(null, token)} />
    </main>
  );
}
