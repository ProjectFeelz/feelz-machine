/* FM Studio core features, part two: chord names, chord progressions, your own
   keyboard shortcuts, MIDI file import with preview, pitching many clips at once,
   a mono switch, the FM Lift mastering compressor and the preset map. */
'use strict';

/* ============================================================
   CHORD NAMES
   The piano roll names every chord you write, and names what you're holding on a
   MIDI keyboard or the typing keyboard as you play.
============================================================ */
const CHORD_SHAPES = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]],
  ['dim', [0, 3, 6]], ['aug', [0, 4, 8]], ['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]], ['m7b5', [0, 3, 6, 10]],
  ['dim7', [0, 3, 6, 9]], ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]], ['add9', [0, 2, 4, 7]], ['9', [0, 2, 4, 7, 10]],
  ['maj9', [0, 2, 4, 7, 11]], ['m9', [0, 2, 3, 7, 10]], ['mMaj7', [0, 3, 7, 11]], ['7sus4', [0, 5, 7, 10]], ['5', [0, 7]],
  ['m11', [0, 2, 3, 5, 7, 10]], ['11', [0, 2, 4, 5, 7, 10]], ['13', [0, 2, 4, 7, 9, 10]]
];
const CHORD_NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
function chordName(midis) {
  if (!midis || midis.length < 2) return null;
  const pcs = [...new Set(midis.map(m => ((m % 12) + 12) % 12))];
  if (pcs.length < 2) return null;
  const bass = ((Math.min(...midis) % 12) + 12) % 12;
  let best = null;
  pcs.forEach(root => {
    const rel = pcs.map(p => (p - root + 12) % 12);
    CHORD_SHAPES.forEach(([suf, shape]) => {
      const missing = shape.filter(i => !rel.includes(i)).length, extra = rel.filter(i => !shape.includes(i)).length;
      // Thirds and fifths may be left out of big chords; extra notes cost more.
      if (missing > (shape.length >= 5 ? 1 : 0) || extra > 1) return;
      const score = 10 - missing * 3 - extra * 4 + (root === bass ? 2 : 0) + (shape.length === rel.length ? 1 : 0) - suf.length * 0.05;
      if (!best || score > best.score) best = { score, root, suf };
    });
  });
  if (!best) return null;
  return CHORD_NOTE_NAMES[best.root] + best.suf + (bass !== best.root ? '/' + CHORD_NOTE_NAMES[bass] : '');
}
function drawChordNames() {
  const tr = trackById(state.pianoTrack); if (!tr || !tr.notes || !tr.notes.length) return;
  const cv = $('rollCanvas'); if (!cv) return;
  const g = cv.getContext('2d'), cols = patSteps();
  const starts = [...new Set(tr.notes.map(n => n.s))].sort((a, b) => a - b);
  let last = null;
  starts.forEach(s => {
    if (s >= cols) return;
    const sounding = tr.notes.filter(n => n.s <= s && n.s + n.l > s);
    if (!tr.notes.some(n => n.s === s && sounding.length >= 2)) return;
    const name = chordName(sounding.map(n => n.p));
    if (!name || name === last) return;
    last = name;
    const top = Math.max(...sounding.map(n => n.p));
    const x = ROLL.keysW + s * ROLL.colW + 2, y = (ROLL.hi - top) * ROLL.rowH - 4;
    g.save(); g.font = 'bold 11px Inter, system-ui, sans-serif';
    const w = g.measureText(name).width + 8;
    g.fillStyle = 'rgba(14,17,21,0.85)'; g.fillRect(x - 2, y - 12, w, 15);
    g.fillStyle = '#A78BFA'; g.fillText(name, x + 2, y);
    g.restore();
  });
}
function showHeldChord() {
  const el = $('rtChordNow'); if (!el) return;
  const name = chordName([...heldNotes.keys()]);
  el.textContent = name || ''; el.classList.toggle('on', !!name);
}

/* ============================================================
   CHORD PROGRESSIONS
   Pick a progression and it is written in your key across the pattern.
============================================================ */
const PROGRESSIONS = [
  { name: 'Pop anthem', deg: [1, 5, 6, 4], scale: 'major' },
  { name: 'Emotional', deg: [6, 4, 1, 5], scale: 'major' },
  { name: 'Soul', deg: [1, 6, 2, 5], scale: 'major', sev: true },
  { name: 'Jazz turnaround', deg: [2, 5, 1, 1], scale: 'major', sev: true },
  { name: 'Gospel lift', deg: [4, 5, 3, 6], scale: 'major', sev: true },
  { name: 'Amapiano', deg: [2, 5, 1, 6], scale: 'major', sev: true },
  { name: 'Deep house', deg: [1, 4, 5, 4], scale: 'minor', sev: true },
  { name: 'Dark trap', deg: [1, 6, 1, 7], scale: 'minor' },
  { name: 'Minor epic', deg: [1, 6, 3, 7], scale: 'minor' },
  { name: 'Afro sad', deg: [1, 4, 6, 5], scale: 'minor', sev: true },
  { name: 'Drill', deg: [1, 6, 4, 5], scale: 'harmonic minor' },
  { name: 'Lo-fi', deg: [4, 3, 2, 1], scale: 'major', sev: true }
];
function progressionChord(deg, scaleName, sev, keyPc) {
  const sc = SCALES[scaleName] || SCALES.major, i = deg - 1;
  const at = k => { const j = i + k; return sc[j % sc.length] + 12 * Math.floor(j / sc.length); };
  const ivs = sev ? [0, 2, 4, 6].map(at) : [0, 2, 4].map(at);
  // Keep the chords around middle C so they sit together.
  let root = 48 + keyPc + ivs[0]; while (root < 52) root += 12; while (root > 63) root -= 12;
  return ivs.map(iv => root + iv - ivs[0]);
}
function writeProgression(p) {
  const tr = trackById(state.pianoTrack); if (!tr) return;
  if (tr.notes.length && !confirm('Replace the notes in this pattern with the ' + p.name + ' progression?')) return;
  commit();
  const scaleName = RT.scale !== 'off' && (RT.scale === p.scale || (p.scale === 'major') === (SCALES[RT.scale] || []).includes(4)) ? RT.scale : p.scale;
  if (RT.scale === 'off') { RT.scale = p.scale; saveRT(); const s = $('rtScale'); if (s) s.value = p.scale; }
  const cols = patSteps(), each = Math.max(1, Math.floor(cols / p.deg.length));
  tr.notes = [];
  p.deg.forEach((d, k) => progressionChord(d, scaleName, p.sev, RT.key).forEach(m => tr.notes.push({ s: k * each, l: each, p: m, v: 0.75 })));
  renderPianoRoll(true); renderPlaylist(); renderChannelRack(); markDirty();
  showToast(p.name + ' in ' + CHORD_NOTE_NAMES[RT.key] + ' ' + scaleName + ': ' + p.deg.map((d, k) => chordName(progressionChord(d, scaleName, p.sev, RT.key))).join(' · '));
}
function openProgressions(anchor) {
  const r = anchor.getBoundingClientRect();
  openCtxMenu(r.left, r.bottom, PROGRESSIONS.map(p => ({ label: p.name + '  ' + p.deg.map(d => ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][d - 1]).join(' '), run: () => writeProgression(p) })));
}

