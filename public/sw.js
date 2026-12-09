/* Jolt service worker: dashboard pages stay readable offline. Everything else goes straight to the network. */
const CACHE = "jolt-v1";
const PRECACHE = ["/offline", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png"];
const AREAS = ["/owner", "/provider"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

function inArea(url) {
  return url.origin === self.location.origin && AREAS.some((a) => url.pathname === a || url.pathname.startsWith(a + "/"));
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    // Only real pages: a redirect (to /login) or an error page is never kept.
    if (response.ok && !response.redirected) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch {
    return (await cache.match(request)) || (await cache.match("/offline")) || new Response("offline", { status: 503 });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  if (!inArea(new URL(request.url))) return;
  event.respondWith(networkFirst(request));
});

/** Sent on sign-out: another person may use this device next. */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-cache") {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
  }
});
