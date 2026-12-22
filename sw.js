/* Офлайн-кэш: сайт открывается на корте без интернета.
   Стратегия: отдать из кэша сразу, параллельно обновить кэш из сети. При изменении файлов меняй VERSION и ?v= здесь и в index.html, иначе новый код встретится со старыми стилями. */
const VERSION = "squash-v14";
const FILES = [
  "./",
  "index.html",
  "styles.css?v=14",
  "mobile.css?v=14",
  "data.js?v=14",
  "drills.js?v=14",
  "guide.js?v=14",
  "app.js?v=14",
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
      // страницу обновляем только вместе с новой VERSION: иначе в старый кэш попадёт
      // новый index.html, а его файлов там ещё нет — без интернета сайт не откроется
      if (cached && e.request.mode === "navigate") return cached;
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
