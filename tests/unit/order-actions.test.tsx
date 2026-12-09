import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/provider/orders/actions", () => ({ actOnOrder: vi.fn(async () => ({ ok: true })) }));
import { OrderActions } from "@/components/provider/order-actions";

const names = () => screen.queryAllByRole("button").map((b) => b.textContent?.trim());

test("each status offers only its next step", () => {
  const { rerender } = render(<OrderActions orderId="o1" status="awaiting_provider" completeNote="ملاحظة" />);
  expect(names()).toEqual(["قبول الطلب", "اعتذار"]);
  rerender(<OrderActions orderId="o1" status="accepted" completeNote="ملاحظة" />);
  expect(names()).toEqual(["انطلقت — في الطريق"]);
  rerender(<OrderActions orderId="o1" status="on_the_way" completeNote="ملاحظة" />);
  expect(names()).toEqual(["وصلت"]);
  rerender(<OrderActions orderId="o1" status="arrived" completeNote="ملاحظة" />);
  expect(names()).toEqual(["اكتملت الخدمة"]);
  rerender(<OrderActions orderId="o1" status="completed" completeNote="ملاحظة" />);
  expect(names()).toEqual([]);
});

test("rejecting takes an optional reason, completing asks for confirmation", () => {
  const first = render(<OrderActions orderId="o1" status="awaiting_provider" completeNote="ملاحظة" />);
  fireEvent.click(screen.getByRole("button", { name: "اعتذار" }));
  expect(screen.getByLabelText("سبب الاعتذار (اختياري)")).toBeInTheDocument();
  first.unmount();
  render(<OrderActions orderId="o1" status="arrived" completeNote="ملاحظة" />);
  fireEvent.click(screen.getByRole("button", { name: "اكتملت الخدمة" }));
  expect(screen.getByText("تأكيد اكتمال الخدمة؟")).toBeInTheDocument();
});
