/* FM Studio piano roll tools: scale highlight, chord stamp, quantize, humanise and a
   velocity lane. Notes keep their own velocity (v, 0 to 1); the lane under the grid
   shows one bar per note: drag a bar up or down to set it. */
'use strict';

const RT = { key: 0, scale: 'off', chord: 'off' };
try { Object.assign(RT, JSON.parse(localStorage.getItem('fm-rolltools') || '{}')); } catch (e) {}
const SCALES = { off: null, major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], 'harmonic minor': [0, 2, 3, 5, 7, 8, 11], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], 'minor pentatonic': [0, 3, 5, 7, 10], 'major pentatonic': [0, 2, 4, 7, 9] };
const CHORDS = { off: null, major: [0, 4, 7], minor: [0, 3, 7], '7th': [0, 4, 7, 10], 'minor 7th': [0, 3, 7, 10], 'major 7th': [0, 4, 7, 11], sus2: [0, 2, 7], sus4: [0, 5, 7], power: [0, 7, 12], 'in key (triad)': 'diatonic', 'in key (7th)': 'diatonic', 'in key (9th)': 'diatonic', 'in key (sus2)': 'diatonic', 'in key (sus4)': 'diatonic', 'in key (power)': 'diatonic' };
// Scale steps above the root for each in-key style (12 means the octave)
const INKEY_STEPS = { 'in key (triad)': [0, 2, 4], 'in key (7th)': [0, 2, 4, 6], 'in key (9th)': [0, 2, 4, 6, 8], 'in key (sus2)': [0, 1, 4], 'in key (sus4)': [0, 3, 4], 'in key (power)': [0, 4, 'oct'] };
const isInKey = name => !!INKEY_STEPS[name];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function saveRT() { try { localStorage.setItem('fm-rolltools', JSON.stringify(RT)); } catch (e) {} }
function inScale(midi) { const sc = SCALES[RT.scale]; return !sc || sc.includes(((midi - RT.key) % 12 + 12) % 12); }
function chordFor(root) {
  const c = CHORDS[RT.chord]; if (!c) return [];
  if (c === 'diatonic') { // stack thirds inside the chosen scale
    const sc = SCALES[RT.scale] || SCALES.major, rel = ((root - RT.key) % 12 + 12) % 12, i = sc.indexOf(rel);
    if (i < 0) return [4, 7];
    const at = k => k === 'oct' ? 12 : (() => { const j = i + k; return sc[j % sc.length] + 12 * Math.floor(j / sc.length) - rel; })();
    return (INKEY_STEPS[RT.chord] || INKEY_STEPS['in key (triad)']).slice(1).map(at);
  }
  return c.slice(1);
}

function rtChordsOn() { return RT.chord !== 'off' || (typeof ONEKEY !== 'undefined' && ONEKEY.on); }
function rtSyncMode() {
  const m = $('rtMode'); if (!m) return;
  const on = rtChordsOn();
  m.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', (b.dataset.m === 'chords') === on));
  const lab = $('rtChord') && $('rtChord').closest('label'); if (lab) lab.style.display = on ? '' : 'none';
}
function rtSetMode(mode) {
  if (mode === 'notes') {
    if (typeof ONEKEY !== 'undefined' && ONEKEY.on && typeof setOneKey === 'function') setOneKey(false);
    if (RT.chord !== 'off') RT.lastChord = RT.chord;
    RT.chord = 'off';
  } else {
    RT.chord = RT.lastChord && RT.lastChord !== 'off' ? RT.lastChord : 'in key (triad)';
    if (CHORDS[RT.chord] === 'diatonic' && RT.scale === 'off') { RT.scale = 'major'; if ($('rtScale')) $('rtScale').value = 'major'; }
  }
  saveRT(); if ($('rtChord')) $('rtChord').value = RT.chord; rtSyncMode();
  if (isPanelOpen('rollPanel')) renderPianoRoll();
  showToast(mode === 'notes' ? 'Single notes: each key plays one note' : 'Chords: each click places a ' + RT.chord.replace('in key (', '').replace(')', '') + ' chord');
}

