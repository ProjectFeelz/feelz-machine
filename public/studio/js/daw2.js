/* FM Studio: the DAW pass (December 2026).
   Every track knows its editor: a drum channel opens the Channel Rack, an
   instrument opens the Piano Roll, an audio track opens Audio. Rows move by
   their grip in the rack and the playlist together. The rack gets a channel
   menu (copy and paste patterns and notes, fills, beat presets), a Drum Roll
   for hits off the grid, and drag to swap a channel's instrument. Plus: free
   placement in the piano roll, inline rename everywhere, clip volume dials,
   taller and shorter tracks, the waveform drawn while you record, plugin
   favourites and your own VST3 effects in every Add effect list. */
'use strict';

const D2 = {
  clip: null,                 // the copied pattern or notes: { kind: 'steps' | 'notes', steps, notes, name }
  paint: false,               // Paint mode: a click on empty playlist space places the selected clip
  rollFree: false,            // Piano roll and Drum Roll: notes and hits off the grid
  over: null,                 // 'roll' | 'rack' | 'drum' while the mouse is over one of them
  drum: false,                // the rack shows the Drum Roll instead of the step grid
  vz: 1,                      // playlist track height zoom
  patOpen: 'rack'             // double-click a drum pattern: 'rack' or 'roll' (the Drum Roll)
};
try {
  const st = JSON.parse(localStorage.getItem('fm-daw2') || '{}');
  ['paint', 'rollFree', 'drum', 'vz', 'patOpen'].forEach(k => { if (st[k] != null) D2[k] = st[k]; });
} catch (e) {}
function d2Save() { try { localStorage.setItem('fm-daw2', JSON.stringify({ paint: D2.paint, rollFree: D2.rollFree, drum: D2.drum, vz: D2.vz, patOpen: D2.patOpen })); } catch (e) {} }

const d2Icon = {
  grip: '<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="7" r="1.3"/><circle cx="7" cy="7" r="1.3"/><circle cx="3" cy="11" r="1.3"/><circle cx="7" cy="11" r="1.3"/></svg>',
  star: on => '<svg width="13" height="13" viewBox="0 0 24 24" fill="' + (on ? '#FACC15' : 'none') + '" stroke="' + (on ? '#FACC15' : 'currentColor') + '" stroke-width="2"><path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/></svg>'
};

/* ============================================================
   1. EVERY TRACK OPENS ITS OWN EDITOR
============================================================ */
const EDITOR_TABS = ['rack', 'roll', 'audio'];
function editorFor(tr) { return !tr ? 'rack' : tr.type === 'synth' ? 'roll' : tr.type === 'audio' ? 'audio' : 'rack'; }
function openEditorFor(tr) {
  if (!tr || typeof showDock !== 'function') return;
  const ed = editorFor(tr);
  if (ed === 'audio') {
    const c = tr.clips.find(x => x.kind === 'audio');
    if (typeof AP !== 'undefined') { AP.trackId = tr.id; AP.start = c ? c.start : 0; }
    if (!c) { showToast(tr.name + ' has no audio yet. Record or drop a sound on it.'); return; }
  }
  showDock(ed, tr.id);
  if (ed === 'rack') renderChannelRack();
}
function followSelection(id) {
  const tr = trackById(id); if (!tr || tr.type === 'bus' || tr.type === 'send') return;
  const cur = typeof currentDock === 'function' ? currentDock() : null;
  if (cur && EDITOR_TABS.includes(cur.id)) {
    const want = editorFor(tr);
    if (want !== cur.id || want === 'audio') openEditorFor(tr);
  } else if (cur && cur.id === 'mixer' && typeof mixer !== 'undefined') { mixer.sel = tr.id; renderMixer(); }
  // The playlist row comes into view when you pick its channel in the rack.
  const row = document.querySelector('#tracksContainer .track-row[data-id="' + id + '"]');
  if (row) { const sc = $('timelineScroll'), rr = row.getBoundingClientRect(), sr = sc.getBoundingClientRect(); if (rr.top < sr.top + 30 || rr.bottom > sr.bottom) sc.scrollTop += rr.top - sr.top - 40; }
}

/* ============================================================
   2. INLINE RENAME (playlist, rack, mixer)
============================================================ */
function d2InlineEdit(anchor, value, done) {
  const r = anchor.getBoundingClientRect();
  const inp = document.createElement('input');
  inp.className = 'd2-rename'; inp.value = value; inp.maxLength = 40;
  inp.style.cssText = 'left:' + Math.max(6, r.left) + 'px;top:' + (r.top + r.height / 2 - 14) + 'px;width:' + Math.max(160, r.width) + 'px';
  document.body.appendChild(inp); inp.focus(); inp.select();
  let over = false;
  const finish = ok => { if (over) return; over = true; const v = inp.value.trim(); inp.remove(); if (ok && v && v !== value) done(v); };
  inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
}
function d2RenameTrack(tr, anchor) {
  const el = anchor || document.querySelector('.track-row[data-id="' + tr.id + '"] .th-name') || document.querySelector('.cr-row[data-id="' + tr.id + '"] .cr-badge') || document.querySelector('.mx2[data-id="' + tr.id + '"] .mx2-name');
  const apply = v => { commit(); tr.name = v.slice(0, 40); renderAll(); if (typeof renderMixer === 'function' && isPanelOpen('mixerPanel')) renderMixer(); };
  if (!el) { const v = prompt('Track name', tr.name); if (v && v.trim()) apply(v.trim()); return; }
  d2InlineEdit(el, tr.name, apply);
}

/* ============================================================
   3. MOVE TRACKS: grip in the rack and the playlist, one order for both
============================================================ */
function moveTrack(id, toIndex) {
  const from = project.tracks.findIndex(t => t.id === id); if (from < 0) return;
  toIndex = clamp(toIndex, 0, project.tracks.length - 1);
  if (from === toIndex) return;
  commit();
  const [t] = project.tracks.splice(from, 1);
  project.tracks.splice(toIndex, 0, t);
  renumber(); renderAll();
  if (typeof renderMixer === 'function' && isPanelOpen('mixerPanel')) renderMixer();
}
function startGripDrag(ev, id, rowSel, box) {
  ev.preventDefault(); ev.stopPropagation();
  const rows = [...box.querySelectorAll(rowSel)].filter(r => trackById(r.dataset.id) && project.tracks.includes(trackById(r.dataset.id)));
  const src = rows.find(r => r.dataset.id === id); if (!src) return;
  const line = document.createElement('div'); line.className = 'd2-drop-line'; document.body.appendChild(line);
  src.classList.add('d2-dragging');
  let target = null, after = false;
  const mv = e2 => {
    let best = null;
    for (const r of rows) { const rr = r.getBoundingClientRect(); if (e2.clientY < rr.top + rr.height / 2) { best = r; after = false; break; } }
    if (!best) { best = rows[rows.length - 1]; after = true; }
    target = best;
    const rr = best.getBoundingClientRect();
    line.style.cssText = 'left:' + rr.left + 'px;width:' + rr.width + 'px;top:' + ((after ? rr.bottom : rr.top) - 1) + 'px';
    // Scroll the list when you hold near its edge
    const sc = box.closest('#timelineScroll') || box;
    const sr = sc.getBoundingClientRect();
    if (e2.clientY < sr.top + 24) sc.scrollTop -= 12; else if (e2.clientY > sr.bottom - 24) sc.scrollTop += 12;
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    line.remove(); src.classList.remove('d2-dragging');
    if (!target || target === src) return;
    const tIdx = project.tracks.findIndex(t => t.id === target.dataset.id), from = project.tracks.findIndex(t => t.id === id);
    let to = after ? tIdx + 1 : tIdx;
    if (from < to) to--;
    moveTrack(id, to);
    showToast(trackById(id).name + ' moved to TRK ' + trackById(id).num);
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  mv(ev);
}

/* ============================================================
   4. PATTERNS AND NOTES: copy, paste, fills, presets
============================================================ */
const BEATS = [
  ['Four on the floor', [0, 4, 8, 12]],
  ['Backbeat (2 and 4)', [4, 12]],
  ['Offbeat hats', [2, 6, 10, 14]],
  ['8th hats', [0, 2, 4, 6, 8, 10, 12, 14]],
  ['16th hats', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]],
  ['Trap hats with a roll', [0, 2, 4, 6, 8, 10, 12, 13, 14, 15]],
  ['Dembow', [0, 3, 4, 7, 8, 11, 12, 14]],
  ['Amapiano shaker', [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15]],
  ['Boom bap kick', [0, 7, 10]],
  ['Clap on 3', [8]]
];
function stepCount() { return patSteps(); }
function setSteps(tr, fn) {
  commit();
  const n = stepCount(), spb = stepsPerBar();
  for (let i = 0; i < n; i++) tr.steps[i] = fn(i, i % spb) ? 1 : 0;
  renderChannelRack(); renderPlaylist(); d2DrawDrumRoll();
}
function copyPattern(tr) {
  D2.clip = tr.type === 'synth'
    ? { kind: 'notes', notes: JSON.parse(JSON.stringify(tr.notes)), name: tr.name }
    : { kind: 'steps', steps: JSON.parse(JSON.stringify(tr.steps.slice(0, stepCount()))), name: tr.name };
  showToast('Copied ' + (D2.clip.kind === 'notes' ? tr.notes.length + ' notes' : 'the pattern') + ' from ' + tr.name);
}
function pastePattern(tr) {
  const c = D2.clip; if (!c) { showToast('Copy a pattern or notes first'); return; }
  commit();
  const n = stepCount();
  if (tr.type === 'synth') {
    // Steps become notes on C4 (or on the lowest note this channel already uses).
    const base = tr.notes.length ? Math.min(...tr.notes.map(x => x.p)) : 60;
    tr.notes = c.kind === 'notes' ? JSON.parse(JSON.stringify(c.notes)).filter(x => x.s < n) : c.steps.map((v, i) => v ? { s: i + (typeof v === 'object' && v.n ? v.n : 0), l: 1, p: base, v: typeof v === 'object' && v.v != null ? v.v : 0.8 } : null).filter(Boolean);
  } else {
    // Notes become hits where they start.
    const st = new Array(n).fill(0);
    if (c.kind === 'steps') c.steps.forEach((v, i) => { if (i < n) st[i] = v; });
    else c.notes.forEach(x => { const i = Math.floor(x.s + 1e-6); if (i < n) st[i] = x.v && Math.abs(x.v - 0.9) > 0.02 ? { v: x.v } : 1; });
    for (let i = 0; i < n; i++) tr.steps[i] = st[i];
  }
  renderChannelRack(); renderPlaylist(); d2DrawDrumRoll();
  if (isPanelOpen('rollPanel') && state.pianoTrack === tr.id) renderPianoRoll();
  showToast('Pasted ' + c.name + ' into ' + tr.name);
}
function shiftSteps(tr, by) {
  const n = stepCount(), old = tr.steps.slice(0, n);
  commit(); for (let i = 0; i < n; i++) tr.steps[i] = old[((i - by) % n + n) % n];
  renderChannelRack(); renderPlaylist(); d2DrawDrumRoll();
}
function humanise(tr) {
  commit();
  for (let i = 0; i < stepCount(); i++) if (tr.steps[i]) { const h = hitAt(tr, i); h.v = 0.62 + Math.random() * 0.33; h.n = (Math.random() - 0.5) * 0.12; putHit(tr, i, h); }
  renderChannelRack(); d2DrawDrumRoll(); showToast(tr.name + ': hits loosened (louder and softer, a touch off the grid)');
}

