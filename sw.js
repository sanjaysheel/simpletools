const CACHE_NAME = "simple-tools-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./data-converter.html",
  "./json-formatter.html",
  "./sql-formatter.html",
  "./compare.html",
  "./security-tools.html",
  "./uidv4.html",
  "./uidv3.html",
  "./uidv5.html",
  "./uidvalidate.html",
  "./uidversion.html",
  "./styles.css",
  "./uuid-core.js",
  "./dev-core.js",
  "./text-core.js",
  "./extra-core.js",
  "./xlsx-core.js",
  "./convert-core.js",
  "./app.js",
  "./favicon.svg",
  "./og-image.png",
  "./site.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigations (so updates land smoothly), cache fallback offline
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((m) => m || caches.match("./index.html")))
    );
    return;
  }

  // Cache-first for static JS/CSS/icons
  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});
