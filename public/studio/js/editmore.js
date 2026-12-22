/* FM Studio: the clip menu (the three dots on every playlist clip), a mixer channel
   inside the Audio tab, and quantize for clips and notes (with strength). */
'use strict';

/* ---- Small pictures for the menus ---- */
const CM_ICON = {
  open: '<path d="M4 4h7v2H6v12h12v-5h2v7H4z"/><path d="M14 4h6v6h-2V7.4l-6.3 6.3-1.4-1.4L16.6 6H14z"/>',
  wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h1" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11" fill="none" stroke="currentColor" stroke-width="2"/>',
  cut: '<circle cx="6" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 15 19 3M16 15 5 3" stroke="currentColor" stroke-width="2"/>',
  grid: '<path d="M4 4v16M10 4v16M16 4v16M4 20h16" stroke="currentColor" stroke-width="2" fill="none"/><rect x="11" y="8" width="8" height="5" rx="1"/>',
  rev: '<path d="M20 12H6m0 0 5-5m-5 5 5 5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>',
  bounce: '<path d="M12 3v11m0 0-4-4m4 4 4-4" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M4 17c2-2 3 2 5 0s3 2 5 0 3 2 6 0" stroke="currentColor" stroke-width="2" fill="none"/>',
  track: '<rect x="3" y="5" width="18" height="4" rx="1"/><path d="M4 15c2-3 3 3 5 0s3 3 5 0 3 3 6 0" stroke="currentColor" stroke-width="2" fill="none"/>',
  stem: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 19h16" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>',
  ice: '<path d="M12 2v20M3 7l18 10M21 7 3 17" stroke="currentColor" stroke-width="2" fill="none"/>',
  color: '<circle cx="12" cy="12" r="8"/>',
  del: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" stroke="currentColor" stroke-width="2" fill="none"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2"/>'
};
const cmIcon = (k, c) => '<i class="cm-ic"' + (c ? ' style="color:' + c + '"' : '') + '><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">' + CM_ICON[k] + '</svg></i>';

function openClipMenu(tr, ci, x, y) {
  const c = tr.clips[ci]; if (!c) return;
  state.selClip = { trackId: tr.id, index: ci }; state.selected = tr.id;
  const audio = c.kind === 'audio', synth = tr.type === 'synth';
  const items = [
    { label: audio ? 'Open in the Chopper' : synth ? 'Open in the Piano Roll' : 'Open in the Channel Rack', icon: cmIcon('open'), run: () => { if (audio) openChopper(tr.id, ci); else if (synth) openPianoRoll(tr.id); else { selectTrack(tr.id); showDock('rack'); } } }
  ];
  if (audio) items.push({ label: 'Edit audio (pitch, speed, fades)', icon: cmIcon('wave'), run: () => showDock('audio') });
  items.push({ sep: true },
    { label: 'Duplicate', icon: cmIcon('dup'), run: () => { state.selClip = { trackId: tr.id, index: ci }; duplicateClip(); } },
    { label: 'Split at the cursor', icon: cmIcon('cut'), run: () => splitClip(tr, ci) },
    { label: 'Quantize to the grid (' + ((SNAPS[state.snap] || SNAPS.beat).label) + ')', icon: cmIcon('grid'), run: () => quantizeClips(tr, ci) });
  if (audio && typeof reverseClip === 'function') items.push({ label: 'Reverse', icon: cmIcon('rev'), run: () => reverseClip(tr, c) });
  items.push({ sep: true });
  if (!audio) items.push({ label: 'Bounce this clip to audio', icon: cmIcon('bounce', '#8AA82C'), title: 'This clip becomes audio on its own track; the pattern stays in the Channel Rack', run: () => bounceClipToAudio(tr, ci) },
    { label: 'Bounce the whole track to audio', icon: cmIcon('track', '#8AA82C'), run: () => renderTrackToAudio(tr) });
  items.push({ label: 'Export this stem (WAV)', icon: cmIcon('stem'), run: () => exportStems([tr.id]) });
  if (!audio && typeof freezeTrack === 'function') items.push({ label: tr.frozen ? 'Unfreeze the track' : 'Freeze the track (saves CPU)', icon: cmIcon('ice', '#00E5FF'), run: () => tr.frozen ? unfreezeTrack(tr) : freezeTrack(tr) });
  if (typeof TEAM !== 'undefined' && TEAM.projectId) items.push({ label: 'Comment on ' + tr.name, icon: cmIcon('chat'), run: () => { TEAM.commentOn = tr.id; openTeam('chat'); } });
  items.push({ sep: true },
    { label: 'Track colour', icon: cmIcon('color', tr.color), run: () => openCtxMenu(x, y, ['#00E5FF', '#A855F7', '#8AA82C', '#FF9F0A', '#3B82F6', '#14B8A6', '#EF4444', '#FACC15'].map(col => ({ label: 'Colour', icon: '<i class="col-dot" style="background:' + col + '"></i>', run: () => { commit(); tr.color = col; renderAll(); } }))) },
    { label: 'Delete clip', icon: cmIcon('del', '#EF4444'), run: () => { commit(); tr.clips.splice(ci, 1); state.selClip = null; state.sel = null; renderAll(); } });
  openCtxMenu(x, y, items).classList.add('clip-menu');
}

