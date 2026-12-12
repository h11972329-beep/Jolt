// The owner's Jolt subscription as the «اشتراكي» page and the dashboard banner show it (my_subscription, 0033).

export type PendingTransfer = { paymentId: string; planKey: string; amount: number; reference: string; status: "initiated" | "receipt_review" };
export type MySubscription = {
  planKey: string | null; planName: string | null; status: "trialing" | "active" | "expired" | string | null;
  periodEnd: string | null; daysLeft: number; premium: boolean; pending: PendingTransfer | null; lastRejection: string | null;
} | null;
export type OwnerPlan = { key: string; name: string; price: number; premium: boolean };

type Raw = {
  plan_key: string | null; plan_name: string | null; status: string | null; period_end: string | null; days_left: number | null;
  premium: boolean; last_rejection: string | null;
  pending: { payment_id: string; plan_key: string; amount: number; reference: string; status: "initiated" | "receipt_review" } | null;
};

export function toMySubscription(raw: unknown): MySubscription {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Raw;
  return {
    planKey: r.plan_key, planName: r.plan_name, status: r.status, periodEnd: r.period_end, daysLeft: Number(r.days_left ?? 0),
    premium: !!r.premium, lastRejection: r.last_rejection ?? null,
    pending: r.pending ? { paymentId: r.pending.payment_id, planKey: r.pending.plan_key, amount: Number(r.pending.amount),
      reference: r.pending.reference, status: r.pending.status } : null,
  };
}

/** The dashboard nudges during the trial, after expiry, and in a paid period's last 3 days. */
export function bannerFor(sub: MySubscription): { tone: "info" | "warn"; text: string } | null {
  if (!sub) return null;
  if (sub.status === "trialing") return { tone: "info", text: `باقي ${sub.daysLeft} يوم على نهاية تجربتك المجانية — فعّل اشتراكك` };
  if (sub.status === "expired") return { tone: "warn", text: "انتهى اشتراكك — الخدمات الإضافية متوقفة. فعّل اشتراكك لإعادتها" };
  if (sub.status === "active" && sub.daysLeft <= 3) return { tone: "warn", text: `ينتهي اشتراكك بعد ${sub.daysLeft} يوم — جدّد الآن` };
  return null;
}
