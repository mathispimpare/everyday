const scope = new URL(self.registration.scope);
const cachePrefix = `everyday-v2:${scope.pathname}:`;
const cacheName = cachePrefix + VERSION;
const assets = new Map(FILES.map(([path, integrity]) => [new URL(path, scope).href, integrity]));
const index = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll([...assets].map(([url, integrity]) => new Request(url, { cache: 'reload', integrity })));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const entryPage = request.mode === 'navigate' && url.origin === scope.origin
    && (url.pathname === scope.pathname || url.pathname === new URL(index).pathname);
  const key = entryPage ? index : url.href;
  if (!assets.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(key);
    if (cached) return cached;
    // Restore an individually evicted asset only if it belongs to this release.
    const response = await fetch(new Request(key, { cache: 'reload', integrity: assets.get(key) }));
    if (response.ok) await cache.put(key, response.clone());
    return response;
  })());
});

self.addEventListener('message', event => {
  const reply = event.ports[0];
  if (event.data !== 'everyday-cache-status' || !reply) return;
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const keys = new Set((await cache.keys()).map(request => request.url));
    reply.postMessage([...assets.keys()].every(url => keys.has(url)));
  })());
});
