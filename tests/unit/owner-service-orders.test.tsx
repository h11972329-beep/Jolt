import { render, screen, within } from "@testing-library/react";
import { ServiceOrders } from "@/components/owner/service-orders";
import type { OwnerServiceOrder } from "@/lib/orders/data.server";

vi.mock("server-only", () => ({}));

const snap = { rule_id: "r", scope: "provider", provider_pct: 7333, owner_pct: 2667, platform_pct: 0 };
const base: OwnerServiceOrder = {
  id: "1", reference: "SRV-AAA", service_name: "آلة آيسكريم", guest_name: "سارة", scheduled_at: "2027-03-03T12:00:00Z",
  status: "completed", price: 30000, total: 35000, owner_amount: 8001, commission_snapshot: snap,
};

test("lists each order with its status and the owner's share, estimated before completion", () => {
  render(<ServiceOrders orders={[base, { ...base, id: "2", reference: "SRV-BBB", status: "accepted", owner_amount: null }]} />);
  const [done, open] = screen.getAllByRole("listitem");
  expect(within(done).getByText("SRV-AAA")).toBeInTheDocument();
  expect(within(done).getByText("مكتمل")).toBeInTheDocument();
  expect(within(done).getByText("حصتك 80.01 ر.س")).toBeInTheDocument();
  expect(within(open).getByText("حصتك التقديرية 80.01 ر.س")).toBeInTheDocument();
  expect(within(open).getByText(/سارة/)).toBeInTheDocument();
});

test("rejected or expired orders show no share; an empty list says so", () => {
  const { unmount } = render(<ServiceOrders orders={[{ ...base, status: "expired", owner_amount: null }]} />);
  expect(screen.queryByText(/حصتك/)).toBeNull();
  unmount();
  render(<ServiceOrders orders={[]} />);
  expect(screen.getByText("لا توجد طلبات خدمات على هذا الشاليه بعد")).toBeInTheDocument();
});