function duplicateTrackUnder(tr) {
  commit();
  const copy = normalizeProject({ tracks: [JSON.parse(JSON.stringify(tr))] }).tracks[0];
  copy.id = uid('t'); copy.name = (tr.name + ' copy').slice(0, 40);
  if (copy.instParams && copy.instParams.__iid) copy.instParams.__iid = uid('vi');
  (copy.chain || []).forEach(it => { it.uid = uid('f'); if (it.params && it.params.__iid) it.params.__iid = uid('vi'); });
  project.tracks.splice(project.tracks.indexOf(tr) + 1, 0, copy);
  renumber();
  if (live) buildStrip(live.e, copy);
  state.selected = copy.id; renderAll();
  showToast('Duplicated ' + tr.name + ' as TRK ' + copy.num);
}

function vstOf(tr) {
  if (!tr) return [];
  const out = [];
  if (String(tr.instrument || '').startsWith('vst:')) out.push({ label: vstNameOf(vstPathOf(tr.instrument)), path: vstPathOf(tr.instrument) });
  (tr.chain || []).forEach(it => { if (String(it.plugin).startsWith('vst:')) out.push({ label: vstNameOf(vstPathOf(it.plugin)), path: vstPathOf(it.plugin) }); });
  return out;
}
// Opens the plugin's own window on the PC. If the helper is still connecting or the
// plugin is still loading, it waits for it (up to 20 seconds) and opens then.
async function openVstWindow(path) {
  if (typeof VSTH === 'undefined') return;
  vstWant();
  const ready = () => [...VSTH.slots.values()].reverse().find(x => x.path === path && x.slot);
  let s = ready();
  if (!s) {
    showToast('Opening ' + vstNameOf(path) + '...');
    const t0 = Date.now();
    while (!(s = ready()) && Date.now() - t0 < 20000) {
      const w = [...VSTH.slots.values()].find(x => x.path === path);
      if (VSTH.up && w && !w.slot && !w.opening) vstOpenSlot(w);
      await new Promise(r => setTimeout(r, 250));
    }
  }
  if (!s) { showToast(VSTH.up ? vstNameOf(path) + ' did not load in the helper' : 'Start the FM Studio Helper on this PC first'); return; }
  try { await vstCall({ op: 'editor', slot: s.slot }); } catch (e) { showToast(e.message); }
}

function channelMenu(tr, x, y) {
  const synth = tr.type === 'synth';
  const items = [];
  items.push({ label: synth ? 'Open in the Piano Roll' : 'Open in the Drum Roll (off-grid timing)', run: () => { if (synth) openEditorFor(tr); else { state.selected = tr.id; d2SetDrum(true); showDock('rack'); } } });
  vstOf(tr).forEach(v => items.push({ label: 'Open ' + v.label + ' window', run: () => openVstWindow(v.path) }));
  items.push({ sep: true });
  items.push({ label: synth ? 'Copy notes' : 'Copy pattern', run: () => copyPattern(tr) });
  if (D2.clip) items.push({ label: 'Paste ' + (D2.clip.kind === 'notes' ? 'notes' : 'pattern') + ' from ' + D2.clip.name, run: () => pastePattern(tr) });
  if (!synth) {
    items.push({ sep: true });
    [2, 3, 4, 8].forEach(k => items.push({ label: 'Fill every ' + k + ' steps', run: () => setSteps(tr, i => i % k === 0) }));
    BEATS.forEach(([name, hits]) => items.push({ label: 'Beat: ' + name, run: () => setSteps(tr, (i, b) => hits.includes(b)) }));
    items.push({ label: 'Shift one step right', run: () => shiftSteps(tr, 1) }, { label: 'Shift one step left', run: () => shiftSteps(tr, -1) });
    items.push({ label: 'Loosen (humanise)', run: () => humanise(tr) });
    items.push({ label: 'Clear the pattern', run: () => setSteps(tr, () => false) });
  } else if (tr.notes.length) items.push({ label: 'Clear the notes', run: () => { commit(); tr.notes = []; renderChannelRack(); renderPlaylist(); if (isPanelOpen('rollPanel')) renderPianoRoll(); } });
  items.push({ sep: true });
  items.push({ label: 'Rename', run: () => d2RenameTrack(tr) });
  items.push({ label: 'Duplicate (right under it)', run: () => duplicateTrackUnder(tr) });
  const i = project.tracks.indexOf(tr);
  if (i > 0) items.push({ label: 'Move up', run: () => moveTrack(tr.id, i - 1) });
  if (i < project.tracks.length - 1) items.push({ label: 'Move down', run: () => moveTrack(tr.id, i + 1) });
  openCtxMenu(x, y, items);
}

