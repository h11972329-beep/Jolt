import { render, screen } from "@testing-library/react";
import { PaymentCard } from "@/components/payments/payment-card";

const pay = async () => ({ ok: false });
const later = new Date(Date.now() + 10 * 60e3).toISOString();
const paid = { status: "paid", reference: "PAY-1", amount: 35000, refund_status: null, refunded: 0 };

test("PaymentCard shows the amount, the hold countdown and «ادفع الآن» while pending", () => {
  render(<PaymentCard amount={35000} payment={null} holdUntil={later} pay={pay} />);
  expect(screen.getByText("350 ر.س")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "ادفع الآن" })).toBeInTheDocument();
  expect(screen.getByText(/متبقي 10 دقائق/)).toBeInTheDocument();
});

test("an expired hold offers no payment", () => {
  render(<PaymentCard amount={35000} payment={null} holdUntil={new Date(Date.now() - 1000).toISOString()} pay={pay} />);
  expect(screen.queryByRole("button", { name: "ادفع الآن" })).toBeNull();
  expect(screen.getByText(/انتهت مهلة الدفع/)).toBeInTheDocument();
});

test("«تم الدفع» when paid", () => {
  render(<PaymentCard amount={35000} payment={paid} holdUntil={null} />);
  expect(screen.getByText("تم الدفع")).toBeInTheDocument();
  expect(screen.getByText(/PAY-1/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "ادفع الآن" })).toBeNull();
});

test("«سيُعاد المبلغ» while a refund is on its way, «أُعيد المبلغ» once sent", () => {
  const { unmount } = render(<PaymentCard amount={35000} payment={{ ...paid, refund_status: "pending" }} holdUntil={null} />);
  expect(screen.getByText(/سيُعاد المبلغ/)).toBeInTheDocument();
  unmount();
  render(<PaymentCard amount={35000} payment={{ ...paid, status: "refunded", refund_status: "sent", refunded: 35000 }} holdUntil={null} />);
  expect(screen.getByText(/أُعيد المبلغ/)).toBeInTheDocument();
  expect(screen.getAllByText(/350 ر.س/).length).toBeGreaterThan(0);
});
