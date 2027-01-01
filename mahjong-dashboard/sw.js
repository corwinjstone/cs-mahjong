// Jade Table Studio: opens instantly from the Home Screen; the numbers themselves always come fresh from Firebase.
const CACHE = 'studio-v10';
const CORE = ['./', './index.html', './app.js', './customers.js', './feedback.js', './inbox.js', './drill.js', './manifest.webmanifest', './icon192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || !u.pathname.includes('/admin/')) return;
  e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => { if (res.ok) caches.open(CACHE).then(c => c.put(r, res.clone())); return res; }).catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('./index.html'))));
});
// pressing a new-message notification brings the Studio forward on that message
self.addEventListener('notificationclick', e => {
  e.notification.close(); const id = e.notification.data && e.notification.data.id;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async cs => { const c = cs.find(x => x.url.includes('/admin/')); if (c) { await c.focus(); c.postMessage({ openMessage: id }); } else await self.clients.openWindow('./'); }));
});
