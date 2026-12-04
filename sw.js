// Higanteng Lente service worker — offline shell + installability
// Palitan ang VERSION tuwing may bagong update → lalabas ang "Update now" popup sa users
const VERSION = 'hl-v11';
// Relative paths: gumagana sa root domain at sa GitHub Pages (/higanteng-lente/)
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
const HOME = new URL('./', self.location).href;

self.addEventListener('install', e => {
  // Hindi agad papalit: hihintayin ang "Update now" ng user (message 'skipWaiting')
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
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Pages: network muna (laging bago), cache kapag offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(HOME, copy));
        return res;
      }).catch(() => caches.match(HOME))
    );
    return;
  }

  // Ibang files (icons, fonts, images): cache muna, saka network
  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok && (url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com|picsum\.photos/.test(url.host))) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(req, copy));
      }
      return res;
    }))
  );
});