/* ============================================================
   5. THE DRUM ROLL: every drum channel on one timeline, hits off the grid
============================================================ */
const DR = { labelW: 132, rowH: 30, colW: 24, drag: null, laneH: 78, lane: 'v' };
const DR_LANES = { v: ['Velocity', 0, 1, 0.9], p: ['Pitch', -12, 12, 0], f: ['Filter', 0, 1, 1], pan: ['Pan', -1, 1, 0] };
function drumTracks() { return rackTracks().filter(t => t.type !== 'synth' && t.type !== 'audio'); }
function hitAt(tr, i) { const v = tr.steps[i]; if (!v) return null; const o = typeof v === 'object' ? v : {}; return { v: o.v != null ? o.v : 0.9, n: o.n || 0, p: o.p || 0, f: o.f != null ? o.f : 1, pan: o.pan || 0 }; }
function putHit(tr, i, h) {
  const o = {};
  if (h.v != null && Math.abs(h.v - 0.9) > 0.005) o.v = +h.v.toFixed(2);
  if (Math.abs(h.n || 0) > 0.001) o.n = +h.n.toFixed(3);
  if (Math.round(h.p || 0)) o.p = Math.round(h.p);
  if (h.f != null && h.f < 0.995) o.f = +h.f.toFixed(3);
  if (Math.abs(h.pan || 0) > 0.01) o.pan = +h.pan.toFixed(2);
  tr.steps[i] = Object.keys(o).length ? o : 1;
}
function laneTrack() { const list = drumTracks(); return list.find(t => t.id === state.selected) || list[0]; }
function d2SetDrum(on) {
  D2.drum = !!on; d2Save();
  const b = $('d2DrumBtn'); if (b) b.classList.toggle('active', D2.drum);
  renderChannelRack();
}
function d2DrawDrumRoll() {
  const wrap = $('d2Drum'); if (!wrap || !D2.drum) return;
  const cv = wrap.querySelector('canvas'), list = drumTracks(), n = stepCount(), spb = stepsPerBar();
  DR.colW = Math.max(16, Math.floor((wrap.clientWidth - DR.labelW - 4) / n));
  const RH = Math.max(1, list.length) * DR.rowH, W = DR.labelW + n * DR.colW, H = RH + DR.laneH + 6, dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  list.forEach((tr, r) => {
    const y = r * DR.rowH, sel = tr.id === state.selected;
    g.fillStyle = r % 2 ? '#12151b' : '#0f1217'; g.fillRect(DR.labelW, y, W - DR.labelW, DR.rowH);
    g.fillStyle = sel ? '#1d232c' : '#15181f'; g.fillRect(0, y, DR.labelW - 2, DR.rowH - 1);
    g.fillStyle = tr.color; g.fillRect(0, y, 4, DR.rowH - 1);
    g.fillStyle = sel ? '#ffffff' : '#c9ced8'; g.font = '600 11px Inter, sans-serif';
    g.fillText((tr.num + ' ' + tr.name).slice(0, 18), 10, y + DR.rowH / 2 + 4);
  });
  for (let c = 0; c <= n; c++) {
    const x = DR.labelW + c * DR.colW;
    g.fillStyle = c % spb === 0 ? 'rgba(255,255,255,0.28)' : c % 4 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
    g.fillRect(x, 0, 1, H);
  }
  for (let r = 1; r < list.length; r++) { g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(DR.labelW, r * DR.rowH, W, 1); }
  list.forEach((tr, r) => {
    for (let i = 0; i < n; i++) {
      const h = hitAt(tr, i); if (!h) continue;
      const x = DR.labelW + (i + h.n) * DR.colW, y = r * DR.rowH, hh = Math.max(6, (DR.rowH - 8) * h.v);
      const hot = DR.drag && DR.drag.tr === tr && DR.drag.i === i;
      g.fillStyle = tr.color; g.globalAlpha = 0.25; g.fillRect(x + 2, y + 4, DR.colW - 4, DR.rowH - 8); g.globalAlpha = 1;
      g.fillStyle = hot ? '#ffffff' : tr.color; g.fillRect(x + 2, y + DR.rowH - 4 - hh, DR.colW - 4, hh);
      if (Math.abs(h.n) > 0.001) { g.fillStyle = '#FACC15'; g.fillRect(x + DR.colW / 2 - 1, y + 1, 2, 3); }
      if (h.p || h.f < 0.995 || h.pan) { g.fillStyle = '#00E5FF'; g.beginPath(); g.arc(x + DR.colW - 5, y + 6, 2.2, 0, 7); g.fill(); }
    }
  });
  // The lane under the rows: velocity, pitch, filter or pan of each hit on the selected channel
  const lt = laneTrack(), ly = RH + 6, L = DR_LANES[DR.lane];
  g.fillStyle = '#0b0d11'; g.fillRect(0, ly, W, DR.laneH);
  g.fillStyle = '#15181f'; g.fillRect(0, ly, DR.labelW - 2, DR.laneH);
  g.fillStyle = '#8AA82C'; g.font = '800 10px Inter, sans-serif'; g.fillText(L[0].toUpperCase() + ' \u25BE', 10, ly + 16);
  g.fillStyle = '#8a8f99'; g.font = '600 10px Inter, sans-serif'; g.fillText(lt ? (lt.num + ' ' + lt.name).slice(0, 18) : '', 10, ly + 32);
  g.fillText('click to switch', 10, ly + DR.laneH - 8);
  if (L[1] < 0) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(DR.labelW, ly + DR.laneH / 2, W - DR.labelW, 1); }
  if (lt) for (let i = 0; i < n; i++) {
    const h = hitAt(lt, i); if (!h) continue;
    const val = DR.lane === 'v' ? h.v : DR.lane === 'p' ? h.p : DR.lane === 'f' ? h.f : h.pan;
    const t = (val - L[1]) / (L[2] - L[1]), x = DR.labelW + (i + h.n) * DR.colW + DR.colW / 2;
    const y0 = L[1] < 0 ? ly + DR.laneH / 2 : ly + DR.laneH - 4, y1 = ly + 4 + (1 - t) * (DR.laneH - 8);
    g.strokeStyle = lt.color; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y1, 3.5, 0, 7); g.fill();
  }
}
function laneAt(ev) {
  const { x, y } = drumCell(ev), RH = Math.max(1, drumTracks().length) * DR.rowH;
  return y > RH + 6 ? { x, y: y - RH - 6 } : null;
}
function laneSet(ev) {
  const la = laneAt(ev), lt = laneTrack(); if (!la || !lt || la.x < DR.labelW) return;
  const pos = (la.x - DR.labelW) / DR.colW, L = DR_LANES[DR.lane];
  let best = -1, bd = 0.6;
  for (let i = 0; i < stepCount(); i++) { const h = hitAt(lt, i); if (!h) continue; const d = Math.abs(i + h.n + 0.5 - pos); if (d < bd) { bd = d; best = i; } }
  if (best < 0) return;
  const t = clamp(1 - (la.y - 4) / (DR.laneH - 8), 0, 1);
  let v = L[1] + t * (L[2] - L[1]); if (DR.lane === 'p') v = Math.round(v); if (DR.lane === 'pan' && Math.abs(v) < 0.06) v = 0;
  const h = hitAt(lt, best); h[DR.lane] = v; putHit(lt, best, h);
  d2DrawDrumRoll(); markDirty();
}
function drumCell(ev) {
  const cv = $('d2Drum').querySelector('canvas'), r = cv.getBoundingClientRect();
  const x = ev.clientX - r.left, y = ev.clientY - r.top;
  return { x, y, row: Math.floor(y / DR.rowH), pos: (x - DR.labelW) / DR.colW };
}
function findHit(tr, pos) {
  for (let i = 0; i < stepCount(); i++) { const h = hitAt(tr, i); if (h && pos >= i + h.n && pos < i + h.n + 1) return i; }
  return -1;
}
function wireDrumRoll(wrap) {
  const cv = wrap.querySelector('canvas');
  cv.addEventListener('contextmenu', ev => ev.preventDefault());
  cv.addEventListener('pointerdown', ev => {
    const la = laneAt(ev);
    if (la) {
      if (la.x < DR.labelW) { const ks = Object.keys(DR_LANES); DR.lane = ks[(ks.indexOf(DR.lane) + 1) % ks.length]; d2DrawDrumRoll(); return; }
      commit(); DR.laneDrag = true; cv.setPointerCapture(ev.pointerId); laneSet(ev); return;
    }
    const { x, row, pos } = drumCell(ev), list = drumTracks(), tr = list[row]; if (!tr) return;
    if (x < DR.labelW) {
      if (ev.button === 2) { channelMenu(tr, ev.clientX, ev.clientY); return; }
      state.selected = tr.id; renderChannelRack(); renderPlaylist();
      const e = ensureAudio(); playDrum(e, tr, 0.9, e.ctx.currentTime, pitchMult()); return;
    }
    const i = findHit(tr, pos);
    commit();
    if (ev.button === 2) { if (i >= 0) { tr.steps[i] = 0; d2DrawDrumRoll(); renderPlaylist(); } return; }
    if (i < 0) {
      // A new hit: on the grid, or exactly where you clicked when the grid is off (or Alt is held).
      const free = D2.rollFree || ev.altKey, at = free ? pos - 0.5 : Math.floor(pos);
      const k = clamp(Math.round(at), 0, stepCount() - 1);
      if (tr.steps[k]) return;
      putHit(tr, k, { v: 0.9, n: free ? clamp(at - k, -0.49, 0.49) : 0 });
      state.selected = tr.id;
      const e = ensureAudio(); playDrum(e, tr, 0.9, e.ctx.currentTime, pitchMult());
      DR.drag = { tr, i: k, sx: ev.clientX, sy: ev.clientY, h: hitAt(tr, k), o: k + hitAt(tr, k).n, moved: true, fresh: true };
    } else DR.drag = { tr, i, sx: ev.clientX, sy: ev.clientY, h: hitAt(tr, i), o: i + hitAt(tr, i).n, moved: false };
    cv.setPointerCapture(ev.pointerId); d2DrawDrumRoll();
  });
  cv.addEventListener('pointermove', ev => {
    if (DR.laneDrag) { laneSet(ev); return; }
    const d = DR.drag; if (!d) return;
    const dx = (ev.clientX - d.sx) / DR.colW, dy = (d.sy - ev.clientY) / 60;
    if (Math.abs(ev.clientX - d.sx) + Math.abs(ev.clientY - d.sy) > 3) d.moved = true;
    if (!d.moved) return;
    if (ev.shiftKey) { const cur = hitAt(d.tr, d.i) || d.h; putHit(d.tr, d.i, Object.assign({}, cur, { v: clamp(d.h.v + dy, 0.05, 1) })); d2DrawDrumRoll(); return; }
    // Move in time: whole steps on the grid, anywhere with the grid off or Alt held.
    const free = D2.rollFree || ev.altKey;
    let at = d.o + dx;
    if (!free) at = Math.round(at);
    at = clamp(at, -0.49, stepCount() - 0.51);
    const k = clamp(Math.round(at), 0, stepCount() - 1);
    if (k !== d.i && d.tr.steps[k]) return;
    d.tr.steps[d.i] = 0;
    putHit(d.tr, k, Object.assign({}, d.h, { n: clamp(at - k, -0.49, 0.49) }));
    d.i = k;
    d2DrawDrumRoll();
  });
  const end = () => {
    if (DR.laneDrag) { DR.laneDrag = false; renderPlaylist(); return; }
    const d = DR.drag; if (!d) return; DR.drag = null;
    if (!d.moved && !d.fresh) d.tr.steps[d.i] = 0;
    d2DrawDrumRoll(); renderPlaylist();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', ev => {
    const { x, row, pos } = drumCell(ev), tr = drumTracks()[row]; if (!tr || x < DR.labelW) return;
    const i = findHit(tr, pos); if (i < 0) return;
    ev.preventDefault();
    const h = hitAt(tr, i); h.v = clamp(h.v - Math.sign(ev.deltaY) * 0.05, 0.05, 1); putHit(tr, i, h); d2DrawDrumRoll(); markDirty();
  }, { passive: false });
}

