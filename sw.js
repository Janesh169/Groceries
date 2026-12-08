// Offline support: serve the app from cache instantly, refresh the cache in the background.
// Bump VERSION when deploying so phones pick up the new files.
const VERSION = 'v1';
const CACHE = 'maligai-' + VERSION;
const ASSETS = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/store.js', './js/seed.js', './js/icons.js', './js/firebase-config.js',
  './vendor/firebase.js',
  './fonts/plus-jakarta-sans-latin-wght-normal.woff2',
  './fonts/noto-sans-tamil-tamil-400-normal.woff2',
  './fonts/noto-sans-tamil-tamil-600-normal.woff2',
  './fonts/noto-sans-tamil-tamil-700-normal.woff2',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('maligai-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Firebase traffic goes straight to the network
  const isPage = req.mode === 'navigate';
  const key = isPage ? new Request('./index.html') : req;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res && res.ok) cache.put(key, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { e.waitUntil(network); return cached; }
    return (await network) || new Response('Offline', { status: 503 });
  })());
});
