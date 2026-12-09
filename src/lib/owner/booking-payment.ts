/** The booking's payment through Jolt, as its owner sees it (bookings.payment_status). */
const LABEL: Record<string, string> = {
  unpaid: "لم يُدفع عبر المنصة",
  paid: "مدفوع عبر المنصة",
  partially_refunded: "مسترد جزئياً",
  refunded: "مسترد للضيف",
};
export const bookingPaymentLabel = (status: string) => LABEL[status] ?? status;
