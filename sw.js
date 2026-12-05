const SCOPE = self.registration.scope;
const CACHE_PREFIX = 'spreadsignal:' + SCOPE + ':';
const CACHE = CACHE_PREFIX + 'v53';
const ASSETS = ["./", "./index.html", "./analytics.js", "./analytics.css", "./styles.css", "./data-service.js", "./app.js", "./manifest.webmanifest", "./icon.svg", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./spreadsignal-lockup.svg", "./data/cdc-wastewater.json"];
const cacheableFiles = new Set(ASSETS.map(asset => new URL(asset, SCOPE).href));

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(asset => new Request(asset, { cache: 'reload' })))).then(() => self.skipWaiting())
));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
    .map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return;
  const isNavigation = request.mode === 'navigate';
  if (!isNavigation && !cacheableFiles.has(request.url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    let response;
    try {
      response = await fetch(request);
    } catch {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (isNavigation) return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    }
    if (response.ok && !response.redirected && cacheableFiles.has(request.url)) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  })());
});
