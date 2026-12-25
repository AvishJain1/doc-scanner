// Offline support: cache the whole app on install and serve it from the cache.
// Change VERSION whenever a file changes, so installed copies pick up the update.
const VERSION = 'flatbed-77477e50';
const PREFIX = 'flatbed-';
const EXTRAS = `${PREFIX}extras-f601587d`;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css',
  'fonts/geologica-latin-wght-normal.woff2',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
  'js/app.js',
  'js/dates.js',
  'js/detect.js',
  'js/filters.js',
  'js/geometry.js',
  'js/icons.js',
  'js/idb.js',
  'js/ocr.js',
  'js/pdf.js',
  'js/sample.js',
  'js/steps.js',
  'js/tour.js',
  'js/ui.js',
  'js/worker.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// Other apps can share this origin, so only clear this app's own old caches.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== VERSION && k !== EXTRAS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = request.mode === 'navigate' ? await cache.match('index.html') : await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    if (!request.url.includes('/vendor/ocr/')) return fetch(request);
    // Big files that only some people need are kept the first time they're used.
    const extra = await caches.open(EXTRAS); const kept = await extra.match(request);
    if (kept) return kept;
    const res = await fetch(request); if (res.ok) await extra.put(request, res.clone());
    return res;
  })());
});
