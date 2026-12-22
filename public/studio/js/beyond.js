/* FM Studio core features producers keep asking other DAWs for:
   note slides, pitch wheel and MPE, freeze and a full off switch, track folders
   (inside folders too), a swing snap for the playlist, Catch (the master is always
   being recorded while you play, so an idea is never lost) and a mid/side EQ. */
'use strict';

/* ============================================================
   NOTE SLIDES
   Hold Shift and drag a note up or down (or turn on Slide in the roll tools and
   drag) to make it glide to another pitch, the 808 and log drum move.
============================================================ */
const SLIDE = { on: false, drag: null };
function drawSlides() {
  const tr = trackById(state.pianoTrack); if (!tr || !tr.notes) return;
  const cv = $('rollCanvas'); if (!cv) return;
  const g = cv.getContext('2d'), cols = patSteps();
  tr.notes.forEach(n => {
    if (!n.slide || n.s >= cols) return;
    const x = ROLL.keysW + n.s * ROLL.colW, w = Math.min(n.l, cols - n.s) * ROLL.colW;
    const y0 = (ROLL.hi - n.p) * ROLL.rowH + ROLL.rowH / 2, y1 = y0 - n.slide * ROLL.rowH;
    const xa = x + Math.max(4, w * 0.15), xb = x + w - 2;
    g.save();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 2; g.globalAlpha = 0.9;
    g.beginPath(); g.moveTo(xa, y0); g.lineTo(xb, y1); g.stroke();
    g.fillStyle = tr.color; g.beginPath(); g.arc(xb, y1, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FFFFFF'; g.font = '9px JetBrains Mono, monospace';
    g.fillText((n.slide > 0 ? '+' : '') + n.slide, xb + 6, y1 + 3);
    g.restore();
  });
}
function wireSlides() {
  const cv = $('rollCanvas'); if (!cv || cv.dataset.slides) return;
  cv.dataset.slides = '1';
  const base = window.renderPianoRoll;
  window.renderPianoRoll = function (a) { base(a); drawSlides(); };
  cv.addEventListener('pointerdown', ev => {
    if (!(ev.shiftKey || SLIDE.on) || ev.button !== 0) return;
    const tr = trackById(state.pianoTrack); if (!tr) return;
    const { x, col, midi } = rollCell(ev);
    if (x < ROLL.keysW) return;
    const hit = tr.notes.find(n => n.p === midi && col >= n.s && col < n.s + n.l);
    if (!hit) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    commit();
    SLIDE.drag = { note: hit, sp: midi, orig: hit.slide || 0 };
    cv.setPointerCapture(ev.pointerId);
  }, true);
  cv.addEventListener('pointermove', ev => {
    const d = SLIDE.drag; if (!d) return;
    ev.stopImmediatePropagation();
    const { midi } = rollCell(ev);
    d.note.slide = clamp(d.orig + (midi - d.sp), -24, 24);
    if (!d.note.slide) delete d.note.slide;
    renderPianoRoll();
  }, true);
  const end = ev => {
    const d = SLIDE.drag; if (!d) return;
    ev.stopImmediatePropagation();
    SLIDE.drag = null;
    const tr = trackById(state.pianoTrack);
    if (tr) { const e = ensureAudio(); synthNote(e, tr, d.note.p, e.ctx.currentTime, 0.45, 0.75, d.note); }
    markDirty(); renderPianoRoll(); renderPlaylist();
    if (d.note.slide) showToast('Slides ' + (d.note.slide > 0 ? 'up ' : 'down ') + Math.abs(d.note.slide) + ' semitone' + (Math.abs(d.note.slide) === 1 ? '' : 's'));
  };
  cv.addEventListener('pointerup', end, true); cv.addEventListener('pointercancel', end, true);
  // A Slide button beside the roll tools, for touch screens and anyone without Shift.
  const host = $('rollTools');
  if (host && !$('rtSlide')) {
    const b = document.createElement('button'); b.id = 'rtSlide'; b.className = 'mini-btn rt-slide'; b.textContent = 'Slide';
    b.title = 'Drag a note up or down to make it glide to another pitch. Shift and drag does the same any time.';
    b.addEventListener('click', () => { SLIDE.on = !SLIDE.on; b.classList.toggle('active', SLIDE.on); showToast(SLIDE.on ? 'Slide on: drag a note up or down to glide' : 'Slide off'); });
    host.appendChild(b);
  }
}

/* ============================================================
   PITCH WHEEL, AFTERTOUCH AND MPE
   The pitch wheel bends every held note (2 semitones). An MPE controller sends each
   note on its own channel, so every finger bends and presses its own note (48 semitones).
============================================================ */
var liveBend = {};
/* The mod wheel: vibrato on every held note, deeper as the wheel goes up (like most hardware synths). */
const MODW = { node: null, depth: null, ctx: null, val: 0 };
function modWheelNode(ctx) {
  if (MODW.ctx !== ctx) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 5.6; g.gain.value = MODW.val * 45; o.connect(g); o.start(); MODW.node = g; MODW.depth = g; MODW.ctx = ctx; }
  return MODW.node;
}
function setModWheel(v) { MODW.val = v; if (MODW.depth && MODW.ctx) MODW.depth.gain.setTargetAtTime(v * 45, MODW.ctx.currentTime, 0.03); }
/* VST instruments get the wheels as real MIDI, so the plugin's own pitch-bend range and mod routing apply. */
function forwardToVst(b0, b1, b2) {
  const tr = typeof armedSynth === 'function' && (armedSynth() || trackById(state.pianoTrack) || trackById(state.selected));
  const s = tr && live && live.e.strips[tr.id];
  if (s && s.instr && s.instr.vst && s.instr.vst.node) { s.instr.vst.node.port.postMessage({ type: 'midi', frame: 0, b0, b1, b2 }); return true; }
  return false;
}
function midiExpression(cmd, ch, d1, d2) {
  if (cmd === 0xe0) forwardToVst(0xe0 | ch, d1, d2);
  if (cmd === 0xe0) {
    const amt = (((d2 << 7) | d1) - 8192) / 8192;
    const range = ch === 0 ? 2 : 48;
    liveBend[ch] = amt * range;
    const t = live ? live.ctx.currentTime : 0;
    heldNotes.forEach(v => { if (v && v.bend && (ch === 0 || v.midiCh === ch)) v.bend(liveBend[ch], t, 0.01); });
    return true;
  }
  if (cmd === 0xd0 || cmd === 0xa0) {
    const t = live ? live.ctx.currentTime : 0;
    if (cmd === 0xa0) { const v = heldNotes.get(d1); if (v && v.pressure) v.pressure(d2 / 127, t); return true; }
    heldNotes.forEach(v => { if (v && v.pressure && (ch === 0 || v.midiCh === ch)) v.pressure(d1 / 127, t); });
    return true;
  }
  return false;
}

