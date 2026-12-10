// WorSync service worker
// Bump this number on every deploy so old caches are cleaned up.
const CACHE_VERSION = 'v15';
const APP_CACHE = `worsync-app-${CACHE_VERSION}`;
const LIB_CACHE = `worsync-lib-${CACHE_VERSION}`;

const APP_SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png'
];

// Firebase SDK modules are loaded from this host.
// Caching them is what lets the app start with no internet.
const LIB_HOSTS = ['www.gstatic.com'];

// Live data and generated images: never cache, never intercept.
const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'cloudfunctions.net',
  'api.qrserver.com'
];

self.addEventListener('install', (event) => {
  // One missing file must not break the whole install, so add them one by one.
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('worsync-') && k !== APP_CACHE && k !== LIB_CACHE)
            .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// Try the network first (so deploys show up right away), but fall back to the
// cache if the network is offline or slower than the timeout.
function networkFirst(request, cacheName, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const fromCache = () => caches.match(request, { ignoreSearch: true });

    const timer = setTimeout(() => {
      fromCache().then((hit) => { if (hit && !settled) { settled = true; resolve(hit); } });
    }, timeoutMs);

    fetch(request)
      .then((response) => {
        clearTimeout(timer);
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        if (!settled) { settled = true; resolve(response); }
      })
      .catch(() => {
        clearTimeout(timer);
        fromCache().then((hit) => {
          if (settled) return;
          settled = true;
          resolve(hit || new Response('Offline', { status: 503, statusText: 'Offline' }));
        });
      });
  });
}

// Serve instantly from cache, refresh in the background (good for versioned library files).
function staleWhileRevalidate(request, cacheName) {
  return caches.open(cacheName).then((cache) =>
    cache.match(request).then((hit) => {
      const refresh = fetch(request)
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
          return response;
        })
        .catch(() => hit);
      return hit || refresh;
    })
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (BYPASS_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))) return;

  // Firebase SDK / Tailwind
  if (LIB_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request, LIB_CACHE));
    return;
  }

  // Our own files
  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      // Pages: fall back to the cached index.html when offline
      event.respondWith(
        networkFirst(request, APP_CACHE, 4000).then((res) =>
          res && res.status !== 503 ? res : caches.match('/index.html').then((hit) => hit || res)
        )
      );
      return;
    }
    event.respondWith(networkFirst(request, APP_CACHE, 4000));
  }
});
