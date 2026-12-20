import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, MessageCircle, Phone } from "lucide-react";
import { loadTracking } from "@/lib/booking/tracking.server";
import { loadDeposit } from "@/lib/payments/deposit.server";
import { DepositCard } from "@/components/payments/deposit-card";
import { formatClock, formatStayRange, nightsLabel, policyLines } from "@/lib/booking/stay";
import { formatDateAr } from "@/lib/dates";
import { formatSAR } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CopyReference } from "@/components/booking/copy-reference";
import { loadPublicProperty } from "@/lib/booking/public.server";
import { loadBookingOrders, loadGuestServices } from "@/lib/orders/data.server";
import { todayRiyadh } from "@/lib/calendar/month";
import { orderWindow } from "@/lib/orders/time";
import { ServiceMenu } from "@/components/orders/service-menu";
import { ServiceDepositNotice } from "@/components/payments/service-deposit-notice";
import { loadServiceDeposits } from "@/lib/payments/service-deposit.server";
import { PaymentCard } from "@/components/payments/payment-card";
import { CancelBooking } from "@/components/payments/cancel-booking";
import { loadCancelPreview, loadPaymentSummary } from "@/lib/payments/guest.server";
import { refreshTarget } from "@/lib/payments/service.server";
import { bookingPayMode, joltBank, paymentsAvailable } from "@/lib/payments/available";
import { TransferCard, type TransferStage } from "@/components/payments/transfer-card";
import { RefundIbanForm } from "@/components/payments/refund-iban-form";
import { paidToOwnerNote, receiptUploadOpen } from "@/lib/payments/transfer";
import { applyTransferWindows, openBankTransfer } from "@/lib/payments/bank-transfer.server";
import type { PaymentSummary } from "@/lib/payments/copy";
import type { Tracking } from "@/lib/booking/tracking.server";
import { cancelBooking, fileGuestComplaint, payBooking, placeBookingOrder, saveRefundIban, uploadReceipt, uploadDepositReceipt } from "./actions";
import { GuestSupport } from "@/components/support/guest-support";
import { loadGuestComplaints } from "@/lib/support/support.server";

export const metadata: Metadata = { title: "متابعة الحجز", robots: { index: false, follow: false }, referrer: "no-referrer" };

const NEXT: Partial<Record<string, string>> = {
  pending_payment: "ادفع خلال المهلة لتثبيت حجزك، فالتواريخ محجوزة لك مؤقتاً.",
  pending_approval: "أرسلنا طلبك للمالك، ويصلك رده خلال 24 ساعة. الدفع يتم بالاتفاق معه.",
  confirmed: "حجزك مؤكد. تواصل مع المالك لترتيب الدفع وتفاصيل الوصول.",
  rejected: "اعتذر المالك عن هذا الطلب. يمكنك اختيار تواريخ أخرى.",
  cancelled: "أُلغي هذا الحجز.",
  expired: "انتهت المهلة، وتحررت التواريخ.",
  completed: "نتمنى أنك استمتعت بإقامتك.",
};
// When the guest paid online, the owner's money is settled by Jolt: no «الدفع بالاتفاق».
const NEXT_PAID: Partial<Record<string, string>> = {
  pending_approval: "دفعت المبلغ، وأرسلنا طلبك للمالك ويصلك رده خلال 24 ساعة. إن اعتذر أو لم يرد يُعاد المبلغ كاملاً.",
  confirmed: "حجزك مؤكد ومدفوع. تواصل مع المالك لتفاصيل الوصول.",
};

// Paid by bank transfer: the owner confirms within 25 minutes, the money is checked by Jolt.
const NEXT_TRANSFER: Partial<Record<string, string>> = {
  pending_payment: "حوّل المبلغ وارفع الإيصال خلال المهلة لتثبيت حجزك، فالتواريخ محجوزة لك مؤقتاً.",
  pending_approval: "تم استلام طلب الحجز، وأرسلناه للمالك ليؤكده.",
  confirmed: "تم الحجز. تواصل مع المالك لتفاصيل الوصول.",
  rejected: "اعتذر المالك عن هذا الحجز، ويُعاد لك المبلغ كاملاً بعد التحقق من التحويل.",
  cancelled: "أُلغي هذا الحجز.",
};

function nextLine(t: Tracking, payment: PaymentSummary | null, transfer: boolean): string | undefined {
  if (transfer) return NEXT_TRANSFER[t.status] ?? NEXT[t.status];
  return (payment?.status === "paid" && NEXT_PAID[t.status]) || NEXT[t.status];
}

