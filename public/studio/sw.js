/* FM Studio app shell. Network first so every deploy shows up straight away,
   with the last good copy kept for when the connection drops. Scoped to /studio/. */
const CACHE = 'fm-studio-v97';
const SHELL = [
  './', 'index.html', 'studio.css?v=10', 'manifest.webmanifest', 'library/packs.json',
  'js/core.js?v=5', 'js/engine.js?v=5', 'js/masterfx.js?v=5', 'js/automation.js?v=5', 'js/ui.js?v=6', 'js/arrange.js?v=5', 'js/panels.js?v=5', 'js/mixer.js?v=5', 'js/dock.js?v=5', 'js/faces.js?v=5', 'js/sampler.js?v=5', 'js/localfiles.js?v=5', 'js/library.js?v=5', 'js/stems.js?v=5', 'js/submit.js?v=5', 'js/gallery.js?v=5', 'js/audioset.js?v=5', 'js/pads.js?v=5', 'js/routing.js?v=5', 'js/rollkeys.js?v=5', 'js/stretch.js?v=5', 'js/recorder.js?v=5', 'js/rolltools.js?v=6', 'js/workflow.js?v=5', 'js/helper.js?v=5', 'js/analytics.js?v=5', 'js/mobile.js?v=5', 'js/logdrum.js?v=5', 'js/sync.js?v=5', 'js/vsthost.js?v=5', 'js/myvst.js?v=5', 'js/touchpan.js?v=5', 'js/micsample.js?v=5', 'js/beyond.js?v=5', 'js/beyond2.js?v=6', 'js/audiopanel.js?v=5', 'js/touch.js?v=5', 'js/vst-worklet.js?v=6', 'js/rec-worklet.js?v=5', 'js/coop.js?v=5', 'js/jamlog.js?v=5', 'js/resize.js?v=5', 'js/perf.js?v=5', 'js/tracker.js?v=5', 'js/pro.js?v=5', 'js/team.js?v=5', 'js/editmore.js?v=5', 'js/audio2.js?v=5', 'js/flkey.js?v=5', 'js/keyboards.js?v=5', 'js/latency.js?v=5', 'js/daw2.js?v=5', 'js/daw3.js?v=5', 'js/jamview.js?v=5', 'js/pluginfolders.js?v=5', 'js/pastepattern.js?v=3', 'js/tune.js?v=5', 'js/cloud.js?v=6',
  '/run/vendor/supabase-2.45.4/supabase.js'
];
self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('fm-studio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// FM Studio lives on studio.feelzmachine.com. On www this worker sends every studio page there
// (jam and drop links keep their codes), except the page that hands settings over.
const STUDIO_HOST = 'studio.feelzmachine.com';
const ON_WWW = /^(www\.)?feelzmachine\.com$/.test(self.location.hostname);
self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (ON_WWW && req.mode === 'navigate' && url.origin === self.location.origin && url.pathname.startsWith('/studio/') && url.pathname !== '/studio/carry.html') {
    ev.respondWith(Response.redirect('https://' + STUDIO_HOST + url.pathname + url.search + url.hash, 302));
    return;
  }
  // Only this app's own files and the shared Supabase library. Never the API or storage.
  const ours = url.origin === self.location.origin && (url.pathname.startsWith('/studio/') || url.pathname.startsWith('/run/vendor/'));
  if (!ours) return;
  ev.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html').then(h => h || new Response('<!doctype html><meta charset=utf-8><title>FM Studio</title><p style="font:16px sans-serif;padding:24px">FM Studio needs a connection to open. Check your internet and refresh.</p>', { headers: { 'Content-Type': 'text/html' } })) : Response.error())))
  );
});