/* ============================================================
   YOUR OWN SHORTCUTS
   Any key for any action. Studio settings, Keyboard shortcuts.
============================================================ */
const KEY_ACTIONS = [
  ['play-song', 'Play or stop the song', () => togglePlay('song')],
  ['play-pattern', 'Play or stop the pattern', () => togglePlay('pattern')],
  ['record', 'Record', () => $('btnRec') && $('btnRec').click()],
  ['click', 'Metronome on or off', () => $('btnClick') && $('btnClick').click()],
  ['loop', 'Loop on or off', () => $('btnLoop') && $('btnLoop').click()],
  ['rack', 'Channel Rack', () => setRackOpen($('channelRackPanel').classList.contains('hidden'))],
  ['roll', 'Piano Roll', () => togglePianoRoll()],
  ['mixer', 'Mixer', () => toggleMixer()],
  ['pads', 'Pads', () => { const c = currentDock(); if (c && c.id === 'pads') closeDock(); else showDock('pads'); }],
  ['chop', 'Chopper', () => { const c = currentDock(); if (c && c.id === 'chop') closeDock(); else showDock('chop'); }],
  ['add-track', 'Add a track', () => openAddTrack()],
  ['catch', 'Open Catch', () => openCatch()],
  ['save', 'Save to cloud', () => saveToCloud()],
  ['undo', 'Undo', () => undo()],
  ['redo', 'Redo', () => redo()],
  ['slide', 'Slide tool on or off', () => $('rtSlide') && $('rtSlide').click()],
  ['pitch-up', 'Selected clips up a semitone', () => pitchClips(1)],
  ['pitch-down', 'Selected clips down a semitone', () => pitchClips(-1)],
  ['quantize', 'Quantize the piano roll', () => $('rtQuant') && $('rtQuant').click()],
  ['onekey', 'One-key chords on or off', () => setOneKey(!ONEKEY.on)]
];
let keyMap = {};
try { keyMap = JSON.parse(localStorage.getItem('fm-keys') || '{}'); } catch (e) {}
function comboOf(ev) {
  const k = ev.key === ' ' ? 'Space' : ev.key.length === 1 ? ev.key.toUpperCase() : ev.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null;
  return [(ev.ctrlKey || ev.metaKey) && 'Ctrl', ev.altKey && 'Alt', ev.shiftKey && 'Shift', k].filter(Boolean).join('+');
}
function onShortcut(ev) {
  if (typingTarget(ev.target) || ev.repeat || document.documentElement.classList.contains('fm-locked') || KEYS_UI.listening) return;
  const combo = comboOf(ev); if (!combo) return;
  const id = Object.keys(keyMap).find(a => keyMap[a] === combo); if (!id) return;
  const act = KEY_ACTIONS.find(a => a[0] === id); if (!act) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  try { act[2](); } catch (err) { console.warn('[FM Studio] shortcut:', err); }
}
const KEYS_UI = { listening: null };
function openShortcuts() {
  let m = $('keysModal');
  if (!m) { m = document.createElement('div'); m.id = 'keysModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); }
  const draw = () => {
    m.innerHTML = '<div class="modal keys-modal"><div class="modal-head"><h3>Keyboard shortcuts</h3><button class="mini-btn" data-k="close">✕</button></div>' +
      '<p class="fx-note">Click a key box, then press the keys you want. Backspace clears it. These follow you to every device.</p>' +
      KEY_ACTIONS.map(([id, label]) => '<div class="keys-row"><span>' + label + '</span><button class="mini-btn keys-box' + (KEYS_UI.listening === id ? ' listening' : '') + '" data-bind="' + id + '">' + (KEYS_UI.listening === id ? 'Press keys...' : esc(keyMap[id] || 'Not set')) + '</button></div>').join('') +
      '<div class="keys-foot"><button class="mini-btn" data-k="reset">Clear all</button></div></div>';
  };
  draw(); m.classList.add('open');
  m.onclick = ev => {
    if (ev.target === m) { KEYS_UI.listening = null; m.classList.remove('open'); return; }
    const b = ev.target.closest('[data-bind],[data-k]'); if (!b) return;
    if (b.dataset.k === 'close') { KEYS_UI.listening = null; m.classList.remove('open'); return; }
    if (b.dataset.k === 'reset') { keyMap = {}; saveKeys(); draw(); return; }
    KEYS_UI.listening = b.dataset.bind; draw();
  };
  if (!m.dataset.wired) {
    m.dataset.wired = '1';
    window.addEventListener('keydown', ev => {
      const id = KEYS_UI.listening; if (!id) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (ev.key === 'Escape') { KEYS_UI.listening = null; draw(); return; }
      if (ev.key === 'Backspace' || ev.key === 'Delete') { delete keyMap[id]; KEYS_UI.listening = null; saveKeys(); draw(); return; }
      const combo = comboOf(ev); if (!combo) return;
      const clash = Object.keys(keyMap).find(a => a !== id && keyMap[a] === combo);
      if (clash) { delete keyMap[clash]; showToast(combo + ' moved from "' + KEY_ACTIONS.find(a => a[0] === clash)[1] + '"'); }
      keyMap[id] = combo; KEYS_UI.listening = null; saveKeys(); draw();
    }, true);
  }
}
function saveKeys() { try { localStorage.setItem('fm-keys', JSON.stringify(keyMap)); } catch (e) {} if (typeof syncPush === 'function') try { syncPush(); } catch (e) {} }

/* ============================================================
   PITCH MANY CLIPS AT ONCE
   Select audio clips and press Alt+Up or Alt+Down (Shift for an octave).
============================================================ */
function selectedClips() {
  const out = [];
  if (state.sel && state.sel.keys && state.sel.keys.length) {
    state.sel.keys.forEach(k => { const at = k.lastIndexOf('@'), tr = trackById(k.slice(0, at)), start = parseFloat(k.slice(at + 1)); const c = tr && tr.clips.find(x => Math.abs(x.start - start) < 1e-6); if (c) out.push({ tr, c }); });
  } else if (state.selClip) { const tr = trackById(state.selClip.trackId); if (tr && tr.clips[state.selClip.index]) out.push({ tr, c: tr.clips[state.selClip.index] }); }
  return out;
}
function pitchClips(semis) {
  const list = selectedClips().filter(x => x.c.kind === 'audio');
  if (!list.length) { showToast('Select audio clips first, then Alt+Up or Alt+Down'); return; }
  commit();
  list.forEach(({ c }) => { c.semis = clamp((c.semis || 0) + semis, -24, 24); if (!c.semis) delete c.semis; });
  renderPlaylist();
  const v = list[0].c.semis || 0;
  showToast(list.length + ' clip' + (list.length > 1 ? 's' : '') + ' at ' + (v > 0 ? '+' : '') + v + ' semitones. Like a turntable, higher also plays faster.');
}

/* ============================================================
   MIDI FILES
   Import a .mid file (File, Import, or drop it on FM Studio). Hear each part on its
   own before it goes in.
============================================================ */
function parseMidi(buf) {
  const d = new DataView(buf); let p = 0;
  const str = n => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; }, u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
  if (str(4) !== 'MThd') throw new Error('Not a MIDI file');
  const hl = u32(); u16(); const nTracks = u16(), div = u16(); p += hl - 6;
  if (div & 0x8000) throw new Error('This MIDI file uses timecode timing, which FM Studio does not read yet');
  const tracks = []; let tempo = 0, timeSig = null;
  for (let t = 0; t < nTracks && p < d.byteLength; t++) {
    const id = str(4), len = u32(), end = p + len;
    if (id !== 'MTrk') { p = end; continue; }
    let tick = 0, run = 0, name = '', ch0 = null; const on = {}, notes = [];
    while (p < end) {
      tick += vlq();
      let st = d.getUint8(p);
      if (st & 0x80) p++; else st = run;
      if (st === 0xff) {
        const type = d.getUint8(p++), l = vlq();
        if (type === 0x03) { name = ''; for (let i = 0; i < l; i++) name += String.fromCharCode(d.getUint8(p + i)); }
        if (type === 0x51 && !tempo) tempo = 60000000 / ((d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2));
        if (type === 0x58 && !timeSig) timeSig = d.getUint8(p);
        p += l; continue;
      }
      if (st === 0xf0 || st === 0xf7) { p += vlq(); continue; }
      run = st;
      const cmd = st & 0xf0, ch = st & 0x0f, a = d.getUint8(p++), b = (cmd === 0xc0 || cmd === 0xd0) ? 0 : d.getUint8(p++);
      if (cmd === 0x90 && b > 0) { (on[ch + ':' + a] = on[ch + ':' + a] || []).push({ tick, v: b }); if (ch0 == null) ch0 = ch; }
      else if (cmd === 0x80 || (cmd === 0x90 && b === 0)) { const q = on[ch + ':' + a]; const s = q && q.shift(); if (s) notes.push({ t: s.tick, d: Math.max(1, tick - s.tick), p: a, v: s.v / 127 }); }
    }
    p = end;
    if (notes.length) tracks.push({ name: name.trim() || 'Part ' + (tracks.length + 1), notes, drums: ch0 === 9 });
  }
  return { ppq: div, tempo, beats: timeSig, tracks };
}
function midiToSteps(mid, part) {
  const spBeat = stepsPerBar() / project.beats;
  return part.notes.map(n => ({ s: Math.round(n.t / mid.ppq * spBeat), l: Math.max(1, Math.round(n.d / mid.ppq * spBeat)), p: n.p, v: +n.v.toFixed(2) }));
}
const MIDI_UI = { mid: null, file: '', preview: null };
function previewPart(i) {
  const e = ensureAudio(), mid = MIDI_UI.mid, part = mid.tracks[i];
  if (MIDI_UI.preview) { MIDI_UI.preview.disconnect(); MIDI_UI.preview = null; }
  const out = e.ctx.createGain(); out.gain.value = 0.8; out.connect(e.master || e.ctx.destination); MIDI_UI.preview = out;
  const sy = Object.assign({}, SYNTH_PRESETS[part.drums ? 'Pluck' : 'Feelz Keys'] || Object.values(SYNTH_PRESETS)[0]);
  const spb = (mid.tempo || project.bpm), secPerTick = 60 / spb / mid.ppq, t0 = e.ctx.currentTime + 0.05;
  part.notes.filter(n => n.t * secPerTick < 12).forEach(n => {
    const v = synthVoice(e, sy, n.p, t0 + n.t * secPerTick, n.v * 0.8, out);
    if (v && v.stop) v.stop(t0 + (n.t + n.d) * secPerTick);
  });
  setTimeout(() => { if (MIDI_UI.preview === out) { out.disconnect(); MIDI_UI.preview = null; } }, 13000);
}
function openMidiImport(file) {
  file.arrayBuffer().then(buf => {
    let mid;
    try { mid = parseMidi(buf); } catch (err) { showToast(err.message || 'That MIDI file could not be read'); return; }
    if (!mid.tracks.length) { showToast('That MIDI file has no notes'); return; }
    MIDI_UI.mid = mid; MIDI_UI.file = file.name.replace(/\.midi?$/i, '');
    let m = $('midiFileModal');
    if (!m) { m = document.createElement('div'); m.id = 'midiFileModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); }
    const bars = part => Math.ceil((Math.max(...part.notes.map(n => n.t + n.d)) / mid.ppq) / project.beats);
    m.innerHTML = '<div class="modal midi-modal"><div class="modal-head"><h3>' + esc(MIDI_UI.file) + '</h3><button class="mini-btn" data-mi="close">✕</button></div>' +
      '<p class="fx-note">Each part becomes its own instrument track. Press ▶ to hear the first bars of a part.' + (mid.tempo ? ' This file is at ' + Math.round(mid.tempo) + ' BPM.' : '') + '</p>' +
      mid.tracks.map((t, i) => '<label class="midi-row"><input type="checkbox" checked data-part="' + i + '"><button class="mini-btn" type="button" data-play="' + i + '">▶</button><span>' + esc(t.name) + (t.drums ? ' (drums)' : '') + '</span><small>' + t.notes.length + ' notes · ' + bars(t) + ' bar' + (bars(t) === 1 ? '' : 's') + '</small></label>').join('') +
      (mid.tempo && Math.round(mid.tempo) !== project.bpm ? '<label class="midi-row"><input type="checkbox" id="midiTempo"><span>Use the file\'s tempo (' + Math.round(mid.tempo) + ' BPM)</span></label>' : '') +
      '<div class="keys-foot"><button class="btn-primary" data-mi="go">Import</button></div></div>';
    m.classList.add('open');
    m.onclick = ev => {
      if (ev.target === m) { m.classList.remove('open'); return; }
      const pl = ev.target.closest('[data-play]'); if (pl) { ev.preventDefault(); previewPart(+pl.dataset.play); return; }
      const b = ev.target.closest('[data-mi]'); if (!b) return;
      if (b.dataset.mi === 'close') { m.classList.remove('open'); return; }
      const picks = [...m.querySelectorAll('[data-part]:checked')].map(x => mid.tracks[+x.dataset.part]);
      if (!picks.length) { showToast('Tick at least one part'); return; }
      commit();
      if ($('midiTempo') && $('midiTempo').checked) { project.bpm = clamp(Math.round(mid.tempo), 40, 220); $('bpmInput').value = project.bpm; if ($('pubBpm')) $('pubBpm').value = project.bpm; if (live) applyMaster(live.e); }
      const spb = stepsPerBar(), steps = picks.map(pt => midiToSteps(mid, pt));
      const need = Math.ceil(Math.max(...steps.map(ns => Math.max(...ns.map(n => n.s + n.l)))) / spb);
      const len = [1, 2, 4, 8].find(x => x >= need) || 8;
      if (len > project.patBars) { project.patBars = len; const s = $('patLenSelect'); if (s) s.value = String(len); }
      let cut = 0, first = null;
      picks.forEach((pt, i) => {
        const pr = pt.drums ? 'Pluck' : 'Feelz Keys';
        const tr = newTrack({ name: (pt.name || MIDI_UI.file).slice(0, 20), group: 'Instruments', type: 'synth', sound: null, color: TRACK_COLORS[(project.tracks.length + i) % TRACK_COLORS.length], synth: Object.assign({ preset: pr }, SYNTH_PRESETS[pr]), vol: 0.7, bars: project.patBars, steps: mkSteps([]) });
        const max = patSteps();
        tr.notes = steps[i].filter(n => { if (n.s >= max) { cut++; return false; } n.l = Math.min(n.l, max - n.s); return true; });
        tr.clips = [{ start: Math.floor(state.cursorBar || 0), len: project.patBars, kind: 'pattern', offset: 0 }];
        project.tracks.push(tr); first = first || tr;
      });
      renumber(); renderAll(); m.classList.remove('open');
      if (first) openPianoRoll(first.id);
      showToast(picks.length + ' part' + (picks.length > 1 ? 's' : '') + ' imported' + (cut ? '. ' + cut + ' notes past 8 bars were left out.' : ''));
    };
  });
}
function wireMidiFiles() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.mid,.midi,audio/midi'; inp.hidden = true; inp.id = 'midiFileInput';
  document.body.appendChild(inp);
  inp.addEventListener('change', () => { if (inp.files[0]) openMidiImport(inp.files[0]); inp.value = ''; });
  document.addEventListener('drop', ev => {
    const f = ev.dataTransfer && [...ev.dataTransfer.files].find(x => /\.midi?$/i.test(x.name));
    if (!f) return;
    ev.preventDefault(); ev.stopImmediatePropagation(); openMidiImport(f);
  }, true);
}

