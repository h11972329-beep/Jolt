import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { PublicCalendar, nextSelection } from "@/components/booking/public-calendar";

vi.mock("next/link", () => ({ default: ({ children, href, ...p }: { children: React.ReactNode; href: string }) => <a href={href} {...p}>{children}</a> }));

const days = {
  "2027-03-01": { price: 85000, available: true, minNights: 1 },
  "2027-03-02": { price: 85000, available: false, minNights: 1 },
  "2027-03-03": { price: 85000, available: true, minNights: 1 },
  "2027-03-04": { price: 120000, available: true, minNights: 1 },
};
const grid = [[null, "2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", null, null]];

test("selection: check-in, then a later checkout; an earlier tap restarts; periods pick one day", () => {
  const a = nextSelection({ checkIn: null, checkOut: null }, "2027-03-03", "night");
  expect(a).toEqual({ checkIn: "2027-03-03", checkOut: null });
  expect(nextSelection(a, "2027-03-05", "night")).toEqual({ checkIn: "2027-03-03", checkOut: "2027-03-05" });
  expect(nextSelection(a, "2027-03-01", "night")).toEqual({ checkIn: "2027-03-01", checkOut: null });
  expect(nextSelection({ checkIn: "2027-03-01", checkOut: "2027-03-03" }, "2027-03-04", "night")).toEqual({ checkIn: "2027-03-04", checkOut: null });
  expect(nextSelection(a, "2027-03-04", "period")).toEqual({ checkIn: "2027-03-04", checkOut: null });
});

test("unavailable days cannot start a stay, and say only «غير متاح»", () => {
  const onSelect = vi.fn();
  render(<PublicCalendar ym="2027-03" grid={grid} days={days} unit="night" value={{ checkIn: null, checkOut: null }}
    onSelect={onSelect} prevHref={null} nextHref="?m=2027-04" />);
  const blocked = screen.getByRole("button", { name: /2 .*غير متاح/ });
  expect(blocked).toBeDisabled();
  expect(screen.queryByText(/مغلق|محجوز/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^3 / }));
  expect(onSelect).toHaveBeenCalledWith({ checkIn: "2027-03-03", checkOut: null });
  expect(screen.queryByRole("link", { name: "الشهر السابق" })).toBeNull();
});

test("once a check-in is chosen, a later unavailable day can be the checkout (the night before it is stayed)", () => {
  const onSelect = vi.fn();
  render(<PublicCalendar ym="2027-03" grid={grid} days={days} unit="night" value={{ checkIn: "2027-03-01", checkOut: null }}
    onSelect={onSelect} prevHref={null} nextHref={null} />);
  const dep = screen.getByRole("button", { name: /2 .*غير متاح/ });
  expect(dep).not.toBeDisabled();
  fireEvent.click(dep);
  expect(onSelect).toHaveBeenCalledWith({ checkIn: "2027-03-01", checkOut: "2027-03-02" });
});
