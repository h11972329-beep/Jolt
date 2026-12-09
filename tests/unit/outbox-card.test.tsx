import { render, screen } from "@testing-library/react";
import { OutboxCard, type OutboxRow } from "@/components/admin/outbox-card";

const rows: OutboxRow[] = [
  { id: "1", type: "otp", phone: "0501234567", payload: { code: "482913" }, status: "queued", createdAt: "2027-03-01T10:00:00Z" },
  { id: "2", type: "booking_received", phone: "0501234567", payload: { reference: "JLT-AAAAAA" }, status: "queued", createdAt: "2027-03-01T10:01:00Z" },
];

test("codes are hidden unless asked for; types read in Arabic", () => {
  const { unmount } = render(<OutboxCard rows={rows} showCodes={false} />);
  expect(screen.getByText("رسائل بانتظار مزود الإرسال")).toBeInTheDocument();
  expect(screen.getByText("رمز تحقق")).toBeInTheDocument();
  expect(screen.getByText("استلام طلب")).toBeInTheDocument();
  expect(screen.queryByText("482913")).toBeNull();
  expect(screen.getByText("JLT-AAAAAA")).toBeInTheDocument();
  unmount();
  render(<OutboxCard rows={rows} showCodes />);
  expect(screen.getByText("482913")).toBeInTheDocument();
});

test("an empty outbox says so", () => {
  render(<OutboxCard rows={[]} showCodes={false} />);
  expect(screen.getByText("لا رسائل معلّقة")).toBeInTheDocument();
});