/* ============================================================
   6. RACK: grips, row clicks, menus, the Drum Roll toggle, drops that swap a sound
============================================================ */
function decorateRack() {
  const body = $('crBody'); if (!body || !project) return;
  body.querySelectorAll('.cr-row[data-id]').forEach(row => {
    if (row.querySelector('.d2-grip')) return;
    const tr = trackById(row.dataset.id); if (!tr) return;
    const grip = document.createElement('button');
    grip.className = 'd2-grip'; grip.title = 'Drag to move this channel (the playlist track moves with it)'; grip.setAttribute('aria-label', 'Move channel'); grip.innerHTML = d2Icon.grip;
    grip.addEventListener('pointerdown', ev => startGripDrag(ev, tr.id, '.cr-row[data-id]', body));
    row.insertBefore(grip, row.firstChild);
    const more = document.createElement('button');
    more.className = 'd2-more'; more.title = 'Copy, paste, fills and beats'; more.setAttribute('aria-label', 'Channel menu'); more.innerHTML = '<i></i><i></i><i></i>';
    more.addEventListener('click', ev => { ev.stopPropagation(); const r = more.getBoundingClientRect(); channelMenu(tr, r.left, r.bottom + 4); });
    const badge = row.querySelector('.cr-badge'); if (badge) badge.after(more);
    if (badge) badge.addEventListener('dblclick', ev => { ev.stopPropagation(); d2RenameTrack(tr, badge); });
    if (badge) badge.title = 'Click to open its editor. Double-click to rename. Right-click for copy, paste and beats.';
    vstOf(tr).slice(0, 1).forEach(v => {
      const b = document.createElement('button'); b.className = 'd2-vst'; b.textContent = 'VST'; b.title = 'Open the ' + v.label + ' window';
      b.addEventListener('click', ev => { ev.stopPropagation(); openVstWindow(v.path); });
      (row.querySelector('.cr-tone') || row).after(b);
    });
  });
  // Drum Roll in place of the steps
  let dw = $('d2Drum');
  if (D2.drum) {
    if (!dw) { dw = document.createElement('div'); dw.id = 'd2Drum'; dw.className = 'd2-drum'; dw.innerHTML = '<div class="d2-drum-bar"><b>Drum Roll</b><span>Click to add a hit, drag it between steps (grid off or Alt), scroll for velocity, right-click removes. The lane at the bottom sets each hit\'s velocity, pitch, filter or pan.</span><label class="d2-tog"><input type="checkbox" id="d2DrumFree"> Grid off</label></div><div class="d2-drum-scroll"><canvas></canvas></div>'; body.after(dw); wireDrumRoll(dw); dw.querySelector('#d2DrumFree').addEventListener('change', e => { D2.rollFree = e.target.checked; d2Save(); syncFreeToggles(); }); }
    dw.hidden = false; body.style.display = 'none'; syncFreeToggles(); requestAnimationFrame(d2DrawDrumRoll);
  } else { if (dw) dw.hidden = true; body.style.display = ''; }
}
function syncFreeToggles() {
  const a = $('d2DrumFree'); if (a) a.checked = D2.rollFree;
  const b = $('d2RollGrid'); if (b) { b.classList.toggle('active', D2.rollFree); b.textContent = D2.rollFree ? 'Grid: off' : 'Grid: on'; }
}
function wireRackExtras() {
  const body = $('crBody');
  body.addEventListener('click', ev => {
    const row = ev.target.closest('.cr-row[data-id]'); if (!row) return;
    if (ev.target.closest('[data-act], .step-pad, .mk, .cr-tk, .cr-knobs, .bars-stepper, .roll-preview, button, input, select, .steps-grid')) return;
    selectTrack(row.dataset.id);
  });
  body.addEventListener('contextmenu', ev => {
    const row = ev.target.closest('.cr-row[data-id]'); if (!row || ev.target.closest('[data-auto], .step-pad')) return;
    ev.preventDefault(); const tr = trackById(row.dataset.id); if (tr) channelMenu(tr, ev.clientX, ev.clientY);
  });
  // Drum Roll button in the rack header
  const ctl = document.querySelector('#channelRackPanel .cr-controls');
  if (ctl && !$('d2DrumBtn')) {
    const b = document.createElement('button'); b.className = 'mini-btn'; b.id = 'd2DrumBtn'; b.textContent = 'Drum Roll';
    b.title = 'Every drum channel on one timeline: move hits off the grid and set how hard each one hits';
    b.classList.toggle('active', D2.drum);
    b.addEventListener('click', () => d2SetDrum(!D2.drum));
    ctl.insertBefore(b, $('wideBtn') || ctl.firstChild);
  }
  // Drop an instrument or a sound preset on an instrument channel: that channel plays it.
  const rack = $('channelRackPanel');
  rack.addEventListener('drop', ev => {
    if (!isItemDrag(ev)) return;
    const row = ev.target.closest && ev.target.closest('.cr-row[data-id]'); const tr = row && trackById(row.dataset.id);
    const it = itemRefs[ev.dataTransfer.getData('text/fm-item')];
    if (!tr || !it || tr.type !== 'synth' || !['inst', 'preset'].includes(it.kind)) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    swapInstrument(tr, it);
  }, true);
  rack.addEventListener('dragover', ev => {
    if (!isItemDrag(ev)) return;
    const row = ev.target.closest && ev.target.closest('.cr-row[data-id]'); const tr = row && trackById(row.dataset.id);
    if (tr && tr.type === 'synth') { ev.preventDefault(); rack.querySelectorAll('.cr-row.drop-target').forEach(x => x.classList.remove('drop-target')); row.classList.add('drop-target'); }
  });
  rack.addEventListener('pointerenter', () => { D2.over = 'rack'; }); rack.addEventListener('pointerleave', () => { if (D2.over === 'rack') D2.over = null; });
  window.addEventListener('resize', () => d2DrawDrumRoll());
}
function swapInstrument(tr, it) {
  commit();
  if (it.kind === 'inst') { tr.instrument = it.i.id; tr.instParams = String(it.i.id).startsWith('vst:') ? { __path: vstPathOf(it.i.id), __iid: uid('vi') } : {}; }
  else {
    const pack = it.pk, pr = it.pr, isSynth = pack.kind === 'synth';
    tr.instrument = isSynth ? 'fm-synth' : 'fm-sampler';
    tr.instParams = isSynth ? {} : packPresetParams(pack, pr);
    tr.synth = isSynth ? Object.assign({ preset: pr.name }, SYNTH_PRESETS['Feelz Keys'], pr.params) : Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']);
    if (isSynth) upgradeSynth(tr.synth); else if (live) smpBuffer(live.e.ctx, tr.instParams.src);
  }
  refreshStrip(tr); renderAll();
  if (isPanelOpen('rollPanel') && state.pianoTrack === tr.id) renderPianoRoll();
  showToast(tr.name + ' now plays ' + (it.kind === 'inst' ? it.i.name : it.pr.name));
}

/* ============================================================
   7. PIANO ROLL: grid on or off, copy and paste notes, your plugins in Sounds
============================================================ */
function wireRollExtras() {
  const ctl = document.querySelector('#rollPanel .fp-head .ctl');
  if (ctl && !$('d2RollGrid')) {
    const snap = $('rollSnap');
    const g = document.createElement('button'); g.className = 'mini-btn'; g.id = 'd2RollGrid';
    g.title = 'Grid off: notes go exactly where you click and drag (or hold Alt with the grid on)';
    g.addEventListener('click', () => { D2.rollFree = !D2.rollFree; d2Save(); syncFreeToggles(); });
    const cp = document.createElement('button'); cp.className = 'mini-btn'; cp.id = 'd2RollCopy'; cp.textContent = 'Copy'; cp.title = 'Copy these notes (Ctrl+C over the roll)';
    cp.addEventListener('click', () => { const tr = trackById(state.pianoTrack); if (tr) copyPattern(tr); });
    const ps = document.createElement('button'); ps.className = 'mini-btn'; ps.id = 'd2RollPaste'; ps.textContent = 'Paste'; ps.title = 'Paste notes or a drum pattern you copied (Ctrl+V over the roll)';
    ps.addEventListener('click', () => { const tr = trackById(state.pianoTrack); if (tr) pastePattern(tr); });
    const vw = document.createElement('button'); vw.className = 'mini-btn'; vw.id = 'd2RollVst'; vw.hidden = true; vw.textContent = 'Plugin window';
    vw.addEventListener('click', () => { const tr = trackById(state.pianoTrack), v = vstOf(tr)[0]; if (v) openVstWindow(v.path); });
    snap.after(g, cp, ps); $('rollFaceBtn').after(vw);
    syncFreeToggles();
  }
  const rp = $('rollPanel');
  rp.addEventListener('pointerenter', () => { D2.over = 'roll'; }); rp.addEventListener('pointerleave', () => { if (D2.over === 'roll') D2.over = null; });
  // Alt + scroll over the roll: taller or shorter rows.
  $('rollWrap').addEventListener('wheel', ev => { if (!ev.altKey || typeof rollZoom !== 'function') return; ev.preventDefault(); rollZoom(ev.deltaY < 0 ? 'y+' : 'y-', ev); }, { passive: false });
}
function renderMyPluginCards(tr) {
  const box = $('instCards'); if (!box || !tr) return;
  const up = typeof HELPER !== 'undefined' && HELPER.up;
  const list = up ? HELPER.list.filter(p => p.format === 'VST3' && p.kind !== 'effect') : [];
  const html = '<div class="ic-head d2-ic-head">Your plugins</div>' +
    (up ? (list.length ? list.slice(0, 60).map(p => '<button class="inst-card d2-vst-card' + (tr.instrument === vstIdFor(p.path) ? ' sel' : '') + '" data-d2vst="' + esc(p.path) + '" title="' + esc(p.path) + '"><b>' + esc(p.name) + '</b><span>' + esc(p.vendor || 'VST3') + (p.kind === 'instrument' ? ' &bull; instrument' : '') + '</span></button>').join('') : '<p class="fx-note">No VST3 instruments found yet.</p>') : '') +
    '<button class="action-btn d2-addvst" data-d2addvst="1">' + (up ? 'All plugins on this PC' : 'Add plugins and VSTs') + '</button>';
  box.insertAdjacentHTML('beforeend', html);
}
function setVstInstrument(tr, path) {
  const id = vstIdFor(path); FMStudio.getInstrument(id);
  commit(); tr.instrument = id; tr.instParams = { __path: path, __iid: uid('vi') };
  refreshStrip(tr); renderPianoRoll(); renderChannelRack();
  showToast(tr.name + ' now plays ' + vstNameOf(path) + '. Its window opens on your PC.');
  setTimeout(() => openVstWindow(path), 1200);
}