/* ============================================================
   FREEZE AND OFF
   Freeze renders a track to audio and plays that instead, so heavy instruments and
   effects stop using the computer. Off removes a track from the engine completely.
============================================================ */
async function renderTrackDry(tr) {
  const bars = songBars(), spb = stepsPerBar(), sr = (typeof AUDIO_SET !== 'undefined' && AUDIO_SET.exportRate) || 44100;
  const dur = secondsBetween(0, bars);
  const ctx = new OfflineAudioContext(2, Math.ceil((dur + 2.5) * sr), sr);
  const e = buildEngine(ctx); e.unfrozen = true;
  await loadAllFor(ctx);
  const keep = { vol: tr.vol, pan: tr.pan, lanes: tr.lanes, out: tr.out, sends: tr.sends, muted: tr.muted, solo: tr.solo, sendRev: tr.sendRev, sendDel: tr.sendDel };
  // The render holds the sound itself; volume, pan, sends and routing stay live on the strip.
  Object.assign(tr, { vol: 1, pan: 0, out: null, sends: {}, muted: false, solo: false, sendRev: 0, sendDel: 0, lanes: (tr.lanes || []).filter(l => l.target.t !== 'mix') });
  renderOnly = new Set([tr.id]);
  try {
    const s = buildStrip(e, tr);
    s.duck.disconnect(); s.duck.connect(ctx.destination);
    const run = { first: true, started: new Set() };
    let t = 0;
    for (let bar = 0; bar < bars; bar++) { const sd = stepDurAt(bar); for (let step = 0; step < spb; step++) { scheduleStep(e, bar, step, t, 'song', run); t += sd; } }
    const q = 128 / sr, groups = new Map();
    (e.deferred || []).forEach(d => { const at = Math.ceil(Math.max(q, d.time) / q) * q; if (at >= ctx.length / sr) return; (groups.get(at) || groups.set(at, []).get(at)).push(d.fn); });
    groups.forEach((fns, at) => { ctx.suspend(at).then(() => { fns.forEach(f => { try { f(); } catch (err) {} }); ctx.resume(); }); });
    const buf = await ctx.startRendering();
    return { buf: trimBuffer(buf, dur + 2), bars };
  } finally { renderOnly = null; Object.assign(tr, keep); }
}
async function freezeTrack(tr) {
  if (tr.type === 'audio') { showToast('Audio tracks already play as audio'); return; }
  if (!tr.clips.length) { showToast('Place ' + tr.name + ' on the playlist first'); return; }
  showToast('Freezing ' + tr.name + '...');
  try {
    const { buf, bars } = await renderTrackDry(tr);
    const id = await addSampleFromBlob(encodeWav24(buf), tr.name + ' (frozen)');
    commit();
    tr.frozen = { sample: id, len: bars };
    refreshStrip(tr); applyMixAll(); renderPlaylist();
    showToast(tr.name + ' is frozen. It plays as audio in Song mode and its plugins are resting.');
  } catch (err) { console.error(err); showToast('That freeze did not finish'); }
}
function unfreezeTrack(tr) { if (!tr.frozen) return; commit(); tr.frozen = null; refreshStrip(tr); applyMixAll(); renderPlaylist(); showToast(tr.name + ' is live again'); }
function toggleTrackOff(tr) {
  commit(); tr.off = !tr.off;
  refreshStrip(tr); applyMixAll(); renderPlaylist(); if (typeof renderMixer === 'function' && isPanelOpen('mixerPanel')) renderMixer();
  showToast(tr.off ? tr.name + ' is off. It uses nothing until you turn it back on.' : tr.name + ' is back on');
}

