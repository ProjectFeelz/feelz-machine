/* FM Studio arranging: snap, zoom, clip copies and fades, record arm, MIDI
   recording, the Add Channel menu and the single Tools button. */
'use strict';

/* ---------- Snap ---------- */
const SNAPS = {
  line: { label: 'Line', div: () => BAR_W < 30 ? 1 : BAR_W < 70 ? project.beats : BAR_W < 150 ? project.beats * 2 : BAR_W < 260 ? project.beats * 4 : project.beats * 8 },
  bar: { label: 'Bar', div: () => 1 },
  half: { label: '1/2 bar', div: () => 2 },
  beat: { label: 'Beat', div: () => project.beats },
  eighth: { label: '1/8', div: () => project.beats * 2 },
  step: { label: '1/16', div: () => project.beats * 4 },
  thirty: { label: '1/32', div: () => project.beats * 8 }
};
/* Hold Alt to place freely. Pattern clips still land on a step, because their
   notes and drum hits live on steps. */
function snapBar(v, free, forPattern) {
  if (free) { const q = forPattern ? stepsPerBar() : 192; return Math.round(v * q) / q; }
  const d = (SNAPS[state.snap] || SNAPS.beat).div();
  return Math.round(v * d) / d;
}
function snapDelta(dx, free, forPattern) { return snapBar(dx, free, forPattern); }
function fmtBar(b) { const bb = Math.floor(b + 1e-9), beat = Math.floor((b - bb) * project.beats + 1e-9); return (bb + 1) + (beat ? '.' + (beat + 1) : ''); }
function fmtClock(secs) { const m = Math.floor(secs / 60), s = secs - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); }

