// Skills Connect service worker. Network first, then the saved page.
const CACHE = "sc-shell-v3";
const SHELL = [
  "./",
  "index.html",
  "offline.html",
  "app.css",
  "assets/skills-connect.css",
  "assets/logo.svg",
  "assets/logo-on-dark.svg",
  "assets/icon.svg",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/bg-pattern.svg",
  "assets/bg-hero.svg",
  "assets/bg-hero-mobile.svg",
  "assets/bg-auth.svg",
  "manifest.webmanifest",
  "js/main.js",
  "js/shell.js",
  "js/actions.js",
  "js/api.js",
  "js/client.js",
  "js/config.js",
  "js/live-db.js",
  "js/state.js",
  "js/ui.js",
  "js/util.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(async () => {
        const open = await self.clients.matchAll();
        if (!open.length) self.skipWaiting();
      })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const saved = await caches.match(request);
        if (saved) return saved;
        if (request.mode === "navigate") {
          return (await caches.match("offline.html")) || (await caches.match("index.html"));
        }
        return new Response("", { status: 504, statusText: "Offline" });
      })
  );
});
