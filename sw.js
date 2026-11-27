const VERSION = 'c2';
const scope = self.registration.scope;
const CACHE = 'entre-lineas-' + VERSION + '-' + scope;
const ASSETS = ['index.html', 'app.js', 'tarjetas.js', 'styles.css', 'manifest.webmanifest', 'icons/cartas.svg', 'icons/cartas-192.png', 'icons/cartas-512.png', 'icons/cartas-180.png', 'fonts/inter-latin-wght-normal.woff2'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE && key.startsWith('entre-lineas-') && key.endsWith('-' + scope)) {
        await caches.delete(key);
      }
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(event.request.mode === 'navigate' ? 'index.html' : event.request);
    return cached || fetch(event.request);
  }));
});