/* ---------- Zoom ---------- */
const ZOOM_MIN = 14, ZOOM_MAX = 320;
function setZoom(w, anchorClientX) {
  w = clamp(Math.round(w), ZOOM_MIN, ZOOM_MAX);
  if (w === BAR_W) return;
  const sc = $('timelineScroll'), hw = headWidth();
  const r = sc.getBoundingClientRect();
  const ax = anchorClientX == null ? r.left + hw + (sc.clientWidth - hw) / 2 : anchorClientX;
  const barAtAnchor = (sc.scrollLeft + (ax - r.left) - hw) / BAR_W;
  BAR_W = w;
  document.documentElement.style.setProperty('--bar-w', w + 'px');
  syncSubLines();
  try { localStorage.setItem('fm-zoom', String(w)); } catch (e) {}
  renderPlaylist();
  sc.scrollLeft = Math.max(0, barAtAnchor * BAR_W + hw - (ax - r.left));
  updatePlayheadUI(); syncZoomBar();
}
/* The faint lines inside each bar follow the Line snap, so what you see is where things land. */
function syncSubLines() { if (project) document.documentElement.style.setProperty('--sub-w', (BAR_W / SNAPS.line.div()) + 'px'); }
function headWidth() { const h = document.querySelector('#tracksContainer .track-header'); return h ? h.getBoundingClientRect().width : 240; }
function syncZoomBar() {
  const bar = $('zoomBar'); if (!bar) return;
  const sc = $('timelineScroll'), total = sc.scrollWidth, vis = sc.clientWidth;
  const th = bar.querySelector('.zb-thumb'), track = bar.querySelector('.zb-track');
  const tw = track.clientWidth;
  const w = Math.max(28, tw * Math.min(1, vis / total)), x = (tw - w) * (sc.scrollLeft / Math.max(1, total - vis));
  th.style.width = w + 'px'; th.style.left = x + 'px';
  bar.querySelector('.zb-val').textContent = Math.round(BAR_W / 40 * 100) + '%';
}
function buildZoomBar() {
  const area = $('timelineScroll').parentElement;
  const bar = document.createElement('div'); bar.id = 'zoomBar'; bar.className = 'zoom-bar';
  bar.innerHTML = '<span class="zb-lbl">Snap</span><select class="zb-snap" id="snapSel" title="Clips and points snap to this. Hold Alt for free placement.">' +
    Object.keys(SNAPS).map(k => '<option value="' + k + '" title="' + (k === 'line' ? 'Snaps to the grid lines you can see: finer as you zoom in' : 'Snap to ' + SNAPS[k].label) + '">' + SNAPS[k].label + '</option>').join('') + '</select>' +
    '<button class="zb-btn" data-z="-" title="Zoom out" aria-label="Zoom out">&minus;</button>' +
    '<div class="zb-track" title="Drag to scroll. Scroll here, or hold Ctrl and scroll on the playlist, to zoom where your mouse is."><div class="zb-thumb"><i class="zb-edge l"></i><i class="zb-edge r"></i></div></div>' +
    '<button class="zb-btn" data-z="+" title="Zoom in" aria-label="Zoom in">+</button><span class="zb-val"></span>';
  area.appendChild(bar);
  const sel = bar.querySelector('#snapSel'); sel.value = state.snap;
  sel.addEventListener('change', () => { state.snap = sel.value; try { localStorage.setItem('fm-snap', state.snap); } catch (e) {} });
  bar.querySelectorAll('[data-z]').forEach(b => b.addEventListener('click', () => setZoom(BAR_W * (b.dataset.z === '+' ? 1.25 : 0.8))));
  const track = bar.querySelector('.zb-track'), th = bar.querySelector('.zb-thumb'), sc = $('timelineScroll');
  track.addEventListener('wheel', ev => { ev.preventDefault(); setZoom(BAR_W * (ev.deltaY < 0 ? 1.12 : 0.89)); }, { passive: false });
  th.addEventListener('pointerdown', ev => {
    ev.preventDefault(); th.setPointerCapture(ev.pointerId);
    const edge = ev.target.classList.contains('zb-edge') ? (ev.target.classList.contains('l') ? 'l' : 'r') : null;
    const sx = ev.clientX, s0 = sc.scrollLeft, w0 = BAR_W, tw = track.clientWidth;
    const mv = e2 => {
      const dx = e2.clientX - sx;
      if (!edge) sc.scrollLeft = s0 + dx * (sc.scrollWidth / tw);
      else setZoom(w0 * Math.pow(1.01, edge === 'r' ? -dx : dx));
    };
    const up = () => { th.removeEventListener('pointermove', mv); th.removeEventListener('pointerup', up); };
    th.addEventListener('pointermove', mv); th.addEventListener('pointerup', up);
  });
  track.addEventListener('pointerdown', ev => { if (ev.target !== track) return; const r = track.getBoundingClientRect(); sc.scrollLeft = ((ev.clientX - r.left) / r.width) * sc.scrollWidth - sc.clientWidth / 2; });
  sc.addEventListener('scroll', syncZoomBar);
  window.addEventListener('resize', syncZoomBar);
  if (window.ResizeObserver) new ResizeObserver(() => syncZoomBar()).observe(track);
  // Hold Z (or Ctrl) and scroll anywhere on the playlist to zoom into the spot under the mouse.
  sc.addEventListener('wheel', ev => {
    if (!ev.ctrlKey) return;
    ev.preventDefault(); setZoom(BAR_W * (ev.deltaY < 0 ? 1.15 : 0.87), ev.clientX);
  }, { passive: false });
  syncZoomBar();
}
/* ---------- Clips ---------- */
function clipLenSecs(c) { return secondsBetween(c.start, c.start + c.len); }
/* Click empty space on a track while one of its clips is selected: a copy lands there. */
function startLaneGesture(ev, tr, lane) {
  const sel = state.selClip && state.selClip.trackId === tr.id && tr.clips[state.selClip.index];
  if (!sel) { startMarquee(ev); return; }
  const sx = ev.clientX, sy = ev.clientY;
  const mv = e2 => { if (Math.abs(e2.clientX - sx) + Math.abs(e2.clientY - sy) > 5) { cleanup(); startMarquee(ev); } };
  const up = e2 => {
    cleanup();
    const r = lane.getBoundingClientRect();
    const at = snapBar((e2.clientX - r.left) / BAR_W, e2.altKey, sel.kind !== 'audio');
    paintCopy(tr, sel, Math.max(0, at));
  };
  const cleanup = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function paintCopy(tr, src, at) {
  const c = Object.assign({}, src, { start: at });
  if (c.start + c.len > TOTAL_BARS + 1e-6) { showToast('That runs past the end of the song'); return; }
  if (tr.clips.some(o => c.start < o.start + o.len - 1e-6 && o.start < c.start + c.len - 1e-6)) { showToast('No room there. Clips cannot overlap on one track.'); return; }
  commit(); tr.clips.push(c); tr.clips.sort((a, b) => a.start - b.start);
  state.selClip = { trackId: tr.id, index: tr.clips.indexOf(c) };
  state.sel = null; renderAll();
}
/* Ctrl+D: the selection (or the clip) repeats straight after itself. */
function duplicateForward() {
  if (state.sel && state.sel.keys.length > 1) { if (copySelection()) pasteMulti(state.sel.to); return; }
  if (state.selClip) duplicateClip();
}
function wireClipExtras(el, tr) {
  const ci = +el.dataset.ci;
  el.addEventListener('contextmenu', ev => {
    ev.preventDefault(); ev.stopPropagation();
    commit(); tr.clips.splice(ci, 1); state.selClip = null; state.sel = null; renderAll();
  });
  el.addEventListener('dblclick', ev => {
    if (ev.target.closest('[data-act]')) return;
    const c = tr.clips[ci]; if (!c) return;
    if (c.kind === 'audio') openChopper(tr.id, ci);
    else if (tr.type === 'synth') { if (typeof showDock === 'function') showDock('roll', tr.id); else openPianoRoll(tr.id); }
    else { state.selected = tr.id; if (typeof showDock === 'function') showDock('rack'); else setRackOpen(true); renderChannelRack(); }
  });
  el.querySelectorAll('.fade-h').forEach(h => h.addEventListener('pointerdown', ev => {
    ev.preventDefault(); ev.stopPropagation();
    const c = tr.clips[ci], side = h.classList.contains('in') ? 'fadeIn' : 'fadeOut';
    const total = clipLenSecs(c), pxPerSec = (c.len * BAR_W) / total, sx = ev.clientX, f0 = c[side] || 0;
    commit(); h.setPointerCapture(ev.pointerId);
    const mv = e2 => {
      const d = (e2.clientX - sx) / pxPerSec * (side === 'fadeIn' ? 1 : -1);
      c[side] = clamp(f0 + d, 0, total * 0.9);
      el.querySelector('.fade-ov').outerHTML = fadeOverlay(c);
    };
    const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); markDirty(); };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
  }));
}
function fadeOverlay(c) {
  const total = clipLenSecs(c) || 1, fi = clamp((c.fadeIn || 0) / total, 0, 1) * 100, fo = clamp((c.fadeOut || 0) / total, 0, 1) * 100;
  return '<svg class="fade-ov" viewBox="0 0 100 100" preserveAspectRatio="none">' +
    (fi ? '<path d="M0,0 L' + fi + ',0 L0,100 Z" /><line x1="0" y1="100" x2="' + fi + '" y2="0" />' : '') +
    (fo ? '<path d="M100,0 L' + (100 - fo) + ',0 L100,100 Z" /><line x1="' + (100 - fo) + '" y1="0" x2="100" y2="100" />' : '') + '</svg>';
}

