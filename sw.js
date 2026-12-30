// ASBC Labor Calculator service worker (v14.42.0): offline-ready, network-first.
const CACHE_NAME = 'asbc-tools-v14.42.0';
// update marker for app copies older than v11.11.1 (their update check only looks for this name): asbc-calc-v14.42.0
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
  './dtools-update.js',
  './won-jobs.js',
  './attach.js',
  './live.js',
  './notes.js',
  './clients.html',
  './myday.html',
  './projects.html',
  './parts.js',
  './sync-now.js',
  './help.html',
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
  './push.js',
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
      .then((cache) => cache.addAll(CORE_ASSETS.map((u) => new Request(u, { cache: 'reload' }))))  // v11.70.0 straight from GitHub, never the browser's 10-minute copy
      .then(() => self.skipWaiting())
  );
});

// v11.13.0 when a NEW version takes over (an older cache existed), app pages sitting in the background reload themselves, so a
// phone that keeps the installed app open for days (old copies never asked to update) is current the next time it's opened.
// Pages on screen are left alone (they get the "Update available" button); job reports save as they're typed.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => { const old = keys.filter((key) => key !== CACHE_NAME && key !== 'asbc-photos'); return Promise.all(old.map((key) => caches.delete(key))).then(() => old.length); })
      .then((hadOld) => self.clients.claim().then(() => hadOld))
      .then((hadOld) => hadOld ? self.clients.matchAll({ type: 'window' }).then((list) => Promise.all(list
        .filter((c) => c.visibilityState === 'hidden' && c.url.startsWith(self.registration.scope) && typeof c.navigate === 'function')
        .map((c) => c.navigate(c.url).catch(() => null)))) : null)
      .catch(() => null)
  );
});

// v11.70.0 offline-first. Field phones on a weak signal used to wait for GitHub before anything showed.
//  - app files (js/css/images) and the Firebase library: served from the phone's copy at once, refreshed in the background
//    (a new version still arrives the usual way: the version bump replaces this whole cache when the new worker installs);
//  - pages (HTML): network first, but after 3.5 s the saved copy is shown (same page, any ?query);
//  - job photos from the relay: kept in their own cache (keys never change), so a job's photos open with no signal.
const PHOTO_CACHE = 'asbc-photos';
const fromNet = (request, url) => url.origin === self.location.origin ? fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(request);
const keep = (request, response) => { if (response && response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {}); } return response; };
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname.endsWith('.workers.dev') && /^\/photo\/[\w-]+\/[\w-]+\.jpg$/.test(url.pathname)) {
    event.respondWith(caches.open(PHOTO_CACHE).then((c) => c.match(request).then((hit) => hit || fetch(request).then((r) => { if (r && r.ok) c.put(request, r.clone()).catch(() => {}); return r; }))));
    return;
  }
  if (url.hostname === 'firestore.googleapis.com' || url.hostname === 'script.google.com' || url.hostname.endsWith('.workers.dev')) return;
  const own = url.origin === self.location.origin, lib = url.hostname === 'www.gstatic.com';
  if (!own && !lib) return;  // everything else (fonts, CDNs, APIs) goes straight to the network as before
  const page = request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html');
  if (page) {
    event.respondWith(new Promise((resolve) => {
      let done = false; const fin = (r) => { if (!done && r) { done = true; resolve(r); } };
      const saved = () => caches.match(request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'));
      const net = fromNet(request, url).then((r) => keep(new Request(url.origin + url.pathname), r));
      net.then((r) => { if (r && r.ok) fin(r); else saved().then((h) => fin(h || r)); }).catch(() => saved().then((h) => fin(h || Response.error())));
      setTimeout(() => saved().then((h) => fin(h)), 3500);
    }));
    return;
  }
  event.respondWith(caches.match(request).then((hit) => {
    const net = fromNet(request, url).then((r) => (own ? (r.ok ? keep(request, r) : r) : keep(request, r)));
    if (hit) { event.waitUntil(net.catch(() => null)); return hit; }
    return net.catch(() => caches.match('./index.html'));
  }));
});

// v11.71.0 phone alerts (Firebase Cloud Messaging, sent by the relay alongside each Teams message): show the notification,
// and a tap opens (or focuses) the app on the page the message links to.
self.addEventListener('push', (event) => {
  let d = {}; try { d = event.data ? event.data.json() : {}; } catch (e) { d = { data: { body: event.data ? event.data.text() : '' } }; }
  const m = Object.assign({}, d.notification || {}, d.data || {});
  event.waitUntil(self.registration.showNotification(m.title || 'ASBC Tools', { body: m.body || '', icon: './icon-192.png', badge: './icon-192.png', data: { url: m.url || './home.html' }, tag: m.tag || undefined }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data || {}).url || './home.html';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const w = list.find((c) => c.url.startsWith(self.registration.scope));
    if (w) return w.navigate(url).then((c) => (c || w).focus()).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});
