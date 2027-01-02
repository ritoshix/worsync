// Deploy the HTML, its versioned assets, and the Firebase modules as one offline shell.
const CACHE_VERSION = 'v86';
const RELEASE = '1.7.6';
const APP_CACHE = `worsync-app-${CACHE_VERSION}`;
const LIB_CACHE = `worsync-lib-${CACHE_VERSION}`;

const SHELL_PAGES = new Set(['/index.html', '/presenter.html']);
const VERSIONED_ASSETS = new Set(['js/local-host.js', 'js/presenter-remote.js', 'js/service-theme.js', 'js/deck-import.js', 'js/live-desk.js', 'js/projector-media.js', 'js/media-library.js', 'js/musicians.js', 'js/performance.js', 'js/chart-import.js', 'js/studio.js', 'js/library-tools.js', 'js/chart-music.js', 'js/service-tools.js', 'js/releases.js', 'js/theme-init.js', 'js/ui.js', 'css/style.css', 'js/app.js', 'css/presenter.css', 'js/presenter.js']
    .map((file) => `/${file}?v=${RELEASE}`));
// These readers are cached on first use, keeping mobile installs small.
const READERS = new Set(['/js/vendor/pdf.min.mjs?v=6.5.438',
    '/js/vendor/pdf.worker.min.mjs?v=6.5.438', '/js/vendor/pptx.min.js?v=4.1.5']);
const STATIC_ASSETS = new Set([
    '/js/firebase-config.js',
    '/js/chart-sections.js',
    '/js/chart-music.js',
    '/js/clock.js',
    '/js/slide-organizer.js',
    '/js/pixabay.js',
    '/js/presenter-bible.js',
    '/js/room-hosting.js',
    '/js/room-history.js',
    '/js/public-rooms.js',
    '/manifest.json',
    '/icons/worsync.svg',
    '/icons/worsync-dark.svg',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/icon-maskable-512.png',
    '/icons/apple-touch-icon.png'
]);
const FIREBASE_MODULES = new Set(['app', 'auth', 'firestore'].map((module) =>
    `https://www.gstatic.com/firebasejs/10.8.0/firebase-${module}.js`));

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const appCache = await caches.open(APP_CACHE);
        const libraryCache = await caches.open(LIB_CACHE);
        await Promise.all([
            appCache.addAll([...SHELL_PAGES, ...VERSIONED_ASSETS, ...STATIC_ASSETS]
                .map((path) => new Request(path, { cache: 'reload' }))),
            Promise.all([...FIREBASE_MODULES].map(async (url) => {
                const cached = await caches.match(url);
                if (cached?.ok && cached.type !== 'opaque') {
                    await libraryCache.put(url, cached);
                } else {
                    await libraryCache.add(new Request(url, { mode: 'cors', cache: 'reload' }));
                }
            }))
        ]);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        await self.clients.claim();
        const keys = await caches.keys();
        await Promise.all(keys
            .filter((key) => /^worsync-(app|lib)-/.test(key) && key !== APP_CACHE && key !== LIB_CACHE)
            .map((key) => caches.delete(key)));
    })());
});

function offlineResponse() {
    return new Response('Offline', { status: 503, statusText: 'Offline' });
}

async function cacheFirst(request, name) {
    const cache = await caches.open(name);
    const saved = await cache.match(request);
    if (saved) return saved;

    try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone()).catch(() => {});
        return response;
    } catch {
        return offlineResponse();
    }
}

function networkFirstPage(event, page) {
    const cache = caches.open(APP_CACHE);
    const saved = cache.then((store) => store.match(page));
    const network = fetch(event.request).then(async (response) => {
        if (response.ok) {
            const store = await cache;
            // Retain the matching offline HTML installed with the versioned assets.
            const script = page === '/presenter.html' ? 'js/presenter.js' : 'js/app.js';
            const pageVersion = (await response.clone().text()).includes(`src="${script}?v=${RELEASE}"`);
            if (pageVersion) await store.put(page, response.clone()).catch(() => {});
        }
        if (response.status >= 500) return (await saved) || response;
        return response;
    }).catch(async () => (await saved) || offlineResponse());

    event.waitUntil(network.then(() => {}));
    let timer;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(async () => {
            const fallback = await saved;
            if (fallback) resolve(fallback);
        }, 4000);
    });
    return Promise.race([network, timeout]).finally(() => clearTimeout(timer));
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    if (FIREBASE_MODULES.has(request.url)) {
        event.respondWith(cacheFirst(request, LIB_CACHE));
        return;
    }

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    const page = url.pathname === '/' ? '/index.html' : url.pathname;
    if (request.mode === 'navigate' && SHELL_PAGES.has(page)) {
        event.respondWith(networkFirstPage(event, page));
    } else if (READERS.has(url.pathname + url.search)) {
        event.respondWith(cacheFirst(request, LIB_CACHE));
    } else if (VERSIONED_ASSETS.has(url.pathname + url.search) || STATIC_ASSETS.has(url.pathname)) {
        event.respondWith(cacheFirst(request, APP_CACHE));
    }
});
