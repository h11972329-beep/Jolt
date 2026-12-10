export type DashboardStats = {
  owners: number; providers: number;
  properties: { draft: number; pendingReview: number; active: number; suspended: number; bookable: number };
  bookings30d: { total: number; confirmed: number; cancelled: number };
  orders30d: { total: number; completed: number };
  collected: number; platformEarnings: number; subscriptions: Record<string, number>;
  complaintsOpen: number; inquiriesNew: number;
};

type Raw = Record<string, unknown> & { properties?: Record<string, unknown>; bookings_30d?: Record<string, unknown>;
  orders_30d?: Record<string, unknown>; subscriptions?: Record<string, unknown> };
const n = (v: unknown) => Number(v ?? 0) || 0;

/** admin_dashboard_stats() (0030) as numbers; amounts stay in halalas. */
export function toDashboardStats(r: Raw): DashboardStats {
  const p = r.properties ?? {}, b = r.bookings_30d ?? {}, o = r.orders_30d ?? {};
  return {
    owners: n(r.owners), providers: n(r.providers),
    properties: { draft: n(p.draft), pendingReview: n(p.pending_review), active: n(p.active), suspended: n(p.suspended), bookable: n(p.bookable) },
    bookings30d: { total: n(b.total), confirmed: n(b.confirmed), cancelled: n(b.cancelled) },
    orders30d: { total: n(o.total), completed: n(o.completed) },
    collected: n(r.collected), platformEarnings: n(r.platform_earnings),
    subscriptions: Object.fromEntries(Object.entries(r.subscriptions ?? {}).map(([k, v]) => [k, n(v)])),
    complaintsOpen: n(r.complaints_open), inquiriesNew: n(r.inquiries_new),
  };
}
