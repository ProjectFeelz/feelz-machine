/* FM Studio panels: piano roll, MIDI, mixer, FX chain drawer with suggested
   and shared chains, tempo changes, help. */
'use strict';

function openPanel(id) { $(id).classList.add('open'); }
function closePanel(id) {
  $(id).classList.remove('open');
  if (id === 'rollPanel') document.querySelectorAll('.m-nav-btn').forEach(b => { if (b.dataset.tab === 'roll' && b.classList.contains('active')) setMobileTab('tracks'); });
}

/* ============================================================
   PIANO ROLL
============================================================ */
const ROLL = { lo: 24, hi: 96, rowH: 14, colW: 22, keysW: 46, drag: null, lastLen: 2 };
const BLACK = [1, 3, 6, 8, 10];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function synthTracks() { return project.tracks.filter(t => t.type === 'synth'); }
function togglePianoRoll() {
  if (isPanelOpen('rollPanel')) { closePanel('rollPanel'); return; }
  const t = trackById(state.selected);
  const s = t && t.type === 'synth' ? t : synthTracks()[0];
  if (!s) { addLinkedTrack(ADD_CHANNEL_TYPES.find(x => x.type === 'synth')); return; }
  openPianoRoll(s.id);
}
function openPianoRoll(id) {
  const tr = trackById(id); if (!tr || tr.type !== 'synth') return;
  state.pianoTrack = id; state.selected = id;
  openPanel('rollPanel'); $('rollToggleBtn').classList.add('active');
  renderPianoRoll(true);
}
function syncRollControls(tr) {
  $('rollTrackSel').innerHTML = synthTracks().map(t => '<option value="' + t.id + '"' + (t.id === tr.id ? ' selected' : '') + '>TRK ' + t.num + ' ' + esc(t.name) + '</option>').join('');
  $('rollPreset').innerHTML = Object.keys(SYNTH_PRESETS).map(n => '<option' + (tr.synth.preset === n ? ' selected' : '') + '>' + n + '</option>').join('');
  $('rollInst').innerHTML = FMStudio.listInstruments().map(d => '<option value="' + esc(d.id) + '"' + (d.id === tr.instrument ? ' selected' : '') + '>' + esc(d.name) + (d.category === 'Stream Drops' ? ' (drop)' : '') + '</option>').join('');
  const fm = tr.instrument === 'fm-synth';
  $('rollSynthCtl').style.display = fm ? 'contents' : 'none';
  if (typeof renderInstCards === 'function') renderInstCards(tr);
  upgradeSynth(tr.synth); $('rollWave').value = tr.synth.shape < 0.17 ? 'sine' : tr.synth.shape < 0.5 ? 'triangle' : tr.synth.shape < 0.83 ? 'sawtooth' : 'square';
  $('rollCutoff').value = tr.synth.cutoff; $('rollReso').value = tr.synth.reso; $('rollAttack').value = tr.synth.attack; $('rollRelease').value = tr.synth.release;
}
function renderPianoRoll(scrollToNotes) {
  const tr = trackById(state.pianoTrack);
  if (!tr || tr.type !== 'synth') { closePanel('rollPanel'); return; }
  syncRollControls(tr);
  const cv = $('rollCanvas'), cols = patSteps(), rows = ROLL.hi - ROLL.lo + 1;
  ROLL.colW = isMobile() ? Math.max(18, Math.floor((window.innerWidth - ROLL.keysW) / Math.min(cols, 16))) : 22;
  const W = ROLL.keysW + cols * ROLL.colW, H = rows * ROLL.rowH;
  const dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.documentElement);
  const bg = css.getPropertyValue('--bg-app').trim(), alt = css.getPropertyValue('--bg-surface').trim(), line = css.getPropertyValue('--border').trim(), sub = css.getPropertyValue('--border-subtle').trim();
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const spb = stepsPerBar();
  for (let r = 0; r < rows; r++) {
    const midi = ROLL.hi - r, y = r * ROLL.rowH, black = BLACK.includes(midi % 12);
    g.fillStyle = black ? alt : bg; g.fillRect(ROLL.keysW, y, W - ROLL.keysW, ROLL.rowH);
    g.fillStyle = black ? '#1b1f26' : '#e8ecf2'; g.fillRect(0, y, ROLL.keysW, ROLL.rowH - 1);
    if (midi % 12 === 0) { g.fillStyle = '#0E1115'; g.font = '9px JetBrains Mono, monospace'; g.fillText('C' + (midi / 12 - 1), 4, y + ROLL.rowH - 3); }
    g.fillStyle = midi % 12 === 0 ? line : sub; g.fillRect(ROLL.keysW, y + ROLL.rowH - 1, W - ROLL.keysW, 1);
  }
  for (let c = 0; c <= cols; c++) {
    const x = ROLL.keysW + c * ROLL.colW;
    g.fillStyle = c % spb === 0 ? css.getPropertyValue('--text-muted').trim() : c % 4 === 0 ? line : sub;
    g.fillRect(x, 0, 1, H);
  }
  tr.notes.forEach(n => {
    if (n.s >= cols || n.p < ROLL.lo || n.p > ROLL.hi) return;
    const x = ROLL.keysW + n.s * ROLL.colW, y = (ROLL.hi - n.p) * ROLL.rowH, w = Math.min(n.l, cols - n.s) * ROLL.colW;
    g.fillStyle = tr.color; g.globalAlpha = 0.35 + (n.v || 0.8) * 0.65;
    g.fillRect(x + 1, y + 1, w - 2, ROLL.rowH - 2); g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + w - 4, y + 2, 2, ROLL.rowH - 4);
  });
  if (scrollToNotes) {
    const wrap = $('rollWrap');
    const top = tr.notes.length ? Math.max(...tr.notes.map(n => n.p)) : 72;
    wrap.scrollTop = Math.max(0, (ROLL.hi - top - 4) * ROLL.rowH);
  }
  drawRollPlayhead();
}
function drawRollPlayhead() {
  let ph = $('rollPh');
  if (!isPanelOpen('rollPanel') || !state.isPlaying) { if (ph) ph.style.display = 'none'; return; }
  const tr = trackById(state.pianoTrack); if (!tr) return;
  const rel = relBarFor(tr, state.bar, state.mode); if (rel < 0) { if (ph) ph.style.display = 'none'; return; }
  if (!ph) { ph = document.createElement('div'); ph.id = 'rollPh'; ph.style.cssText = 'position:absolute;top:0;width:2px;background:var(--fm-lime);box-shadow:0 0 8px var(--fm-lime);pointer-events:none;z-index:2;'; $('rollWrap').appendChild(ph); }
  const step = (rel % project.patBars) * stepsPerBar() + state.step;
  ph.style.display = 'block'; ph.style.left = (ROLL.keysW + step * ROLL.colW) + 'px'; ph.style.height = $('rollCanvas').style.height;
}
function rollCell(ev) {
  const r = $('rollCanvas').getBoundingClientRect();
  return { x: ev.clientX - r.left, col: Math.floor((ev.clientX - r.left - ROLL.keysW) / ROLL.colW), midi: ROLL.hi - Math.floor((ev.clientY - r.top) / ROLL.rowH) };
}
function wirePianoRoll() {
  const cv = $('rollCanvas');
  cv.addEventListener('contextmenu', ev => ev.preventDefault());
  cv.addEventListener('pointerdown', ev => {
    const tr = trackById(state.pianoTrack); if (!tr) return;
    const { x, col, midi } = rollCell(ev);
    if (midi < ROLL.lo || midi > ROLL.hi) return;
    if (x < ROLL.keysW) { liveNoteOn(tr, midi, 0.8); const up = () => { liveNoteOff(midi); window.removeEventListener('pointerup', up); }; window.addEventListener('pointerup', up); return; }
    if (col < 0 || col >= patSteps()) return;
    const hit = tr.notes.find(n => n.p === midi && col >= n.s && col < n.s + n.l);
    commit();
    if (ev.button === 2 && hit) { tr.notes = tr.notes.filter(n => n !== hit); renderPianoRoll(); renderPlaylist(); renderChannelRack(); return; }
    let note = hit, mode;
    if (hit) mode = (col === hit.s + hit.l - 1 && hit.l > 1) || (x > ROLL.keysW + (hit.s + hit.l) * ROLL.colW - 6) ? 'resize' : 'move';
    else { note = { s: col, l: Math.min(ROLL.lastLen, patSteps() - col), p: midi, v: 0.8 }; tr.notes.push(note); mode = 'new'; const e = ensureAudio(); synthNote(e, tr, midi, e.ctx.currentTime, 0.2, 0.7, stripDest(e, tr)); }
    ROLL.drag = { note, mode, sx: col, sp: midi, os: note.s, ol: note.l, op: note.p, moved: false };
    cv.setPointerCapture(ev.pointerId);
    renderPianoRoll();
  });
  cv.addEventListener('pointermove', ev => {
    const d = ROLL.drag; if (!d) return;
    const tr = trackById(state.pianoTrack); const { col, midi } = rollCell(ev);
    const dc = col - d.sx, dp = midi - d.sp;
    if (dc || dp) d.moved = true;
    if (d.mode === 'resize' || d.mode === 'new') d.note.l = clamp(d.ol + dc, 1, patSteps() - d.note.s);
    else { d.note.s = clamp(d.os + dc, 0, patSteps() - d.note.l); d.note.p = clamp(d.op + dp, ROLL.lo, ROLL.hi); }
    renderPianoRoll();
  });
  const end = () => {
    const d = ROLL.drag; if (!d) return;
    const tr = trackById(state.pianoTrack);
    if (d.mode === 'move' && !d.moved) tr.notes = tr.notes.filter(n => n !== d.note);
    if (d.mode !== 'move') ROLL.lastLen = d.note.l;
    ROLL.drag = null;
    renderPianoRoll(); renderPlaylist(); renderChannelRack();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

  $('rollTrackSel').addEventListener('change', ev => openPianoRoll(ev.target.value));
  $('rollPreset').addEventListener('change', ev => { const tr = trackById(state.pianoTrack); commit(); tr.synth = Object.assign({ preset: ev.target.value }, SYNTH_PRESETS[ev.target.value]); refreshStrip(tr); syncRollControls(tr); });
  $('rollInst').addEventListener('change', ev => { const tr = trackById(state.pianoTrack); if (!tr) return; commit(); tr.instrument = ev.target.value; tr.instParams = {}; refreshStrip(tr); syncRollControls(tr); showToast(tr.name + ' now plays ' + (FMStudio.getInstrument(tr.instrument) || {}).name); });
  $('rollFaceBtn').addEventListener('click', () => { const tr = trackById(state.pianoTrack); if (tr) openFace({ kind: 'inst', trackId: tr.id }); });
  $('rollWave').addEventListener('change', ev => { const tr = trackById(state.pianoTrack); commit(); tr.synth.shape = WAVE_SHAPE[ev.target.value]; });
  [['rollCutoff', 'cutoff'], ['rollReso', 'reso'], ['rollAttack', 'attack'], ['rollRelease', 'release']].forEach(([id, key]) => {
    $(id).addEventListener('pointerdown', () => commit());
    $(id).addEventListener('input', ev => { const tr = trackById(state.pianoTrack); tr.synth[key] = parseFloat(ev.target.value); markDirty(); });
  });
  $('rollSnap').addEventListener('change', ev => { ROLL.lastLen = parseInt(ev.target.value, 10); });
  $('rollClear').addEventListener('click', () => { const tr = trackById(state.pianoTrack); if (!tr || !tr.notes.length) return; commit(); tr.notes = []; renderPianoRoll(); renderPlaylist(); renderChannelRack(); });
  $('rollToggleBtn').addEventListener('click', togglePianoRoll);
  new MutationObserver(() => $('rollToggleBtn').classList.toggle('active', isPanelOpen('rollPanel'))).observe($('rollPanel'), { attributes: true, attributeFilter: ['class'] });
}

/* Notes played while the pattern is recording land on the grid. */
function recordLiveNote(midi) {
  const tr = trackById(state.pianoTrack);
  if (!tr || !state.isPlaying || !state.armed) return;
  const rel = relBarFor(tr, state.bar, state.mode); if (rel < 0) return;
  const s = (rel % project.patBars) * stepsPerBar() + state.step;
  if (tr.notes.some(n => n.s === s && n.p === midi)) return;
  tr.notes.push({ s, l: ROLL.lastLen, p: midi, v: 0.8 }); markDirty();
  renderPianoRoll();
}

/* ============================================================
   MIDI KEYBOARDS (picked by name, remembered on this device)
   Keys play the selected instrument. Channel 10 pads play the FEEL pads.
   Knobs and faders map onto the open plugin face, in the order you move them.
============================================================ */
let midiAccess = null, midiIn = null;
const ccMap = new Map();
function midiInputs() { const l = []; if (midiAccess) midiAccess.inputs.forEach(i => l.push(i)); return l; }
// Keyboards like the Novation FLkey show two ports: the keys, and a second port for DAW control.
function preferredInput(list) {
  let saved = null; try { saved = localStorage.getItem('fm-midi-in'); } catch (e) {}
  return list.find(i => i.name === saved) || list.find(i => !/MIDIIN2|DAW/i.test(i.name)) || list[0] || null;
}
function fillMidiSelect() {
  const sel = $('midiSel'); if (!sel) return;
  const list = midiInputs();
  sel.innerHTML = '<option value="">MIDI: off</option>' + list.map(i => '<option value="' + esc(i.id) + '"' + (midiIn && midiIn.id === i.id ? ' selected' : '') + '>' + esc(i.name) + '</option>').join('') + (midiAccess ? '' : '<option value="__ask">Connect a keyboard...</option>');
}
function useMidiInput(input) {
  midiInputs().forEach(i => { i.onmidimessage = null; });
  midiIn = input || null; ccMap.clear();
  if (midiIn) { midiIn.onmidimessage = onMidi; try { localStorage.setItem('fm-midi-in', midiIn.name); } catch (e) {} }
  fillMidiSelect();
}
async function connectMidi(auto) {
  if (!navigator.requestMIDIAccess) { if (!auto) showToast('This browser cannot use MIDI keyboards. Try Chrome or Edge.'); return; }
  try {
    midiAccess = midiAccess || await navigator.requestMIDIAccess();
    midiAccess.onstatechange = () => { if (!midiIn || midiIn.state === 'disconnected') useMidiInput(preferredInput(midiInputs())); else fillMidiSelect(); };
    const pick = preferredInput(midiInputs());
    useMidiInput(pick);
    if (!auto) showToast(pick ? 'Playing from ' + pick.name : 'No MIDI keyboard found. Plug it in, then pick it here.');
  } catch (err) { if (!auto) showToast('MIDI access was not allowed'); }
}
function onMidi(msg) {
  const [st, d1, d2] = msg.data, cmd = st & 0xf0, ch = st & 0x0f;
  if (ch === 9 && (cmd === 0x90 || cmd === 0x80)) {
    if (cmd === 0x90 && d2 > 0) { const pad = PAD_DEFS[d1 - 36]; if (pad) { firePad(pad.sound); const b = document.querySelector('.pad[data-key="' + pad.key.toLowerCase() + '"]'); if (b) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 130); } } }
    return;
  }
  const tr = trackById(state.pianoTrack) || (trackById(state.selected) && trackById(state.selected).type === 'synth' ? trackById(state.selected) : synthTracks()[0]);
  if (cmd === 0x90 && d2 > 0) { liveNoteOn(tr, d1, d2 / 127); recordLiveNote(d1); }
  else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) liveNoteOff(d1);
  else if (cmd === 0xb0 && isPanelOpen('facePanel') && !faceState.editing) {
    const info = faceTargetInfo(faceState.target); if (!info) return;
    const key = (info.def.id) + ':' + d1;
    if (!ccMap.has(key)) {
      const used = new Set(Array.from(ccMap.entries()).filter(([k]) => k.startsWith(info.def.id + ':')).map(([, v]) => v));
      const next = faceState.layout.findIndex((c, i) => !used.has(i));
      if (next < 0) return;
      ccMap.set(key, next);
      const c = faceState.layout[next];
      showToast('Knob ' + d1 + ' now controls ' + (c.label || c.param));
    }
    const c = faceState.layout[ccMap.get(key)], p = info.def.params.find(x => x.key === c.param); if (!p) return;
    info.set(p.key, p.min + (d2 / 127) * (p.max - p.min));
    cancelAnimationFrame(onMidi.raf); onMidi.raf = requestAnimationFrame(() => renderFace());
  }
}
function wireMidi() {
  const sel = $('midiSel');
  sel.addEventListener('focus', () => { if (!midiAccess) connectMidi(true).then(fillMidiSelect); });
  sel.addEventListener('change', () => {
    if (sel.value === '__ask') { connectMidi(false); return; }
    useMidiInput(midiInputs().find(i => i.id === sel.value) || null);
    showToast(midiIn ? 'Playing from ' + midiIn.name : 'MIDI off');
  });
  fillMidiSelect();
  // Reconnect without asking when this browser already allowed MIDI before.
  if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'midi' }).then(r => { if (r.state === 'granted') connectMidi(true); }, () => {});
}

