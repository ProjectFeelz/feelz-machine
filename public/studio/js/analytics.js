/* FM Studio usage analytics and the Studio admin panel.
   Every click, the features people use and the time they actually spend
   (only while the tab is visible and they touched it in the last minute) go to
   fm_studio_log in small batches. Admins see it all in Admin, with the switch
   that makes FM Studio public. No audio, project content or typed text is sent. */
'use strict';

const AN = { sid: null, q: [], active: 0, lastInput: Date.now(), lastTick: Date.now(), timer: null, started: false };
function anUuid() { try { return crypto.randomUUID(); } catch (e) { return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)); } }
function anDevice() { const w = innerWidth, touch = matchMedia('(pointer:coarse)').matches; return w <= 600 ? 'phone' : (w <= 1100 && touch) ? 'tablet' : 'desktop'; }
function track(kind, name, detail) {
  if (!name) return;
  AN.q.push(detail ? { k: kind, n: String(name).slice(0, 80), d: detail } : { k: kind, n: String(name).slice(0, 80) });
  if (AN.q.length >= 60) anFlush();
}
function anLabel(el) {
  const d = el.dataset || {};
  if (d.f) return 'menu: ' + d.f;
  if (d.dock) return 'tab: ' + d.dock;
  if (d.act) return 'clip: ' + d.act;
  if (d.tpl) return 'template: ' + d.tpl;
  if (el.classList.contains('step') || el.classList.contains('cr-step')) return 'step pad';
  if (el.id) return '#' + el.id;
  const t = (el.getAttribute('aria-label') || el.title || el.textContent || '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 40) : el.tagName.toLowerCase();
}
async function anFlush(final) {
  const tick = Date.now(); if (!document.hidden && tick - AN.lastInput < 60000) AN.active += (tick - AN.lastTick) / 1000; AN.lastTick = tick;
  if (!AN.sid || typeof fmDb === 'undefined' || !fmDb) return;
  const events = AN.q.splice(0, 200);
  const meta = { device: anDevice(), viewport: innerWidth + 'x' + innerHeight, tier: state.access && state.access.signed_in ? state.access.tier : null, referrer: document.referrer ? new URL(document.referrer).hostname : '' };
  try { await fmDb.rpc('fm_studio_log', { p_session: AN.sid, p_meta: meta, p_active: Math.round(AN.active), p_events: events }); }
  catch (e) { if (!final) AN.q.unshift(...events.slice(0, 100)); }
}
function wrapFeature(fnName, name, detail) {
  const orig = window[fnName]; if (typeof orig !== 'function') return;
  window[fnName] = function () { try { track('feature', name, detail ? detail.apply(null, arguments) : null); } catch (e) {} return orig.apply(this, arguments); };
}
function wireAnalytics() {
  if (AN.started) return; AN.started = true;
  try { AN.sid = sessionStorage.getItem('fm-an-sid') || anUuid(); sessionStorage.setItem('fm-an-sid', AN.sid); } catch (e) { AN.sid = anUuid(); }
  ['pointerdown', 'keydown', 'wheel'].forEach(t => addEventListener(t, () => { const n = Date.now(); if (!document.hidden && n - AN.lastInput < 60000) AN.active += (n - AN.lastTick) / 1000; AN.lastTick = n; AN.lastInput = n; }, { passive: true, capture: true }));
  document.addEventListener('click', ev => {
    const el = ev.target.closest('button, a, [role="button"], select, input[type="checkbox"], .step, .cr-step, .at-card, .ex-item, .pp-pick');
    if (el && !el.closest('#anModal')) track('click', anLabel(el));
  }, true);
  document.addEventListener('change', ev => { const el = ev.target; if (el.tagName === 'SELECT' && el.id) track('click', '#' + el.id + ' = ' + String(el.value).slice(0, 24)); }, true);
  addEventListener('error', ev => track('error', String(ev.message || 'error').slice(0, 80), { src: String(ev.filename || '').split('/').pop() + ':' + (ev.lineno || 0) }));
  addEventListener('unhandledrejection', ev => track('error', String((ev.reason && ev.reason.message) || ev.reason || 'promise').slice(0, 80)));
  document.addEventListener('visibilitychange', () => { if (document.hidden) anFlush(true); else AN.lastTick = Date.now(); });
  addEventListener('pagehide', () => anFlush(true));
  AN.timer = setInterval(anFlush, 20000);

  // What people actually do.
  wrapFeature('addPluginToTrack', 'plugin_added', (tr, id) => ({ id, name: ((FMStudio.getPlugin && FMStudio.getPlugin(id)) || {}).name || id }));
  wrapFeature('addChainToTrack', 'chain_added');
  wrapFeature('openFace', 'face_opened', t => ({ kind: t && t.kind }));
  wrapFeature('showDock', 'dock_opened', id => ({ id }));
  wrapFeature('saveToCloud', 'saved_cloud'); wrapFeature('saveProjectFile', 'saved_file'); wrapFeature('saveCopy', 'saved_copy'); wrapFeature('shareProject', 'shared_link');
  wrapFeature('exportWav', 'export_wav'); wrapFeature('exportStems', 'export_stems');
  wrapFeature('openPublish', 'publish_opened'); wrapFeature('openUpgrade', 'upgrade_opened', k => ({ kind: k }));
  wrapFeature('openGallery', 'gallery_opened'); wrapFeature('openAddTrack', 'add_track_opened');
  wrapFeature('dropExplorerItem', 'sound_dropped'); wrapFeature('chopDrop', 'chopper_loaded');
  wrapFeature('startRecording', 'recorded_take'); wrapFeature('newProject', 'new_project');
  wrapFeature('openPianoRoll', 'piano_roll_opened'); wrapFeature('openTemplateCards', 'templates_opened');
  wrapFeature('newPattern', 'pattern_added'); wrapFeature('openHistory', 'history_opened'); wrapFeature('openVersions', 'versions_opened');
  wrapFeature('pickRef', 'reference_loaded'); wrapFeature('openHelperPanel', 'helper_opened'); wrapFeature('openMidiSettings', 'midi_settings_opened');
  const _st = window.startTransport; window.startTransport = function (mode) { track('feature', 'play', { mode }); return _st.apply(this, arguments); };
  const _np = window.FMStudio && FMStudio.listInstruments ? null : null; void _np;
  document.addEventListener('pointerdown', ev => { if (ev.target.closest('#rollCanvas')) track('feature', 'note_placed'); else if (ev.target.closest('.step, .cr-step')) track('feature', 'step_placed'); }, true);
  track('view', 'opened ' + anDevice());
  anFlush();
  wireAdminButton();
}

/* ---------------- ADMIN PANEL ---------------- */
const ADM = { days: 7, mine: false, data: null };
function wireAdminButton() {
  const host = $('buildsBtn'); if (!host || $('adminBtn')) return;
  const b = document.createElement('button'); b.id = 'adminBtn'; b.className = 'action-btn admin-btn'; b.textContent = 'Admin'; b.title = 'Studio admin: usage, launch switch'; b.hidden = true;
  host.before(b); b.onclick = openStudioAdmin;
  const sync = () => { b.hidden = !(state.access && state.access.is_admin); };
  sync(); setInterval(sync, 3000);
}
const fmtN = n => Number(n || 0).toLocaleString('en-ZA');
function admList(title, rows, opts) {
  opts = opts || {};
  if (!rows || !rows.length) return '<div class="adm-card"><h4>' + title + '</h4><p class="fx-note">Nothing yet.</p></div>';
  const max = Math.max(...rows.map(r => r.count || 0), 1);
  return '<div class="adm-card"><h4>' + title + '</h4><div class="adm-list">' + rows.slice(0, opts.limit || 12).map(r =>
    '<div class="adm-row"><span class="adm-name" title="' + esc(r.name) + '">' + esc(r.name) + '</span><span class="adm-bar"><i style="width:' + Math.max(3, (r.count || 0) / max * 100) + '%"></i></span><b>' + fmtN(r.count) + '</b>' + (r.people != null ? '<small>' + fmtN(r.people) + ' ppl</small>' : '') + '</div>').join('') + '</div></div>';
}
async function openStudioAdmin() {
  let m = $('anModal');
  if (!m) { m = document.createElement('div'); m.id = 'anModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  m.classList.add('open');
  m.innerHTML = '<div class="modal adm-modal"><div class="modal-head"><h3>Studio admin</h3><button class="mini-btn" data-x>&#10005;</button></div><p class="fx-note">Loading...</p></div>';
  m.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  await anFlush();
  const { data, error } = await fmDb.rpc('fm_studio_analytics', { p_days: ADM.days, p_include_admin: ADM.mine });
  if (error) { m.querySelector('.fx-note').textContent = 'Could not load: ' + error.message; return; }
  ADM.data = data; renderStudioAdmin(m, data);
}
function renderStudioAdmin(m, d) {
  const t = d.totals || {}, f = d.funnel || {}, live = !!d.launched;
  const tile = (v, l) => '<div class="adm-tile"><b>' + v + '</b><span>' + l + '</span></div>';
  const fun = [['Opened FM Studio', f.opened], ['Made a sound', f.made_sound], ['Saved', f.saved], ['Exported', f.exported], ['Opened Publish', f.published], ['Saw upgrade', f.upgrade_seen]];
  const fmax = Math.max(1, f.opened || 0);
  m.innerHTML = '<div class="modal adm-modal" role="dialog" aria-label="Studio admin"><div class="modal-head"><h3>Studio admin</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div>' +
    '<div class="adm-launch ' + (live ? 'on' : '') + '"><div><b>' + (live ? 'FM Studio is public' : 'FM Studio is private') + '</b><span>' + (live ? 'Anyone can open it, signed in or not.' : 'Only you, and everyone during a Music Dev stream.') + '</span></div>' +
    '<button class="action-btn ' + (live ? 'ghost' : 'primary') + '" id="admLaunch">' + (live ? 'Make private again' : 'Make public') + '</button></div>' +
    '<div class="adm-ctl"><div class="adm-seg">' + [1, 7, 30, 90].map(n => '<button class="mini-btn' + (ADM.days === n ? ' active' : '') + '" data-days="' + n + '">' + (n === 1 ? 'Today' : n + ' days') + '</button>').join('') + '</div>' +
    '<label class="adm-mine"><input type="checkbox" id="admMine"' + (ADM.mine ? ' checked' : '') + '> Include my own sessions</label><button class="mini-btn" id="admRefresh">Refresh</button></div>' +
    '<div class="adm-tiles">' + tile(fmtN(t.sessions), 'sessions') + tile(fmtN(t.people), 'signed-in people') + tile(fmtN(t.guests), 'guest sessions') + tile((t.active_hours || 0) + ' h', 'time making music') +
      tile((t.avg_minutes || 0) + ' min', 'average session') + tile((t.median_minutes || 0) + ' min', 'typical session') + tile(fmtN(t.returning), 'came back') + tile(fmtN(t.clicks), 'clicks') + tile(fmtN(t.errors), 'errors') + '</div>' +
    '<div class="adm-card adm-wide"><h4>Sessions per day</h4><canvas id="admDaily" height="150"></canvas></div>' +
    '<div class="adm-grid">' +
      '<div class="adm-card"><h4>From open to release</h4>' + fun.map(([l, v]) => '<div class="adm-row"><span class="adm-name">' + l + '</span><span class="adm-bar"><i style="width:' + Math.max(2, (v || 0) / fmax * 100) + '%"></i></span><b>' + fmtN(v) + '</b><small>' + Math.round((v || 0) / fmax * 100) + '%</small></div>').join('') + '</div>' +
      '<div class="adm-card"><h4>When people make music (SA time)</h4><canvas id="admHours" height="150"></canvas></div>' +
      admList('Most used features', d.features) + admList('Most clicked', d.top_clicks, { limit: 15 }) +
      admList('Plugins and instruments added', d.plugins) + admList('Least clicked', d.least_clicks) +
      admList('Errors people hit', (d.errors_top || []).map(e => ({ name: e.name, count: e.count })) ) + admList('Devices', d.devices) +
      admList('Tiers', d.tiers) + admList('Where they came from', d.referrers) +
    '</div>' +
    '<div class="adm-card adm-wide"><h4>Latest sessions</h4><div class="adm-table">' + ((d.recent || []).map(r => '<div class="adm-tr"><span>' + new Date(r.started).toLocaleString('en-ZA', { dateStyle: 'short', timeStyle: 'short' }) + '</span><span>' + r.minutes + ' min</span><span>' + esc(r.device || '') + '</span><span>' + esc(r.tier) + (r.signed_in ? '' : ' (guest)') + '</span><span>' + fmtN(r.events) + ' actions</span></div>').join('') || '<p class="fx-note">Nothing yet.</p>') + '</div></div>' +
    '<p class="fx-note">Time counts only while the tab is open and the person touched it in the last minute. No audio, project content or typed text is collected.</p></div>';
  m.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  m.querySelectorAll('[data-days]').forEach(b => b.onclick = () => { ADM.days = +b.dataset.days; openStudioAdmin(); });
  $('admMine').onchange = e => { ADM.mine = e.target.checked; openStudioAdmin(); };
  $('admRefresh').onclick = openStudioAdmin;
  $('admLaunch').onclick = async () => {
    const next = !live;
    if (!confirm(next ? 'Make FM Studio public? Everyone can open it straight away, the Feelz Machine and Plugin Gallery links to it go live, and the FM Studio landing page opens to search engines.' : 'Make FM Studio private again? Only you (and everyone during a Music Dev stream) will be able to open it.')) return;
    const { error } = await fmDb.rpc('fm_studio_set_launched', { p_launched: next });
    if (error) { showToast('Could not change it: ' + error.message); return; }
    showToast(next ? 'FM Studio is public' : 'FM Studio is private again');
    if (typeof refreshAccess === 'function') refreshAccess();
    openStudioAdmin();
  };
  drawAdmBars($('admDaily'), (d.daily || []).map(x => [x.day.slice(5), x.sessions]));
  const hrs = Array.from({ length: 24 }, (_, h) => [String(h).padStart(2, '0'), ((d.hours || []).find(x => x.hour === h) || {}).sessions || 0]);
  drawAdmBars($('admHours'), hrs);
}
function drawAdmBars(cv, pts) {
  if (!cv) return;
  const W = cv.clientWidth || 600, H = 150, dpr = devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (!pts.length) { g.fillStyle = '#6b7280'; g.font = '12px Inter, sans-serif'; g.fillText('Nothing yet', 10, 20); return; }
  const max = Math.max(1, ...pts.map(p => p[1])), bw = W / pts.length;
  pts.forEach((p, i) => {
    const w = Math.min(bw * 0.7, 44), h = (p[1] / max) * (H - 34), x = i * bw + (bw - w) / 2;
    const grd = g.createLinearGradient(0, H - 18 - h, 0, H - 18); grd.addColorStop(0, '#8AA82C'); grd.addColorStop(1, '#4d5f17');
    g.fillStyle = grd; g.fillRect(x, H - 18 - h, w, h);
    if (p[1]) { g.fillStyle = '#e5e7eb'; g.font = '10px Inter, sans-serif'; g.textAlign = 'center'; g.fillText(p[1], x + w / 2, H - 22 - h); }
    if (pts.length <= 31 || i % 2 === 0) { g.fillStyle = '#6b7280'; g.font = '9px JetBrains Mono, monospace'; g.textAlign = 'center'; g.fillText(p[0], x + w / 2, H - 5); }
  });
}
