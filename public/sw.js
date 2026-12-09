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

/** Drops every stored dashboard page (and older caches), keeping the offline page and icons. */
async function clearPages() {
  const names = await caches.keys();
  await Promise.all(names.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
  const cache = await caches.open(CACHE);
  const keep = new Set(PRECACHE);
  const entries = await cache.keys();
  await Promise.all(entries.filter((r) => !keep.has(new URL(r.url).pathname)).map((r) => cache.delete(r)));
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.redirected && new URL(response.url).pathname === "/login") {
      // The session ended (expired, suspended, signed out elsewhere): the next person must not see these pages offline.
      clearPages().catch(() => {});
    } else if (response.ok && !response.redirected) {
      // Only real pages are kept; error pages never are.
      cache.put(request, response.clone()).catch(() => {});
    }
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

/** Sent on sign-out and sign-in: another person may use this device. */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-cache") event.waitUntil(clearPages());
});
