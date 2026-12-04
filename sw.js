// Higanteng Lente service worker — offline shell + installability
// Palitan ang VERSION tuwing may bagong update → lalabas ang "I-update ngayon" popup sa users
const VERSION = 'hl-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', e => {
  // Hindi agad papalit: hihintayin ang "I-update ngayon" ng user (message 'skipWaiting')
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
});

self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  // Huwag i-cache ang API (bookings/payments) at mga request na hindi GET
  if (req.method !== 'GET' || url.pathname.startsWith('/api/')) return;

  // Pages: network muna (laging bago), cache kapag offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put('/', copy));
        return res;
      }).catch(() => caches.match('/'))
    );
    return;
  }

  // Ibang files (icons, fonts, images): cache muna, saka network
  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok && (url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com|picsum\.photos|fastly\.picsum/.test(url.host))) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(req, copy));
      }
      return res;
    }))
  );
});