/* ============================================================
   MIXER
============================================================ */
let meterRaf = 0;
function toggleMixer() { if (isPanelOpen('mixerPanel')) closePanel('mixerPanel'); else { openPanel('mixerPanel'); renderMixer(); } }
function renderMixer() {
  const box = $('mixerStrips'); box.innerHTML = '';
  const strip = (tr) => {
    const d = document.createElement('div');
    d.className = 'mx-strip'; d.style.setProperty('--trk-color', tr.color);
    d.innerHTML = '<div class="mx-name" title="' + esc(tr.name) + '">' + tr.num + ' ' + esc(tr.name) + '</div>' +
      '<div class="mx-row"><button class="mini-btn mute' + (tr.muted ? ' active' : '') + '" data-m="mute">M</button><button class="mini-btn solo' + (tr.solo ? ' active' : '') + '" data-m="solo">S</button><button class="mini-btn fx' + (tr.fx ? ' active' : '') + '" data-m="fx">FX</button></div>' +
      '<div class="mx-row mx-knobs"></div>' +
      '<div class="mx-fader-wrap"><input class="mx-fader" type="range" min="0" max="1.2" step="0.01" value="' + tr.vol + '" aria-label="Fader" /><div class="mx-meter"><div data-meter="' + tr.id + '"></div></div></div>' +
      '<div class="mx-val">' + (20 * Math.log10(Math.max(0.0001, tr.vol))).toFixed(1) + ' dB</div>';
    const kn = d.querySelector('.mx-knobs');
    [['Pan', 'pan', -1, 1, 0, 'pan'], ['Rev', 'sendRev', 0, 1, 0.3, ''], ['Dly', 'sendDel', 0, 1, 0.2, '']].forEach(([lbl, key, mn, mx, df, cls]) => {
      const w = document.createElement('div'); w.className = 'mx-send';
      w.appendChild(miniKnob({ value: tr[key], min: mn, max: mx, def: df, cls, title: lbl, onStart: commit, onInput: v => { tr[key] = v; if (live) applyStripMix(live.e, tr); } }));
      w.appendChild(document.createTextNode(lbl)); kn.appendChild(w);
    });
    d.querySelector('.mx-fader').addEventListener('pointerdown', () => commit());
    d.querySelector('.mx-fader').addEventListener('input', ev => { tr.vol = parseFloat(ev.target.value); d.querySelector('.mx-val').textContent = (20 * Math.log10(Math.max(0.0001, tr.vol))).toFixed(1) + ' dB'; if (live) applyStripMix(live.e, tr); const s = document.querySelector('[data-vol-for="' + tr.id + '"]'); if (s) s.value = tr.vol; markDirty(); });
    d.addEventListener('click', ev => {
      const b = ev.target.closest('[data-m]'); if (!b) return;
      if (b.dataset.m === 'fx') { openFxPanel(tr.id); return; }
      commit(); tr[b.dataset.m === 'mute' ? 'muted' : 'solo'] = !tr[b.dataset.m === 'mute' ? 'muted' : 'solo']; applyMixAll(); renderAll();
    });
    return d;
  };
  project.tracks.forEach(tr => box.appendChild(strip(tr)));
  const m = document.createElement('div');
  m.className = 'mx-strip master';
  m.innerHTML = '<div class="mx-name">MASTER</div><div class="mx-row" style="font-size:9px;color:var(--text-muted);">Rev and Dly returns are the Space and Delay knobs</div>' +
    '<div class="mx-fader-wrap"><input class="mx-fader" type="range" min="0" max="1.2" step="0.01" value="' + project.master.vol + '" aria-label="Master fader" /><div class="mx-meter"><div data-meter="master"></div></div></div><div class="mx-val" id="mxMasterVal">' + (20 * Math.log10(project.master.vol)).toFixed(1) + ' dB</div>';
  m.querySelector('.mx-fader').addEventListener('pointerdown', () => commit());
  m.querySelector('.mx-fader').addEventListener('input', ev => { project.master.vol = Math.max(0.0001, parseFloat(ev.target.value)); $('mxMasterVal').textContent = (20 * Math.log10(project.master.vol)).toFixed(1) + ' dB'; if (live) applyMaster(live.e); markDirty(); });
  box.appendChild(m);
  $('mixerToggleBtn').classList.add('active');
}
function meterLoop() {
  if (live) {
    const mm = $('masterMeter'); if (mm) mm.style.width = (meterLevel(live.e.meter) * 100) + '%';
    if (isPanelOpen('mixerPanel')) {
      document.querySelectorAll('[data-meter]').forEach(el => {
        const id = el.dataset.meter;
        const an = id === 'master' ? live.e.meter : (live.e.strips[id] && live.e.strips[id].meter);
        el.style.height = (meterLevel(an) * 100) + '%';
      });
    }
  }
  meterRaf = requestAnimationFrame(meterLoop);
}