/* ============================================================
   FM LIFT
   A mastering compressor that brings up the quiet parts and leaves the peaks alone:
   a heavily squashed copy is blended under the mix.
============================================================ */
FMStudio.registerPlugin({
  id: 'fm-lift', type: 'Dynamics', name: 'FM Lift', category: 'Plugins',
  params: [
    { key: 'lift', label: 'Lift', min: 0, max: 1, def: 0.35, fmt: v => Math.round(v * 100) + '%' },
    { key: 'thresh', label: 'Below', min: -60, max: -10, def: -38, fmt: v => Math.round(v) + ' dB' },
    { key: 'speed', label: 'Speed', min: 0, max: 1, def: 0.5, fmt: v => v < 0.33 ? 'Slow' : v < 0.66 ? 'Medium' : 'Fast' },
    { key: 'out', label: 'Output', min: -12, max: 6, def: 0, fmt: v => v.toFixed(1) + ' dB' }
  ],
  create(ctx, p) {
    const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), comp = ctx.createDynamicsCompressor(), make = ctx.createGain();
    comp.ratio.value = 12; comp.knee.value = 12;
    // The browser's compressor looks 6 ms ahead, so the dry signal waits for it.
    const align = ctx.createDelay(0.05); align.delayTime.value = 0.006;
    input.connect(align).connect(dry).connect(output);
    input.connect(comp).connect(make).connect(wet).connect(output);
    const set = (k, v) => {
      if (k === 'lift') wet.gain.value = v * 0.5;
      if (k === 'thresh') { comp.threshold.value = v; make.gain.value = Math.pow(10, Math.min(12, -v * 0.12) / 20); }
      if (k === 'speed') { comp.attack.value = 0.03 - v * 0.027; comp.release.value = 0.6 - v * 0.5; }
      if (k === 'out') output.gain.value = Math.pow(10, v / 20);
    };
    Object.keys(p).forEach(k => set(k, p[k]));
    return { input, output, set: (k, v) => { p[k] = v; set(k, v); if (k === 'lift') set('out', p.out || 0); }, dispose() { disposeAll([input, output, align, dry, wet, comp, make]); } };
  }
});

