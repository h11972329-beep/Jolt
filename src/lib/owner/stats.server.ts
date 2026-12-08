import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { occupancyPct } from "./occupancy";

export type OwnerStats = {
  bookingsTotal: number; upcoming: number; completed: number; revenue: number;
  serviceOrders: number; commissionsEarned: number; payoutsDue: number; occupancyPct: number;
  monthly: { month: string; count: number }[];
};

const LIVE = ["pending_approval", "confirmed", "completed"];
const DAY = 86_400_000;
const WINDOW_DAYS = 30;

/** "[2026-01-01 14:00:00+00,2026-01-03 10:00:00+00)" → [start, end) in ms. */
function parseStay(stay: string): [number, number] | null {
  const m = /^[[(]"?([^",]+)"?,"?([^")]+)"?[\])]$/.exec(stay);
  if (!m) return null;
  const a = Date.parse(m[1].replace(" ", "T")), b = Date.parse(m[2].replace(" ", "T"));
  return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
}

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** The signed-in owner's figures across their properties (RLS-scoped; test rows excluded). Money in halalas. */
export async function ownerStats(): Promise<OwnerStats> {
  const sb = await createServerSupabase();
  const now = Date.now();
  const windowStart = now - WINDOW_DAYS * DAY;
  const sixMonthsAgo = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - 5, 1));

  const [bookings, orders, commissions, ledger, properties, closed] = await Promise.all([
    sb.from("bookings").select("status, total, stay, created_at").eq("is_test", false).in("status", LIVE),
    sb.from("service_orders").select("id", { count: "exact", head: true }).eq("is_test", false).not("status", "in", "(pending_payment,expired,rejected,cancelled)"),
    sb.from("commissions").select("owner_amount").eq("is_test", false),
    sb.from("my_ledger").select("amount, account").eq("is_test", false).like("account", "owner:%"),
    sb.from("properties").select("id").eq("status", "active"),
    sb.from("availability").select("property_id", { count: "exact", head: true })
      .gte("date", new Date(windowStart).toISOString().slice(0, 10)).lt("date", new Date(now).toISOString().slice(0, 10)),
  ]);

  const rows = (bookings.data ?? []) as { status: string; total: number; stay: string; created_at: string }[];
  let booked = 0, upcoming = 0;
  for (const b of rows) {
    const s = parseStay(b.stay);
    if (!s) continue;
    if (b.status === "confirmed" && s[0] > now) upcoming++;
    if (b.status !== "pending_approval") booked += Math.max(0, Math.min(s[1], now) - Math.max(s[0], windowStart)) / DAY;
  }
  const activeCount = properties.data?.length ?? 0;
  const open = activeCount * WINDOW_DAYS - (closed.count ?? 0);

  const months = Array.from({ length: 6 }, (_, i) => monthKey(new Date(Date.UTC(sixMonthsAgo.getUTCFullYear(), sixMonthsAgo.getUTCMonth() + i, 1))));
  const counts = new Map(months.map((m) => [m, 0]));
  for (const b of rows) {
    const k = monthKey(new Date(b.created_at));
    if (counts.has(k)) counts.set(k, counts.get(k)! + 1);
  }

  return {
    bookingsTotal: rows.length,
    upcoming,
    completed: rows.filter((b) => b.status === "completed").length,
    revenue: rows.filter((b) => b.status !== "pending_approval").reduce((n, b) => n + Number(b.total), 0),
    serviceOrders: orders.count ?? 0,
    commissionsEarned: (commissions.data ?? []).reduce((n, c) => n + Number(c.owner_amount), 0),
    payoutsDue: Math.max(0, (ledger.data ?? []).reduce((n, l) => n + Number(l.amount), 0)),
    occupancyPct: occupancyPct(Math.round(booked), Math.max(0, open)),
    monthly: months.map((month) => ({ month, count: counts.get(month)! })),
  };
}
