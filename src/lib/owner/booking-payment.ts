/** The booking's payment through Jolt, as its owner sees it (bookings.payment_status). */
const LABEL: Record<string, string> = {
  unpaid: "لم يُدفع عبر المنصة",
  receipt_review: "الدفع قيد التحقق",
  paid: "مدفوع عبر المنصة",
  partially_refunded: "مسترد جزئياً",
  refunded: "مسترد للضيف",
};
export const bookingPaymentLabel = (status: string) => LABEL[status] ?? status;

/** The last moment the owner may cancel a bank-transfer booking: 2 hours before check-in (a Riyadh "YYYY-MM-DDTHH:MM"). */
export const cancelUntil = (checkIn: string) => new Date(Date.parse(`${checkIn}:00+03:00`) - 2 * 3600e3).toISOString();