/* ============================================================
   PRESET MAP
   Every instrument preset on one map: darker to brighter left to right, punchy to
   long and soft top to bottom. Click to hear it, double-click to use it.
============================================================ */
function presetPoints() {
  // Presets keep cutoff, attack and release as 0 to 1 settings. Brightness also
  // counts the wave shape and drive; softness counts attack and release.
  const pts = Object.keys(SYNTH_PRESETS).map(name => {
    const s = SYNTH_PRESETS[name];
    return { name, sy: s, b: (s.cutoff || 0.5) + (s.shape || 0) * 0.25 + (s.drive || 0) * 0.15 + (s.noise || 0) * 0.1, f: (s.attack || 0) * 2.5 + (s.release || 0) + (s.sustain || 0) * 0.3 - (s.drop || 0) * 0.2 };
  });
  // Spread them by rank so nearby sounds don't sit on top of each other.
  const rank = key => { const sorted = pts.slice().sort((a, b) => a[key] - b[key]); pts.forEach(p => { p[key + 'r'] = pts.length > 1 ? sorted.indexOf(p) / (pts.length - 1) : 0.5; }); };
  rank('b'); rank('f');
  pts.forEach(p => { p.x = p.br; p.y = p.fr; });
  return pts;
}
function openPresetMap() {
  const tr = trackById(state.pianoTrack);
  let m = $('mapModal');
  if (!m) { m = document.createElement('div'); m.id = 'mapModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); }
  const pts = presetPoints();
  m.innerHTML = '<div class="modal map-modal"><div class="modal-head"><h3>Preset map</h3><button class="mini-btn" data-pm="close">✕</button></div>' +
    '<div class="pm-wrap"><span class="pm-ax pm-l">Darker</span><span class="pm-ax pm-r">Brighter</span><span class="pm-ax pm-t">Punchy</span><span class="pm-ax pm-b">Long and soft</span>' +
    pts.map((p, i) => '<button class="pm-dot' + (tr && tr.synth && tr.synth.preset === p.name ? ' on' : '') + '" data-i="' + i + '" style="left:' + (12 + p.x * 76) + '%;top:' + (12 + p.y * 76) + '%;--c:hsl(' + Math.round(200 - p.x * 140) + ',75%,' + Math.round(48 + p.y * 12) + '%)" title="' + esc(p.name) + '"><i></i><span>' + esc(p.name) + '</span></button>').join('') +
    '</div><p class="fx-note">Click a preset to hear it. Double-click to put it on ' + (tr ? esc(tr.name) : 'the open instrument') + '.</p></div>';
  m.classList.add('open');
  let lastClick = 0;
  m.onclick = ev => {
    if (ev.target === m) { m.classList.remove('open'); return; }
    if (ev.target.closest('[data-pm]')) { m.classList.remove('open'); return; }
    const b = ev.target.closest('.pm-dot'); if (!b) return;
    const p = pts[+b.dataset.i], e = ensureAudio(), now = e.ctx.currentTime;
    [60, 64, 67].forEach((n, k) => { const v = synthVoice(e, Object.assign({}, p.sy), n, now + k * 0.02, 0.6, e.master || e.ctx.destination); if (v && v.stop) v.stop(now + 0.7); });
    const dbl = Date.now() - lastClick < 400; lastClick = Date.now();
    if (dbl && tr && tr.type === 'synth') {
      commit(); tr.synth = Object.assign({ preset: p.name }, SYNTH_PRESETS[p.name]); tr.instrument = tr.instrument && tr.instrument !== 'fm-synth' ? tr.instrument : tr.instrument;
      refreshStrip(tr); syncRollControls(tr); m.querySelectorAll('.pm-dot').forEach(x => x.classList.toggle('on', x === b));
      showToast(tr.name + ' now plays ' + p.name);
    }
  };
}


/* ============================================================
   ONE-KEY CHORDS
   For anyone who doesn't know chords: every white key plays a full chord in the
   song's key (C plays chord 1, D chord 2 and so on up to B), and the black key
   just above a white key plays the same chord with its 7th added.
============================================================ */
const ONEKEY = { on: false, prevChord: null };
const WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11];
function oneKeyChord(midi) {
  const pc = ((midi % 12) + 12) % 12, oct = Math.floor(midi / 12);
  let wi = WHITE_KEYS.indexOf(pc), sev = false;
  if (wi < 0) { wi = WHITE_KEYS.indexOf(pc - 1); sev = true; }
  const scaleName = RT.scale !== 'off' && SCALES[RT.scale] ? RT.scale : 'major', sc = SCALES[scaleName];
  const deg = wi % sc.length, at = k => { const j = deg + k; return sc[j % sc.length] + 12 * Math.floor(j / sc.length); };
  let root = oct * 12 + RT.key + sc[deg];
  if (root > midi + 6) root -= 12;
  // Style from the Chord box: triad, 7th, 9th, sus2, sus4 or power. The black key adds the 7th.
  let steps = (typeof INKEY_STEPS !== 'undefined' && INKEY_STEPS[RT.chord]) || [0, 2, 4];
  if (sev && !steps.includes(6)) steps = steps.filter(k => k !== 'oct').concat(6);
  return steps.map(k => k === 'oct' ? root + 12 : root + at(k) - at(0)).filter(n => n >= 0 && n <= 127);
}
function setOneKey(on) {
  ONEKEY.on = on;
  const b = $('rtOneKey'); if (b) b.classList.toggle('active', on);
  // Clicking the grid places the same chords.
  if (on) { ONEKEY.prevChord = RT.chord; if (!(typeof isInKey === 'function' && isInKey(RT.chord))) RT.chord = 'in key (triad)'; if (RT.scale === 'off') RT.scale = 'major'; }
  else if (ONEKEY.prevChord != null) RT.chord = ONEKEY.prevChord;
  saveRT();
  ['rtChord', 'rtScale'].forEach(id => { const el = $(id); if (el) el.value = id === 'rtChord' ? RT.chord : RT.scale; });
  if (typeof rtSyncMode === 'function') rtSyncMode();
  if (isPanelOpen('rollPanel')) renderPianoRoll();
  showToast(on ? 'One-key chords: white keys play chords 1 to 7 in ' + CHORD_NOTE_NAMES[RT.key] + ' ' + (RT.scale === 'off' ? 'major' : RT.scale) + '. The black key above adds the 7th. Change Key, Scale and Chord to change what they play.' : 'One-key chords off');
}
function wireOneKey() {
  const on = window.liveNoteOn, off = window.liveNoteOff, rec = window.recordLiveNote, recOff = window.recordLiveNoteOff;
  window.liveNoteOn = function (tr, midi, vel, ch) {
    if (!ONEKEY.on || !tr || tr.type !== 'synth') return on.apply(this, arguments);
    // The engine releases a note before replaying it; inside a chord that release
    // must only touch that one note, not a whole chord of its own.
    ONEKEY.inner = true;
    try { oneKeyChord(midi).forEach(n => on.call(this, tr, n, vel, ch)); } finally { ONEKEY.inner = false; }
  };
  window.liveNoteOff = function (midi) {
    if (!ONEKEY.on || ONEKEY.inner) return off.apply(this, arguments);
    oneKeyChord(midi).forEach(n => off.call(this, n));
  };
  window.recordLiveNote = function (midi, vel) { if (!ONEKEY.on) return rec.apply(this, arguments); oneKeyChord(midi).forEach(n => rec.call(this, n, vel)); };
  window.recordLiveNoteOff = function (midi) { if (!ONEKEY.on) return recOff.apply(this, arguments); oneKeyChord(midi).forEach(n => recOff.call(this, n)); };
}


