// Works without internet: newest version when online, saved copy when not.
const NAME = 'closet-5', FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'photo.js', 'cutout.js', 'cut-worker.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('closet-') && n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const scope = new URL(self.registration.scope), u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== scope.origin || !u.pathname.startsWith(scope.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME);
    try { const r = await fetch(e.request, { signal: AbortSignal.timeout(4000) }); if (r.ok) c.put(e.request, r.clone()); return r; }
    catch { return (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' && await c.match('index.html')) || Response.error(); }
  })());
});