/* ============================================================
   FX CHAIN DRAWER
============================================================ */
function openFxPanel(id) { state.fxTrack = id; $('fxPanel').classList.add('open'); renderFxPanel(); }
function closeFxPanel() { $('fxPanel').classList.remove('open'); state.fxTrack = null; }
function addPluginToTrack(tr, pluginId) {
  commit(); tr.chain.push({ plugin: pluginId, params: {}, enabled: true }); tr.fx = true;
  refreshStrip(tr); renderPlaylist(); openFxPanel(tr.id);
  showToast('Added ' + FMStudio.getPlugin(pluginId).name + ' to TRK ' + tr.num);
}
function addChainToTrack(tr, chainId) {
  const ch = FMStudio.getChain(chainId); if (!ch) return;
  commit();
  ch.steps.forEach(s => { if (FMStudio.getPlugin(s.plugin)) tr.chain.push({ plugin: s.plugin, params: Object.assign({}, s.params), enabled: true }); });
  tr.fx = true; refreshStrip(tr); renderPlaylist(); openFxPanel(tr.id);
  if (ch.remoteId && typeof chainUsed === 'function') chainUsed(ch.remoteId);
  showToast('Added "' + ch.name + '" to TRK ' + tr.num);
}
function renderFxPanel() {
  const tr = trackById(state.fxTrack);
  if (!tr) { closeFxPanel(); return; }
  $('fxpTitle').textContent = 'TRK ' + tr.num + ' FX Chain';
  const body = $('fxpBody'); body.innerHTML = '';
  const sw = document.createElement('div'); sw.className = 'fxp-switch';
  sw.innerHTML = '<span>Chain active</span><input type="checkbox" ' + (tr.fx ? 'checked' : '') + ' aria-label="Chain active" />';
  sw.querySelector('input').addEventListener('change', ev => { commit(); tr.fx = ev.target.checked; refreshStrip(tr); renderPlaylist(); });
  body.appendChild(sw);
  if (!tr.chain.length) { const e = document.createElement('div'); e.className = 'list-empty'; e.textContent = 'No plugins on this track yet. Add one below, try a suggested producer chain, or tap a plugin in the Track Explorer.'; body.appendChild(e); }
  tr.chain.forEach((item, idx) => {
    const def = FMStudio.getPlugin(item.plugin);
    const box = document.createElement('div');
    box.className = 'fx-item' + (item.enabled === false ? ' off' : '');
    if (!def) box.innerHTML = '<div class="fx-item-head"><span>' + esc(item.label || item.plugin) + ' (not in FM Studio yet)</span><button class="mini-btn" data-a="rm">&#10005;</button></div>';
    else {
      const vals = Object.assign(FMStudio.defaults(def), item.params);
      box.innerHTML = '<div class="fx-item-head"><label><input type="checkbox" data-a="en" ' + (item.enabled === false ? '' : 'checked') + ' /><span>' + esc(def.name) + '</span></label>' +
        '<span style="display:flex;gap:3px;align-items:center;">' + (def.category === 'Stream Drops' ? '<span class="fx-tag">DROP</span>' : '') +
        '<button class="mini-btn" data-a="face" title="Open the plugin face">Face</button><button class="mini-btn" data-a="up" aria-label="Move up">&#9650;</button><button class="mini-btn" data-a="down" aria-label="Move down">&#9660;</button><button class="mini-btn" data-a="rm" aria-label="Remove">&#10005;</button></span></div>' +
        (item.hint ? '<div class="fx-note">' + esc(item.hint) + '</div>' : '') +
        def.params.map(p => { const f = p.fmt || (v => Math.round(v * 100) + '%'); return '<div class="fx-param"><label><span>' + esc(p.label) + '</span><span data-val="' + p.key + '">' + f(vals[p.key]) + '</span></label><input type="range" min="' + p.min + '" max="' + p.max + '" step="' + ((p.max - p.min) / 200) + '" value="' + vals[p.key] + '" data-p="' + p.key + '" /></div>'; }).join('');
    }
    box.addEventListener('click', ev => {
      const a = ev.target.closest('[data-a]'); if (!a) return;
      const act = a.dataset.a;
      if (act === 'face') { openFace({ kind: 'fx', trackId: tr.id, index: idx }); return; }
      if (act === 'up' && idx === 0) return; if (act === 'down' && idx === tr.chain.length - 1) return;
      commit();
      if (act === 'rm') tr.chain.splice(idx, 1);
      else if (act === 'up') [tr.chain[idx - 1], tr.chain[idx]] = [tr.chain[idx], tr.chain[idx - 1]];
      else if (act === 'down') [tr.chain[idx + 1], tr.chain[idx]] = [tr.chain[idx], tr.chain[idx + 1]];
      else if (act === 'en') item.enabled = a.checked;
      refreshStrip(tr); renderFxPanel();
      if (act !== 'en' && faceState.target && faceState.target.kind === 'fx' && faceState.target.trackId === tr.id) closePanel('facePanel');
    });
    box.querySelectorAll('input[data-p]').forEach(inp => {
      inp.addEventListener('pointerdown', () => commit());
      inp.addEventListener('input', ev => {
        const key = inp.dataset.p, v = parseFloat(ev.target.value);
        item.params[key] = v; markDirty();
        const p = def.params.find(x => x.key === key), f = (p && p.fmt) || (x => Math.round(x * 100) + '%');
        const lbl = box.querySelector('[data-val="' + key + '"]'); if (lbl) lbl.textContent = f(v);
        if (live) { const s = live.e.strips[tr.id], hit = s && s.insts.find(x => x.item === item); if (hit) hit.inst.set(key, v); }
      });
    });
    body.appendChild(box);
  });
  const sugg = document.createElement('div'); sugg.className = 'fx-suggest'; sugg.id = 'fxSuggestList'; body.appendChild(sugg);
  $('fxpPluginSel').innerHTML = FMStudio.listPlugins().map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('');
  $('fxpChainSel').innerHTML = FMStudio.listChains().map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('');
}