/* ============================================================
   8. ADD EFFECT: one list with favourites, FM Studio effects and your VST3 plugins
============================================================ */
const FAV_KEY = 'fm-fav-plugins';
function favs() { try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch (e) { return []; } }
function toggleFav(id) { const f = favs(), i = f.indexOf(id); if (i >= 0) f.splice(i, 1); else f.unshift(id); try { localStorage.setItem(FAV_KEY, JSON.stringify(f.slice(0, 40))); } catch (e) {} }
function effectEntries() {
  const own = FMStudio.listPlugins().filter(p => !p.isVst).map(p => ({ id: p.id, name: p.name, group: (typeof pluginType === 'function' ? pluginType(p) : p.type) || 'Effects', kind: 'fm' }));
  const vst = typeof HELPER !== 'undefined' && HELPER.up ? HELPER.list.filter(p => p.format === 'VST3' && p.kind !== 'instrument').map(p => ({ id: 'vstfx:' + p.path, name: p.name, group: 'Your VST3 plugins', kind: 'vst', path: p.path, vendor: p.vendor })) : [];
  return own.concat(vst);
}
function addEffectEntry(tr, e) {
  if (e.kind === 'vst') {
    const id = vstIdFor(e.path); FMStudio.getPlugin(id);
    commit(); tr.chain.push({ uid: uid('f'), plugin: id, params: { __iid: uid('vi'), __path: e.path }, enabled: true }); tr.fx = true;
    refreshStrip(tr); renderPlaylist();
    showToast('Added ' + e.name + ' to TRK ' + tr.num + '. Its window opens on your PC.');
    setTimeout(() => openVstWindow(e.path), 1200);
  } else addPluginToTrack(tr, e.id);
  if (isPanelOpen('mixerPanel')) renderMixer();
  if (typeof isOpenFx === 'function' ? isOpenFx() : $('fxPanel').classList.contains('open')) renderFxPanel();
}
function openEffectPicker(tr, anchor) {
  closeMenus(); const old = $('d2Picker'); if (old) old.remove();
  const m = document.createElement('div'); m.id = 'd2Picker'; m.className = 'd2-picker';
  m.innerHTML = '<input class="d2-pk-search" placeholder="Search effects and your plugins"><div class="d2-pk-list"></div>' +
    (typeof HELPER !== 'undefined' && HELPER.up ? '' : '<button class="d2-pk-foot" data-d2addvst="1">Use your own VST3 plugins</button>');
  document.body.appendChild(m);
  const list = m.querySelector('.d2-pk-list'), q = m.querySelector('input');
  const draw = () => {
    const s = q.value.trim().toLowerCase(), f = favs(), all = effectEntries().filter(e => !s || (e.name + ' ' + e.group + ' ' + (e.vendor || '')).toLowerCase().includes(s));
    const row = e => '<div class="d2-pk-row" data-id="' + esc(e.id) + '"><button class="d2-pk-star" data-star="' + esc(e.id) + '" title="' + (f.includes(e.id) ? 'Remove from favourites' : 'Add to favourites') + '">' + d2Icon.star(f.includes(e.id)) + '</button><span>' + esc(e.name) + (e.kind === 'vst' ? '<small>' + esc(e.vendor || 'VST3') + '</small>' : '') + '</span></div>';
    const fav = all.filter(e => f.includes(e.id)).sort((a, b) => f.indexOf(a.id) - f.indexOf(b.id));
    const groups = {}; all.forEach(e => (groups[e.group] = groups[e.group] || []).push(e));
    list.innerHTML = (fav.length ? '<div class="d2-pk-h">Favourites</div>' + fav.map(row).join('') : '') +
      Object.keys(groups).map(g => '<div class="d2-pk-h">' + esc(g) + '</div>' + groups[g].map(row).join('')).join('') || '<p class="fx-note">Nothing matches.</p>';
  };
  draw();
  q.addEventListener('input', draw);
  q.addEventListener('keydown', ev => ev.stopPropagation());
  m.addEventListener('click', ev => {
    const st = ev.target.closest('[data-star]'); if (st) { ev.stopPropagation(); toggleFav(st.dataset.star); draw(); return; }
    const r = ev.target.closest('.d2-pk-row'); if (!r) return;
    const e = effectEntries().find(x => x.id === r.dataset.id); m.remove(); if (e) addEffectEntry(tr, e);
  });
  const r = anchor.getBoundingClientRect(), w = 300, h = Math.min(460, window.innerHeight - 16);
  m.style.width = w + 'px'; m.style.maxHeight = h + 'px';
  m.style.left = clamp(r.left, 6, window.innerWidth - w - 6) + 'px';
  const mh = Math.min(h, m.offsetHeight);
  m.style.top = (r.bottom + 4 + mh < window.innerHeight ? r.bottom + 4 : Math.max(6, r.top - mh - 4)) + 'px';
  setTimeout(() => { q.focus(); document.addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off); } }); }, 0);
  if (typeof helperScan === 'function' && typeof HELPER !== 'undefined' && HELPER.up) helperScan().then(() => { if (document.body.contains(m)) draw(); });
}

/* ============================================================
   9. PLAYLIST: clip volume dials, track heights, Paint mode, pattern double-click
============================================================ */
function dbOfGain(g) { return g <= 0.0001 ? '-inf' : (20 * Math.log10(g) >= 0 ? '+' : '') + (20 * Math.log10(g)).toFixed(1); }
function decoratePlaylist2() {
  const cont = $('tracksContainer'); if (!cont || !project) return;
  cont.querySelectorAll('.track-row[data-id]').forEach(row => {
    const tr = trackById(row.dataset.id); if (!tr) return;
    // Height: your own per track, times the playlist zoom
    const base = tr.view === 'collapsed' ? 40 : tr.h || (tr.view === 'expanded' ? 110 : 70);
    if (tr.view !== 'collapsed' && (tr.h || D2.vz !== 1)) { const h = Math.round(base * D2.vz); row.style.minHeight = h + 'px'; row.style.height = h + 'px'; }
    const head = row.querySelector('.track-header');
    if (head && !head.querySelector('.d2-grip')) {
      const grip = document.createElement('button'); grip.className = 'd2-grip'; grip.title = 'Drag to move this track (its rack channel moves too)'; grip.setAttribute('aria-label', 'Move track'); grip.innerHTML = d2Icon.grip;
      grip.addEventListener('pointerdown', ev => startGripDrag(ev, tr.id, '.track-row[data-id]', cont));
      const top = head.querySelector('.th-top'); if (top) top.insertBefore(grip, top.firstChild);
      const rz = document.createElement('div'); rz.className = 'd2-rz'; rz.title = 'Drag to make this track taller or shorter. Double-click to reset.';
      rz.addEventListener('pointerdown', ev => {
        ev.preventDefault(); ev.stopPropagation(); rz.setPointerCapture(ev.pointerId);
        const sy = ev.clientY, h0 = row.getBoundingClientRect().height / D2.vz;
        const mv = e2 => { tr.h = Math.round(clamp(h0 + (e2.clientY - sy) / D2.vz, 44, 260)); if (tr.view === 'collapsed') tr.view = 'normal'; const h = Math.round(tr.h * D2.vz); row.style.minHeight = h + 'px'; row.style.height = h + 'px'; };
        const up = () => { rz.removeEventListener('pointermove', mv); rz.removeEventListener('pointerup', up); markDirty(); if (typeof drawWaves === 'function') renderPlaylist(); };
        rz.addEventListener('pointermove', mv); rz.addEventListener('pointerup', up);
      });
      rz.addEventListener('dblclick', () => { delete tr.h; renderPlaylist(); });
      head.appendChild(rz);
    }
    // Volume dial on every audio clip
    row.querySelectorAll('.pl-clip').forEach(el => {
      const c = tr.clips[+el.dataset.ci]; if (!c || c.kind !== 'audio' || el.querySelector('.d2-cvol')) return;
      const g = c.gain == null ? 1 : Math.abs(c.gain), ang = -135 + clamp((20 * Math.log10(Math.max(g, 1e-4)) + 24) / 36, 0, 1) * 270;
      const d = document.createElement('i'); d.className = 'd2-cvol'; d.title = 'Clip volume ' + dbOfGain(g) + ' dB. Drag up or down, scroll, double-click for 0 dB.';
      d.innerHTML = '<b style="transform:rotate(' + ang + 'deg)"></b>';
      const head2 = el.querySelector('.pl-clip-head'); if (head2) head2.insertBefore(d, head2.firstChild);
    });
  });
}
function clipVolDrag(ev, el) {
  const tr = trackById(el.dataset.ti), c = tr && tr.clips[+el.dataset.ci]; if (!c) return;
  ev.preventDefault(); ev.stopPropagation();
  const dial = ev.target.closest('.d2-cvol'); dial.setPointerCapture(ev.pointerId);
  const sy = ev.clientY, db0 = 20 * Math.log10(Math.max(1e-4, c.gain == null ? 1 : Math.abs(c.gain))), sign = c.gain < 0 ? -1 : 1;
  commit();
  const set = db => { db = clamp(db, -24, 12); c.gain = +(sign * Math.pow(10, db / 20)).toFixed(4); dial.firstChild.style.transform = 'rotate(' + (-135 + (db + 24) / 36 * 270) + 'deg)'; dial.title = 'Clip volume ' + dbOfGain(Math.abs(c.gain)) + ' dB'; d2Tip(dial, dbOfGain(Math.abs(c.gain)) + ' dB'); markDirty(); };
  const mv = e2 => set(db0 + (sy - e2.clientY) / 4);
  const up = () => { dial.removeEventListener('pointermove', mv); dial.removeEventListener('pointerup', up); d2Tip(null); renderPlaylist(); };
  dial.addEventListener('pointermove', mv); dial.addEventListener('pointerup', up);
}
function d2Tip(anchor, text) {
  let t = $('d2Tip'); if (!anchor) { if (t) t.remove(); return; }
  if (!t) { t = document.createElement('div'); t.id = 'd2Tip'; t.className = 'd2-tip'; document.body.appendChild(t); }
  const r = anchor.getBoundingClientRect(); t.textContent = text; t.style.left = (r.right + 6) + 'px'; t.style.top = (r.top - 4) + 'px';
}
function setVZoom(v) {
  D2.vz = clamp(+v.toFixed(2), 0.6, 2.5); d2Save(); renderPlaylist();
  const l = $('d2VzVal'); if (l) l.textContent = Math.round(D2.vz * 100) + '%';
}
function wirePlaylistExtras() {
  const cont = $('tracksContainer');
  cont.addEventListener('pointerdown', ev => { if (ev.target.closest('.d2-cvol')) clipVolDrag(ev, ev.target.closest('.pl-clip')); }, true);
  cont.addEventListener('dblclick', ev => {
    const dial = ev.target.closest('.d2-cvol');
    if (dial) { ev.stopPropagation(); const el = dial.closest('.pl-clip'), tr = trackById(el.dataset.ti), c = tr && tr.clips[+el.dataset.ci]; if (c) { commit(); c.gain = c.gain < 0 ? -1 : 1; renderPlaylist(); } return; }
    // Double-click a drum pattern: the Channel Rack, or the Drum Roll when you pick that.
    const el = ev.target.closest('.pl-clip'); if (!el || ev.target.closest('[data-act]')) return;
    const tr = trackById(el.dataset.ti), c = tr && tr.clips[+el.dataset.ci];
    if (tr && c && c.kind !== 'audio' && tr.type !== 'synth' && D2.patOpen === 'roll') { ev.stopPropagation(); state.selected = tr.id; D2.drum = true; d2Save(); showDock('rack'); renderChannelRack(); }
  }, true);
  cont.addEventListener('wheel', ev => {
    const dial = ev.target.closest('.d2-cvol'); if (!dial) return;
    ev.preventDefault(); ev.stopPropagation();
    const el = dial.closest('.pl-clip'), tr = trackById(el.dataset.ti), c = tr && tr.clips[+el.dataset.ci]; if (!c) return;
    const db = clamp(20 * Math.log10(Math.max(1e-4, Math.abs(c.gain == null ? 1 : c.gain))) - Math.sign(ev.deltaY) * 0.5, -24, 12);
    c.gain = +((c.gain < 0 ? -1 : 1) * Math.pow(10, db / 20)).toFixed(4); markDirty();
    dial.firstChild.style.transform = 'rotate(' + (-135 + (db + 24) / 36 * 270) + 'deg)'; d2Tip(dial, dbOfGain(Math.abs(c.gain)) + ' dB'); clearTimeout(D2.tipT); D2.tipT = setTimeout(() => d2Tip(null), 900);
  }, { passive: false, capture: true });
  // Ctrl + Shift + scroll on the playlist: taller or shorter tracks
  $('timelineScroll').addEventListener('wheel', ev => { if (!(ev.ctrlKey && ev.shiftKey)) return; ev.preventDefault(); ev.stopPropagation(); setVZoom(D2.vz * (ev.deltaY < 0 ? 1.1 : 0.9)); }, { passive: false, capture: true });
  // Zoom bar: Select / Paint, track height and what a pattern double-click opens
  const bar = $('zoomBar');
  if (bar && !$('d2Tools')) {
    const t = document.createElement('div'); t.id = 'd2Tools'; t.className = 'd2-tools';
    t.innerHTML = '<div class="d2-seg" role="group" aria-label="Playlist tool"><button data-tool="select" title="Select: click empty space to move the cursor, drag to select">Select</button><button data-tool="paint" title="Paint: click empty space to place the selected clip again (or Shift+click in Select)">Paint</button></div>' +
      '<span class="zb-lbl">Height</span><button class="zb-btn" data-vz="-" title="Shorter tracks (Ctrl+Shift+scroll)" aria-label="Shorter tracks">&minus;</button><span class="zb-val" id="d2VzVal">' + Math.round(D2.vz * 100) + '%</span><button class="zb-btn" data-vz="+" title="Taller tracks (Ctrl+Shift+scroll)" aria-label="Taller tracks">+</button>' +
      '<label class="zb-lbl d2-patopen" title="What a double-click on a drum pattern opens">Pattern opens<select id="d2PatOpen"><option value="rack">Channel Rack</option><option value="roll">Drum Roll</option></select></label>';
    bar.insertBefore(t, bar.firstChild);
    const sync = () => t.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', (b.dataset.tool === 'paint') === D2.paint));
    t.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => { D2.paint = b.dataset.tool === 'paint'; d2Save(); sync(); }));
    t.querySelectorAll('[data-vz]').forEach(b => b.addEventListener('click', () => setVZoom(D2.vz * (b.dataset.vz === '+' ? 1.15 : 0.87))));
    const po = t.querySelector('#d2PatOpen'); po.value = D2.patOpen; po.addEventListener('change', () => { D2.patOpen = po.value; d2Save(); });
    sync();
  }
}

