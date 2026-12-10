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

/** Web Push from Jolt's sender: { title, body, url, id }. */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Jolt";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" && data.body ? data.body : "لديك تحديث جديد في Jolt.",
      dir: "rtl",
      lang: "ar",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: typeof data.id === "string" ? data.id : undefined,
      data: { url: typeof data.url === "string" ? data.url : "/" },
    }),
  );
});

/** Opens the notification's page in an existing Jolt tab when there is one. Only Jolt's own pages. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || "/";
  let target = new URL("/", self.location.origin).href;
  try {
    const u = new URL(raw, self.location.origin);
    if (u.origin === self.location.origin) target = u.href;
  } catch {
    // keep the home page
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (tabs) => {
      const tab = tabs.find((c) => new URL(c.url).origin === self.location.origin);
      if (tab) {
        await tab.navigate(target).catch(() => {});
        return tab.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
