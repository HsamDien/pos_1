/**
 * service-worker.js — MarketPOS PWA Service Worker
 *
 * Fix #5: Proper cache strategies:
 *   - Versioned cache name (bump CACHE_VERSION on deploy to bust stale files)
 *   - Cache-first for app shell (HTML, CSS, JS)
 *   - Stale-while-revalidate for fonts
 *   - Network-only for Apps Script API calls
 *   - Network-first with cache fallback for everything else
 */

const CACHE_VERSION = 'v4';                          // Fix #5: bump on every deploy
const CACHE_STATIC  = `marketpos-static-${CACHE_VERSION}`;
const CACHE_FONTS   = `marketpos-fonts-${CACHE_VERSION}`;

// App shell — these are cache-first (Fix #5)
const STATIC_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './db.js',
  './sync.js',
  './auth.js',
  './scanner.js',
  './manifest.json',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
];

// Font origins — stale-while-revalidate (Fix #5)
const FONT_ORIGINS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

// ── INSTALL ────────────────────────────────────────────────

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATIC).then(cache =>
      // Cache what we can; ignore individual failures
      Promise.allSettled(
        STATIC_ASSETS.map(url => cache.add(url).catch(err =>
          console.warn('[SW] Pre-cache miss:', url, err.message)
        ))
      )
    ).then(() => {
      console.log(`[SW] Installed cache ${CACHE_STATIC}`);
      return self.skipWaiting();
    })
  );
});

// ── ACTIVATE ───────────────────────────────────────────────
// Fix #5: delete ALL caches that don't match current version

self.addEventListener('activate', (event) => {
  const CURRENT = new Set([CACHE_STATIC, CACHE_FONTS]);
  event.waitUntil(
    caches.keys().then(names =>
      Promise.all(
        names
          .filter(n => !CURRENT.has(n))
          .map(n => { console.log('[SW] Deleting stale cache:', n); return caches.delete(n); })
      )
    ).then(() => self.clients.claim())
  );
});

// ── FETCH ──────────────────────────────────────────────────

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Apps Script API — always network, never cache (Fix #5, #6)
  if (url.hostname.includes('script.google.com')) return;

  // 2. Fonts — stale-while-revalidate (Fix #5)
  if (FONT_ORIGINS.some(o => url.hostname.includes(o))) {
    event.respondWith(staleWhileRevalidate(request, CACHE_FONTS));
    return;
  }

  // 3. App shell static assets — cache-first (Fix #5)
  const isStatic = STATIC_ASSETS.some(asset => {
    try { return url.pathname === new URL(asset, self.location.origin).pathname; }
    catch { return request.url.endsWith(asset); }
  });

  if (isStatic) {
    event.respondWith(cacheFirst(request, CACHE_STATIC));
    return;
  }

  // 4. Everything else — network-first with cache fallback
  event.respondWith(networkFirst(request, CACHE_STATIC));
});

// ── STRATEGIES ─────────────────────────────────────────────

/** Cache-first: serve from cache; fetch + update cache on miss. */
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('Offline', { status: 503 });
  }
}

/**
 * Stale-while-revalidate: serve cache immediately,
 * then update cache in background. Fix #5.
 */
async function staleWhileRevalidate(request, cacheName) {
  const cache  = await caches.open(cacheName);
  const cached = await cache.match(request);

  const fetchPromise = fetch(request).then(response => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => cached || new Response('Offline', { status: 503 }));

  return cached || fetchPromise;
}

/** Network-first: try network; fall back to cache. */
async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    return cached || new Response('Offline', { status: 503 });
  }
}
