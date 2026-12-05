// Offline-Betrieb der Web-App (nur im Browser, die Android- und iPhone-App registrieren das nicht).
// Erst das Netz, damit jede neue Version sofort ankommt. Ohne Netz oder nach 4 Sekunden ohne
// Antwort der zuletzt geladene Stand, damit die App auch in der Halle ohne Empfang startet.
// shortcut: Dateiliste von Hand. Neue Dateien in www/ hier ergänzen, sonst fehlen sie offline,
// bis sie einmal online geladen wurden.
const CACHE = 'faltum';
const FILES = ['./', 'index.html', 'app.js', 'native.js', 'manifest.webmanifest',
  'fonts/inter-400.woff', 'fonts/inter-500.woff', 'fonts/inter-600.woff', 'fonts/tektur-400.woff',
  'img/sensor-court.webp', 'img/sensor-kreide.webp', 'img/sensor-onyx.webp', 'img/icon-192.png', 'img/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;   // Rangliste und Fremdes nicht anfassen
  e.respondWith((async () => {
    const net = fetch(req).then(res => {
      if (res.status === 200) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); }
      return res;
    });
    net.catch(() => {});
    try {
      return await Promise.race([net, new Promise((_, fail) => setTimeout(fail, 4000))]);
    } catch {
      const hit = await caches.match(req, { ignoreSearch: true })
        || (req.mode === 'navigate' && await caches.match('index.html'));
      return hit || net;
    }
  })());
});
