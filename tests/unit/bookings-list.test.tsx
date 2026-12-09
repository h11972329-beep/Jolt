import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { BookingsList, type OwnerBookingRow } from "@/components/owner/bookings-list";

vi.mock("next/link", () => ({ default: ({ children, href, ...p }: { children: React.ReactNode; href: string }) => <a href={href} {...p}>{children}</a> }));

const row = (o: Partial<OwnerBookingRow>): OwnerBookingRow => ({
  id: "b1", reference: "JLT-AAAAAA", status: "confirmed", checkIn: "2027-03-03T16:00", checkOut: "2027-03-05T12:00",
  nights: 2, total: 170000, guestName: "سارة", phone: "0501234567", source: "web", periodName: null, ...o,
});

test("an open request reads «بانتظار ردك», phones are masked, rows link to the detail page", () => {
  render(<BookingsList query="p=x" rows={[row({ id: "b2", reference: "JLT-BBBBBB", status: "pending_approval" }), row({})]} />);
  const items = screen.getAllByRole("listitem");
  expect(within(items[0]).getByText("بانتظار ردك")).toBeInTheDocument();
  expect(within(items[0]).getByText("JLT-BBBBBB")).toBeInTheDocument();
  expect(screen.queryByText("0501234567")).toBeNull();
  expect(screen.getAllByText("050•••4567")).toHaveLength(2);
  expect(within(items[0]).getByRole("link")).toHaveAttribute("href", "/owner/bookings/b2?p=x");
});

test("manual bookings are labelled, and an empty month says so", () => {
  const { unmount } = render(<BookingsList query="" rows={[row({ source: "owner_manual" })]} />);
  expect(screen.getByText("يدوي")).toBeInTheDocument();
  unmount();
  render(<BookingsList query="" rows={[]} />);
  expect(screen.getByText("لا حجوزات في هذا الشهر")).toBeInTheDocument();
});
