/* HostSync field worker offline shell.
 * Cache the app shell so an already-opened job list survives a lost signal.
 * Never cache API responses — jobs and proof must always come from the server.
 *
 * Assets are network-first: a fresh deploy must be picked up on the next load,
 * with the cached copy used only when the network is unavailable. Bump CACHE
 * when the shell list changes so old caches are deleted on activate.
 */
const CACHE = 'hostsync-shell-v2';
const SHELL = ['/', '/my-jobs', '/index.html', '/assets/app.css', '/assets/app.js', '/assets/logo.jpeg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => caches.match('/my-jobs'))
    );
    return;
  }
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request).then((cached) => cached || Response.error()))
  );
});
