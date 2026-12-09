import { render, screen, within } from "@testing-library/react";
import { StuckOrders, type StuckOrder } from "@/components/admin/stuck-orders";

const base: StuckOrder = {
  id: "a", reference: "SRV-AAAAAA", status: "accepted", is_test: false, reason: "overdue",
  scheduled_at: "2027-03-03T10:00:00Z", due_at: "2027-03-03T10:40:00Z", completed_at: null, total: 35000,
  service_name: "آلة آيسكريم", property_name: "شاليه الورد", business_name: "مؤسسة الحلويات", provider_phone: "0555000111",
  guest_name: "سارة", guest_phone: "0555000222",
};

test("lists overdue and auto-completed orders with who to call", () => {
  render(<StuckOrders rows={[base, { ...base, id: "b", reference: "SRV-BBBBBB", status: "completed", reason: "auto_completed", completed_at: "2027-03-03T13:00:00Z" }]} />);
  const items = screen.getAllByRole("listitem");
  expect(items).toHaveLength(2);
  expect(within(items[0]).getByText("متأخر عن موعده")).toBeInTheDocument();
  expect(within(items[0]).getByText("SRV-AAAAAA")).toBeInTheDocument();
  expect(within(items[0]).getByRole("link", { name: /مؤسسة الحلويات/ })).toHaveAttribute("href", "tel:0555000111");
  expect(within(items[0]).getByRole("link", { name: /سارة/ })).toHaveAttribute("href", "tel:0555000222");
  expect(within(items[1]).getByText("أُكمل تلقائياً")).toBeInTheDocument();
  expect(within(items[1]).getByText("350 ر.س")).toBeInTheDocument();
});

test("says so when nothing is stuck", () => {
  render(<StuckOrders rows={[]} />);
  expect(screen.getByText("لا طلبات عالقة")).toBeInTheDocument();
});
