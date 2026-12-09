import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

const loop = { start: vi.fn(), stop: vi.fn() };
vi.mock("@/lib/sound/alert", () => ({ createAlertLoop: () => loop }));
import { NewOrdersAlert } from "@/components/provider/new-orders-alert";

const order = { id: "o1", reference: "SRV-1", service_name: "آلة آيسكريم", property_name: "شاليه الندى", respond_by: new Date(Date.now() + 10 * 60e3).toISOString() };
beforeEach(() => { loop.start.mockReset().mockResolvedValue(undefined); loop.stop.mockReset(); });

test("starts the alert once while orders wait, and stops when they are gone and on unmount", async () => {
  const { rerender, unmount } = render(<NewOrdersAlert orders={[order]} />);
  await act(async () => {});
  expect(loop.start).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("link", { name: /آلة آيسكريم/ })).toHaveAttribute("href", "/provider/orders/o1");
  rerender(<NewOrdersAlert orders={[]} />);
  expect(loop.stop).toHaveBeenCalled();
  expect(screen.queryByRole("link", { name: /آلة آيسكريم/ })).toBeNull();
  loop.stop.mockClear();
  rerender(<NewOrdersAlert orders={[order]} />);
  await act(async () => {});
  unmount();
  expect(loop.stop).toHaveBeenCalled();
});

test("blocked autoplay shows «تفعيل الصوت», which starts the sound from the tap", async () => {
  loop.start.mockRejectedValueOnce(new Error("AUDIO_BLOCKED"));
  render(<NewOrdersAlert orders={[order]} />);
  await act(async () => {});
  const button = screen.getByRole("button", { name: "تفعيل الصوت" });
  await act(async () => { fireEvent.click(button); });
  expect(loop.start).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "تفعيل الصوت" })).toBeNull();
});

test("no orders, no alert", () => {
  const { container } = render(<NewOrdersAlert orders={[]} />);
  expect(container).toBeEmptyDOMElement();
  expect(loop.start).not.toHaveBeenCalled();
});
