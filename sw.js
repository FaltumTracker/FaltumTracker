// Offline-Betrieb der Web-App (nur im Browser; die Android- und iPhone-App registrieren das nicht).
// Jede Version liegt komplett in einem eigenen Cache und wird als Ganzes gewechselt: Die App startet
// immer aus dem Cache, eine neue Version lädt im Hintergrund vollständig und gilt ab dem nächsten Start.
// So kommen nie alte und neue Dateien gemischt an.
// CACHE enthält eine Prüfsumme aller Dateien. Nach jeder Änderung in www/ meldet "npm run sicherheit" den
// neuen Namen; ohne ihn bemerkt der Browser kein Update. Das Skript prüft auch, dass FILES genau die
// Dateien in www/ enthält (ohne vendor/ und Lizenztexte).
const CACHE = 'faltum-52b3b52da1';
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
    .then(keys => Promise.all(keys.filter(k => k.startsWith('faltum') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;   // Rangliste und Fremdes nicht anfassen
  e.respondWith(caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || fetch(req)));
});
