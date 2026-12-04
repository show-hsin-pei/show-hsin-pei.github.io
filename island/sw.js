const CACHE = "hean-island-4.4.1";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=4.4.1",
  "./scenarios.js?v=4.4.1",
  "./characters.js?v=4.4.1",
  "./rooms.js?v=4.4.1",
  "./art.js?v=4.4.1",
  "./life.js?v=4.4.1",
  "./issue.js?v=4.4.1",
  "./learn.js?v=4.4.1",
  "./cards.js?v=4.4.1",
  "./game.js?v=4.4.1",
  "./manifest.json",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(ASSETS).catch(function () {});
  }));
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) { return key !== CACHE; }).map(function (key) { return caches.delete(key); }));
  }));
  self.clients.claim();
});

self.addEventListener("fetch", function (event) {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== "GET") return;
  event.respondWith(caches.match(event.request).then(function (cached) {
    const fresh = fetch(event.request).then(function (res) {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
      }
      return res;
    }).catch(function () { return cached; });
    return cached || fresh;
  }));
});
