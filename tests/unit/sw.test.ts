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
  return { listeners, caches, cache };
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

test("clear-cache deletes every cache", async () => {
  const { listeners, caches } = loadWorker();
  const waitUntil = vi.fn();
  listeners.message({ data: { type: "clear-cache" }, waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(caches.delete).toHaveBeenCalledWith("jolt-v1");
  expect(caches.delete).toHaveBeenCalledWith("old");
});
