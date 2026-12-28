// Overrevving service worker: offline copy of the pages, fresh data first,
// and "results available" notifications (js/site_tools.js).
'use strict';
const VERSION = 'v6';
const STATIC = 'static-' + VERSION;
const PAGES = 'pages-' + VERSION;
const SHELL = [
  'index.html', 'calendar.html', 'css/site.css', 'js/i18n.js', 'js/season.js', 'js/site_tools.js',
  'fonts/inter-latin.woff2', 'logo.png', 'img/icon-192.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(STATIC).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => ![STATIC, PAGES, 'meta'].includes(k)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Pages, data, styles and scripts: network first (always fresh, revalidated so a page and its
// CSS/JS always come from the same deploy), cache as offline fallback.
// Fonts and images: cached copy at once, refreshed in the background.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isData = url.pathname.includes('/data/') || req.mode === 'navigate' || url.pathname.endsWith('.html');
  const isCode = /\.(css|js)$/.test(url.pathname);
  if (isData || isCode) {
    // data/x.json?t=<now>: one offline copy per file, not one per visit
    const key = url.pathname.includes('/data/') ? url.origin + url.pathname : req;
    const net = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req, { cache: 'no-cache' });
    e.respondWith(net.then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(isCode ? STATIC : PAGES).then(c => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key, { ignoreSearch: req.mode === 'navigate' }).then(r => r || caches.match('index.html'))));
    return;
  }
  e.respondWith(caches.open(STATIC).then(c => c.match(req).then(hit => {
    const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  })));
});

// ---- Results notifications ----
async function lastSeen() {
  const c = await caches.open('meta');
  const r = await c.match('last-result');
  return r ? r.text() : '';
}
async function setLastSeen(id) {
  const c = await caches.open('meta');
  await c.put('last-result', new Response(id));
}

async function checkResults() {
  const res = await fetch('data/results_feed.json', { cache: 'no-store' });
  if (!res.ok) return;
  const items = (await res.json()).items || [];
  if (!items.length) return;
  const seen = await lastSeen();
  if (!seen) { await setLastSeen(items[0].id); return; }
  const fresh = [];
  for (const it of items) { if (it.id === seen) break; fresh.push(it); }
  for (const it of fresh.slice(0, 3).reverse()) {
    await self.registration.showNotification('Overrevving', {
      body: it.title, tag: it.id, icon: 'img/icon-192.png', badge: 'img/favicon-48.png', data: { url: it.url }
    });
  }
  await setLastSeen(items[0].id);
}

self.addEventListener('message', e => {
  if (e.data === 'check-results') e.waitUntil(checkResults());
  if (e.data && e.data.type === 'seen') e.waitUntil(setLastSeen(e.data.id));
});
// Installed app on Chrome/Edge/Android: the browser wakes the worker periodically.
self.addEventListener('periodicsync', e => {
  if (e.tag === 'results') e.waitUntil(checkResults());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || 'index.html';
  e.waitUntil(self.clients.openWindow(url));
});
