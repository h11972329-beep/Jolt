import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, MessageCircle, Phone } from "lucide-react";
import { requireRole } from "@/lib/auth/session.server";
import { loadOwnerBooking } from "@/lib/owner/bookings.server";
import { formatClock, formatStayRange, nightsLabel, policyLines } from "@/lib/booking/stay";
import { formatDateAr } from "@/lib/dates";
import { formatSAR } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { BookingDecision } from "@/components/owner/booking-decision";
import { bookingPaymentLabel } from "@/lib/owner/booking-payment";

export const metadata: Metadata = { title: "تفاصيل الحجز" };

const stamp = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
const wa = (phone: string) => `https://wa.me/966${phone.slice(1)}`;

export default async function BookingDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ p?: string }> }) {
  await requireRole("owner");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const b = await loadOwnerBooking(id);
  if (!b) notFound();
  const back = `/owner/bookings${sp.p ? `?p=${sp.p}` : ""}`;
  const rows: [string, React.ReactNode][] = [
    ["الإقامة", b.periodName
      ? `${formatDateAr(b.checkIn.slice(0, 10))} · ${b.periodName} (${formatClock(b.checkIn.slice(11))} – ${formatClock(b.checkOut.slice(11))})`
      : `${formatStayRange(b.checkIn.slice(0, 10), b.checkOut.slice(0, 10))} · ${nightsLabel(b.nights)}`],
    ["الدخول والخروج", `${formatClock(b.checkIn.slice(11))} · ${formatClock(b.checkOut.slice(11))}`],
    ["المبلغ", formatSAR(b.total)],
    ["الدفع", bookingPaymentLabel(b.paymentStatus)],
    ["عدد الضيوف", b.guestsCount ?? "—"],
    ["ملاحظات الضيف", b.notes ?? "—"],
    ["المصدر", b.source === "owner_manual" ? "حجز يدوي" : "صفحة الحجز"],
    ["أُنشئ", stamp.format(new Date(b.createdAt))],
  ];
  if (b.ownerNote) rows.push(["ملاحظتك", b.ownerNote]);
  if (b.status === "pending_approval" && b.holdExpiresAt) rows.push(["آخر موعد للرد", stamp.format(new Date(b.holdExpiresAt))]);
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link href={back} className="inline-flex items-center gap-1 text-sm font-semibold text-jolt hover:underline"><ChevronRight className="size-4" aria-hidden /> الحجوزات</Link>
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold text-ink">حجز <span dir="ltr">{b.reference}</span></h1>
        {b.status === "pending_approval" ? <Badge tone="amber">بانتظار ردك</Badge> : <StatusBadge kind="booking" status={b.status} />}
      </header>
      <BookingDecision bookingId={b.id} status={b.status} paymentStatus={b.paymentStatus} />
      <section aria-labelledby="guest-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <h2 id="guest-h" className="font-bold text-ink">الضيف</h2>
        <p className="mt-2 text-lg font-semibold text-ink">{b.guestName ?? "—"}</p>
        {b.phone && (
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={`tel:${b.phone}`} className={buttonVariants({ variant: "outline", size: "sm" })}><Phone aria-hidden /> <span dir="ltr">{b.phone}</span></a>
            <a href={wa(b.phone)} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "success", size: "sm" })}><MessageCircle aria-hidden /> واتساب</a>
          </div>
        )}
      </section>
      <section aria-labelledby="stay-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <h2 id="stay-h" className="font-bold text-ink">تفاصيل الحجز</h2>
        <dl className="mt-3 divide-y divide-line/70 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-muted">{k}</dt><dd className="text-end text-ink">{v}</dd></div>
          ))}
        </dl>
        {policyLines(b.rules).length > 0 && (
          <>
            <h3 className="mt-4 text-sm font-bold text-ink">سياسة الإلغاء وقت الحجز</h3>
            <ul className="mt-1 list-disc space-y-1 ps-5 text-sm text-ink/90">{policyLines(b.rules).map((l) => <li key={l}>{l}</li>)}</ul>
          </>
        )}
      </section>
    </div>
  );
}
