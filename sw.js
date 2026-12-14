/* PDFly Tools: one shared service worker for every page.
   Upload this file once. New tool pages never need a change here. */
const VERSION = 'pdfly-v19';
const CORE = ['./', './index.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION).then((c) => Promise.allSettled(CORE.map((u) => c.add(u)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* A page can ask the worker to save other pages for offline use:
   postMessage({type: 'cache', urls: ['compress-pdf.html', ...]}) */
self.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || d.type !== 'cache' || !Array.isArray(d.urls)) return;
  const source = e.source;
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    let ok = 0, failed = 0;
    await Promise.all(d.urls.map(async (u) => {
      try {
        const url = new URL(u, self.registration.scope);
        if (url.origin !== self.location.origin) { failed++; return; }
        const res = await fetch(url.href, {cache: 'reload'});
        if (res && res.status === 200) { await cache.put(url.href, res); ok++; } else { failed++; }
      } catch (err) { failed++; }
    }));
    if (source && source.postMessage) source.postMessage({type: 'cached', ok, failed, total: d.urls.length});
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (!/^https?:$/.test(url.protocol)) return;

  // Pages: network first, then the saved copy, then the home page
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, {ignoreSearch: true}).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Everything else (fonts, scripts, images, libraries): saved copy first, refreshed in the background
  e.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