/* ---- Bounce one clip: it becomes audio right under its track, the pattern stays ---- */
async function bounceClipToAudio(tr, ci) {
  const c = tr.clips[ci]; if (!c) return;
  showToast('Bouncing this clip to audio...');
  try {
    const buf = await renderOnlyTracks([tr.id]), sr = buf.sampleRate;
    const a = Math.floor(secondsBetween(0, c.start) * sr), b = Math.min(buf.length, Math.ceil(secondsBetween(0, c.start + c.len) * sr));
    const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: Math.max(1, b - a), sampleRate: sr });
    for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).subarray(a, b), ch);
    const id = await addSampleFromBlob(encodeWav24(out), tr.name + ' bar ' + (Math.floor(c.start) + 1));
    commit();
    const at = project.tracks.indexOf(tr) + 1, overlaps = t => t.clips.some(o => o.start < c.start + c.len - 1e-6 && o.start + o.len > c.start + 1e-6);
    let nt = project.tracks[at];
    if (!nt || nt.type !== 'audio' || nt.bounceOf !== tr.id || overlaps(nt)) {
      nt = newTrack({ name: (tr.name + ' bounce').slice(0, 24), type: 'audio', group: 'Voice', sound: null, color: tr.color, vol: 0.8 });
      nt.bounceOf = tr.id; project.tracks.splice(at, 0, nt);
      if (live) buildStrip(live.e, nt);
    }
    nt.clips.push({ start: c.start, len: c.len, kind: 'audio', sample: id, offset: 0, gain: 1 });
    nt.clips.sort((p, q) => p.start - q.start);
    tr.clips.splice(tr.clips.indexOf(c), 1);
    state.selClip = null; state.sel = null;
    renumber(); applyMixAll(); renderAll(); renderSamples();
    showToast('That clip is audio now on TRK ' + nt.num + '. The pattern is still in the Channel Rack.');
  } catch (e) { console.error(e); showToast('That bounce did not finish'); }
}