/* ---------- Record arm and MIDI recording ---------- */
function armedTracks() { return project.tracks.filter(t => t.arm); }
function armedSynth() { return project.tracks.find(t => t.arm && t.type === 'synth'); }
async function toggleArm(tr) {
  tr.arm = !tr.arm;
  if (tr.arm && tr.type === 'audio') {
    try { if (!rec.stream) rec.stream = await navigator.mediaDevices.getUserMedia(micConstraints()); }
    catch (e) { tr.arm = false; showToast('Microphone access was not allowed'); }
  }
  if (tr.arm && tr.type === 'synth' && typeof connectMidi === 'function' && !midiIn) connectMidi(true);
  if (tr.arm) showToast('TRK ' + tr.num + ' armed. Press record, and only armed tracks record.');
  state.armed = armedTracks().length > 0;
  syncRecButton(); renderPlaylist();
}
/* Notes played while recording land in the armed instrument's pattern, at the step they were played. */
const recHeld = new Map();
function recordLiveNote(midi, vel) {
  const tr = armedSynth() || (state.armed && !armedTracks().length ? trackById(state.pianoTrack) : null);
  if (!tr || !state.isPlaying || !state.recording) return;
  const spb = stepsPerBar();
  if (state.mode === 'song' && !clipAt(tr, state.bar + state.step / spb)) {
    tr.clips.push({ start: state.bar, len: Math.min(tr.bars || 4, TOTAL_BARS - state.bar), kind: 'pattern', offset: 0 });
    tr.clips.sort((a, b) => a.start - b.start);
  }
  const s = relStepFor(tr, state.bar, state.step, state.mode); if (s < 0) return;
  recHeld.set(midi, { tr, s, at: performance.now() });
  if (!tr.notes.some(n => n.s === s && n.p === midi)) { const n = { s, l: 1, p: midi, v: vel || 0.8 }; tr.notes.push(n); recHeld.get(midi).note = n; }
  markDirty();
}
function recordLiveNoteOff(midi) {
  const h = recHeld.get(midi); if (!h) return; recHeld.delete(midi);
  if (h.note) {
    const sd = 60 / project.bpm / 4;
    h.note.l = Math.max(1, Math.round((performance.now() - h.at) / 1000 / sd));
    if (isPanelOpen('rollPanel')) renderPianoRoll();
    renderPlaylist();
  }
}

