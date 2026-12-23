/* FM Studio piano roll keyboard: stays on the left while the roll scrolls sideways,
   and lights up every key that sounds, from your MIDI keyboard, the computer keys or playback.
   Drawn on its own small canvas and redrawn only when a note starts or stops. */
'use strict';
const RKEYS = { live: new Set(), play: new Set(), raf: 0, cv: null };

function rollKeysCanvas() {
  const wrap = $('rollWrap'); if (!wrap) return null;
  let cv = $('rollKeys');
  if (!cv) {
    cv = document.createElement('canvas'); cv.id = 'rollKeys';
    cv.style.cssText = 'position:absolute;top:0;left:0;z-index:3;pointer-events:none;will-change:transform;';
    wrap.appendChild(cv);
    wrap.addEventListener('scroll', () => { cv.style.transform = 'translateX(' + wrap.scrollLeft + 'px)'; }, { passive: true });
  }
  return cv;
}

function drawRollKeys() {
  RKEYS.raf = 0;
  if (!isPanelOpen('rollPanel')) return;
  const cv = rollKeysCanvas(); if (!cv || !ROLL.rowH || !ROLL.keysW) return;
  const rows = ROLL.hi - ROLL.lo + 1, W = ROLL.keysW, H = rows * ROLL.rowH, dpr = window.devicePixelRatio || 1;
  if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  cv.style.transform = 'translateX(' + ($('rollWrap').scrollLeft || 0) + 'px)';
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const lime = getComputedStyle(document.documentElement).getPropertyValue('--fm-lime').trim() || '#8AA82C';
  g.fillStyle = '#0E1115'; g.fillRect(0, 0, W, H);
  for (let r = 0; r < rows; r++) {
    const midi = ROLL.hi - r, y = r * ROLL.rowH, black = BLACK.includes(midi % 12);
    const on = RKEYS.live.has(midi) || RKEYS.play.has(midi);
    g.fillStyle = on ? lime : black ? '#1b1f26' : '#e8ecf2';
    g.fillRect(0, y, W - (black && !on ? 12 : 0), ROLL.rowH - 1);
    if (on) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, y, 3, ROLL.rowH - 1); }
    if (midi % 12 === 0 || on) {
      g.fillStyle = on ? '#0E1115' : '#0E1115';
      g.font = (on ? 'bold ' : '') + '9px JetBrains Mono, monospace';
      g.fillText(on ? noteLabel(midi) : 'C' + (midi / 12 - 1), 4, y + ROLL.rowH - 3);
    }
  }
}
function noteLabel(m) { return ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][m % 12] + (Math.floor(m / 12) - 1); }
function queueRollKeys() { if (!RKEYS.raf) RKEYS.raf = requestAnimationFrame(drawRollKeys); }

// Notes of the open track sounding at the playhead
function rollKeysAtPlayhead() {
  const next = new Set();
  if (state.isPlaying && isPanelOpen('rollPanel')) {
    const tr = trackById(state.pianoTrack);
    if (tr && tr.notes) {
      const rel = relBarFor(tr, state.bar, state.mode);
      if (rel >= 0) {
        const step = (rel % project.patBars) * stepsPerBar() + state.step;
        tr.notes.forEach(n => { if (step >= n.s && step < n.s + n.l) next.add(n.p); });
      }
    }
  }
  if (next.size !== RKEYS.play.size || [...next].some(p => !RKEYS.play.has(p))) { RKEYS.play = next; queueRollKeys(); }
}

function wireRollKeys() {
  const render = window.renderPianoRoll;
  window.renderPianoRoll = function () { const r = render.apply(this, arguments); queueRollKeys(); return r; };
  const ph = window.drawRollPlayhead;
  window.drawRollPlayhead = function () { const r = ph.apply(this, arguments); rollKeysAtPlayhead(); return r; };
  const on = window.liveNoteOn, off = window.liveNoteOff;
  window.liveNoteOn = function (tr, midi) { const r = on.apply(this, arguments); RKEYS.live.add(midi); queueRollKeys(); return r; };
  window.liveNoteOff = function (midi) { const r = off.apply(this, arguments); RKEYS.live.delete(midi); queueRollKeys(); return r; };
  const stop = window.stopTransport;
  window.stopTransport = function () { const r = stop.apply(this, arguments); if (RKEYS.play.size) { RKEYS.play = new Set(); queueRollKeys(); } return r; };
}
