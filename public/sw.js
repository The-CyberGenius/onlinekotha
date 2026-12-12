// Service Worker for Kotha PWA
const CACHE_NAME = 'kotha-v112';
const DYNAMIC_CACHE = 'kotha-dynamic-v112';
// Pages request versioned scripts and styles. Cache them on use instead of
// downloading the entire app a second time under unversioned URLs.
const STATIC_ASSETS = ['/img/favicon.svg', '/manifest.json'];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => /^kotha-(dynamic-)?v\d+$/.test(k) && k !== CACHE_NAME && k !== DYNAMIC_CACHE).map(k => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);

    // ── Share Target: receive a file shared from WhatsApp (POST /share-target) ──
    if (e.request.method === 'POST' && url.pathname === '/share-target') {
        e.respondWith((async () => {
            const redirect = state => Response.redirect(new URL('/app?shared=' + state, self.location.origin).href, 303);
            try {
                const form = await e.request.formData();
                const file = form.get('files');
                if (!file?.size || file.size > 2 * 1024 ** 3) return redirect('failed');
                const cache = await caches.open('kotha-share');
                // Header values must support Hindi names and emoji. Bound pending storage to the most recent share.
                const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8,'0')).join('');
                const headers = new Headers({'x-share-id':id, 'x-filename':file.name?.toLowerCase().endsWith('.txt') ? 'shared_chat.txt' : 'shared_chat.zip', 'x-name-encoded':encodeURIComponent(file.name || 'shared_chat.zip')});
                await cache.put('/__shared_chat', new Response(file, { headers }));
                return redirect(id);
            } catch { return redirect('failed'); }
        })());
        return;
    }

    if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;

    // Network-first for API, navigation, and auth routes
    if (url.pathname.includes('messages?after') || url.pathname.includes('/online-count')) {
        return; // Bypass ServiceWorker entirely for real-time polling to reduce DevTools noise
    }
    
    if (e.request.mode === 'navigate' || url.pathname.startsWith('/api/') || url.pathname === '/app' || url.pathname === '/login.html') {
        // SSE route MUST bypass Service Worker completely
        if (url.pathname === '/api/admin/playground') {
            return;
        }
        e.respondWith(
            fetch(e.request).catch(() => caches.match(e.request))
        );
        return;
    }
    
    // Always fetch admin files from network (never stale cache)
    if (url.pathname.includes('admin')) {
        e.respondWith(
            fetch(e.request).catch(() => caches.match(e.request))
        );
        return;
    }

    // Only explicitly versioned public bundles can bypass a repeat network trip.
    if (/^\/(js|css)\/[^/]+\.(js|css)$/.test(url.pathname) && url.searchParams.has('v')) {
        e.respondWith((async () => {
            const cache = await caches.open(DYNAMIC_CACHE);
            const hit = await cache.match(e.request);
            if (hit) return hit;
            const response = await fetch(e.request);
            if (response.ok && !response.redirected) {
                await cache.put(e.request, response.clone()).catch(() => {});
            }
            return response;
        })());
        return;
    }

    // Network-first for JavaScript, CSS, and HTML so updates are applied immediately
    if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('.html')) {
        e.respondWith(
            fetch(e.request).then(response => {
                if (response && response.status === 200) {
                    const copy = response.clone();
                    caches.open(DYNAMIC_CACHE).then(cache => cache.put(e.request, copy));
                }
                return response;
            }).catch(() => caches.match(e.request))
        );
        return;
    }

    // Cache-first for other static assets (images, fonts, icons)
    e.respondWith(
        caches.match(e.request).then(cached => cached || fetch(e.request))
    );
});
