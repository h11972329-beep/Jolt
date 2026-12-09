import { act, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { Countdown } from "@/components/orders/countdown";

afterEach(() => vi.useRealTimers());

test("ticks every second and shows the expired label at zero", () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2027-03-03T09:00:00Z"));
  render(<Countdown until="2027-03-03T09:00:02Z" expiredLabel="انتهت المهلة" />);
  expect(screen.getByText("00:02")).toBeInTheDocument();
  act(() => { vi.advanceTimersByTime(1000); });
  expect(screen.getByText("00:01")).toBeInTheDocument();
  act(() => { vi.advanceTimersByTime(2000); });
  expect(screen.getByText("انتهت المهلة")).toBeInTheDocument();
});

test("a deadline already past shows the label, never negative time", () => {
  render(<Countdown until="2000-01-01T00:00:00Z" expiredLabel="قريباً" />);
  expect(screen.getByText("قريباً")).toBeInTheDocument();
});
