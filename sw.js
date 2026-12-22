// Offline-Betrieb der Web-App (nur im Browser; die Android- und iPhone-App registrieren das nicht).
// Jede Version liegt komplett in einem eigenen Cache und wird als Ganzes gewechselt: Die App startet
// immer aus dem Cache, eine neue Version lädt im Hintergrund vollständig und gilt ab dem nächsten Start.
// So kommen nie alte und neue Dateien gemischt an.
// CACHE enthält eine Prüfsumme aller Dateien. Nach jeder Änderung in www/ meldet "npm run sicherheit" den
// neuen Namen; ohne ihn bemerkt der Browser kein Update. Das Skript prüft auch, dass FILES genau die
// Dateien in www/ enthält (ohne vendor/ und Lizenztexte).
const CACHE = 'faltum-97485684c7';
const FILES = ['./', 'index.html', 'i18n-en.js', 'i18n.js', 'app.js', 'lab.js', 'workout.js', 'report.js', 'progress.js', 'cards.js', 'history.js', 'motion.js', 'native.js', 'variant.js', 'manifest.webmanifest',
  'fonts/InterVariable.woff2',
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