/* ============================================================
   FOLDERS
   Tracks go into folders and folders go inside folders. A folder opens and closes,
   and its M and S mute or solo everything inside it.
============================================================ */
function folders() { return project.folders || (project.folders = []); }
const folderById = id => folders().find(f => f.id === id);
function folderChain(id) { const out = []; let f = folderById(id), guard = 0; while (f && guard++ < 20) { out.push(f); f = folderById(f.parent); } return out; }
function folderDepth(f) { return folderChain(f.parent).length; }
function folderGate(tr) {
  const chain = tr.folder ? folderChain(tr.folder) : [];
  if (chain.some(f => f.muted)) return false;
  if (folders().some(f => f.solo)) return tr.solo || chain.some(f => f.solo);
  return true;
}
function folderTracks(fid) { return project.tracks.filter(t => t.folder && folderChain(t.folder).some(f => f.id === fid)); }
function newFolder(name, parent) {
  const f = { id: uid('fd'), name: name || 'Folder ' + (folders().length + 1), color: TRACK_COLORS[folders().length % TRACK_COLORS.length], open: true, muted: false, solo: false, parent: parent || null };
  folders().push(f); return f;
}
/* Members sit together in the track list so the folder reads as one block. */
function gatherFolder(fid) {
  const inF = t => t.folder && folderChain(t.folder).some(f => f.id === fid);
  const first = project.tracks.findIndex(inF); if (first < 0) return;
  const members = project.tracks.filter(inF), rest = project.tracks.filter(t => !inF(t));
  const at = rest.findIndex((t, i) => project.tracks.indexOf(t) > first);
  rest.splice(at < 0 ? rest.length : at, 0, ...members);
  project.tracks = rest; renumber();
}
function putInFolder(tr, fid) {
  commit(); tr.folder = fid || null;
  if (fid) gatherFolder(folderChain(fid).pop().id);
  cleanFolders(); applyMixAll(); renderAll();
}
function cleanFolders() {
  // A folder with nothing in it (no tracks, no folders) goes away by itself.
  let changed = true;
  while (changed) {
    changed = false;
    project.folders = folders().filter(f => {
      const used = project.tracks.some(t => t.folder === f.id) || folders().some(g => g.parent === f.id);
      if (!used) changed = true; return used;
    });
  }
}
function openFolderPicker(tr, anchor) {
  const r = anchor.getBoundingClientRect();
  const items = folders().map(f => ({ label: '  '.repeat(folderDepth(f)) + f.name, run: () => putInFolder(tr, f.id) }));
  items.push({ label: 'New folder...', run: () => { const n = prompt('Folder name', tr.group || 'Drums'); if (n == null) return; commit(); const f = newFolder(n.trim() || undefined); tr.folder = f.id; renderAll(); } });
  if (tr.folder) {
    items.push({ label: 'New folder inside ' + folderById(tr.folder).name + '...', run: () => { const n = prompt('Folder name'); if (n == null) return; commit(); const f = newFolder(n.trim() || undefined, tr.folder); tr.folder = f.id; gatherFolder(folderChain(f.id).pop().id); renderAll(); } });
    items.push({ label: 'Take out of the folder', run: () => putInFolder(tr, null) });
  }
  openCtxMenu(r.left, r.bottom, items);
}
function folderRow(f) {
  const members = folderTracks(f.id), depth = folderDepth(f);
  const row = document.createElement('div');
  row.className = 'track-row folder-row' + (f.open ? '' : ' closed') + (f.muted ? ' is-muted' : '');
  row.dataset.folder = f.id; row.style.setProperty('--trk-color', f.color); row.style.setProperty('--fd-depth', depth);
  const blocks = [];
  members.forEach(t => t.clips.forEach(c => blocks.push('<i style="left:' + (c.start * BAR_W) + 'px;width:' + Math.max(2, c.len * BAR_W - 1) + 'px;background:' + t.color + '"></i>')));
  row.innerHTML =
    '<div class="track-header"><div class="th-top">' +
      '<button class="lanes-tog' + (f.open ? ' open' : '') + '" data-fact="open" aria-label="Open or close the folder">&#9656;</button>' +
      '<span class="th-name" title="Double-click to rename"><span class="type-chip">FOLDER</span>' + esc(f.name) + ' <small>' + members.length + '</small></span>' +
      '<div class="th-actions">' +
        '<button class="mini-btn mute' + (f.muted ? ' active' : '') + '" data-fact="mute" title="Mute everything in this folder">M</button>' +
        '<button class="mini-btn solo' + (f.solo ? ' active' : '') + '" data-fact="solo" title="Solo this folder">S</button>' +
        '<button class="mini-btn" data-fact="more" title="More">&#8942;</button>' +
      '</div></div></div>' +
    '<div class="track-lane folder-lane">' + blocks.join('') + '</div>';
  row.addEventListener('click', ev => {
    const b = ev.target.closest('[data-fact]'); if (!b) return;
    const a = b.dataset.fact;
    if (a === 'open') { f.open = !f.open; markDirty(); renderPlaylist(); }
    else if (a === 'mute') { commit(); f.muted = !f.muted; applyMixAll(); renderPlaylist(); }
    else if (a === 'solo') { commit(); f.solo = !f.solo; applyMixAll(); renderPlaylist(); }
    else if (a === 'more') {
      const r = b.getBoundingClientRect();
      openCtxMenu(r.left, r.bottom, [
        { label: 'Rename', run: () => renameFolder(f) },
        { label: 'Colour', run: () => { const cols = ['#00E5FF', '#A855F7', '#8AA82C', '#FF9F0A', '#3B82F6', '#14B8A6', '#EF4444', '#FACC15']; openCtxMenu(r.left, r.bottom, cols.map(c => ({ label: 'Colour', icon: '<i class="col-dot" style="background:' + c + '"></i>', run: () => { commit(); f.color = c; renderPlaylist(); } }))); } },
        { label: 'New folder inside', run: () => { const n = prompt('Folder name'); if (n == null) return; commit(); newFolder(n.trim() || undefined, f.id); renderPlaylist(); showToast('Put tracks in it from their ⋮ menu'); } },
        { label: 'Freeze everything inside', run: async () => { for (const t of folderTracks(f.id)) if (t.type !== 'audio' && t.clips.length && !t.frozen) await freezeTrack(t); } },
        { label: 'Ungroup (keep the tracks)', run: () => { commit(); project.tracks.forEach(t => { if (t.folder === f.id) t.folder = f.parent || null; }); folders().forEach(g => { if (g.parent === f.id) g.parent = f.parent || null; }); project.folders = folders().filter(g => g !== f); applyMixAll(); renderAll(); } }
      ]);
    }
  });
  row.querySelector('.th-name').addEventListener('dblclick', () => renameFolder(f));
  return row;
}
function renameFolder(f) { const n = prompt('Folder name', f.name); if (n == null || !n.trim()) return; commit(); f.name = n.trim().slice(0, 32); renderPlaylist(); }
function decoratePlaylist() {
  const container = $('tracksContainer'); if (!container || !project) return;
  // Frozen and off tracks wear a badge.
  project.tracks.forEach(tr => {
    const row = container.querySelector('.track-row[data-id="' + tr.id + '"]'); if (!row) return;
    row.classList.toggle('is-frozen', !!tr.frozen); row.classList.toggle('is-off', !!tr.off);
    if (tr.folder) row.style.setProperty('--fd-depth', folderChain(tr.folder).length);
    const name = row.querySelector('.th-name');
    if (name && (tr.frozen || tr.off) && !name.querySelector('.state-chip')) name.insertAdjacentHTML('beforeend', '<span class="state-chip">' + (tr.off ? 'OFF' : 'FROZEN') + '</span>');
  });
  if (!folders().length) return;
  // Each folder's header sits above its first track, parents above children.
  const placed = new Set();
  project.tracks.forEach((tr, i) => {
    if (!tr.folder) return;
    const chain = folderChain(tr.folder).reverse();
    chain.forEach((f, depth) => {
      if (placed.has(f.id)) return;
      placed.add(f.id);
      if (chain.slice(0, depth).some(p => !p.open)) return;
      const anchor = nextVisibleRow(container, i);
      container.insertBefore(folderRow(f), anchor);
    });
  });
}
function nextVisibleRow(container, fromIndex) {
  for (let j = fromIndex; j < project.tracks.length; j++) { const r = container.querySelector('.track-row[data-id="' + project.tracks[j].id + '"]'); if (r) return r; }
  return container.querySelector('.master-row') || null;
}
function wireFolders() {
  const base = window.renderPlaylist;
  window.renderPlaylist = function (h) {
    // Tracks in a closed folder are tucked away while the playlist draws.
    const tucked = project ? project.tracks.filter(t => !t.hidden && t.folder && folderChain(t.folder).some(f => !f.open)) : [];
    tucked.forEach(t => { t.hidden = true; });
    try { base(h); } finally { tucked.forEach(t => { t.hidden = false; }); }
    const sl = $('songLen'), hiddenN = project.tracks.filter(t => t.hidden).length;
    if (sl) { sl.dataset.hidden = hiddenN; if (!hiddenN) { sl.title = ''; sl.onclick = null; } }
    decoratePlaylist();
  };
}

