import { render, screen } from "@testing-library/react";
import { DashboardStatsGrid } from "@/components/admin/dashboard-stats";
import { toDashboardStats } from "@/lib/admin/dashboard";

const raw = {
  owners: 12, providers: 5, properties: { draft: 2, pending_review: 3, active: 7, suspended: 1, bookable: 6 },
  bookings_30d: { total: 40, confirmed: 30, cancelled: 4 }, orders_30d: { total: 9, completed: 8 },
  collected: "1234500", platform_earnings: "45600", subscriptions: { active: 10, expired: 2 }, complaints_open: 3, inquiries_new: 1,
};

test("dashboard numbers are labelled and money is in riyals", () => {
  const s = toDashboardStats(raw);
  expect(s.collected).toBe(1234500);
  expect(s.properties.bookable).toBe(6);
  expect(s.subscriptions).toEqual({ active: 10, expired: 2 });
  render(<DashboardStatsGrid s={s} />);
  expect(screen.getByText("المحصّل")).toBeInTheDocument();
  expect(screen.getByText("12,345 ر.س")).toBeInTheDocument();
  expect(screen.getByText("عمولات المنصة")).toBeInTheDocument();
  expect(screen.getByText("456 ر.س")).toBeInTheDocument();
  expect(screen.getByText("شكاوى مفتوحة")).toBeInTheDocument();
  expect(screen.getByText("6 من 7 تستقبل حجوزات")).toBeInTheDocument();
});