/* ============================================================
   SAMPLE MAP
   Loops and one-shots placed by how they sound, not by folder: darker to brighter
   left to right, punchy to smooth top to bottom. FM Studio listens to each sound once
   and remembers it on this device. Click to hear, drag onto the playlist, a channel
   or the pads.
============================================================ */
const SMAP = { feats: {}, scope: 'loops', run: 0, items: [] };
try { SMAP.feats = JSON.parse(localStorage.getItem('fm-sound-map') || '{}'); } catch (e) {}
function smapKey(it) {
  if (it.kind === 'sound') return 'snd:' + it.s.sound;
  if (it.kind === 'loop') return 'loop:' + it.l.name;
  if (it.kind === 'local') return 'pc:' + it.f.path;
  if (it.kind === 'mine' || it.kind === 'comm') return it.kind + ':' + (it.s.path || it.s.id || it.s.name);
  if (it.kind === 'audio') return 'au:' + it.id;
  return null;
}
function smapName(it) { return (it.s && it.s.name) || (it.l && it.l.name) || (it.f && (it.f.name || it.f.path.split('/').pop())) || 'Sound'; }
function smapCollect(scope) {
  const tree = explorerTree(), out = [], seen = new Set();
  const add = (it, folder) => { const k = smapKey(it); if (!k || seen.has(k)) return; seen.add(k); out.push({ it, key: k, folder: folder || 'Sounds' }); };
  const walk = (node, folder) => { (node.items || []).forEach(it => add(it, folder || node.label || node.id)); (node.children || []).forEach(ch => walk(ch, ch.label || ch.id)); };
  const pick = id => tree.find(n => n.id === id);
  if (scope === 'loops' || scope === 'all') (pick('Loops').children || []).forEach(ch => walk(ch, ch.id));
  if (scope === 'shots' || scope === 'all') (pick('Sounds').children || []).forEach(ch => walk(ch, ch.id));
  if (scope === 'pc' || scope === 'all') walk(pick('On this PC'), 'On this PC');
  if (scope === 'community' || scope === 'all') { walk(pick('Feelz Packs'), 'Feelz Packs'); walk(pick('Community Packs'), 'Community'); }
  if (scope === 'mine' || scope === 'all') walk(pick('My Sounds'), 'My Sounds');
  return out.filter(x => x.it.kind !== 'local' || /\.(wav|mp3|ogg|flac|aiff?|m4a)$/i.test(x.it.f.path)).slice(0, 300);
}
async function smapBuffer(it) {
  if (it.kind === 'audio') return runtime.buffers[it.id];
  if (it.kind === 'loop') return renderLoop(it.l);
  if (it.kind === 'sound') { const ctx = new OfflineAudioContext(1, 44100, 44100); const e = { ctx, noise: makeNoise(ctx) }; voice(e, it.s.sound, 0.9, 0, ctx.destination, 1); return ctx.startRendering(); }
  const blob = it.kind === 'local' ? await localBlob(it.f) : it.kind === 'comm' ? await communityBlob(it.s) : await mySoundBlob(it.s);
  return decodeToBuffer(await blob.arrayBuffer());
}
function smapFeatures(buf) {
  // Brightness: how much of the energy is in fast changes (the highs).
  // Punch: how far the peaks stand above the average level.
  const d = buf.getChannelData(0), n = Math.min(d.length, Math.floor(buf.sampleRate * 4));
  let e = 0, de = 0, pk = 0;
  for (let i = 1; i < n; i++) { const x = d[i], dx = x - d[i - 1]; e += x * x; de += dx * dx; const a = Math.abs(x); if (a > pk) pk = a; }
  const rms = Math.sqrt(e / Math.max(1, n));
  return { b: +Math.sqrt(de / Math.max(1e-9, e)).toFixed(4), p: rms > 0 ? +(20 * Math.log10(pk / rms)).toFixed(2) : 0, l: +buf.duration.toFixed(2) };
}
function smapHue(folder) { let h = 0; for (const c of folder) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function smapDraw() {
  const box = $('smapBox'); if (!box) return;
  const pts = SMAP.items.filter(x => SMAP.feats[x.key]);
  const rank = (arr, f) => { const s = arr.slice().sort((a, b) => f(a) - f(b)); return x => arr.length > 1 ? s.indexOf(x) / (arr.length - 1) : 0.5; };
  const rb = rank(pts, x => SMAP.feats[x.key].b), rp = rank(pts, x => SMAP.feats[x.key].p);
  const many = pts.length > 40;
  box.querySelectorAll('.sm-dot').forEach(el => el.remove());
  pts.forEach((x, i) => {
    const el = document.createElement('button'); el.className = 'sm-dot' + (x.it.kind === 'mine' || x.it.kind === 'local' ? ' yours' : '');
    el.style.left = (8 + rb(x) * 84) + '%'; el.style.top = (10 + (1 - rp(x)) * 80) + '%';
    el.style.setProperty('--c', 'hsl(' + smapHue(x.folder) + ',70%,58%)');
    el.title = smapName(x.it) + ' · ' + x.folder;
    el.innerHTML = '<i></i>' + (many ? '' : '<span>' + esc(smapName(x.it)) + '</span>');
    el.draggable = true;
    el.addEventListener('click', () => { box.querySelectorAll('.sm-dot.on').forEach(d => d.classList.remove('on')); el.classList.add('on'); itemPrimary(x.it, el); $('smapNow').textContent = smapName(x.it) + ' · ' + x.folder; });
    el.addEventListener('dragstart', ev => {
      const k = 'm' + (window.__xi = (window.__xi || 0) + 1); itemRefs[k] = x.it;
      ev.dataTransfer.setData('text/fm-item', k); ev.dataTransfer.effectAllowed = 'copy';
      // Step aside so the sound can be dropped on the playlist, a channel or the pads.
      setTimeout(() => $('smapModal').classList.add('dragging'), 0);
    });
    el.addEventListener('dragend', () => $('smapModal').classList.remove('dragging'));
    box.appendChild(el);
  });
  const folders = [...new Set(pts.map(x => x.folder))];
  $('smapLegend').innerHTML = folders.map(f => '<span><i style="background:hsl(' + smapHue(f) + ',70%,58%)"></i>' + esc(f) + '</span>').join('');
}
async function smapAnalyse() {
  const run = ++SMAP.run, todo = SMAP.items.filter(x => !SMAP.feats[x.key]);
  let done = 0;
  for (const x of todo) {
    if (run !== SMAP.run || !$('smapModal') || !$('smapModal').classList.contains('open')) return;
    try { const buf = await smapBuffer(x.it); if (buf) SMAP.feats[x.key] = smapFeatures(buf); } catch (e) { SMAP.feats[x.key] = null; }
    done++;
    $('smapStatus').textContent = 'Listening ' + done + ' of ' + todo.length + '...';
    if (done % 6 === 0 || done === todo.length) smapDraw();
  }
  try { localStorage.setItem('fm-sound-map', JSON.stringify(SMAP.feats)); } catch (e) {}
  $('smapStatus').textContent = SMAP.items.length + ' sounds';
  smapDraw();
}
function openSampleMap() {
  let m = $('smapModal');
  if (!m) { m = document.createElement('div'); m.id = 'smapModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); }
  const scopes = [['loops', 'Loops'], ['shots', 'One-shots'], ['pc', 'On this PC'], ['community', 'Community packs'], ['mine', 'My Sounds'], ['all', 'Everything']];
  m.innerHTML = '<div class="modal map-modal"><div class="modal-head"><h3>Sample map</h3><div class="sm-scopes">' +
    scopes.map(([k, l]) => '<button class="mini-btn' + (SMAP.scope === k ? ' active' : '') + '" data-scope="' + k + '">' + l + '</button>').join('') + '</div><button class="mini-btn" data-sm="close">✕</button></div>' +
    '<div class="pm-wrap" id="smapBox"><span class="pm-ax pm-l">Darker</span><span class="pm-ax pm-r">Brighter</span><span class="pm-ax pm-t">Punchy</span><span class="pm-ax pm-b">Smooth</span></div>' +
    '<div class="sm-foot"><span id="smapNow" class="sm-now"></span><span id="smapStatus" class="fx-note"></span></div><div id="smapLegend" class="sm-legend"></div>' +
    '<p class="fx-note">Click a sound to hear it. Drag it onto the playlist, a channel or the pads.</p></div>';
  m.classList.add('open');
  m.onclick = ev => {
    if (ev.target === m || ev.target.closest('[data-sm]')) { stopPreview(); m.classList.remove('open'); SMAP.run++; return; }
    const sc = ev.target.closest('[data-scope]'); if (sc) { SMAP.scope = sc.dataset.scope; openSampleMap(); }
  };
  SMAP.items = smapCollect(SMAP.scope);
  if (!SMAP.items.length) { $('smapStatus').textContent = SMAP.scope === 'pc' ? 'Link a folder from this PC first (File, Import).' : 'Nothing here yet.'; return; }
  smapDraw(); smapAnalyse();
}

/* ---- Piano roll zoom ---- */
function rollZoom(cmd, ev) {
  const wrap = $('rollWrap'), oldW = ROLL.colW, oldH = ROLL.rowH;
  // Keep the spot under the mouse (or the middle) where it is.
  const r = wrap.getBoundingClientRect(), ax = ev ? ev.clientX - r.left : wrap.clientWidth / 2, ay = ev ? ev.clientY - r.top : wrap.clientHeight / 2;
  const col = (wrap.scrollLeft + ax - ROLL.keysW) / oldW, row = (wrap.scrollTop + ay) / oldH;
  if (cmd === 'fit') {
    const tr = trackById(state.pianoTrack), ns = tr && tr.notes || [];
    const span = ns.length ? Math.max(...ns.map(n => n.p)) - Math.min(...ns.map(n => n.p)) + 4 : 24;
    ROLL.zx = clamp((wrap.clientWidth - ROLL.keysW) / (patSteps() * 22), 0.3, 4); ROLL.zy = clamp(wrap.clientHeight / (span * 14), 0.5, 3);
  } else {
    const k = cmd[1] === '+' ? 1.2 : 1 / 1.2;
    if (cmd[0] === 'x') ROLL.zx = clamp((ROLL.zx || 1) * k, 0.3, 4); else ROLL.zy = clamp((ROLL.zy || 1) * k, 0.5, 3);
  }
  try { localStorage.setItem('fm-roll-zoom', JSON.stringify({ x: ROLL.zx, y: ROLL.zy })); } catch (e) {}
  renderPianoRoll();
  if (cmd === 'fit') { const tr = trackById(state.pianoTrack), ns = tr && tr.notes || []; wrap.scrollLeft = 0; if (ns.length) wrap.scrollTop = Math.max(0, (ROLL.hi - Math.max(...ns.map(n => n.p)) - 2) * ROLL.rowH); return; }
  wrap.scrollLeft = col * ROLL.colW + ROLL.keysW - ax; wrap.scrollTop = row * ROLL.rowH - ay;
}

/* ============================================================ */
function wireBeyond2() {
  if (window.__beyond2) return; window.__beyond2 = true;
  const css = document.createElement('style');
  css.textContent =
    '#rtChordNow{min-width:54px;font-weight:700;color:#A78BFA;font-family:var(--font-mono);font-size:12px;opacity:0;transition:opacity .15s}#rtChordNow.on{opacity:1}' +
    '.keys-modal,.midi-modal{max-width:520px}.keys-row,.midi-row{display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--border-subtle)}.keys-row span,.midi-row span{flex:1}' +
    '.keys-box{min-width:120px;font-family:var(--font-mono)}.keys-box.listening{background:#A78BFA;color:#0E1115}.keys-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}' +
    '.midi-row small{opacity:.6;font-family:var(--font-mono)}' +
    '.rt-zoom{display:inline-flex;align-items:center;gap:3px;margin-left:6px}.rt-zoom b{font-size:10px;opacity:.6;font-weight:600;margin:0 2px}.sm-scopes{display:flex;gap:4px;flex-wrap:wrap;margin:0 10px;flex:1}.sm-scopes .active{background:#A78BFA;color:#0E1115}.sm-dot{position:absolute;transform:translate(-50%,-50%);background:none;border:0;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:grab;color:var(--text-secondary);font-size:10px;padding:2px}.sm-dot i{width:11px;height:11px;border-radius:50%;background:var(--c);box-shadow:0 0 8px var(--c)}.sm-dot.yours i{outline:2px solid #00E5FF;outline-offset:1px}.sm-dot:hover i,.sm-dot.on i{width:17px;height:17px;outline:2px solid #fff}.sm-dot span{white-space:nowrap;max-width:110px;overflow:hidden;text-overflow:ellipsis}.sm-dot:hover{z-index:3}.sm-foot{display:flex;justify-content:space-between;gap:10px}.sm-now{font-weight:600;color:#A78BFA}.sm-legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:11px;margin:6px 0}.sm-legend i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}#smapModal.dragging{opacity:.15;pointer-events:none}.smap-pill{color:#A78BFA}#rtOneKey.active{background:#A78BFA;color:#0E1115}.map-modal{max-width:820px;width:92vw}.pm-wrap{position:relative;height:min(62vh,520px);border:1px solid var(--border);border-radius:10px;background:radial-gradient(circle at 30% 30%,rgba(167,139,250,.08),transparent 60%),var(--bg-app);margin:6px 0 10px}' +
    '.pm-ax{position:absolute;font-size:10px;letter-spacing:.08em;text-transform:uppercase;opacity:.5}.pm-l{left:8px;top:50%}.pm-r{right:8px;top:50%}.pm-t{top:6px;left:50%;transform:translateX(-50%)}.pm-b{bottom:6px;left:50%;transform:translateX(-50%)}' +
    '.pm-dot{position:absolute;transform:translate(-50%,-50%);background:none;border:0;display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;color:var(--text-secondary);font-size:10px}' +
    '.pm-dot i{width:14px;height:14px;border-radius:50%;background:var(--c);box-shadow:0 0 10px var(--c)}.pm-dot:hover i,.pm-dot.on i{width:20px;height:20px;outline:2px solid #fff}.pm-dot span{white-space:nowrap}';
  document.head.appendChild(css);

  // Chord names in the roll, and what you're holding right now.
  const roll = window.renderPianoRoll;
  window.renderPianoRoll = function (a) { roll(a); drawChordNames(); };
  wireOneKey();
  const on = window.liveNoteOn, off = window.liveNoteOff;
  window.liveNoteOn = function () { const r = on.apply(this, arguments); showHeldChord(); return r; };
  window.liveNoteOff = function () { const r = off.apply(this, arguments); showHeldChord(); return r; };
  const host = $('rollTools');
  if (host) {
    // Zoom: width and height, remembered on this device.
    try { const z = JSON.parse(localStorage.getItem('fm-roll-zoom') || '{}'); ROLL.zx = z.x || 1; ROLL.zy = z.y || 1; } catch (e) {}
    host.insertAdjacentHTML('beforeend', '<span class="rt-zoom" title="Zoom. Ctrl+scroll for width, Ctrl+Shift+scroll for height."><button class="mini-btn" data-rz="x-">&minus;</button><b>Width</b><button class="mini-btn" data-rz="x+">+</button><button class="mini-btn" data-rz="y-">&minus;</button><b>Height</b><button class="mini-btn" data-rz="y+">+</button><button class="mini-btn" data-rz="fit" title="Fit the notes in view">Fit</button></span>');
    host.querySelector('.rt-zoom').addEventListener('click', ev => { const b = ev.target.closest('[data-rz]'); if (b) rollZoom(b.dataset.rz); });
    const wrap = $('rollWrap');
    if (wrap) wrap.addEventListener('wheel', ev => {
      if (!ev.ctrlKey) return; ev.preventDefault();
      const d = ev.deltaY || ev.deltaX; rollZoom((ev.shiftKey ? 'y' : 'x') + (d < 0 ? '+' : '-'), ev);
    }, { passive: false });
    host.insertAdjacentHTML('beforeend', '<button class="mini-btn" id="rtOneKey" title="White keys play whole chords in your key. No chord knowledge needed.">One-key chords</button><button class="mini-btn" id="rtProg" title="Write a chord progression in your key across the pattern">Progression</button><button class="mini-btn" id="rtMap" title="Every preset on a map by sound">Preset map</button><span id="rtChordNow" title="The chord you are holding"></span>');
    $('rtProg').addEventListener('click', ev => openProgressions(ev.currentTarget));
    $('rtOneKey').addEventListener('click', () => setOneKey(!ONEKEY.on));
    $('rtMap').addEventListener('click', openPresetMap);
  }

  // Shortcuts you set win over the built-in ones; anything you don't set works as before.
  window.addEventListener('keydown', onShortcut, true);
  window.addEventListener('keydown', ev => {
    if (!ev.altKey || ev.ctrlKey || typingTarget(ev.target)) return;
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { if (!selectedClips().some(x => x.c.kind === 'audio')) return; ev.preventDefault(); pitchClips((ev.key === 'ArrowUp' ? 1 : -1) * (ev.shiftKey ? 12 : 1)); }
  }, true);
  if (typeof SYNC_KEYS !== 'undefined' && !SYNC_KEYS.includes('fm-keys')) SYNC_KEYS.push('fm-keys');

  // Menu entries.
  const imp = document.querySelector('#fileMenu [data-f="import"]');
  if (imp) { const b = document.createElement('button'); b.textContent = 'Import MIDI file'; b.addEventListener('click', () => { document.querySelectorAll('.drop-menu.open').forEach(x => x.classList.remove('open')); $('midiFileInput').click(); }); imp.insertAdjacentElement('afterend', b); }
  const aud = document.querySelector('#fileMenu [data-f="audio"]');
  if (aud) { const b = document.createElement('button'); b.textContent = 'Keyboard shortcuts'; b.addEventListener('click', () => { document.querySelectorAll('.drop-menu.open').forEach(x => x.classList.remove('open')); openShortcuts(); }); aud.insertAdjacentElement('afterend', b); }
  wireMidiFiles();
  // Sample map button beside the Explorer's filters.
  const pills = document.querySelector('.cat-pill[data-cat="CHAINS"]');
  if (pills && !$('smapBtn')) { const b = document.createElement('button'); b.id = 'smapBtn'; b.className = 'cat-pill smap-pill'; b.textContent = 'SAMPLE MAP'; b.title = 'Find loops and one-shots by how they sound'; b.addEventListener('click', ev => { ev.stopPropagation(); openSampleMap(); }); pills.insertAdjacentElement('afterend', b); }
}
