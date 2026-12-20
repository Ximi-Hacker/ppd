/* Offline support: app files are cached; when online the newest version is always fetched first. */
const CACHE = "ghostnet-v8";
const SHELL = [
  "./", "index.html", "style.css", "app.js", "core.js", "icons.js", "manifest.webmanifest",
  "vendor/vis-network.min.js", "vendor/pdf.min.js", "vendor/pdf.worker.min.js",
  "brand/logo.png", "brand/splash-bg.jpg", "vendor/fonts/orbitron-500.woff2", "vendor/fonts/orbitron-700.woff2",
  "brand/icon-180.png", "brand/icon-192.png", "brand/icon-512.png", "brand/icon-maskable-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/v/")) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
