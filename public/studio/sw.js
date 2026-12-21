/* FM Studio app shell. Network first so every deploy shows up straight away,
   with the last good copy kept for when the connection drops. Scoped to /studio/. */
const CACHE = 'fm-studio-v4';
const SHELL = [
  './', 'index.html', 'studio.css?v=4', 'manifest.webmanifest',
  'js/core.js?v=4', 'js/engine.js?v=4', 'js/ui.js?v=4', 'js/panels.js?v=4', 'js/dock.js?v=4', 'js/faces.js?v=4', 'js/library.js?v=4',
  'js/tracker.js?v=4', 'js/pro.js?v=4', 'js/cloud.js?v=4',
  '/run/vendor/supabase-2.45.4/supabase.js'
];
self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('fm-studio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only this app's own files and the shared Supabase library. Never the API or storage.
  const ours = url.origin === self.location.origin && (url.pathname.startsWith('/studio/') || url.pathname.startsWith('/run/vendor/'));
  if (!ours) return;
  ev.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