function wireRollTools() {
  const host = $('rollWrap'); if (!host || $('rollTools')) return;
  const bar = document.createElement('div'); bar.id = 'rollTools'; bar.className = 'roll-tools';
  bar.innerHTML =
    '<label title="Highlight the notes of a key. Notes outside it are shaded.">Key <select id="rtKey">' + KEYS.map((k, i) => '<option value="' + i + '">' + k + '</option>').join('') + '</select></label>' +
    '<label title="Scale">Scale <select id="rtScale">' + Object.keys(SCALES).map(k => '<option value="' + k + '">' + (k === 'off' ? 'Off' : k[0].toUpperCase() + k.slice(1)) + '</option>').join('') + '</select></label>' +
    '<label title="Click once on the grid to place a whole chord">Chord <select id="rtChord">' + Object.keys(CHORDS).map(k => '<option value="' + k + '">' + (k === 'off' ? 'Single notes' : k[0].toUpperCase() + k.slice(1)) + '</option>').join('') + '</select></label>' +
    '<button class="mini-btn" id="rtQuant" title="Snap every note start and length to the Note length grid">Quantize</button>' +
    '<button class="mini-btn" id="rtHuman" title="Give every note a slightly different velocity, like a real player">Humanise</button>' +
    '<button class="mini-btn" id="rtVelBtn" title="Show or hide the velocity lane">Velocity</button>';
  // Play mode, first and big: single notes or chords, so it is always clear which one the keys and grid play
  bar.insertAdjacentHTML('afterbegin', '<div class="rt-mode" id="rtMode" role="group" aria-label="What the keys play"><button type="button" data-m="notes">Single notes</button><button type="button" data-m="chords">Chords</button></div>');
  const split = host.closest('.roll-split') || host.parentElement; split.parentElement.insertBefore(bar, split);
  const vel = document.createElement('canvas'); vel.id = 'rollVel'; vel.className = 'roll-vel'; vel.title = 'Velocity: drag a bar up or down';
  host.appendChild(vel);
  $('rtKey').value = RT.key; $('rtScale').value = RT.scale; $('rtChord').value = RT.chord;
  $('rtKey').onchange = e => { RT.key = +e.target.value; saveRT(); renderPianoRoll(); };
  $('rtScale').onchange = e => { RT.scale = e.target.value; saveRT(); renderPianoRoll(); };
  bar.querySelectorAll('#rtMode [data-m]').forEach(b => b.addEventListener('click', () => rtSetMode(b.dataset.m)));
  rtSyncMode();
  $('rtChord').onchange = e => { RT.chord = e.target.value; if (RT.chord !== 'off') RT.lastChord = RT.chord; saveRT(); rtSyncMode(); showToast(RT.chord === 'off' ? 'Single notes' : (typeof ONEKEY !== 'undefined' && ONEKEY.on && isInKey(RT.chord)) ? 'White keys and the grid now play ' + RT.chord.replace('in key (', '').replace(')', '') + ' chords in ' + KEYS[RT.key] + ' ' + (RT.scale === 'off' ? 'major' : RT.scale) : 'Click the grid to place a ' + RT.chord + ' chord'); };
  RT.vel = RT.vel !== false; $('rtVelBtn').classList.toggle('active', RT.vel); vel.style.display = RT.vel ? 'block' : 'none';
  $('rtVelBtn').onclick = () => { RT.vel = !RT.vel; saveRT(); $('rtVelBtn').classList.toggle('active', RT.vel); vel.style.display = RT.vel ? 'block' : 'none'; drawVel(); };
  $('rtQuant').onclick = () => { const tr = trackById(state.pianoTrack); if (!tr || !tr.notes.length) return; commit(); const q = Math.max(1, ROLL.lastLen); tr.notes.forEach(n => { n.s = Math.round(n.s / q) * q; n.l = Math.max(q, Math.round(n.l / q) * q); n.s = Math.min(n.s, patSteps() - 1); n.l = Math.min(n.l, patSteps() - n.s); }); renderPianoRoll(); renderPlaylist(); showToast('Quantized to the Note length grid'); };
  $('rtHuman').onclick = () => { const tr = trackById(state.pianoTrack); if (!tr || !tr.notes.length) return; commit(); tr.notes.forEach((n, i) => { const wob = Math.sin(i * 12.9898 + n.p * 78.233) * 43758.5453; n.v = clamp((n.v || 0.8) + ((wob - Math.floor(wob)) - 0.5) * 0.24, 0.3, 1); }); renderPianoRoll(); showToast('Velocities humanised'); };

  // Chord stamp: a new single note grows into the chosen chord.
  const cv = $('rollCanvas');
  let before = 0;
  cv.addEventListener('pointerdown', () => { const tr = trackById(state.pianoTrack); before = tr ? tr.notes.length : 0; }, true);
  cv.addEventListener('pointerup', () => {
    const tr = trackById(state.pianoTrack); if (!tr || RT.chord === 'off' || tr.notes.length !== before + 1) return;
    const root = tr.notes[tr.notes.length - 1];
    chordFor(root.p).forEach(iv => { const p = root.p + iv; if (p <= ROLL.hi && !tr.notes.some(n => n.p === p && n.s === root.s)) tr.notes.push({ s: root.s, l: root.l, p, v: root.v }); });
    const e = ensureAudio(); chordFor(root.p).forEach(iv => synthNote(e, tr, root.p + iv, e.ctx.currentTime, 0.2, 0.6, stripDest(e, tr)));
    renderPianoRoll(); renderPlaylist();
  });

  // Velocity lane editing
  vel.addEventListener('pointerdown', ev => {
    const tr = trackById(state.pianoTrack); if (!tr) return;
    commit(); vel.setPointerCapture(ev.pointerId);
    const set = e2 => { const r = vel.getBoundingClientRect(), col = Math.floor((e2.clientX - r.left - ROLL.keysW) / ROLL.colW), v = clamp(1 - (e2.clientY - r.top) / r.height, 0.05, 1);
      tr.notes.filter(n => n.s === col).forEach(n => { n.v = v; }); drawVel(); };
    set(ev);
    const up = () => { vel.removeEventListener('pointermove', set); vel.removeEventListener('pointerup', up); renderPianoRoll(); markDirty(); };
    vel.addEventListener('pointermove', set); vel.addEventListener('pointerup', up);
  });
}
function drawVel() {
  const vel = $('rollVel'), tr = trackById(state.pianoTrack); if (!vel || !tr || !RT.vel) return;
  const cols = patSteps(), W = ROLL.keysW + cols * ROLL.colW, H = isMobile() ? 44 : 64, dpr = window.devicePixelRatio || 1;
  vel.width = W * dpr; vel.height = H * dpr; vel.style.width = W + 'px'; vel.style.height = H + 'px';
  const g = vel.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#0b0b0e'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = '700 9px Inter, sans-serif'; g.fillText('VEL', 8, 14);
  for (let c = 0; c <= cols; c++) { g.fillStyle = c % 4 ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.1)'; g.fillRect(ROLL.keysW + c * ROLL.colW, 0, 1, H); }
  tr.notes.forEach(n => { const x = ROLL.keysW + n.s * ROLL.colW, h = (n.v || 0.8) * (H - 6); g.fillStyle = tr.color; g.globalAlpha = 0.85; g.fillRect(x + 4, H - h, Math.max(3, ROLL.colW - 8), h); g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillRect(x + 4, H - h, Math.max(3, ROLL.colW - 8), 2); });
}
/* Scale shading drawn over the grid after the roll paints. */
const _renderPianoRoll = window.renderPianoRoll;
window.renderPianoRoll = function (scrollToNotes) {
  _renderPianoRoll(scrollToNotes);
  const cv = $('rollCanvas'); if (!cv || !isPanelOpen('rollPanel')) return;
  if (SCALES[RT.scale]) {
    const g = cv.getContext('2d'), rows = ROLL.hi - ROLL.lo + 1, W = parseFloat(cv.style.width);
    for (let r = 0; r < rows; r++) {
      const midi = ROLL.hi - r, y = r * ROLL.rowH;
      if (!inScale(midi)) { g.fillStyle = 'rgba(0,0,0,0.42)'; g.fillRect(ROLL.keysW, y, W - ROLL.keysW, ROLL.rowH); }
      else if (((midi - RT.key) % 12 + 12) % 12 === 0) { g.fillStyle = 'rgba(167,139,250,0.10)'; g.fillRect(ROLL.keysW, y, W - ROLL.keysW, ROLL.rowH); g.fillStyle = '#A78BFA'; g.fillRect(ROLL.keysW - 4, y + 2, 3, ROLL.rowH - 4); }
    }
  }
  drawVel();
};
