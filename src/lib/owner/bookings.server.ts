import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { parseStay, type RefundRule } from "@/lib/booking/stay";
import type { OwnerBookingRow } from "@/components/owner/bookings-list";
import type { BookingStatus } from "@/lib/status";

export type BookingFilter = "all" | "open" | "confirmed" | "closed";
export const FILTERS: { key: BookingFilter; label: string }[] = [
  { key: "all", label: "الكل" }, { key: "open", label: "بانتظار ردك" },
  { key: "confirmed", label: "مؤكدة" }, { key: "closed", label: "منتهية أو ملغاة" },
];
const STATUSES: Record<BookingFilter, BookingStatus[] | null> = {
  all: null, open: ["pending_approval"], confirmed: ["confirmed"], closed: ["rejected", "cancelled", "completed", "expired"],
};

type Raw = {
  id: string; reference: string; status: BookingStatus; stay: string; nights: number; total: number; source: "web" | "owner_manual";
  guest: { name: string; phone: string } | null; period: { name: string } | null; owner_respond_by?: string | null;
};
const toRow = (b: Raw): OwnerBookingRow => ({
  id: b.id, reference: b.reference, status: b.status, ...parseStay(b.stay), nights: b.nights, total: Number(b.total),
  guestName: b.guest?.name ?? null, phone: b.guest?.phone ?? null, source: b.source, periodName: b.period?.name ?? null,
  ownerRespondBy: b.owner_respond_by ?? null,
});

/** Whether a filter is shown month by month; open requests are always listed whole, so none is missed. */
export const isMonthly = (filter: BookingFilter) => filter !== "open";

/** Bookings of one property (those touching the month in Riyadh, except open requests), open requests first, then by arrival. */
export async function listOwnerBookings(propertyId: string, filter: BookingFilter, ym: string): Promise<OwnerBookingRow[]> {
  const sb = await createServerSupabase();
  let q = sb.from("bookings")
    .select("id, reference, status, stay, nights, total, source, owner_respond_by, guest:booking_guests(name, phone), period:property_periods(name)")
    .eq("property_id", propertyId);
  if (isMonthly(filter)) {
    const [y, m] = ym.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    q = q.overlaps("stay", `[${ym}-01 00:00+03,${next}-01 00:00+03)`);
  }
  const st = STATUSES[filter];
  if (st) q = q.in("status", st);
  const { data } = await q.limit(200);
  return ((data ?? []) as unknown as Raw[]).map(toRow)
    .sort((a, b) => Number(b.status === "pending_approval") - Number(a.status === "pending_approval") || a.checkIn.localeCompare(b.checkIn));
}

export type OwnerBookingDetail = OwnerBookingRow & {
  propertyId: string; guestsCount: number | null; notes: string | null; ownerNote: string | null; createdAt: string; updatedAt: string;
  holdExpiresAt: string | null; rules: RefundRule[]; paymentStatus: string;
  payMethod: "cash" | "deposit" | "transfer" | "platform" | null; depositAmount: number | null; depositReceiptPath: string | null; depositReceiptAt: string | null;
  depositVerifiedAt: string | null;
};

export async function loadOwnerBooking(id: string): Promise<OwnerBookingDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.from("bookings")
    .select(`id, property_id, reference, status, stay, nights, total, source, owner_note, created_at, updated_at, hold_expires_at, payment_status,
      owner_respond_by, cancellation_policy_snapshot, pay_method, deposit_amount, deposit_receipt_path, deposit_receipt_at, deposit_verified_at,
      guest:booking_guests(name, phone, guests_count, notes), period:property_periods(name)`)
    .eq("id", id).maybeSingle();
  if (!data) return null;
  const g = data.guest as unknown as { name: string; phone: string; guests_count: number | null; notes: string | null } | null;
  return {
    ...toRow(data as unknown as Raw), propertyId: data.property_id, guestsCount: g?.guests_count ?? null, notes: g?.notes ?? null,
    ownerNote: data.owner_note, createdAt: data.created_at, updatedAt: data.updated_at, holdExpiresAt: data.hold_expires_at,
    rules: (data.cancellation_policy_snapshot ?? []) as RefundRule[], paymentStatus: data.payment_status ?? "unpaid",
    payMethod: (data.pay_method as OwnerBookingDetail["payMethod"]) ?? null, depositAmount: data.deposit_amount == null ? null : Number(data.deposit_amount),
    depositReceiptPath: data.deposit_receipt_path ?? null, depositReceiptAt: data.deposit_receipt_at ?? null,
    depositVerifiedAt: data.deposit_verified_at ?? null,
  };
}

/** Requests waiting for this owner, across their chalets (RLS limits to their own). */
export async function countOpenRequests(): Promise<number> {
  const sb = await createServerSupabase();
  const { count } = await sb.from("bookings").select("id", { count: "exact", head: true }).eq("status", "pending_approval");
  return count ?? 0;
}
