/* Офлайн-кэш: сайт открывается на корте без интернета.
   Стратегия: отдать из кэша сразу, параллельно обновить кэш из сети. При изменении файлов меняй VERSION и ?v= здесь и в index.html, иначе новый код встретится со старыми стилями. */
const VERSION = "squash-v12";
const FILES = [
  "./",
  "index.html",
  "styles.css?v=12",
  "mobile.css?v=12",
  "data.js?v=12",
  "drills.js?v=12",
  "guide.js?v=12",
  "app.js?v=12",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      // cache: "reload" — мимо HTTP-кэша браузера, иначе в новую версию попадут старые файлы
      .then((c) =>
        c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  if (
    e.request.method !== "GET" ||
    new URL(e.request.url).origin !== location.origin
  )
    return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      // у стилей и скриптов ?v= значим: иначе новая страница получит старые файлы
      const cached = await cache.match(e.request, {
        ignoreSearch: e.request.mode === "navigate",
      });
      const network = fetch(e.request, { cache: "no-cache" })
        .then((res) => {
          if (res.ok) cache.put(e.request, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
