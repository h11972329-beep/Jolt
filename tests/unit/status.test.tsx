import { BOOKING_STATUS, ORDER_STATUS, PAYMENT_STATUS } from "@/lib/status";
import { render, screen } from "@testing-library/react";
import { StatusBadge } from "@/components/ui/status-badge";
import { Stepper } from "@/components/ui/stepper";

test("every booking status has a label", () => {
  for (const s of ["pending_payment","pending_approval","confirmed","rejected","cancelled","completed","expired"])
    expect(BOOKING_STATUS[s as keyof typeof BOOKING_STATUS].label).toBeTruthy();
});
test("every order status has a label", () => {
  for (const s of ["pending_payment","awaiting_provider","accepted","rejected","expired","on_the_way","arrived","completed","cancelled","refunded"])
    expect(ORDER_STATUS[s as keyof typeof ORDER_STATUS].label).toBeTruthy();
});
test("payment labels from spec", () => {
  expect(PAYMENT_STATUS.receipt_review.label).toBe("إيصال قيد التحقق");
  expect(PAYMENT_STATUS.failed).toEqual({ label: "فشل الدفع", tone: "red" });
});
test("StatusBadge renders label", () => {
  render(<StatusBadge kind="booking" status="confirmed" />);
  expect(screen.getByText("مؤكد")).toBeInTheDocument();
});
test("property status labels", () => {
  render(<StatusBadge kind="property" status="pending_review" />);
  expect(screen.getByText("قيد المراجعة")).toBeInTheDocument();
});
test("stepper shows the given progress, not completed/steps", () => {
  render(<Stepper steps={[{ key: "a", label: "أ" }, { key: "b", label: "ب" }]} current={0} completed={["a"]} progress={100} />);
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
});
