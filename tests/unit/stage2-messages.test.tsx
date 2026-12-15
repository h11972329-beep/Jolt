import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const push = vi.hoisted(() => ({ available: false, keys: null as unknown, subscribe: vi.fn() }));
vi.mock("@/lib/notifications/push-client", () => ({
  pushAvailable: async () => push.available, currentPushKeys: async () => push.keys, subscribePush: push.subscribe,
}));
const save = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock("@/app/notifications/actions", () => ({ saveSubscription: save }));

import { PushPrompt } from "@/components/app/push-prompt";
import { notificationText } from "@/lib/notifications/templates";

const ua = (s: string) => Object.defineProperty(navigator, "userAgent", { value: s, configurable: true });
beforeEach(() => {
  localStorage.clear();
  push.available = false; push.keys = null; push.subscribe.mockReset();
  Object.defineProperty(window, "Notification", { value: { permission: "default" }, configurable: true, writable: true });
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
});
afterEach(() => ua("Mozilla/5.0 (X11; Linux x86_64)"));

test("a message from Jolt shows its own title and text", () => {
  expect(notificationText("platform_message", { title: "صيانة", body: "يتوقف الموقع ساعة." }))
    .toEqual({ title: "صيانة", body: "يتوقف الموقع ساعة.", href: null });
});

test("where push works, the card turns notifications on and saves this device", async () => {
  push.available = true;
  push.subscribe.mockResolvedValue({ endpoint: "https://p", p256dh: "a", auth: "b" });
  render(<PushPrompt />);
  fireEvent.click(await screen.findByRole("button", { name: "تفعيل التنبيهات" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("تم تفعيل التنبيهات"));
  expect(save).toHaveBeenCalledWith({ endpoint: "https://p", p256dh: "a", auth: "b" });
});

test("on an iPhone browser it explains adding Jolt to the home screen; hiding it is remembered", async () => {
  ua("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari");
  const { unmount } = render(<PushPrompt />);
  expect(await screen.findByText(/إضافة إلى الشاشة الرئيسية/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "إخفاء" }));
  expect(screen.queryByText(/إضافة إلى الشاشة الرئيسية/)).toBeNull();
  unmount();
  render(<PushPrompt />);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole("region", { name: "تنبيهات الجوال" })).toBeNull();
});

test("nothing shows once this device already receives notifications", async () => {
  push.available = true; push.keys = { endpoint: "x" };
  render(<PushPrompt />);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole("region", { name: "تنبيهات الجوال" })).toBeNull();
});