/* ---------- Add Channel: what kind, not the whole library ---------- */
const ADD_KINDS = [
  { id: 'sample', label: 'Sample', sub: 'A channel you load any sound into' },
  { id: 'instrument', label: 'Instrument', sub: 'Synth or sampler, played in the piano roll' },
  { id: 'midi', label: 'MIDI', sub: 'An instrument armed to record your keyboard' },
  { id: 'audio', label: 'Audio', sub: 'Record a mic, or drop in audio' }
];
function addByKind(kind, anchor) {
  if (kind === 'sample') {
    addLinkedTrack({ label: 'Sample', sound: 'kick', group: 'Drums' });
    const tr = trackById(state.selected); if (tr) { tr.steps = mkSteps([]); state.loadInto = tr.id; }
    renderAll();
    openFolders.add('Sounds'); state.activeCat = 'ALL'; renderSamples();
    showToast('Pick any sound in the Track Explorer and press +CH. It loads into this channel.');
    if (isMobile()) setMobileTab('explorer');
    return;
  }
  if (kind === 'audio') { addLinkedTrack({ label: 'Audio track', type: 'audio', group: 'Voice' }); return; }
  const r = anchor ? anchor.getBoundingClientRect() : { left: 200, bottom: 200 };
  const insts = FMStudio.listInstruments();
  const items = insts.map(i => ({ label: i.name + (i.category === 'Stream Drops' ? ' (drop)' : ''), run: () => addInstrumentTrack(i.id, kind === 'midi') }));
  openCtxMenu(r.left, r.bottom + 4, items);
}
function addInstrumentTrack(instId, arm) {
  const def = FMStudio.getInstrument(instId);
  commit();
  const n = project.tracks.length + 1, num = String(n).padStart(2, '0');
  const tr = newTrack({ num, name: (def ? def.name : 'Synth').slice(0, 20), group: 'Instruments', type: 'synth', sound: null, instrument: instId,
    synth: Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']), color: TRACK_COLORS[(n - 1) % TRACK_COLORS.length], bars: 4 });
  project.tracks.push(tr); state.selected = tr.id;
  if (live) buildStrip(live.e, tr);
  renderAll();
  if (arm) toggleArm(tr);
  if (typeof showDock === 'function') showDock('roll', tr.id); else openPianoRoll(tr.id);
}

/* ---------- One Tools button for the dock ---------- */
let lastDockTab = 'rack';
function toggleTools() {
  const cur = typeof currentDock === 'function' ? currentDock() : null;
  if (cur) { lastDockTab = cur.id; closeDock(); } else showDock(lastDockTab);
  syncToolsBtn();
}
function syncToolsBtn() { const b = $('toolsBtn'); if (b) b.classList.toggle('active', !!(typeof currentDock === 'function' && currentDock())); }

/* ---------- Wiring ---------- */
function wireArrange() {
  try { const z = parseInt(localStorage.getItem('fm-zoom'), 10); if (z >= ZOOM_MIN && z <= ZOOM_MAX) { BAR_W = z; document.documentElement.style.setProperty('--bar-w', z + 'px'); } } catch (e) {}
  try { const sn = localStorage.getItem('fm-snap'); if (sn && SNAPS[sn]) state.snap = sn; } catch (e) {}
  buildZoomBar(); syncSubLines();
  const tb = $('toolsBtn'); if (tb) tb.addEventListener('click', toggleTools);
  document.addEventListener('click', () => setTimeout(syncToolsBtn, 0));
  window.addEventListener('keydown', ev => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd' && !(ev.target.closest && ev.target.closest('input,textarea,select'))) { ev.preventDefault(); duplicateForward(); }
  });
  // Metronome, remembered on this device. Tap the BPM label to tap in a tempo.
  try { state.click = localStorage.getItem('fm-click') === '1'; } catch (e) {}
  const cb = $('btnClick'); cb.classList.toggle('active', !!state.click);
  cb.addEventListener('click', () => { state.click = !state.click; cb.classList.toggle('active', state.click); try { localStorage.setItem('fm-click', state.click ? '1' : '0'); } catch (e) {} showToast(state.click ? 'Click on' : 'Click off'); });
  const bpmLbl = document.querySelector('.bpm-wrap .readout-lbl');
  if (bpmLbl) { bpmLbl.title = 'Tap here in time to set the tempo'; bpmLbl.style.cursor = 'pointer'; let taps = [];
    bpmLbl.addEventListener('click', () => { const now = performance.now(); taps = taps.filter(t => now - t < 2500); taps.push(now);
      if (taps.length >= 3) { const gaps = taps.slice(1).map((t, i) => t - taps[i]); const bpm = Math.round(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)); if (bpm >= 40 && bpm <= 220) { commit(); project.bpm = bpm; $('bpmInput').value = bpm; if (live) applyMaster(live.e); markDirty(); renderPlaylist(); showToast('Tempo ' + bpm); } } }); }
  $('btnRec').addEventListener('click', ev => {
    ev.stopImmediatePropagation();
    if (state.recording) { stopTransport(); return; }
    if (!armedTracks().length) { showToast('Arm a track first with its red button. Only armed tracks record.'); return; }
    state.armed = true; startTransport('song');
  }, true);
}
