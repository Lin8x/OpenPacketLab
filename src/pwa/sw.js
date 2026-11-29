/* OpenPacketLab service worker: makes the web app work offline and updates it in the background.
 *
 * The build replaces self.__OPL_BUILD with { version, files, hash }. A new build means a new
 * service worker: the browser downloads it and its files in the background, then it waits until
 * the app says "skip-waiting" (the user pressed "Reload to update"), so a running lab is never
 * swapped out from under the user. Only GET requests to this site are cached; the sync server's
 * API, health checks and version.json always go to the network.
 */
const BUILD = self.__OPL_BUILD;
const CACHE = `openpacketlab-${BUILD.hash}`;
const NETWORK_ONLY = [/\/api\//, /\/healthz$/, /\/readyz$/, /\/metrics$/, /\/version\.json$/, /\/oauth\.html/];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(BUILD.files)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("openpacketlab-") && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "skip-waiting") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (NETWORK_ONLY.some((re) => re.test(url.pathname))) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (e) {
        // Offline and not cached: open the app shell for page loads.
        if (req.mode === "navigate") return (await cache.match("./index.html")) ?? (await cache.match("./"));
        throw e;
      }
    })(),
  );
});