function transferStage(t: Tracking): TransferStage {
  if (t.status === "pending_payment") return "awaiting_receipt";
  if (t.status === "pending_approval") return "awaiting_owner";
  if (t.status === "confirmed" || t.status === "completed") return "confirmed";
  if (t.status === "expired") return "expired";
  return "closed";
}

type PageProps = { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string }> };

export default async function TrackingPage({ params, searchParams }: PageProps) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  await refreshTarget("booking", token);
  await applyTransferWindows();
  let t = await loadTracking(token);
  // A transfer booking whose transfer was never opened (it failed when the booking was made): open it now.
  if (t?.status === "pending_payment" && !t.payment_gateway && (await bookingPayMode()) === "bank_transfer"
      && !("error" in (await openBankTransfer(token)))) {
    t = await loadTracking(token);
  }
  if (!t) notFound();
  const payment = await loadPaymentSummary(token);
  const transfer = t.payment_gateway === "bank_transfer"
    || (t.status === "pending_payment" && (await bookingPayMode()) === "bank_transfer");
  const canPay = !transfer && t.status === "pending_payment" && (await paymentsAvailable());
  const showPayment = !transfer && (!!payment || t.status === "pending_payment");
  const stage = transfer ? transferStage(t) : null;
  const canUpload = transfer && receiptUploadOpen(t, payment?.status ?? null);
  const cancellable = payment?.status === "paid" || (transfer && payment?.status === "receipt_review" && !t.transfer_late);
  const cancelPreview = t.status === "confirmed" && cancellable ? await loadCancelPreview(token) : null;
  const p = t.property;
  const isPeriod = t.nights === 0;
  const stay = isPeriod
    ? `${formatDateAr(t.check_in.slice(0, 10))} · ${formatClock(t.check_in.slice(11))} – ${formatClock(t.check_out.slice(11))}`
    : `${formatStayRange(t.check_in.slice(0, 10), t.check_out.slice(0, 10))} · ${nightsLabel(t.nights)}`;
  const rules = policyLines(t.cancellation_rules);
  const extras = t.status === "confirmed" ? await loadExtras(token, p.slug, t.check_in.slice(0, 10), t.check_out.slice(0, 10)) : null;
  const onlineOrders = extras ? await paymentsAvailable() : false;
  const [complaints, deposit] = await Promise.all([loadGuestComplaints(token), loadDeposit(token)]);
  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 py-6">
      <section className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-ink">متابعة الحجز</h1>
          {t.status === "pending_approval"
            ? <Badge tone="amber">{transfer ? "بانتظار تأكيد المالك" : "بانتظار موافقة المالك"}</Badge>
            : <StatusBadge kind="booking" status={t.status} />}
        </div>
        {sp.paid === "1" && (payment?.status === "paid"
          ? <p role="status" className="mt-3 rounded-control bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900">تم الدفع بنجاح، شكراً لك.</p>
          : t.status === "pending_payment" && <p role="status" className="mt-3 rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">لم يكتمل الدفع بعد. إن دفعت للتو فقد يتأخر التأكيد قليلاً، حدّث الصفحة بعد دقيقة.</p>)}
        <p className="mt-3 text-sm text-ink/90">{nextLine(t, payment, transfer)}</p>
        {t.owner_note && <p className="mt-2 rounded-control bg-canvas px-3 py-2 text-sm text-ink">{transfer ? "سبب المالك" : "ملاحظة المالك"}: {t.owner_note}</p>}
        <CopyReference reference={t.reference} />
      </section>

      <section aria-labelledby="stay-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <h2 id="stay-h" className="font-bold text-ink"><Link href={`/c/${p.slug}`} className="hover:underline">{p.name}</Link></h2>
        <dl className="mt-3 divide-y divide-line/70 text-sm">
          <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">الإقامة</dt><dd className="text-end text-ink">{stay}</dd></div>
          {!isPeriod && <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">الدخول · الخروج</dt><dd className="text-ink">{formatClock(t.check_in.slice(11))} · {formatClock(t.check_out.slice(11))}</dd></div>}
          {t.guest_name && <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">باسم</dt><dd className="text-ink">{t.guest_name}{t.guests_count ? ` · ${t.guests_count} ضيوف` : ""}</dd></div>}
          <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted">المبلغ</dt><dd className="font-bold text-ink">{formatSAR(Number(t.total))}</dd></div>
        </dl>
        {paidToOwnerNote({ showPayment, transfer }) && <p className="mt-2 text-xs text-muted">المبلغ المتفق عليه يُدفع للمالك مباشرة.</p>}
        {p.lat !== null && p.lng !== null && (
          <a href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-jolt hover:underline">
            <MapPin className="size-4" aria-hidden /> {p.address ?? "الموقع على الخريطة"}
          </a>
        )}
      </section>

      {showPayment && (
        <PaymentCard amount={Number(t.total)} payment={payment}
          holdUntil={t.status === "pending_payment" ? t.hold_expires_at : null}
          pay={canPay ? payBooking.bind(null, token) : undefined} />
      )}
      {stage && (
        <TransferCard bank={stage === "awaiting_receipt" ? joltBank() : null} amount={Number(t.total)} reference={t.reference}
          stage={stage} holdUntil={t.hold_expires_at} respondBy={t.owner_respond_by ?? null} late={!!t.transfer_late}
          payment={payment} upload={canUpload ? uploadReceipt.bind(null, token) : undefined} />
      )}
      {(deposit?.method === "deposit" || deposit?.method === "transfer") && <DepositCard d={deposit} upload={uploadDepositReceipt.bind(null, token)} />}
      {transfer && t.refund_iban_needed && <RefundIbanForm save={saveRefundIban.bind(null, token)} />}
      {cancelPreview && <CancelBooking preview={cancelPreview} cancel={cancelBooking.bind(null, token)} />}

      {extras && (extras.orders.length > 0 || extras.services.length > 0) && (
        <section aria-labelledby="extras-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
          <h2 id="extras-h" className="font-bold text-ink">الخدمات الإضافية</h2>
          {extras.orders.length > 0 && (
            <ul className="mt-3 divide-y divide-line/70 text-sm">
              {extras.orders.map((o) => (
                <li key={o.reference}>
                  <Link href={`/o/${o.tracking_token}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-canvas">
                    <span className="min-w-0"><span className="block font-semibold text-ink">{o.service_name}</span>
                      <span className="text-xs text-muted">{formatSAR(Number(o.total))}</span></span>
                    <StatusBadge kind="order" status={o.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {extras.services.length > 0 && (
            <div className="mt-4 space-y-3">
              <ServiceDepositNotice items={extras.depositItems} />
              <ServiceMenu services={extras.services} mode="booking" today={extras.today} dateMin={extras.dateMin} dateMax={extras.dateMax}
                onlineAvailable={onlineOrders}
                place={placeBookingOrder.bind(null, token)} />
            </div>
          )}
        </section>
      )}

      {t.owner_phone && (
        <section aria-labelledby="contact-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
          <h2 id="contact-h" className="font-bold text-ink">تواصل مع المالك</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={`tel:${t.owner_phone}`} className={buttonVariants({ variant: "outline" })}><Phone aria-hidden /> اتصل بالمالك</a>
            <a href={`https://wa.me/966${t.owner_phone.slice(1)}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "success" })}>
              <MessageCircle aria-hidden /> واتساب
            </a>
          </div>
        </section>
      )}

      {rules.length > 0 && (
        <section aria-labelledby="pol-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
          <h2 id="pol-h" className="font-bold text-ink">سياسة الإلغاء</h2>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-ink/90">{rules.map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      )}
      <GuestSupport rows={complaints} submit={fileGuestComplaint.bind(null, token)} />
      <p className="text-center text-xs text-muted">احفظ هذا الرابط لمتابعة حجزك.</p>
    </main>
  );
}

/** The booking's orders and what can still be ordered during the stay (from today until check-out). */
async function loadExtras(token: string, slug: string, checkIn: string, checkOut: string) {
  const prop = await loadPublicProperty(slug);
  const [orders, services, deposits] = await Promise.all([loadBookingOrders(token), prop ? loadGuestServices(prop.id) : Promise.resolve([]),
    prop ? loadServiceDeposits(prop.id) : Promise.resolve(new Map<string, number>())]);
  const today = todayRiyadh();
  const window = orderWindow(today, checkIn, checkOut);
  const depositItems = services.filter((sv) => deposits.has(sv.service_id)).map((sv) => ({ name: sv.name, amount: deposits.get(sv.service_id)! }));
  return { orders, services: window ? services : [], depositItems: window ? depositItems : [], today, dateMin: window?.dateMin ?? today, dateMax: window?.dateMax ?? today };
}
