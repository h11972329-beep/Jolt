import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { formatSAR } from "@/lib/money";
import { formatClock, formatStayRange, maskPhone, nightsLabel } from "@/lib/booking/stay";
import { formatDateAr } from "@/lib/dates";
import type { BookingStatus } from "@/lib/status";
import { Countdown } from "@/components/orders/countdown";

export type OwnerBookingRow = {
  id: string; reference: string; status: BookingStatus; checkIn: string; checkOut: string; nights: number; total: number;
  guestName: string | null; phone: string | null; source: "web" | "owner_manual"; periodName: string | null;
  /** Bank transfer: the end of the owner's 25-minute window (null otherwise). */
  ownerRespondBy?: string | null;
};

/** The owner's bookings: open requests first (the loader sorts), one card per booking. */
export function BookingsList({ rows, query, empty = "لا حجوزات في هذا الشهر" }: { rows: OwnerBookingRow[]; query: string; empty?: string }) {
  if (!rows.length) return <p className="rounded-card border border-dashed border-line bg-white px-4 py-10 text-center text-sm text-muted">{empty}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/owner/bookings/${r.id}${query ? `?${query}` : ""}`}
            className="flex items-center gap-3 rounded-card border border-line/70 bg-white p-4 shadow-soft transition hover:border-jolt/40">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {r.status === "pending_approval" ? <Badge tone="amber">بانتظار ردك</Badge> : <StatusBadge kind="booking" status={r.status} />}
                {r.source === "owner_manual" && <Badge tone="gray">يدوي</Badge>}
                {r.status === "pending_approval" && r.ownerRespondBy && (
                  <Badge tone="blue"><span>تحويل بنكي</span><Countdown until={r.ownerRespondBy} expiredLabel="يتأكد الآن" /></Badge>
                )}
                <span dir="ltr" className="text-xs font-medium text-muted">{r.reference}</span>
              </div>
              <p className="font-semibold text-ink">
                {r.periodName
                  ? `${formatDateAr(r.checkIn.slice(0, 10))} · ${r.periodName} (${formatClock(r.checkIn.slice(11))})`
                  : `${formatStayRange(r.checkIn.slice(0, 10), r.checkOut.slice(0, 10))} · ${nightsLabel(r.nights)}`}
              </p>
              <p className="text-sm text-muted">
                {r.guestName ?? "—"}{r.phone && <> · <span dir="ltr">{maskPhone(r.phone)}</span></>}
              </p>
            </div>
            <div className="text-end">
              <p className="font-bold text-ink">{formatSAR(r.total)}</p>
            </div>
            <ChevronLeft className="size-4 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