/* Suggested producer chains: each step is matched to a plugin FM Studio has. */
const PURPOSE_MAP = [
  [/de-?ess|sibil/i, 'sibilance', {}], [/eq|tone|filter|cut/i, 'eq3', {}], [/compress|dynamic|leveling|glue/i, 'comp', {}],
  [/reverb|room|hall|plate|space/i, 'reverb', {}], [/delay|echo/i, 'tape-delay', {}], [/satur|warm|drive|tape|distort|excit/i, 'drive', { drive: 0.25 }],
  [/chorus|width|wide|double|stereo|imager/i, 'chorus', {}], [/limit|loud|master/i, 'limiter', {}], [/lo-?fi|crush/i, 'bitcrush', { bits: 9 }]
];
function mapStep(step) {
  const text = (step.purpose || '') + ' ' + (step.plugin_name || '');
  const hit = PURPOSE_MAP.find(([re]) => re.test(text));
  return hit ? { plugin: hit[1], params: Object.assign({}, hit[2]), enabled: true, hint: (step.purpose || '') + (step.settings_hint ? ': ' + step.settings_hint : '') } : null;
}
async function showSuggestedChains() {
  const list = $('fxSuggestList'); if (!list) return;
  list.innerHTML = '<div class="fx-note">Loading producer chains...</div>';
  const rows = typeof fetchSuggestedChains === 'function' ? await fetchSuggestedChains() : [];
  if (!rows.length) { list.innerHTML = '<div class="fx-note">Producer chains are not available right now.</div>'; return; }
  list.innerHTML = '<div class="fx-note">Tap a chain to add it. Every step stays removable and movable, and the original plugin tips show under each step.</div>';
  rows.forEach(r => {
    const d = document.createElement('div'); d.className = 'sg';
    const steps = Array.isArray(r.chain_steps) ? r.chain_steps.slice().sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    const mapped = steps.map(mapStep);
    d.innerHTML = '<b>' + esc(r.name) + '</b><small>' + esc((r.chain_type || '') + (r.genre ? ' - ' + r.genre : '')) + ' - ' + mapped.filter(Boolean).length + ' of ' + steps.length + ' steps in FM Studio</small>';
    d.addEventListener('click', () => {
      const tr = trackById(state.fxTrack); if (!tr) return;
      commit();
      mapped.forEach(m => { if (m) tr.chain.push(m); });
      tr.fx = true; refreshStrip(tr); renderFxPanel(); renderPlaylist();
      const missing = steps.filter((s, i) => !mapped[i]).map(s => s.purpose).filter(Boolean);
      showToast('Added ' + r.name + (missing.length ? '. Coming in a drop: ' + missing.join(', ') : ''));
    });
    list.appendChild(d);
  });
}
function wireFxPanel() {
  $('fxpClose').addEventListener('click', closeFxPanel);
  $('fxpAddPlugin').addEventListener('click', () => { const tr = trackById(state.fxTrack), id = $('fxpPluginSel').value; if (tr && id) addPluginToTrack(tr, id); });
  $('fxpAddChain').addEventListener('click', () => { const tr = trackById(state.fxTrack), id = $('fxpChainSel').value; if (tr && id) addChainToTrack(tr, id); });
  $('fxpSuggest').addEventListener('click', showSuggestedChains);
  $('fxpPublishChain').addEventListener('click', () => { const tr = trackById(state.fxTrack); if (tr && typeof shareChain === 'function') shareChain(tr, $('fxpChainName').value.trim()); });
}

