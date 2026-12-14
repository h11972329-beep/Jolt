import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PlanSwitches } from "@/components/admin/plan-switches";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const action = vi.fn(async () => ({ ok: true, message: "تم", at: 1 }));

test("each plan shows whether «أسعار شركاء Jolt» is on, and turning it off asks first", () => {
  render(<PlanSwitches action={action} plans={[
    { key: "basic", name: "الأساسية", price: 15000, audience: "owner", partnerPricing: true },
    { key: "premium", name: "بريميوم", price: 20000, audience: "owner", partnerPricing: false },
  ]} />);
  const basic = screen.getByText("الأساسية").closest("li")!;
  expect(within(basic).getByText("أسعار شركاء Jolt: مفعّل")).toBeInTheDocument();
  const premium = screen.getByText("بريميوم").closest("li")!;
  expect(within(premium).getByText("أسعار شركاء Jolt: متوقف")).toBeInTheDocument();
  expect(within(premium).getByRole("button", { name: "تشغيل القسم" })).toBeInTheDocument();
  fireEvent.click(within(basic).getByRole("button", { name: "إيقاف القسم" }));
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: "إيقاف القسم لهذه الباقة" })).toBeInTheDocument();
});
