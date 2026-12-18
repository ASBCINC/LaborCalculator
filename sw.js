// ASBC Labor Calculator service worker (v11.66.0): offline-ready, network-first.
const CACHE_NAME = 'asbc-tools-v11.66.0';
// update marker for app copies older than v11.11.1 (their update check only looks for this name): asbc-calc-v11.66.0
const CORE_ASSETS = [
  './',
  './index.html',
  './calculator.js',
  './calculator.css',
  './log.html',
  './pricing.js',
  './leaderboard-core.js',
  './jobs.html',
  './jobs-app.js',
  './jobs.css',
  './signoff.html',
  './calendar.html',
  './home.html',
  './users.html',
  './store-calendar.html',
  './outlook-feed.js',
  './inbox.js',
  './design.html',
  './knowledge.html',
  './labor-review.html',
  './tool-wire.html',
  './tool-poe.html',
  './tool-tv.html',
  './tool-rack.html',
  './tool-shades.html',
  './tool-lighting.html',
  './tool-ip.html',
  './tool-room.html',
  './roles.js',
  './tailwind.css',
  './dtools-schedule.js',
  './dtools-tasks.js',
  './nav.js',
  './health.js',
  './ramp.js',
  './expenses.html',
  './update-check.js',
  './tools.css',
  './sidebar.js',
  './alerts.js',
  './diag.js',
  './manifest.json',
  './labor-catalog.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png',
  './favicon.svg',
  './bo-california-logo.png',
  './asbc-logo.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

// v11.13.0 when a NEW version takes over (an older cache existed), app pages sitting in the background reload themselves, so a
// phone that keeps the installed app open for days (old copies never asked to update) is current the next time it's opened.
// Pages on screen are left alone (they get the "Update available" button); job reports save as they're typed.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => { const old = keys.filter((key) => key !== CACHE_NAME); return Promise.all(old.map((key) => caches.delete(key))).then(() => old.length); })
      .then((hadOld) => self.clients.claim().then(() => hadOld))
      .then((hadOld) => hadOld ? self.clients.matchAll({ type: 'window' }).then((list) => Promise.all(list
        .filter((c) => c.visibilityState === 'hidden' && c.url.startsWith(self.registration.scope) && typeof c.navigate === 'function')
        .map((c) => c.navigate(c.url).catch(() => null)))) : null)
      .catch(() => null)
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname === 'firestore.googleapis.com' || url.hostname === 'script.google.com' || url.hostname.endsWith('.workers.dev')) return;  // v10.6.0 job photos stay out of the offline cache

  event.respondWith(
    // v8.25.0: same-origin files always ask GitHub "has this changed?" so a push reaches phones right away (no 10-minute cache)
    (url.origin === self.location.origin ? fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(request))
      .then((response) => {
        // v8.18.0: also keep the Firebase library (www.gstatic.com) so the Jobs page opens with no signal
        if (response && ((response.ok && url.origin === self.location.origin) || url.hostname === 'www.gstatic.com')) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html')))
  );
});