/* ============================================================
   10. RECORDING: the waveform draws as you record
============================================================ */
// Each sliver of sound is drawn where it happened on the beat and never moves again, so the take
// grows smoothly from the left. Only the new part is drawn each frame, and the canvas grows in steps.
const RECVIEW = { el: null, cv: null, g: null, peaks: [], seen: 0, raf: 0, drawn: 0, barW: 0, h: 0, cvW: 0 };
const REC_SLICE = 256;   // samples per peak, about 5 ms
function recViewReset() { RECVIEW.drawn = 0; if (RECVIEW.g) RECVIEW.g.clearRect(0, 0, RECVIEW.cvW, RECVIEW.h); }
function recViewTick() {
  RECVIEW.raf = 0;
  if (typeof REC === 'undefined' || !REC.on || !rec.trackId) { if (RECVIEW.el) { RECVIEW.el.remove(); RECVIEW.el = null; } RECVIEW.peaks = []; RECVIEW.seen = 0; RECVIEW.drawn = 0; return; }
  const lane = document.querySelector('.track-lane[data-ti="' + rec.trackId + '"]');
  if (lane) {
    const sr = REC.ctx.sampleRate, barSecs = secondsBetween(rec.startBar, rec.startBar + 1), pxPerSec = BAR_W / barSecs;
    // New blocks become peaks, each placed at its own time from the start of the take
    const b = REC.blocks;
    for (; RECVIEW.seen < b.length; RECVIEW.seen++) {
      const blk = b[RECVIEW.seen], c0 = blk.ch[0], c1 = blk.ch[1];
      for (let i = 0; i < c0.length; i += REC_SLICE) {
        let pk = 0;
        for (let j = i, e = Math.min(c0.length, i + REC_SLICE); j < e; j++) { const v = Math.abs(c0[j]); if (v > pk) pk = v; if (c1) { const w = Math.abs(c1[j]); if (w > pk) pk = w; } }
        RECVIEW.peaks.push(blk.t + i / sr - REC.t0, pk);
      }
    }
    const h = Math.max(8, lane.clientHeight - 6);
    const fresh = !RECVIEW.el || !lane.contains(RECVIEW.el);
    if (fresh) {
      RECVIEW.el = document.createElement('div'); RECVIEW.el.className = 'd2-recview';
      RECVIEW.el.innerHTML = '<span>REC</span><canvas></canvas>'; RECVIEW.cv = RECVIEW.el.querySelector('canvas'); RECVIEW.g = RECVIEW.cv.getContext('2d'); lane.appendChild(RECVIEW.el);
      RECVIEW.cvW = 0;
    }
    const secs = Math.max(0, REC.ctx.currentTime - REC.t0), w = Math.max(4, secs * pxPerSec);
    RECVIEW.el.style.left = (rec.startBar * BAR_W) + 'px'; RECVIEW.el.style.width = w + 'px';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    // The canvas grows 1024 px at a time (a resize wipes it, so it happens rarely), and a zoom or new height redraws it all
    if (fresh || w > RECVIEW.cvW || h !== RECVIEW.h || BAR_W !== RECVIEW.barW) {
      if (w > RECVIEW.cvW || h !== RECVIEW.h || fresh) {
        RECVIEW.cvW = Math.ceil((w + 1024) / 1024) * 1024; RECVIEW.h = h;
        RECVIEW.cv.width = Math.ceil(RECVIEW.cvW * dpr); RECVIEW.cv.height = Math.ceil(h * dpr);
        RECVIEW.cv.style.width = RECVIEW.cvW + 'px'; RECVIEW.cv.style.height = h + 'px';
      }
      RECVIEW.barW = BAR_W; RECVIEW.g.setTransform(dpr, 0, 0, dpr, 0, 0); recViewReset();
    }
    // Draw only the peaks that have arrived since the last frame, one column per pixel
    const g = RECVIEW.g, mid = h / 2, P = RECVIEW.peaks; g.fillStyle = '#ff5a5a';
    let col = -1, colPk = 0;
    const flush = () => { if (col >= 0) { const a = Math.min(1, colPk) * (mid - 2); g.fillRect(col, mid - a, 1, Math.max(1, a * 2)); } };
    for (let k = RECVIEW.drawn; k < P.length; k += 2) {
      const x = Math.floor(P[k] * pxPerSec); if (x < 0) continue;
      if (x !== col) { flush(); col = x; colPk = 0; }
      if (P[k + 1] > colPk) colPk = P[k + 1];
    }
    flush();
    // keep the last column open: more of its sound may still arrive
    let back = P.length; while (back >= 2 && Math.floor(P[back - 2] * pxPerSec) === col) back -= 2;
    RECVIEW.drawn = Math.max(RECVIEW.drawn, back);
  }
  RECVIEW.raf = requestAnimationFrame(recViewTick);
}

/* ============================================================
   11. HEAR YOURSELF: interface, FM Studio dry (lowest delay) or with effects
============================================================ */
function monitorMode() { const m = AUDIO_SET.monitor; return m === 'dry' ? 'dry' : m === true || m === 1 || m === '1' ? 'fx' : 'off'; }
function d2SyncMonitor() {
  if (typeof REC === 'undefined' || !REC.mon || !live) return;
  try { REC.mon.disconnect(); } catch (err) {}
  const tr = project.tracks.find(t => t.arm && t.type === 'audio');
  const s = tr && live.e.strips[tr.id], mode = monitorMode();
  if (mode === 'fx' && s) { REC.mon.connect(s.input); REC.mon.gain.value = 1; }
  else if (mode === 'dry' && (tr || state.armed)) { REC.mon.connect(live.e.out); REC.mon.gain.value = 1; }
  else REC.mon.gain.value = 0;
}
function patchAudioSettings() {
  const sel = $('asMon'); if (!sel || sel.dataset.d2) return;
  sel.dataset.d2 = '1';
  sel.innerHTML = [['0', 'Off (I don\'t hear myself)'], ['2', 'On, dry (lowest delay)'], ['1', 'On, with the track\'s effects']].map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('');
  const m = monitorMode(); sel.value = m === 'fx' ? '1' : m === 'dry' ? '2' : '0';
  sel.title = 'Off: FM Studio never plays your voice back while you record (your recording is not affected). If you still hear yourself, your audio interface\'s direct monitor knob or switch is on.';
  sel.onchange = () => {
    AUDIO_SET.monitor = sel.value === '1' ? true : sel.value === '2' ? 'dry' : false;
    saveAudioSet(); d2SyncMonitor();
    if (sel.value === '0') showToast('Off: FM Studio will not play your voice back while you record.');
    else if (!project.tracks.some(t => t.arm && t.type === 'audio')) showToast('Arm an audio track to hear yourself');
  };
}

