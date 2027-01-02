// Network first, always checking for a newer file, so updates arrive straight away; cached copy when offline. Add new files to FILES.
const C = 'blueline-30', FILES = ['./', 'index.html', 'style.css', 'flow.js', 'strong.js', 'coach.js', 'quick.js', 'gym.js', 'fonts/bricolage.woff2', 'fonts/figtree.woff2', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('blueline-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(e.request, k))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
// The morning message, and opening the right screen when it's tapped.
self.addEventListener('push', e => { let m = {}; try { m = e.data.json(); } catch { /* show the fallback */ } const old = m.tag === 'rest' ? self.registration.getNotifications({ tag: 'resting' }).then(l => l.forEach(n => n.close())).catch(() => {}) : 0; e.waitUntil(Promise.all([old, self.registration.showNotification(m.title || 'Blue Line', { body: m.body || 'Open the app for today\'s plan.', tag: m.tag || 'morning', renotify: true, icon: 'icon-192.png', data: { tab: m.tab } })])); });
self.addEventListener('notificationclick', e => { e.notification.close(); const t = e.notification.data?.tab, tab = ['week', 'ahead', 'gym'].includes(t) ? t : 'today'; e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async c => { if (c[0]) { await c[0].focus(); c[0].postMessage({ tab }); } else await self.clients.openWindow(tab === 'today' ? './' : './#' + tab); })); });