/* ---- Quantize: clips to the playlist grid, notes to the roll grid (with strength) ---- */
function quantizeClips(tr, ci) {
  const list = [];
  if (state.sel && state.sel.keys.length > 1) state.sel.keys.forEach(k => { const [tid, st] = k.split('@'); const t = trackById(tid); const c = t && t.clips.find(x => Math.abs(x.start - parseFloat(st)) < 1e-6); if (c) list.push([t, c]); });
  else if (tr.clips[ci]) list.push([tr, tr.clips[ci]]);
  if (!list.length) return;
  commit();
  let moved = 0, blocked = 0;
  list.forEach(([t, c]) => {
    const s = clamp(snapBar(c.start), 0, TOTAL_BARS - c.len);
    if (t.clips.some(o => o !== c && o.start < s + c.len - 1e-6 && o.start + o.len > s + 1e-6)) { blocked++; return; }
    if (Math.abs(s - c.start) > 1e-6) { c.start = s; moved++; }
  });
  list.forEach(([t]) => t.clips.sort((p, q) => p.start - q.start));
  state.sel = null; state.selClip = null; renderAll();
  showToast(moved ? moved + ' clip' + (moved > 1 ? 's' : '') + ' snapped to the ' + (SNAPS[state.snap] || SNAPS.beat).label + ' grid' + (blocked ? ', ' + blocked + ' would overlap the next clip' : '')
    : blocked ? 'That would overlap the next clip. Shorten it first.' : 'Already on the grid');
}
const QUANT = { strength: 1, ends: true };
try { Object.assign(QUANT, JSON.parse(localStorage.getItem('fm-quant') || '{}')); } catch (e) {}
function quantizeNotes(strength, ends) {
  const tr = trackById(state.pianoTrack); if (!tr || !tr.notes.length) { showToast('Add some notes first'); return; }
  commit();
  const q = Math.max(1, ROLL.lastLen), ps = patSteps(), st = clamp(strength, 0, 1);
  tr.notes.forEach(n => {
    const s0 = n.s, l0 = n.l;
    // Strength pulls each note part of the way to the grid, so the feel survives.
    const tgt = Math.round(s0 / q) * q;
    n.s = Math.round((s0 + (tgt - s0) * st) * 1000) / 1000;
    if (ends) { const lt = Math.max(q, Math.round(l0 / q) * q); n.l = Math.max(0.25, Math.round((l0 + (lt - l0) * st) * 1000) / 1000); }
    n.s = clamp(n.s, 0, ps - 0.25); n.l = Math.min(n.l, ps - n.s);
  });
  renderPianoRoll(); renderPlaylist();
  showToast('Quantized ' + Math.round(st * 100) + '%' + (ends ? '' : ', starts only') + ' to the Note length grid');
}
function wireQuantize() {
  const b = $('rtQuant'); if (!b) return;
  b.title = 'Snap notes to the Note length grid. Click for the last setting, or the arrow for strength.';
  const nb = b.cloneNode(true); b.replaceWith(nb);
  nb.innerHTML = 'Quantize <span class="q-arrow" title="Strength">&#9662;</span>';
  nb.onclick = ev => {
    if (ev.target.closest('.q-arrow')) {
      const r = nb.getBoundingClientRect();
      const set = (s, e) => () => { QUANT.strength = s; QUANT.ends = e; try { localStorage.setItem('fm-quant', JSON.stringify(QUANT)); } catch (er) {} quantizeNotes(s, e); };
      openCtxMenu(r.left, r.bottom + 4, [
        { label: '100%: right on the grid', icon: '<i class="q-dot" style="--p:1"></i>', run: set(1, true) },
        { label: '75%: tight, still human', icon: '<i class="q-dot" style="--p:.75"></i>', run: set(0.75, true) },
        { label: '50%: halfway', icon: '<i class="q-dot" style="--p:.5"></i>', run: set(0.5, true) },
        { label: '25%: just a touch', icon: '<i class="q-dot" style="--p:.25"></i>', run: set(0.25, true) },
        { sep: true },
        { label: 'Starts only (keep note lengths)', icon: cmIcon('grid'), run: set(QUANT.strength, false) }
      ]);
      return;
    }
    quantizeNotes(QUANT.strength, QUANT.ends);
  };
}

/* ---- The Audio tab gets the clip's mixer channel on the right ---- */
const APS = { raf: 0, peak: 0, t: 0 };
function clipPeakDb(c) {
  const buf = runtime.buffers[c.sample]; if (!buf) return null;
  const sr = buf.sampleRate, a = Math.floor((c.offset || 0) * sr), b = Math.min(buf.length, a + Math.floor(apSecs(c, buf) * sr));
  let pk = 0; for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = a; i < b; i += 2) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
  pk *= (c.gain == null ? 1 : c.gain);
  return pk > 1e-6 ? 20 * Math.log10(pk) : -Infinity;
}
function audioStripMeters(ts) {
  APS.raf = 0;
  if (!isPanelOpen('audioPanel')) return;
  APS.raf = requestAnimationFrame(audioStripMeters);
  if (ts - APS.t < 33 || !live) return; APS.t = ts;
  const tr = typeof AX !== 'undefined' && AX.trackId ? trackById(AX.trackId) : null; if (!tr) return;
  const s = live.e.strips[tr.id]; if (!s) return;
  const l = levelOf(s.mL), r = levelOf(s.mR), p = Math.max(l, r);
  APS.peak = p > APS.peak || ts - (APS.pt || 0) > 1500 ? (APS.pt = ts, p) : APS.peak;
  const box = $('audioPanel'), set = (sel, v) => { const el = box.querySelector(sel); if (el) el.style.height = v + '%'; };
  set('#apsL', 100 - meterPct(l)); set('#apsR', 100 - meterPct(r));
  box.querySelectorAll('.aps-strip [data-ml]').forEach(el => { el.style.height = (100 - meterPct(l)) + '%'; });
  box.querySelectorAll('.aps-strip [data-mr]').forEach(el => { el.style.height = (100 - meterPct(r)) + '%'; });
  const db = $('apsDb'); if (db) { db.textContent = APS.peak > 0.00002 ? (20 * Math.log10(APS.peak)).toFixed(1) : '-inf'; db.classList.toggle('hot', APS.peak > 0.98); }
}

