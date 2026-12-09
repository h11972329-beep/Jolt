// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { vi } from "vitest";

const SOURCE = readFileSync("public/sw.js", "utf8");
const ORIGIN = "https://jolt.test";

function loadWorker(stored: Record<string, string> = {}, fetchImpl = vi.fn().mockRejectedValue(new TypeError("offline"))) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const store = new Map(Object.entries(stored).map(([k, v]) => [k, new Response(v)]));
  const cache = {
    match: vi.fn(async (req: Request | string) => store.get(typeof req === "string" ? req : new URL(req.url).pathname)?.clone()),
    put: vi.fn(async () => {}), addAll: vi.fn(async () => {}),
    keys: vi.fn(async () => [...store.keys()].map((k) => ({ url: `${ORIGIN}${k}` }))),
    delete: vi.fn(async (req: { url: string }) => store.delete(new URL(req.url).pathname)),
  };
  const caches = {
    open: vi.fn(async () => cache), keys: vi.fn(async () => ["jolt-v1", "old"]), delete: vi.fn(async () => true),
    match: cache.match,
  };
  const self = {
    location: { origin: ORIGIN }, addEventListener: (t: string, fn: (e: unknown) => void) => { listeners[t] = fn; },
    skipWaiting: vi.fn(), clients: { claim: vi.fn() },
  };
  runInNewContext(SOURCE, { self, caches, fetch: fetchImpl, Response, Request, URL, Promise, console });
  return { listeners, caches, cache, store };
}

function navigate(path: string, method = "GET", mode = "navigate") {
  const respondWith = vi.fn();
  const event = { request: { url: `${ORIGIN}${path}`, method, mode }, respondWith, waitUntil: vi.fn() };
  return { event, respondWith };
}

test("offline navigation under /provider serves the cached page", async () => {
  const { listeners } = loadWorker({ "/provider/services": "cached page", "/offline": "offline page" });
  const { event, respondWith } = navigate("/provider/services");
  listeners.fetch(event);
  expect(respondWith).toHaveBeenCalledOnce();
  const res = (await respondWith.mock.calls[0][0]) as Response;
  expect(await res.text()).toBe("cached page");
});

test("offline navigation with nothing cached falls back to /offline", async () => {
  const { listeners } = loadWorker({ "/offline": "offline page" });
  const { event, respondWith } = navigate("/owner/calendar");
  listeners.fetch(event);
  const res = (await respondWith.mock.calls[0][0]) as Response;
  expect(await res.text()).toBe("offline page");
});

test("online navigation stores a copy", async () => {
  const { listeners, cache } = loadWorker({}, vi.fn().mockResolvedValue(new Response("fresh", { status: 200 })));
  const { event, respondWith } = navigate("/owner");
  listeners.fetch(event);
  const res = (await respondWith.mock.calls[0][0]) as Response;
  expect(await res.text()).toBe("fresh");
  await vi.waitFor(() => expect(cache.put).toHaveBeenCalled());
});

test("POSTs, admin pages and other paths pass through", () => {
  const { listeners } = loadWorker();
  for (const [path, method, mode] of [["/provider", "POST", "navigate"], ["/admin", "GET", "navigate"], ["/api/x", "GET", "navigate"],
    ["/c/slug", "GET", "navigate"], ["/t/abc", "GET", "navigate"], ["/owner", "GET", "cors"]] as const) {
    const { event, respondWith } = navigate(path, method, mode);
    listeners.fetch(event);
    expect(respondWith, `${method} ${path} ${mode}`).not.toHaveBeenCalled();
  }
});

test("clear-cache drops cached pages and old caches but keeps the offline page", async () => {
  const { listeners, caches, store } = loadWorker({ "/offline": "offline page", "/owner/bookings": "A's bookings", "/icons/icon-192.png": "png" });
  const waitUntil = vi.fn();
  listeners.message({ data: { type: "clear-cache" }, waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(caches.delete).toHaveBeenCalledWith("old");
  expect(caches.delete).not.toHaveBeenCalledWith("jolt-v1");
  expect([...store.keys()].sort()).toEqual(["/icons/icon-192.png", "/offline"]);
});

test("a dashboard page that redirects to /login (session ended) wipes the cached pages", async () => {
  const redirected = Object.assign(new Response("login"), {});
  Object.defineProperty(redirected, "redirected", { value: true });
  Object.defineProperty(redirected, "url", { value: `${ORIGIN}/login?next=%2Fowner` });
  const { listeners, store, cache } = loadWorker({ "/offline": "offline page", "/owner/bookings": "A's bookings" }, vi.fn().mockResolvedValue(redirected));
  const { event, respondWith } = navigate("/owner");
  listeners.fetch(event);
  await respondWith.mock.calls[0][0];
  await vi.waitFor(() => expect([...store.keys()]).toEqual(["/offline"]));
  expect(cache.put).not.toHaveBeenCalled();
});