/* ============================================================
   TEMPO CHANGES
============================================================ */
function renderTempoList() {
  const list = $('tempoList');
  const items = project.tempoMap.slice().sort((a, b) => a.bar - b.bar);
  list.innerHTML = '<div class="tempo-item"><b style="width:90px">Bar 1</b><span>' + project.bpm + ' BPM (header)</span></div>' +
    items.map((m, i) => '<div class="tempo-item"><b style="width:90px">Bar ' + (m.bar + 1) + '</b><input type="number" min="40" max="220" value="' + m.bpm + '" data-i="' + i + '" /> BPM <button class="mini-btn" data-rm="' + i + '">Remove</button></div>').join('');
  list.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => { commit(); items[+inp.dataset.i].bpm = clamp(parseInt(inp.value, 10) || 120, 40, 220); project.tempoMap = items; renderRuler(); renderPlaylist(); }));
  list.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { commit(); items.splice(+b.dataset.rm, 1); project.tempoMap = items; renderTempoList(); renderPlaylist(); }));
}
function wireTempo() {
  $('addTempoBtn').addEventListener('click', () => {
    if (state.cursorBar === 0) { showToast('Set bar 1 tempo in the header. Click the ruler to pick a later bar.'); return; }
    if (project.tempoMap.some(m => m.bar === state.cursorBar)) { showToast('There is already a change at that bar'); return; }
    commit(); project.tempoMap.push({ bar: state.cursorBar, bpm: bpmAt(state.cursorBar) });
    renderTempoList(); renderPlaylist();
  });
}