/* ============================================================
   12. EQ: scroll over a point to change it, double-click the curve to add a band
============================================================ */
function wireEqFace(info) {
  const def = info && info.def; if (!def || !def.graph || def.id !== 'eq3') return;
  const face = $('pfFace'); if (!face) return;
  face.querySelectorAll('.pf-ctl').forEach(el => {
    const c = faceState.layout[+el.dataset.i]; if (!c || c.kind !== 'graph' || el.dataset.d2) return;
    el.dataset.d2 = '1';
    const geo = ev => { const scale = face.getBoundingClientRect().width / FACE_W || 1, r = el.getBoundingClientRect(); return { x: (ev.clientX - r.left) / scale, y: (ev.clientY - r.top) / scale, w: c.w || 672, h: c.h || 168 }; };
    const nearest = (p, vals) => { let best = null, bd = 22; graphNodes(def, vals, p.w, p.h).forEach(n => { const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < bd) { bd = d; best = n; } }); return best; };
    el.addEventListener('wheel', ev => {
      const p = geo(ev), vals = info.values(), n = nearest(p, vals); if (!n) return;
      ev.preventDefault(); ev.stopPropagation();
      const step = -Math.sign(ev.deltaY);
      if (n.g && !ev.shiftKey) { const pg = def.params.find(x => x.key === n.g); info.set(pg.key, clamp((vals[pg.key] || 0) + step * 0.5, pg.min, pg.max)); }
      else if (typeof n.f === 'string') { const pf = def.params.find(x => x.key === n.f); info.set(pf.key, clamp(vals[pf.key] * Math.pow(2, step / 12), pf.min, pf.max)); }
      syncFaceKnobs(info); markDirty();
    }, { passive: false });
    el.addEventListener('dblclick', ev => {
      const p = geo(ev), vals = info.values();
      if (nearest(p, vals)) return;
      // A free band (up to three) goes where you double-clicked.
      const k = [1, 2, 3].find(j => Math.abs(vals['c' + j + 'g'] || 0) < 0.1);
      if (!k) { showToast('All three extra bands are in use. Drag one to 0 dB to free it.'); return; }
      commit();
      const pf = def.params.find(x => x.key === 'c' + k + 'f'), pg = def.params.find(x => x.key === 'c' + k + 'g');
      info.set(pf.key, clamp(gfreq(p.x, p.w), pf.min, pf.max));
      let db = clamp(gdb(p.y, p.h), pg.min, pg.max); if (Math.abs(db) < 1) db = -3;
      info.set(pg.key, db); syncFaceKnobs(info);
      showToast('Band ' + k + ' added at ' + Math.round(gfreq(p.x, p.w)) + ' Hz. Drag it, scroll on it, or pull it to 0 dB to remove it.');
    });
  });
}

/* ============================================================
   13. MENUS STAY ON SCREEN
============================================================ */
function fitMenu(m) {
  if (!m || !m.isConnected) return;
  const r = m.getBoundingClientRect(), vh = window.innerHeight;
  if (r.height > vh - 16) { m.style.maxHeight = (vh - 16) + 'px'; m.style.overflowY = 'auto'; }
  const r2 = m.getBoundingClientRect();
  if (getComputedStyle(m).position === 'fixed' && r2.bottom > vh - 8) m.style.top = Math.max(8, vh - 8 - r2.height) + 'px';
}

