/* Your FM Studio on every device. Projects (with every sound they use) already
   save to the cloud; this adds the settings that should follow you (scale and
   chord picks, snap, zoom, click, pad maps, sound types, face grid) and offers
   to carry on with the project you were last working on somewhere else.
   Device-only settings stay put: audio interface, MIDI port, screen layout,
   and plugins installed on a PC. */
'use strict';

const SYNC_KEYS = ['fm-rolltools', 'fm-snap', 'fm-zoom', 'fm-click', 'fm-stretch', 'fm-kind', 'fm-face-grid', 'fm-padmaps', 'fm-explorer-side'];
const SYNC = { pulled: false, timer: null, last: '' };
function syncCollect() { const o = {}; SYNC_KEYS.forEach(k => { try { const v = localStorage.getItem(k); if (v != null) o[k] = v; } catch (e) {} }); return o; }
async function syncPull() {
  if (!state.access || !state.access.signed_in || !session) return;
  try {
    const { data, error } = await fmDb.from('fm_studio_prefs').select('prefs').eq('user_id', session.user.id).maybeSingle();
    if (error) return;
    const remote = (data && data.prefs) || {};
    let changed = false;
    SYNC_KEYS.forEach(k => { if (remote[k] != null) { try { if (localStorage.getItem(k) !== remote[k]) { localStorage.setItem(k, remote[k]); changed = true; } } catch (e) {} } });
    SYNC.last = JSON.stringify(syncCollect()); SYNC.pulled = true;
    if (changed && typeof RT !== 'undefined') { try { Object.assign(RT, JSON.parse(localStorage.getItem('fm-rolltools') || '{}')); } catch (e) {} }
  } catch (e) {}
}
async function syncPush() {
  if (!SYNC.pulled || !state.access || !state.access.signed_in || !session) return;
  const now = JSON.stringify(syncCollect()); if (now === SYNC.last) return;
  try {
    const { error } = await fmDb.from('fm_studio_prefs').upsert({ user_id: session.user.id, prefs: JSON.parse(now), updated_at: new Date().toISOString() });
    if (!error) SYNC.last = now;
  } catch (e) {}
}
/* Pick up where you left off: the project you saved most recently, on any device. */
async function offerContinue() {
  if (!state.access || !state.access.signed_in || state.cloudId || state.dirty) return;
  if (typeof TEAM !== 'undefined' && (TEAM.role || TEAM.forkCode)) return;
  const q = new URLSearchParams(location.search); if (q.get('p') || q.get('team') || q.get('share')) return;
  try {
    const { data } = await fmDb.from('fm_studio_projects').select('id,title,updated_at').eq('user_id', session.user.id).order('updated_at', { ascending: false }).limit(1);
    const p = data && data[0]; if (!p || state.cloudId || state.dirty) return;
    const mins = Math.round((Date.now() - new Date(p.updated_at)) / 60000);
    const ago = mins < 60 ? mins + ' min ago' : mins < 1440 ? Math.round(mins / 60) + ' h ago' : Math.round(mins / 1440) + ' days ago';
    let b = $('continueBar'); if (!b) { b = document.createElement('div'); b.id = 'continueBar'; b.className = 'continue-bar'; document.body.appendChild(b); }
    b.innerHTML = '<span>Carry on with <b>' + esc(p.title) + '</b> <small>saved ' + ago + '</small></span><button class="action-btn primary" data-go>Open</button><button class="mini-btn" data-x aria-label="Dismiss">&#10005;</button>';
    b.querySelector('[data-go]').onclick = () => { b.remove(); openCloudProject(p.id); };
    b.querySelector('[data-x]').onclick = () => b.remove();
    setTimeout(() => { if (b.isConnected) b.classList.add('show'); }, 50);
    setTimeout(() => { if (b.isConnected) b.remove(); }, 20000);
  } catch (e) {}
}
function wireSync() {
  const go = async () => { await syncPull(); offerContinue(); };
  setTimeout(go, 1500);
  SYNC.timer = setInterval(syncPush, 15000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) syncPush(); else syncPull(); });
  const _ra = window.refreshAccess; if (typeof _ra === 'function') window.refreshAccess = async function () { const r = await _ra.apply(this, arguments); syncPull(); return r; };
}