/* ============================================================
   SWING SNAP
   Clips land on the same swung sixteenths the drums play on.
============================================================ */
function wireSwingSnap() {
  if (SNAPS.swing) return;
  SNAPS.swing = { label: 'Swing 1/16', div: () => project.beats * 4 };
  const base = window.snapBar;
  window.snapBar = function (v, free, forPattern) {
    if (free || state.snap !== 'swing' || forPattern) return base(v, free, forPattern);
    const spb = stepsPerBar(), sw = project.swing || 0;
    const k = Math.round(v * spb), cands = [k - 1, k, k + 1].map(n => (n + (Math.abs(n) % 2 === 1 ? sw : 0)) / spb);
    return cands.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
  };
  window.snapDelta = (dx, free, forPattern) => (state.snap === 'swing' ? base(dx, free, forPattern) : base(dx, free, forPattern));
  const sel = $('snapSel') || document.querySelector('select[data-snap], #playlistSnap');
  if (sel && !sel.querySelector('option[value="swing"]')) sel.insertAdjacentHTML('beforeend', '<option value="swing" title="Snap to the swung sixteenths the drums play on">Swing 1/16</option>');
  try { if (localStorage.getItem('fm-snap') === 'swing') state.snap = 'swing'; } catch (e) {}
}

/* ============================================================
   CATCH
   While anything plays, the master is recorded in the background. The last ten
   plays wait in Catch, so a happy accident can go straight onto the playlist.
============================================================ */
const CATCH = { list: [], rec: null, chunks: [], startBar: 0, startedAt: 0, mode: 'song', dest: null, max: 10 };
function catchStart() {
  if (!live || !window.MediaRecorder || CATCH.rec) return;
  try {
    if (!CATCH.dest || CATCH.dest.context !== live.ctx) { CATCH.dest = live.ctx.createMediaStreamDestination(); live.e.meter.connect(CATCH.dest); }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(CATCH.dest.stream, type ? { mimeType: type, audioBitsPerSecond: 192000 } : undefined);
    CATCH.chunks = []; CATCH.startBar = state.mode === 'song' ? (state.cursorBar || 0) : 0; CATCH.mode = state.mode; CATCH.startedAt = Date.now();
    rec.ondataavailable = ev => { if (ev.data && ev.data.size) CATCH.chunks.push(ev.data); };
    rec.onstop = () => {
      const secs = (Date.now() - CATCH.startedAt) / 1000;
      if (secs >= 2 && CATCH.chunks.length) {
        CATCH.list.unshift({ id: uid('c'), blob: new Blob(CATCH.chunks, { type: rec.mimeType || 'audio/webm' }), secs, bar: CATCH.startBar, mode: CATCH.mode, at: new Date(), title: project.title });
        CATCH.list.length = Math.min(CATCH.list.length, CATCH.max);
        const b = $('catchBtn'); if (b) { b.classList.add('has'); b.querySelector('small').textContent = CATCH.list.length; }
      }
      CATCH.rec = null;
    };
    rec.start(1000); CATCH.rec = rec;
  } catch (err) { console.warn('[FM Studio] catch:', err); CATCH.rec = null; }
}
function catchStop() { if (CATCH.rec && CATCH.rec.state !== 'inactive') CATCH.rec.stop(); }
function openCatch() {
  let m = $('catchModal');
  if (!m) { m = document.createElement('div'); m.id = 'catchModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  const fmt = s => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
  m.innerHTML = '<div class="modal catch-modal"><div class="modal-head"><h3>Catch</h3><button class="mini-btn" data-c="close">✕</button></div>' +
    '<p class="fx-note">Everything you play is caught here, the last ' + CATCH.max + ' plays. Nothing to set up and nothing to remember to press.</p>' +
    (CATCH.list.length ? CATCH.list.map(c => '<div class="catch-row" data-id="' + c.id + '"><button class="mini-btn" data-c="play">▶</button><span>' + c.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' + fmt(c.secs) + (c.mode === 'song' ? ' · from bar ' + (Math.floor(c.bar) + 1) : ' · pattern') + '</span><button class="mini-btn" data-c="place">Put on playlist</button><button class="mini-btn" data-c="save">Save file</button></div>').join('')
      : '<p class="fx-note">Press play and it starts catching.</p>') + '</div>';
  m.classList.add('open');
  m.onclick = async ev => {
    if (ev.target === m) { m.classList.remove('open'); return; }
    const b = ev.target.closest('[data-c]'); if (!b) return;
    if (b.dataset.c === 'close') { m.classList.remove('open'); return; }
    const c = CATCH.list.find(x => x.id === b.closest('.catch-row').dataset.id); if (!c) return;
    if (b.dataset.c === 'play') { if (CATCH.audio) { CATCH.audio.pause(); URL.revokeObjectURL(CATCH.audio.src); } CATCH.audio = new Audio(URL.createObjectURL(c.blob)); CATCH.audio.play(); }
    else if (b.dataset.c === 'save') { if (!requirePro('wav')) return; downloadBlob(c.blob, exportName('catch ' + c.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '')) + (c.blob.type.includes('mp4') ? '.m4a' : '.webm')); }
    else if (b.dataset.c === 'place') {
      try {
        ensureAudio();
        const id = await addSampleFromBlob(c.blob, 'Catch ' + c.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        commit();
        const nt = newTrack({ name: 'Catch', type: 'audio', group: 'Voice', sound: null, color: '#14B8A6', vol: 0.8 });
        project.tracks.push(nt); renumber();
        const secs = runtime.buffers[id].duration; let len = 0, at = c.mode === 'song' ? c.bar : state.cursorBar || 0;
        while (secondsBetween(at, at + len) < secs && len < TOTAL_BARS) len += 1 / project.beats;
        nt.clips.push({ start: at, len, kind: 'audio', sample: id, offset: 0, gain: 1 });
        if (live) buildStrip(live.e, nt);
        renderAll(); renderSamples(); m.classList.remove('open');
        showToast('Caught audio is on TRK ' + nt.num + '. It plays everything you heard, so mute the originals if you build on it.');
      } catch (err) { console.error(err); showToast('That catch could not be placed'); }
    }
  };
}
function wireCatch() {
  const s0 = window.startTransport, s1 = window.stopTransport;
  window.startTransport = function (mode) { const r = s0.apply(this, arguments); setTimeout(catchStart, 30); return r; };
  window.stopTransport = function () { catchStop(); return s1.apply(this, arguments); };
  const ref = $('refBtn');
  if (ref && !$('catchBtn')) {
    const b = document.createElement('button'); b.id = 'catchBtn'; b.className = 'icon-btn ref-btn catch-btn'; b.title = 'Catch: the last ' + CATCH.max + ' things you played, ready to keep';
    b.innerHTML = 'CATCH<small></small>'; b.addEventListener('click', openCatch);
    ref.insertAdjacentElement('afterend', b);
  }
}

/* ============================================================
   MID/SIDE EQ
   Shapes the centre (kick, bass, vocal) and the sides (width, air) separately.
============================================================ */
FMStudio.registerPlugin({
  id: 'ms-eq', type: 'EQ', name: 'FM Mid/Side EQ', category: 'Plugins',
  params: [
    { key: 'midLow', label: 'Centre low', min: -12, max: 12, def: 0, fmt: v => v.toFixed(1) + ' dB' },
    { key: 'midMid', label: 'Centre body', min: -12, max: 12, def: 0, fmt: v => v.toFixed(1) + ' dB' },
    { key: 'midHigh', label: 'Centre presence', min: -12, max: 12, def: 0, fmt: v => v.toFixed(1) + ' dB' },
    { key: 'sideCut', label: 'Side low cut', min: 20, max: 600, def: 20, fmt: v => Math.round(v) + ' Hz' },
    { key: 'sideHigh', label: 'Side air', min: -12, max: 12, def: 0, fmt: v => v.toFixed(1) + ' dB' },
    { key: 'width', label: 'Width', min: 0, max: 2, def: 1, fmt: v => Math.round(v * 100) + '%' }
  ],
  create(ctx, p) {
    const input = ctx.createGain(), output = ctx.createGain();
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    input.channelCountMode = 'explicit'; input.channelCount = 2;
    const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
    // Centre is (L+R)/2 and the sides are (L-R)/2.
    const mid = ctx.createGain(), side = ctx.createGain();
    input.connect(split);
    split.connect(g(0.5), 0).connect(mid); split.connect(g(0.5), 1).connect(mid);
    split.connect(g(0.5), 0).connect(side); split.connect(g(-0.5), 1).connect(side);
    const mLo = ctx.createBiquadFilter(), mMid = ctx.createBiquadFilter(), mHi = ctx.createBiquadFilter(), sHp = ctx.createBiquadFilter(), sHi = ctx.createBiquadFilter(), sW = ctx.createGain();
    mLo.type = 'lowshelf'; mLo.frequency.value = 110; mMid.type = 'peaking'; mMid.frequency.value = 700; mMid.Q.value = 0.8; mHi.type = 'highshelf'; mHi.frequency.value = 3500;
    sHp.type = 'highpass'; sHp.Q.value = 0.707; sHi.type = 'highshelf'; sHi.frequency.value = 9000;
    mid.connect(mLo).connect(mMid).connect(mHi); side.connect(sHp).connect(sHi).connect(sW);
    // Back to left (M+S) and right (M-S).
    mHi.connect(merge, 0, 0); sW.connect(merge, 0, 0);
    mHi.connect(merge, 0, 1); sW.connect(g(-1)).connect(merge, 0, 1);
    merge.connect(output);
    const set = (k, v) => {
      if (k === 'midLow') mLo.gain.value = v; if (k === 'midMid') mMid.gain.value = v; if (k === 'midHigh') mHi.gain.value = v;
      if (k === 'sideCut') sHp.frequency.value = v; if (k === 'sideHigh') sHi.gain.value = v; if (k === 'width') sW.gain.value = v;
    };
    Object.keys(p).forEach(k => set(k, p[k]));
    return { input, output, set, dispose() { disposeAll([input, output, split, merge, mid, side, mLo, mMid, mHi, sHp, sHi, sW]); } };
  }
});

/* ============================================================ */
function wireBeyond() {
  if (window.__beyond) return; window.__beyond = true;
  const css = document.createElement('style');
  css.textContent =
    '.folder-row .track-header{background:color-mix(in srgb,var(--trk-color) 14%,var(--bg-surface));border-left:3px solid var(--trk-color)}' +
    '.folder-row .th-name small{opacity:.6;margin-left:4px;font-family:var(--font-mono)}' +
    '.folder-row,.track-row{--fd-depth:0}.track-row .track-header{padding-left:calc(8px + var(--fd-depth) * 10px)}' +
    '.folder-row{min-height:34px}.folder-row .th-controls{display:none}' +
    '.folder-lane{position:relative;opacity:.55}.folder-lane i{position:absolute;top:10px;height:12px;border-radius:2px}' +
    '.folder-row.closed .folder-lane{opacity:.85}' +
    '.state-chip{margin-left:6px;font-size:9px;letter-spacing:.06em;padding:1px 5px;border-radius:3px;background:#3B82F6;color:#fff;font-family:var(--font-mono)}' +
    '.is-off .state-chip{background:#555}.is-off .track-lane{opacity:.3}.is-frozen .track-lane{filter:saturate(.35)}' +
    '.catch-btn small{margin-left:4px;font-size:9px}.catch-btn.has{color:#14B8A6}' +
    '.catch-modal{max-width:560px}.catch-row{display:flex;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--border-subtle)}.catch-row span{flex:1;font-family:var(--font-mono);font-size:12px}' +
    '.rt-slide.active{background:#8AA82C;color:#0E1115}';
  document.head.appendChild(css);
  wireSlides(); wireFolders(); wireSwingSnap(); wireCatch();
  // A frozen track asks before its notes are edited.
  const roll = window.openPianoRoll;
  window.openPianoRoll = function (id) {
    const tr = trackById(id);
    if (tr && tr.frozen && confirm(tr.name + ' is frozen. Unfreeze it to edit the notes?')) unfreezeTrack(tr);
    return roll.apply(this, arguments);
  };
  if (project) renderPlaylist();
}