/* ============================================================
   WIRING
============================================================ */
function wireDaw2() {
  const css = document.createElement('style');
  css.textContent =
    '.d2-grip{flex:0 0 auto;width:16px;height:22px;display:inline-flex;align-items:center;justify-content:center;background:none;border:0;color:var(--text-muted,#8a8f99);cursor:grab;padding:0;opacity:.55;touch-action:none}' +
    '.d2-grip:hover{opacity:1;color:var(--fm-lime)}.d2-grip:active{cursor:grabbing}' +
    '.d2-dragging{opacity:.45}.d2-drop-line{position:fixed;height:3px;background:var(--fm-lime);box-shadow:0 0 10px var(--fm-lime);z-index:9999;pointer-events:none;border-radius:2px}' +
    '.d2-more{flex:0 0 auto;width:20px;height:22px;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;background:none;border:0;cursor:pointer;padding:0;color:var(--text-muted,#8a8f99)}.d2-more i{width:3px;height:3px;border-radius:50%;background:currentColor}.d2-more:hover{color:var(--fm-lime)}' +
    '.d2-vst{flex:0 0 auto;font:800 9px var(--font-mono,monospace);padding:3px 5px;border-radius:4px;border:1px solid #3B82F6;background:#3B82F622;color:#93C5FD;cursor:pointer;margin:0 4px}' +
    '.d2-rename{position:fixed;z-index:10000;height:28px;padding:0 8px;border-radius:6px;border:1px solid var(--fm-lime);background:var(--bg-elevated,#1a1d24);color:#fff;font:600 13px Inter,sans-serif;outline:none;box-shadow:0 8px 24px rgba(0,0,0,.5)}' +
    '.d2-drum[hidden]{display:none !important}.d2-drum{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}.d2-drum-bar{display:flex;align-items:center;gap:10px;padding:6px 10px;font-size:11px;color:var(--text-muted,#9aa)}.d2-drum-bar b{color:var(--fm-lime);font-size:12px;letter-spacing:.04em;text-transform:uppercase}.d2-drum-bar span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.d2-tog{display:flex;align-items:center;gap:4px;white-space:nowrap;cursor:pointer}.d2-drum-scroll{flex:1;overflow:auto;padding:0 6px 6px}.d2-drum canvas{display:block;cursor:crosshair}' +
    '.d2-rz{position:absolute;left:0;right:0;bottom:-3px;height:7px;cursor:ns-resize;z-index:3}#tracksContainer .track-header{position:sticky;left:0}' +
    '.d2-cvol{flex:0 0 auto;width:14px;height:14px;border-radius:50%;border:1.5px solid rgba(255,255,255,.75);background:rgba(0,0,0,.45);position:relative;display:inline-block;margin-right:4px;cursor:ns-resize;vertical-align:middle;touch-action:none}' +
    '.d2-cvol b{position:absolute;left:50%;top:1px;width:2px;height:5px;margin-left:-1px;background:#fff;border-radius:1px;transform-origin:1px 5px}' +
    '.d2-tip{position:fixed;z-index:10000;padding:3px 7px;border-radius:5px;background:#0b0d11;border:1px solid var(--fm-lime);color:#fff;font:600 11px var(--font-mono,monospace);pointer-events:none}' +
    '.pl-clip{container-type:inline-size}.pl-clip-head{display:flex;align-items:center;min-width:0}.pl-clip-head>span:first-of-type{flex:1;min-width:0;white-space:nowrap}' +
    '@container (max-width:110px){.pl-clip-head .pl-clip-del:not(.pl-clip-more){display:none}}@container (max-width:64px){.pl-clip-head .pl-clip-more{display:none}.pl-clip-head .d2-cvol{display:none}}@container (max-width:36px){.pl-clip-head>span:first-of-type{display:none}}' +
    '.d2-tools{display:flex;align-items:center;gap:6px;margin-right:10px}.d2-seg{display:flex;border:1px solid var(--border);border-radius:7px;overflow:hidden}.d2-seg button{background:none;border:0;padding:3px 9px;font:600 11px Inter,sans-serif;color:var(--text-muted,#aaa);cursor:pointer}.d2-seg button.on{background:var(--fm-lime);color:#0b0d11}' +
    '.d2-patopen{display:flex;align-items:center;gap:4px}.d2-patopen select{background:var(--bg-surface);color:inherit;border:1px solid var(--border);border-radius:6px;font-size:11px;padding:2px 4px}' +
    '.d2-recview{position:absolute;top:3px;bottom:3px;border-radius:6px;background:rgba(255,60,60,.14);border:1px solid rgba(255,90,90,.75);overflow:hidden;pointer-events:none;z-index:4}.d2-recview span{position:absolute;left:5px;top:2px;font:800 9px var(--font-mono,monospace);color:#ff8a8a;letter-spacing:.08em}.d2-recview canvas{position:absolute;left:0;top:0}' +
    '.d2-picker{position:fixed;z-index:9000;background:var(--bg-elevated,#16161b);border:1px solid var(--border);border-radius:12px;box-shadow:0 18px 48px rgba(0,0,0,.6);display:flex;flex-direction:column;overflow:hidden}' +
    '.d2-pk-search{margin:8px;height:30px;border-radius:7px;border:1px solid var(--border);background:var(--bg-app,#0b0d11);color:#fff;padding:0 9px;font-size:12px;outline:none}.d2-pk-search:focus{border-color:var(--fm-lime)}' +
    '.d2-pk-list{overflow:auto;padding:0 6px 6px;flex:1;min-height:0}.d2-pk-h{font:800 10px Inter,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--fm-lime);padding:8px 6px 4px}' +
    '.d2-pk-row{display:flex;align-items:center;gap:6px;padding:5px 6px;border-radius:6px;cursor:pointer;font-size:12px}.d2-pk-row:hover{background:rgba(255,255,255,.06)}.d2-pk-row span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.d2-pk-row small{margin-left:6px;opacity:.5;font-size:10px}' +
    '.d2-pk-star{background:none;border:0;padding:2px;cursor:pointer;color:var(--text-muted,#888);display:inline-flex}.d2-pk-foot{margin:0 8px 8px;padding:7px;border-radius:7px;border:1px dashed #3B82F6;background:#3B82F611;color:#93C5FD;font-weight:700;cursor:pointer}' +
    '.d2-ic-head{margin-top:10px}.d2-vst-card b{font-size:11px}.d2-vst-card{border-color:#3B82F655 !important}.d2-addvst{width:100%;justify-content:center;margin-top:6px;font-size:11px}' +
    '#trackMenu{max-height:calc(100vh - 16px);overflow-y:auto}' +
    '@media (max-width:820px){.d2-tools .zb-lbl,.d2-tools [data-vz],#d2VzVal,.d2-patopen{display:none !important}.d2-drum-bar span{display:none}}';
  document.head.appendChild(css);

  // Track editor follows the track you pick
  const _sel = window.selectTrack;
  window.selectTrack = function (id) { const r = _sel.apply(this, arguments); followSelection(id); return r; };
  // The Tools button opens the editor for the selected track
  const _tt = window.toggleTools;
  window.toggleTools = function () {
    const cur = typeof currentDock === 'function' ? currentDock() : null;
    if (!cur && (typeof lastDockTab === 'undefined' || EDITOR_TABS.includes(lastDockTab))) { const tr = trackById(state.selected) || project.tracks[0]; if (tr) { openEditorFor(tr); syncToolsBtn(); return; } }
    return _tt.apply(this, arguments);
  };
  const tb = $('toolsBtn'); if (tb) { const clone = tb.cloneNode(true); tb.replaceWith(clone); clone.addEventListener('click', () => window.toggleTools()); }

  // Rename, inline
  window.renameTrack = function (tr) { d2RenameTrack(tr); };
  // Track menu: Duplicate lands under the track, Move up and down, fits on screen
  const _tm = window.openTrackMenu;
  window.openTrackMenu = function (tr, anchor) {
    const r = _tm.apply(this, arguments);
    const m = $('trackMenu'); if (!m) return r;
    const i = project.tracks.indexOf(tr);
    if (i > 0) m.insertAdjacentHTML('beforeend', '<button data-k="d2up">Move up</button>');
    if (i < project.tracks.length - 1) m.insertAdjacentHTML('beforeend', '<button data-k="d2down">Move down</button>');
    vstOf(tr).forEach((v, k) => m.insertAdjacentHTML('afterbegin', '<button data-k="d2vst" data-vi="' + k + '">Open ' + esc(v.label) + ' window</button>'));
    m.insertAdjacentHTML('afterbegin', '<button data-k="d2ed">' + (tr.type === 'synth' ? 'Open in the Piano Roll' : tr.type === 'audio' ? 'Open in Audio' : 'Open in the Channel Rack') + '</button>');
    m.addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (!b) return;
      const k = b.dataset.k;
      if (!['dup', 'd2up', 'd2down', 'd2vst', 'd2ed'].includes(k)) return;
      ev.stopImmediatePropagation(); m.remove();
      if (k === 'dup') duplicateTrackUnder(tr);
      else if (k === 'd2up') moveTrack(tr.id, i - 1);
      else if (k === 'd2down') moveTrack(tr.id, i + 1);
      else if (k === 'd2vst') openVstWindow(vstOf(tr)[+b.dataset.vi].path);
      else if (k === 'd2ed') openEditorFor(tr);
    }, true);
    m.style.maxHeight = (window.innerHeight - 16) + 'px'; m.style.overflowY = 'auto';
    requestAnimationFrame(() => fitMenu(m));
    return r;
  };

  // Rack
  const _rcr = window.renderChannelRack;
  window.renderChannelRack = function () { const r = _rcr.apply(this, arguments); decorateRack(); return r; };
  wireRackExtras();
  // Playlist
  const _rpl = window.renderPlaylist;
  window.renderPlaylist = function () { const r = _rpl.apply(this, arguments); decoratePlaylist2(); return r; };
  wirePlaylistExtras();
  // Mixer strip names: double-click to rename
  document.addEventListener('dblclick', ev => {
    const n = ev.target.closest('.mx2-name'); if (!n) return;
    const strip = n.closest('.mx2[data-id]'), tr = strip && trackById(strip.dataset.id); if (!tr) return;
    ev.stopPropagation(); d2RenameTrack(tr, n);
  }, true);
  document.addEventListener('mouseover', ev => { const n = ev.target.closest && ev.target.closest('.mx2:not(.master) .mx2-name'); if (n && !n.dataset.d2) { n.dataset.d2 = '1'; n.title = (n.title || '') + ' (double-click to rename)'; } });

  // Paint or select on empty playlist space
  const _slg = window.startLaneGesture;
  window.startLaneGesture = function (ev, tr, lane) {
    if (D2.paint || ev.shiftKey) return _slg.apply(this, arguments);
    return startMarquee(ev);
  };

  // Piano roll: free placement, copy and paste, plugin window button
  const _rc = window.rollCell;
  window.rollCell = function (ev) {
    const c = _rc.apply(this, arguments);
    if (D2.rollFree || ev.altKey) { const r = $('rollCanvas').getBoundingClientRect(); c.col = Math.max(0, Math.round(((ev.clientX - r.left - ROLL.keysW) / ROLL.colW) * 16) / 16); }
    return c;
  };
  wireRollExtras();
  const _sync = window.syncRollControls;
  window.syncRollControls = function (tr) { const r = _sync.apply(this, arguments); const vw = $('d2RollVst'); if (vw) { const v = vstOf(tr)[0]; vw.hidden = !v; if (v) vw.textContent = v.label + ' window'; } return r; };
  const _ric = window.renderInstCards;
  window.renderInstCards = function (tr) { const r = _ric.apply(this, arguments); renderMyPluginCards(tr); return r; };
  $('instCards').addEventListener('click', ev => {
    const v = ev.target.closest('[data-d2vst]'); if (v) { ev.stopPropagation(); const tr = trackById(state.pianoTrack); if (tr) setVstInstrument(tr, v.dataset.d2vst); }
  }, true);
  document.addEventListener('click', ev => { if (ev.target.closest('[data-d2addvst]')) { ev.preventDefault(); const p = $('d2Picker'); if (p) p.remove(); openHelperPanel(); } }, true);

  // Copy and paste with the keyboard, over the roll or the rack
  window.addEventListener('keydown', ev => {
    if (!(ev.ctrlKey || ev.metaKey) || typingTarget(ev.target)) return;
    const k = ev.key.toLowerCase(); if (k !== 'c' && k !== 'v') return;
    let tr = null;
    if (D2.over === 'roll' && isPanelOpen('rollPanel')) tr = trackById(state.pianoTrack);
    else if (D2.over === 'rack' && typeof currentDock === 'function' && currentDock() && currentDock().id === 'rack') tr = trackById(state.selected);
    if (!tr) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (k === 'c') copyPattern(tr); else pastePattern(tr);
  }, true);

  // Dragging an instrument onto an instrument track in the playlist swaps it too
  const _drop = window.dropExplorerItem;
  window.dropExplorerItem = function (it, tr, bar) {
    if (tr && tr.type === 'synth' && it && (it.kind === 'inst' || it.kind === 'preset')) { swapInstrument(tr, it); return; }
    return _drop.apply(this, arguments);
  };

  // Add effect: favourites, FM Studio effects and your own VST3 plugins
  window.openAddFxMenu = function (tr, anchor) { openEffectPicker(tr, anchor); };
  const _rfx = window.renderFxPanel;
  window.renderFxPanel = function () {
    const r = _rfx.apply(this, arguments);
    const sel = $('fxpPluginSel'); if (!sel) return r;
    const f = favs(), all = effectEntries(), fav = all.filter(e => f.includes(e.id)), vst = all.filter(e => e.kind === 'vst');
    if (fav.length) sel.insertAdjacentHTML('afterbegin', '<optgroup label="Favourites">' + fav.map(e => '<option value="' + esc(e.id) + '">' + esc(e.name) + '</option>').join('') + '</optgroup>');
    if (vst.length) sel.insertAdjacentHTML('beforeend', '<optgroup label="Your VST3 plugins">' + vst.map(e => '<option value="' + esc(e.id) + '">' + esc(e.name) + '</option>').join('') + '</optgroup>');
    sel.selectedIndex = 0;
    return r;
  };
  const addBtn = $('fxpAddPlugin');
  if (addBtn) addBtn.addEventListener('click', ev => {
    const v = $('fxpPluginSel').value; if (!v || !v.startsWith('vstfx:')) return;
    ev.stopImmediatePropagation(); const tr = trackById(state.fxTrack), e = effectEntries().find(x => x.id === v);
    if (tr && e) addEffectEntry(tr, e);
  }, true);
  const plus = document.createElement('button'); plus.className = 'action-btn'; plus.textContent = 'Browse'; plus.title = 'Search every effect and your own plugins, with favourites';
  plus.addEventListener('click', () => { const tr = trackById(state.fxTrack); if (tr) openEffectPicker(tr, plus); });
  if (addBtn) addBtn.after(plus);
  // Mixer: clicking a VST slot name opens its window on the PC straight away
  document.addEventListener('click', ev => {
    const o = ev.target.closest('.mx2-slot [data-open]'); if (!o) return;
    const strip = o.closest('.mx2[data-id]'), tr = strip && trackById(strip.dataset.id), it = tr && tr.chain[+o.dataset.open];
    if (it && String(it.plugin).startsWith('vst:')) { ev.stopPropagation(); openVstWindow(vstPathOf(it.plugin)); }
  }, true);

  // Every button that opens a plugin window waits for the plugin when it is still loading
  window.vstOpenWindowFor = openVstWindow;

  // Hear yourself
  window.syncMonitor = d2SyncMonitor;
  const _oas = window.openAudioSettings;
  window.openAudioSettings = async function () { const r = await _oas.apply(this, arguments); patchAudioSettings(); return r; };
  const _arm = window.armRecording;
  if (typeof _arm === 'function') window.armRecording = async function () { const r = await _arm.apply(this, arguments); if (monitorMode() === 'dry' && state.armed) { try { await ensureRecChain(); } catch (e) {} } d2SyncMonitor(); return r; };

  // Recording: draw the take as it comes in
  const _sr = window.startRecording;
  window.startRecording = function () { const r = _sr.apply(this, arguments); if (!RECVIEW.raf) RECVIEW.raf = requestAnimationFrame(recViewTick); return r; };

  // EQ face
  const _wfc = window.wireFaceControls;
  window.wireFaceControls = function (info) { const r = _wfc.apply(this, arguments); try { wireEqFace(info); } catch (e) { console.warn(e); } return r; };

  // Menus that open past the bottom of the screen scroll instead
  new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.id === 'trackMenu') requestAnimationFrame(() => fitMenu(n)); }))).observe(document.body, { childList: true });

  // The Plugin Gallery connection and FM Studio's own sign-in are two separate
  // Supabase projects on purpose; the library warns about that, harmlessly.
  const _warn = console.warn;
  console.warn = function (a) { if (typeof a === 'string' && a.startsWith('Multiple GoTrueClient instances')) return; return _warn.apply(console, arguments); };

  if (project) { renderChannelRack(); renderPlaylist(); }
}
