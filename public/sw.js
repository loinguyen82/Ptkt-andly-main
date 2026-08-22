const CACHE = "spidertrade-v2";
const ASSETS = ["/"];
const DEV_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Never intercept Vite/HMR requests during local development.
  if (DEV_HOSTS.has(url.hostname) && (url.port === "8080" || url.port === "5173")) return;
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") ||
    e.request.url.includes("/binance-api")
    || e.request.url.includes("/binance-futures-api")
    || e.request.url.includes("binance.vision")
    || e.request.url.includes("fapi.binance.com")
  ) {
    return;
  }
  // A cached HTML shell can reference hashed chunks removed by a later Pages
  // deployment. Always prefer the network for navigations, with the cached
  // shell used only as an offline fallback.
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(() => caches.match("/")));
    return;
  }
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
