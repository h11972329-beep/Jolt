import { render, screen } from "@testing-library/react";
import { OutboxCard, type OutboxRow } from "@/components/admin/outbox-card";

const rows: OutboxRow[] = [
  { id: "1", type: "otp", channel: "email", recipient: "s•••@example.com", payload: { code: "482913" }, status: "skipped", error: "لا يوجد مزود بريد", createdAt: "2027-03-01T10:00:00Z" },
  { id: "2", type: "booking_received", channel: "sms", recipient: "0501234567", payload: { reference: "JLT-AAAAAA" }, status: "failed", error: "email provider 422", createdAt: "2027-03-01T10:01:00Z" },
];
const counts = { queued: 2, sending: 0, sent: 40, skipped: 3, failed: 1 };

test("codes are hidden unless asked for; types read in Arabic; the reason a message was not sent is shown", () => {
  const { unmount } = render(<OutboxCard rows={rows} counts={counts} showCodes={false} />);
  expect(screen.getByText("صندوق الإرسال")).toBeInTheDocument();
  expect(screen.getByText("رمز التحقق من Jolt")).toBeInTheDocument();
  expect(screen.getByText("استلمنا طلب حجزك")).toBeInTheDocument();
  expect(screen.queryByText("482913")).toBeNull();
  expect(screen.getByText("JLT-AAAAAA")).toBeInTheDocument();
  expect(screen.getByText("s•••@example.com")).toBeInTheDocument();
  expect(screen.getByText("لا يوجد مزود بريد")).toBeInTheDocument();
  expect(screen.getByText("email provider 422")).toBeInTheDocument();
  unmount();
  render(<OutboxCard rows={rows} counts={counts} showCodes />);
  expect(screen.getByText("482913")).toBeInTheDocument();
});

test("the card counts messages by state", () => {
  render(<OutboxCard rows={[]} counts={counts} showCodes={false} />);
  for (const [label, n] of [["بالانتظار", "2"], ["أُرسلت", "40"], ["متوقفة لعدم وجود مزود", "3"], ["فشلت", "1"]]) {
    expect(screen.getByText(label).closest("div")).toHaveTextContent(n);
  }
  expect(screen.getByText("لا رسائل معلّقة")).toBeInTheDocument();
});
