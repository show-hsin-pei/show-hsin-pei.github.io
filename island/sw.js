const CACHE = "hean-island-4.4.2";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=4.4.2",
  "./scenarios.js?v=4.4.2",
  "./characters.js?v=4.4.2",
  "./rooms.js?v=4.4.2",
  "./art.js?v=4.4.2",
  "./life.js?v=4.4.2",
  "./issue.js?v=4.4.2",
  "./learn.js?v=4.4.2",
  "./cards.js?v=4.4.2",
  "./game.js?v=4.4.2",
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
