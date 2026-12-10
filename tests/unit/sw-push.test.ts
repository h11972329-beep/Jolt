import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";

function loadWorker(clients: { url: string; focus: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn> }[] = []) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { origin: "https://jolt.example" },
    addEventListener: (type: string, fn: (e: unknown) => void) => { handlers[type] = fn; },
    registration: { showNotification: vi.fn(async () => {}) },
    clients: { matchAll: vi.fn(async () => clients), openWindow: vi.fn(async () => {}), claim: vi.fn() },
    skipWaiting: vi.fn(),
  };
  new Function("self", "caches", "fetch", readFileSync(join(process.cwd(), "public/sw.js"), "utf8"))(self, {}, vi.fn());
  const fire = async (type: string, extra: Record<string, unknown>) => {
    let wait: Promise<unknown> = Promise.resolve();
    handlers[type]({ waitUntil: (p: Promise<unknown>) => { wait = p; }, ...extra });
    await wait;
  };
  return { self, fire };
}

test("a push shows Jolt's notification with its link", async () => {
  const { self, fire } = loadWorker();
  await fire("push", { data: { json: () => ({ title: "طلب حجز جديد", body: "رقم JLT-7", url: "/owner/bookings", id: "n1" }) } });
  expect(self.registration.showNotification).toHaveBeenCalledWith("طلب حجز جديد", expect.objectContaining({
    body: "رقم JLT-7", dir: "rtl", lang: "ar", tag: "n1", data: { url: "/owner/bookings" },
  }));
});

test("a push without readable data still shows something", async () => {
  const { self, fire } = loadWorker();
  await fire("push", { data: { json: () => { throw new Error("bad"); } } });
  expect(self.registration.showNotification).toHaveBeenCalledWith("Jolt", expect.objectContaining({ body: "لديك تحديث جديد في Jolt." }));
});

test("tapping it focuses an open Jolt tab on that page, or opens one; outside links are never opened", async () => {
  const tab = { url: "https://jolt.example/owner", focus: vi.fn(async () => {}), navigate: vi.fn(async () => {}) };
  const { fire } = loadWorker([tab]);
  const close = vi.fn();
  await fire("notificationclick", { notification: { close, data: { url: "/owner/bookings" } } });
  expect(close).toHaveBeenCalled();
  expect(tab.navigate).toHaveBeenCalledWith("https://jolt.example/owner/bookings");
  expect(tab.focus).toHaveBeenCalled();

  const empty = loadWorker([]);
  await empty.fire("notificationclick", { notification: { close: vi.fn(), data: { url: "https://evil.example/x" } } });
  expect(empty.self.clients.openWindow).toHaveBeenCalledWith("https://jolt.example/");
});
