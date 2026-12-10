import { formatSAR } from "@/lib/money";

/** What the guest pages know about a booking's or order's payment (payment_for_target, 0023). */
export type PaymentSummary = {
  status: string;
  reference: string;
  amount: number;
  /** Paid after the hold ended (or inside a dead invoice): kept and refunded in full. */
  late?: boolean;
  refund_status: "pending" | "sent" | "failed" | null;
  refunded: number;
};

export type PaymentLine = { tone: "ok" | "wait" | "info"; title: string; body?: string };

/** The guest-facing state of a payment: paid, refunded (in part or in full), or a refund on its way. */
export function paymentLine(p: PaymentSummary, opts: { bank?: boolean } = {}): PaymentLine | null {
  const back = opts.bank ? "إلى حسابك البنكي" : "إلى وسيلة الدفع نفسها";
  if (p.status === "refunded" || (p.refund_status === "sent" && p.refunded >= p.amount)) {
    return { tone: "info", title: "أُعيد المبلغ", body: `أُعيد ${formatSAR(p.refunded)} ${back}.` };
  }
  if (p.late && p.refund_status !== "sent") {
    return { tone: "wait", title: "انتهت مهلة الدفع وسيُعاد المبلغ", body: `وصل دفعك بعد انتهاء مهلة الحجز، فنعيده كاملاً ${back} خلال أيام عمل.` };
  }
  if (p.refund_status === "pending" || p.refund_status === "failed") {
    return { tone: "wait", title: "سيُعاد المبلغ", body: `نعالج إعادة المبلغ ${back}، وقد يستغرق ظهوره بضعة أيام عمل.` };
  }
  if (p.status === "partially_refunded") {
    return { tone: "info", title: "أُعيد جزء من المبلغ", body: `أُعيد ${formatSAR(p.refunded)} من ${formatSAR(p.amount)}.` };
  }
  if (p.status === "paid") return { tone: "ok", title: "تم الدفع" };
  return null;
}
