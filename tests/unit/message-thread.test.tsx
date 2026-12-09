import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { MessageThread } from "@/components/orders/message-thread";

const send = async () => ({ ok: true });
const msgs = [
  { sender: "guest" as const, body: "متى تصل؟", created_at: "2027-03-03T09:00:00Z" },
  { sender: "provider" as const, body: "بعد ساعة", created_at: "2027-03-03T09:01:00Z" },
];

test("shows both sides and enables sending only with text", () => {
  render(<MessageThread messages={msgs} me="guest" send={send} closed={false} />);
  expect(screen.getByText("متى تصل؟")).toBeInTheDocument();
  expect(screen.getByText("بعد ساعة")).toBeInTheDocument();
  const button = screen.getByRole("button", { name: "إرسال" });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("رسالتك"), { target: { value: "شكراً" } });
  expect(button).toBeEnabled();
});

test("a closed order cannot be messaged", () => {
  render(<MessageThread messages={[]} me="provider" send={send} closed />);
  expect(screen.queryByRole("button", { name: "إرسال" })).toBeNull();
  expect(screen.getByText("انتهت المراسلة في هذا الطلب")).toBeInTheDocument();
  expect(screen.getByText("لا توجد رسائل بعد")).toBeInTheDocument();
});