/* ============================================================
   HELP: get started, FL Studio guide, shortcuts, free and yours
============================================================ */
const HELP = {
  start: '<h4>Make your first beat</h4><ol><li>Open the Project menu, choose Templates and pick a starting point, or start from the Channel Rack.</li><li>Click the step pads in the Channel Rack to program drums. Press the rack Play button to loop the pattern.</li><li>Click a synth row to open the Piano Roll and draw notes, or play them on your keyboard or a MIDI keyboard.</li><li>Pick how many bars, click the ruler where it should go, and press SEND TO TRK to place the pattern in the Playlist.</li><li>Press Space to play the whole song.</li></ol>' +
    '<h4>Record vocals</h4><ol><li>Press the red record button and allow the microphone.</li><li>Click the ruler where the take should start, then press Play. Press Stop when you are done.</li><li>The take lands on a new audio track. Drag it, trim the edges, or split it with the scissors.</li></ol>' +
    '<h4>Mix</h4><ol><li>Open the Mixer for faders, sends and meters.</li><li>Press FX on a track to add plugins, or try a suggested producer chain.</li><li>Press A on a track to draw volume or pan automation.</li></ol>' +
    '<h4>Publish</h4><ol><li>Press Publish. FM Studio bounces your song and takes you to the Feelz Machine upload with the audio ready.</li><li>Add artwork and release it to your fans.</li></ol>',
  fl: '<h4>Everything where you expect it</h4><table><tr><th>FL Studio</th><th>FM Studio</th></tr>' +
    '<tr><td>Channel Rack (F6)</td><td>Channel Rack, also F6. Each channel is linked to one Playlist track.</td></tr>' +
    '<tr><td>Piano Roll (F7)</td><td>Piano Roll, also F7, with the built-in FM synth and presets.</td></tr>' +
    '<tr><td>Mixer (F9)</td><td>Mixer, also F9: faders, pan, reverb and delay sends, meters.</td></tr>' +
    '<tr><td>Playlist (F5)</td><td>Playlist. Patterns become clips with SEND TO TRK.</td></tr>' +
    '<tr><td>Pattern / Song mode</td><td>Rack Play loops the pattern, the header Play plays the song.</td></tr>' +
    '<tr><td>Ctrl+R export</td><td>Ctrl+R exports a WAV (Pro), or Publish sends it to Feelz Machine.</td></tr>' +
    '<tr><td>Typing keyboard to piano</td><td>On whenever the Piano Roll is open.</td></tr>' +
    '<tr><td>Ctrl+B duplicate</td><td>Ctrl+B duplicates the selected clip.</td></tr>' +
    '<tr><td>Mixer insert FX</td><td>FX button on each track: plugins, chains, community chains.</td></tr></table>' +
    '<p>FM Studio runs in your browser on PC and Android, so there is nothing to install. You can install it as an app from the Project menu.</p>',
  keys: '<table><tr><th>Key</th><th>Does</th></tr>' +
    '<tr><td><kbd>Space</kbd></td><td>Play or stop</td></tr><tr><td><kbd>F5</kbd> <kbd>F6</kbd> <kbd>F7</kbd> <kbd>F9</kbd></td><td>Playlist, Channel Rack, Piano Roll, Mixer</td></tr>' +
    '<tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Save to the cloud</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd></td><td>Save a copy</td></tr>' +
    '<tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd></td><td>Undo / redo</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>Ctrl</kbd>+<kbd>V</kbd></td><td>Copy the selected clip / paste at the cursor</td></tr>' +
    '<tr><td><kbd>Ctrl</kbd>+<kbd>B</kbd></td><td>Duplicate the selected clip</td></tr><tr><td><kbd>Delete</kbd></td><td>Remove the selected clip</td></tr>' +
    '<tr><td><kbd>Ctrl</kbd>+<kbd>R</kbd></td><td>Export WAV (Pro)</td></tr><tr><td><kbd>1</kbd>-<kbd>4</kbd> <kbd>Q</kbd>-<kbd>R</kbd> <kbd>A</kbd>-<kbd>F</kbd> <kbd>Z</kbd>-<kbd>V</kbd></td><td>FEEL pads</td></tr>' +
    '<tr><td><kbd>A</kbd> <kbd>W</kbd> <kbd>S</kbd> ... <kbd>K</kbd>, <kbd>Z</kbd> <kbd>X</kbd></td><td>Play notes and change octave while the Piano Roll is open</td></tr><tr><td><kbd>F1</kbd></td><td>This help</td></tr></table>',
  about: '<h4>Free to make music</h4><p>FM Studio is free to use: every instrument, plugin, Stream Drop and community chain, cloud saves for your projects, and publishing to Feelz Machine.</p>' +
    '<p>Pro and Premium on Feelz Machine add WAV exports to your device, project files you can keep offline, and unlimited releases.</p>' +
    '<h4>Your music is yours</h4><p>Everything you make in FM Studio belongs to you. Feelz Machine takes no ownership of your songs, beats or recordings. Built-in sounds and plugins are free to use in your releases.</p>' +
    '<h4>Built live</h4><p>FM Studio is built live on stream. Open Builds to see what is shipped, what is next, and vote on the next drop.</p>'
};
function openHelp(tab) {
  document.querySelectorAll('#helpTabs .tab').forEach(t => t.classList.toggle('active', t.dataset.htab === tab));
  $('helpBody').innerHTML = HELP[tab] || HELP.start;
  $('helpModal').classList.add('open');
}
function wireHelp() {
  $('helpBtn').addEventListener('click', () => openHelp('start'));
  document.querySelectorAll('#helpTabs .tab').forEach(t => t.addEventListener('click', () => openHelp(t.dataset.htab)));
  $('mixerToggleBtn').addEventListener('click', toggleMixer);
  new MutationObserver(() => $('mixerToggleBtn').classList.toggle('active', isPanelOpen('mixerPanel'))).observe($('mixerPanel'), { attributes: true, attributeFilter: ['class'] });
}
