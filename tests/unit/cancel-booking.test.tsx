import { fireEvent, render, screen } from "@testing-library/react";
import { CancelBooking } from "@/components/payments/cancel-booking";

test("CancelBooking shows the policy refund before confirming", async () => {
  const cancel = vi.fn(async () => ({ ok: true }));
  render(<CancelBooking preview={{ pct: 50, refund: 50000, paid: 100000 }} cancel={cancel} />);
  fireEvent.click(screen.getByRole("button", { name: "إلغاء الحجز" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  expect(screen.getByText(/سيُعاد لك 500 ر.س \(50٪\)/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تأكيد الإلغاء" })).toBeInTheDocument();
  expect(cancel).not.toHaveBeenCalled();
});

test("a no-refund cancellation says so", async () => {
  render(<CancelBooking preview={{ pct: 0, refund: 0, paid: 100000 }} cancel={async () => ({ ok: true })} />);
  fireEvent.click(screen.getByRole("button", { name: "إلغاء الحجز" }));
  expect(await screen.findByText(/لا يُسترد أي مبلغ/)).toBeInTheDocument();
});