/* ---- Update: when the browser holds on to an old FM Studio, this gets the newest one ---- */
async function fmUpdateNow() {
  const b = $('updateBtn'); if (b) { b.classList.add('spin'); b.disabled = true; }
  try { if (state.dirty && state.access.signed_in) await saveToCloud(true); else if (typeof stashRecovery === 'function') stashRecovery(); } catch (e) {}
  try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.filter(r => /\/studio\//.test(r.scope)).map(r => r.unregister())); } catch (e) {}
  try { const keys = await caches.keys(); await Promise.all(keys.filter(k => k.indexOf('fm-studio') === 0).map(k => caches.delete(k))); } catch (e) {}
  const u = new URL(location.href); u.searchParams.set('fresh', Date.now().toString(36)); location.replace(u.toString());
}
async function fmCheckNewer() {
  try {
    const txt = await (await fetch('sw.js', { cache: 'no-store' })).text(), m = txt.match(/CACHE = '([^']+)'/); if (!m) return;
    const have = await caches.keys(), b = $('updateBtn');
    if (b && have.some(k => k.indexOf('fm-studio') === 0) && !have.includes(m[1])) { b.classList.add('new'); b.title = 'A newer FM Studio is ready. Click to load it (your project is saved first).'; }
  } catch (e) {}
}

/* ---- Phones: the top bar keeps Publish; everything else is one tap away in More ---- */
const MM_TILES = [
  ['fileBtn', 'Project', '<path d="M4 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>'],
  ['teamBtn', 'Team', '<circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M15 20a5 5 0 0 1 7-4.5"/>'],
  ['jamBtn', 'Jam', '<path d="M12 3v10a3 3 0 1 1-2-2.8"/><path d="M12 3l7 2v4l-7-2"/>'],
  ['goProBtn', 'Go Pro', '<path d="M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>'],
  ['catchBtn', 'Catch', '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>'],
  ['refBtn', 'Reference', '<path d="M4 12h4l3-7 3 14 3-7h3"/>'],
  ['btnClick', 'Metronome', '<path d="M8 21h8l-3-17h-2z"/><path d="M12 14l6-7"/>'],
  ['histBtn', 'History', '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'],
  ['buildsBtn', 'Builds', '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 15l3-4 3 3 4-6"/>'],
  ['adminBtn', 'Admin', '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'],
  ['helpBtn', 'Help', '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17.5v.5"/>'],
  ['updateBtn', 'Update', '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>']
];
function openMobileMore() {
  let m = $('mMore');
  if (!m) { m = document.createElement('div'); m.id = 'mMore'; m.className = 'm-more'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  const tiles = MM_TILES.filter(([id]) => { const el = $(id); return el && !el.hidden; });
  m.innerHTML = '<div class="m-more-sheet"><i class="m-more-grab"></i><div class="m-more-grid">' + tiles.map(([id, l, ic]) => '<button data-for="' + id + '"' + ($(id).classList.contains('active') || $(id).classList.contains('new') ? ' class="on"' : '') + '><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ic + '</svg><span>' + l + '</span></button>').join('') + '</div></div>';
  m.querySelectorAll('[data-for]').forEach(b => b.onclick = ev => { ev.stopPropagation(); m.classList.remove('open'); const t = $(b.dataset.for); if (t) setTimeout(() => t.click(), 30); });
  m.classList.add('open');
}

function wireEditMore() {
  const ag = document.querySelector('.actions-group'), pub = $('publishBtn');
  if (ag && pub && !$('mMoreBtn')) {
    const mb = document.createElement('button'); mb.id = 'mMoreBtn'; mb.className = 'action-btn m-more-btn'; mb.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>More';
    mb.onclick = openMobileMore; pub.insertAdjacentElement('afterend', mb);
  }
  // Bottom tabs get a picture each.
  const NAV_IC = { explorer: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', tracks: '<path d="M3 6h18M3 12h12M3 18h16"/>', rack: '<rect x="3" y="4" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="16" width="18" height="4" rx="1"/>', roll: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v10M13 4v10M18 4v10"/>', pads: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>', fx: '<path d="M6 3v18M12 3v18M18 3v18"/><rect x="3" y="13" width="6" height="3" rx="1"/><rect x="9" y="7" width="6" height="3" rx="1"/><rect x="15" y="15" width="6" height="3" rx="1"/>' };
  document.querySelectorAll('.m-nav-btn').forEach(b => { if (!b.querySelector('svg') && NAV_IC[b.dataset.tab]) b.insertAdjacentHTML('afterbegin', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' + NAV_IC[b.dataset.tab] + '</svg>'); });
  const ub = $('updateBtn'); if (ub) ub.onclick = fmUpdateNow;
  setTimeout(fmCheckNewer, 4000); setInterval(fmCheckNewer, 10 * 60 * 1000);
  // A fresh load arrives with ?fresh=: tidy the address bar.
  try { const u = new URL(location.href); if (u.searchParams.has('fresh')) { u.searchParams.delete('fresh'); history.replaceState(null, '', u.toString()); } } catch (e) {}
  wireQuantize();
}
