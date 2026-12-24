/* FM Studio: Tune. See every sung note as a blob, drag it to the right note, straighten drift,
   snap a whole take to the key, then print it back into the clip. Works on any audio clip.
   The original audio is kept, so Reset brings the take back exactly. */
const TUNE = { open: false, src: null, off: 0, secs: 0, sr: 48000, frames: null, notes: [], hop: 0, undo: [], key: 0, scale: 'major',
  pxs: 120, y0: 0, view: { lo: 40, hi: 80 }, sel: -1, drag: null, player: null, playAt: 0, playFrom: 0, raf: 0, orig: false, dirty: false, tr: null, c: null };
const TUNE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const TUNE_SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const tuneHz2m = f => 69 + 12 * Math.log2(f / 440);
const tuneM2hz = m => 440 * Math.pow(2, (m - 69) / 12);

/* ---------- analysis: YIN pitch on a 12 kHz copy, then notes ---------- */
function tuneMono(buf, off, secs) {
  const sr = buf.sampleRate, a = Math.floor(off * sr), n = Math.max(1, Math.min(buf.length - a, Math.floor(secs * sr)));
  const out = new Float32Array(n), chs = buf.numberOfChannels;
  for (let c = 0; c < chs; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[a + i] / chs; }
  return out;
}
async function tuneDetect(mono, sr, onProgress) {
  const dec = Math.max(1, Math.round(sr / 12000)), fs = sr / dec, n = Math.floor(mono.length / dec);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < dec; k++) s += mono[i * dec + k]; x[i] = s / dec; }
  const W = 512, hop = 128, tMin = Math.floor(fs / 1000), tMax = Math.ceil(fs / 65);
  const frames = Math.max(0, Math.floor((n - W - tMax) / hop));
  const f0 = new Float32Array(frames), conf = new Float32Array(frames), rms = new Float32Array(frames);
  const d = new Float32Array(tMax + 1);
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
  const gate = Math.max(1e-4, peak * 0.03);
  for (let f = 0; f < frames; f++) {
    const s0 = f * hop; let e = 0;
    for (let i = 0; i < W; i++) e += x[s0 + i] * x[s0 + i];
    rms[f] = Math.sqrt(e / W);
    if (rms[f] < gate) { f0[f] = 0; continue; }
    d[0] = 1; let run = 0;
    for (let t = 1; t <= tMax; t++) {
      let s = 0; for (let i = 0; i < W; i++) { const v = x[s0 + i] - x[s0 + i + t]; s += v * v; }
      run += s; d[t] = run ? s * t / run : 1;
    }
    let best = -1;
    for (let t = tMin; t < tMax; t++) if (d[t] < 0.15 && d[t] <= d[t + 1]) { best = t; break; }
    if (best < 0) { let mv = 1; for (let t = tMin; t < tMax; t++) if (d[t] < mv) { mv = d[t]; best = t; } if (mv > 0.3) { f0[f] = 0; continue; } }
    const a = d[best - 1], b = d[best], c = d[best + 1], den = a - 2 * b + c;
    const tt = den ? best + 0.5 * (a - c) / den : best;
    f0[f] = fs / tt; conf[f] = 1 - d[best];
    if (f % 400 === 0) { onProgress && onProgress(f / frames); await new Promise(r => setTimeout(r, 0)); }
  }
  // fix single-frame octave slips
  for (let f = 1; f < frames - 1; f++) if (f0[f] && f0[f - 1] && f0[f + 1]) {
    const r = f0[f] / ((f0[f - 1] + f0[f + 1]) / 2); if (r > 1.8 || r < 0.55) f0[f] = (f0[f - 1] + f0[f + 1]) / 2;
  }
  return { f0, conf, rms, hopSec: hop / fs };
}
function tuneNotes(fr) {
  const { f0, hopSec } = fr, notes = []; let cur = null;
  const close = () => { if (cur && (cur.f1 - cur.f0) * hopSec >= 0.06) notes.push(cur); cur = null; };
  for (let f = 0; f < f0.length; f++) {
    if (!f0[f]) { close(); continue; }
    const m = tuneHz2m(f0[f]);
    if (cur) {
      const med = cur.ms.slice(-5).sort((a, b) => a - b)[Math.min(2, cur.ms.slice(-5).length - 1)];
      if (Math.abs(m - med) > 0.8) {
        // a real jump only if the next frames stay there
        let stay = 0; for (let k = 1; k <= 3 && f + k < f0.length; k++) if (f0[f + k] && Math.abs(tuneHz2m(f0[f + k]) - m) < 0.6) stay++;
        if (stay >= 2) close();
      }
    }
    if (!cur) cur = { f0: f, f1: f, ms: [] };
    cur.f1 = f + 1; cur.ms.push(m);
  }
  close();
  return notes.map(n => { const s = n.ms.slice().sort((a, b) => a - b); return { f0: n.f0, f1: n.f1, center: s[Math.floor(s.length / 2)], shift: 0, straight: 0 }; });
}

/* ---------- the edited pitch curve, frame by frame ---------- */
function tuneTargetRatio() {
  const { f0 } = TUNE.frames, r = new Float32Array(f0.length).fill(1);
  TUNE.notes.forEach(n => {
    for (let f = n.f0; f < n.f1; f++) {
      if (!f0[f]) continue;
      const m = tuneHz2m(f0[f]), t = n.center + n.shift + (m - n.center) * (1 - n.straight);
      r[f] = Math.pow(2, (t - m) / 12);
    }
    // ease in and out over 4 frames so joins never click
    const ramp = Math.min(4, Math.floor((n.f1 - n.f0) / 3));
    for (let k = 0; k < ramp; k++) { const w = (k + 1) / (ramp + 1); r[n.f0 + k] = 1 + (r[n.f0 + k] - 1) * w; r[n.f1 - 1 - k] = 1 + (r[n.f1 - 1 - k] - 1) * w; }
  });
  return r;
}
function tuneEditedMidi(n, f) { const m = tuneHz2m(TUNE.frames.f0[f]); return n.center + n.shift + (m - n.center) * (1 - n.straight); }

/* ---------- printing: TD-PSOLA, keeps the voice's character ---------- */
function tuneRender() {
  const buf = runtime.buffers[TUNE.src], sr = buf.sampleRate, a = Math.floor(TUNE.off * sr);
  const n = Math.max(1, Math.min(buf.length - a, Math.floor(TUNE.secs * sr)));
  const { f0, hopSec } = TUNE.frames, ratio = tuneTargetRatio(), hopS = hopSec * sr, nf = f0.length;
  const at = i => { const f = Math.min(nf - 1, Math.max(0, Math.floor(i / hopS))); return f; };
  const periodAt = i => { const f = at(i); return f0[f] ? sr / f0[f] : 0; };
  // analysis marks: one per period on the same part of each cycle (the top of a smoothed copy), every 5 ms where unvoiced
  const mono = tuneMono(buf, TUNE.off, TUNE.secs), sm = new Float32Array(n), flat = Math.round(sr * 0.005);
  { const w = Math.max(2, Math.round(sr / 2000)); let acc = 0; for (let k = 0; k < n; k++) { acc += mono[k]; if (k >= w) acc -= mono[k - w]; sm[k] = acc; } }
  const marks = [], per = []; let i = 0, prevVoiced = false;
  while (i < n) {
    const T = periodAt(i);
    if (T) {
      let lo, hi;
      if (prevVoiced && marks.length) { const c0 = marks[marks.length - 1] + T; lo = Math.round(c0 - T * 0.2); hi = Math.round(c0 + T * 0.2); }
      else { lo = i; hi = Math.round(i + T); }
      lo = Math.max(0, lo); hi = Math.min(n - 1, hi);
      let best = lo, bv = -Infinity; for (let k = lo; k <= hi; k++) if (sm[k] > bv) { bv = sm[k]; best = k; }
      if (marks.length && best <= marks[marks.length - 1]) best = marks[marks.length - 1] + Math.round(T);
      if (best >= n) break;
      marks.push(best); per.push(Math.round(T)); i = best + 1; prevVoiced = true;
      i = best + Math.round(T * 0.5);
    } else { marks.push(i); per.push(flat); i += flat; prevVoiced = false; }
  }
  const out = ensureAudio().ctx.createBuffer(buf.numberOfChannels, n, sr);
  const norm = new Float32Array(n);
  // synthesis marks: unvoiced copies straight through; voiced walks at the new period, borrowing the nearest analysis grain
  const syn = []; let mi = 0, t = marks[0] || 0;
  while (t < n && marks.length) {
    while (mi < marks.length - 1 && Math.abs(marks[mi + 1] - t) <= Math.abs(marks[mi] - t)) mi++;
    const Ta = per[mi], voiced = !!periodAt(marks[mi]) && Ta !== flat;
    if (!voiced) { syn.push([marks[mi], marks[mi], Ta]); if (mi + 1 >= marks.length) break; t = marks[mi + 1]; mi++; continue; }
    const rr = ratio[at(t)] || 1;
    syn.push([t, marks[mi], Ta]);
    t += Math.max(8, Math.round(Ta / rr));
  }
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const s = buf.getChannelData(ch), d = out.getChannelData(ch);
    for (const [to, from, L] of syn) {
      for (let k = -L; k < L; k++) {
        const si = a + from + k, di = to + k;
        if (di < 0 || di >= n || si < a || si >= a + n) continue;
        const w = 0.5 + 0.5 * Math.cos(Math.PI * k / L);
        d[di] += s[si] * w; if (ch === 0) norm[di] += w;
      }
    }
  }
  for (let ch = 0; ch < out.numberOfChannels; ch++) { const d = out.getChannelData(ch); for (let k = 0; k < n; k++) if (norm[k] > 0.05) d[k] /= norm[k]; }
  return out;
}

/* ---------- open / close ---------- */
async function openTune(tr, c) {
  if (!c || c.kind !== 'audio') return showToast('Pick an audio clip first');
  const keep = c.tune && runtime.buffers[c.tune.src] ? c.tune : null;
  const src = keep ? keep.src : c.sample, buf = runtime.buffers[src];
  if (!buf) return showToast('That clip is still loading');
  Object.assign(TUNE, { open: true, tr, c, src, off: keep ? keep.off : (c.offset || 0), secs: apSecs(c, runtime.buffers[c.sample]), sr: buf.sampleRate, undo: [], sel: -1, orig: false, dirty: false });
  if (keep) { TUNE.key = keep.key || 0; TUNE.scale = keep.scale || 'major'; }
  tuneShell();
  const bar = $('tuneBusy'); bar.style.display = 'flex';
  const fr = await tuneDetect(tuneMono(buf, TUNE.off, TUNE.secs), buf.sampleRate, p => { const i = bar.querySelector('i'); if (i) i.style.width = Math.round(p * 100) + '%'; });
  TUNE.frames = fr; TUNE.notes = tuneNotes(fr);
  if (keep && keep.notes) keep.notes.forEach(e => { const n = TUNE.notes[e.i]; if (n && Math.abs(n.f0 - e.f0) < 3) { n.shift = e.shift; n.straight = e.straight; } });
  bar.style.display = 'none';
  if (!TUNE.notes.length) { showToast('No sung or played notes found in this clip'); }
  const cs = TUNE.notes.map(n => n.center); const lo = cs.length ? Math.min(...cs) : 55, hi = cs.length ? Math.max(...cs) : 70;
  TUNE.view = { lo: Math.floor(lo) - 5, hi: Math.ceil(hi) + 5 };
  if (!keep && cs.length) tuneGuessKey();
  tuneSyncBar(); tuneDraw();
}
function tuneGuessKey() {
  const w = new Float32Array(12); TUNE.notes.forEach(n => { w[((Math.round(n.center) % 12) + 12) % 12] += n.f1 - n.f0; });
  let best = 0, bs = -1, mode = 'major';
  for (let k = 0; k < 12; k++) for (const m of ['major', 'minor']) { const s = TUNE_SCALES[m].reduce((a, p) => a + w[(k + p) % 12], 0); if (s > bs) { bs = s; best = k; mode = m; } }
  TUNE.key = best; TUNE.scale = mode;
}
function closeTune() { tuneStop(); TUNE.open = false; const m = $('tuneModal'); if (m) m.remove(); }

function tuneShell() {
  const old = $('tuneModal'); if (old) old.remove();
  const m = document.createElement('div'); m.id = 'tuneModal';
  m.innerHTML = '<div class="tn-top"><b>&#127908; Tune</b><span class="tn-name">' + esc((project.samples[TUNE.src] || {}).name || 'Audio') + '</span>' +
    '<button class="d3-tb" data-tn="play">&#9654; Play</button><button class="d3-tb" data-tn="ab" title="Hear the take as it was">A/B</button>' +
    '<span class="tn-sp"></span><button class="d3-tb" data-tn="undo">&#8630; Undo</button><button class="d3-tb" data-tn="reset">Reset</button>' +
    '<button class="d3-tb on" data-tn="apply">&#10003; Print to clip</button><button class="mini-btn" data-tn="x" aria-label="Close">&#10005;</button></div>' +
    '<div class="tn-tools"><label>Key <select id="tnKey">' + TUNE_NAMES.map((n, i) => '<option value="' + i + '">' + n + '</option>').join('') + '</select></label>' +
    '<select id="tnScale"><option value="major">Major</option><option value="minor">Minor</option><option value="chromatic">Every note</option></select>' +
    '<label class="tn-sl">Snap to key <input type="range" id="tnSnap" min="0" max="100" value="100"><b id="tnSnapV">100%</b></label><button class="d3-tb" data-tn="snapall">Snap all</button>' +
    '<label class="tn-sl">Straighten <input type="range" id="tnStr" min="0" max="100" value="0"><b id="tnStrV">0%</b></label>' +
    '<span class="tn-sp"></span><button class="d3-tb" data-tn="zo">&#8722;</button><button class="d3-tb" data-tn="zi">&#43;</button></div>' +
    '<div class="tn-wrap"><canvas id="tnCv"></canvas><div class="tn-busy" id="tuneBusy"><span>Finding the notes...</span><div class="tn-prog"><i></i></div></div></div>' +
    '<div class="tn-hint">Drag a note up or down &bull; hold Shift for fine steps &bull; double-click to split a note &bull; the slider works on the picked note, or on all of them</div>';
  document.body.appendChild(m);
  m.addEventListener('click', tuneClick);
  $('tnKey').onchange = e => { TUNE.key = +e.target.value; tuneDraw(); };
  $('tnScale').onchange = e => { TUNE.scale = e.target.value; tuneDraw(); };
  $('tnSnap').oninput = e => { $('tnSnapV').textContent = e.target.value + '%'; };
  $('tnStr').oninput = e => {
    const v = +e.target.value / 100; $('tnStrV').textContent = e.target.value + '%';
    if (!TUNE.strPushed) { tunePush(); TUNE.strPushed = true; }
    (TUNE.sel >= 0 ? [TUNE.notes[TUNE.sel]] : TUNE.notes).forEach(n => { n.straight = v; }); TUNE.dirty = true; tuneDraw();
  };
  $('tnStr').onchange = () => { TUNE.strPushed = false; };
  const cv = $('tnCv');
  cv.addEventListener('pointerdown', tuneDown); cv.addEventListener('pointermove', tuneMove); cv.addEventListener('pointerup', tuneUp); cv.addEventListener('pointercancel', tuneUp);
  cv.addEventListener('dblclick', tuneSplit);
  cv.addEventListener('wheel', ev => { ev.preventDefault(); const k = ev.deltaY > 0 ? 1 : -1; TUNE.view.lo += k; TUNE.view.hi += k; tuneDraw(); }, { passive: false });
  if (!$('tuneCss')) {
    const s = document.createElement('style'); s.id = 'tuneCss';
    s.textContent = '#tuneModal{position:fixed;inset:0;z-index:9000;background:var(--bg-app);display:flex;flex-direction:column;color:var(--text-primary)}' +
      '.tn-top,.tn-tools{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--border);flex-wrap:wrap}.tn-top{background:var(--bg-panel)}.tn-name{color:var(--text-secondary);font-size:12px;max-width:30vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tn-sp{flex:1}' +
      '.tn-tools{font-size:12px;color:var(--text-secondary)}.tn-tools select{background:var(--bg-input);color:var(--text-primary);border:1px solid var(--border);border-radius:8px;padding:5px 8px;font:inherit}.tn-sl{display:flex;align-items:center;gap:6px}.tn-sl input{width:110px;height:18px;background:transparent}.tn-sl input::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:var(--border)}.tn-sl input::-webkit-slider-thumb{margin-top:-5px;width:14px;height:14px}.tn-sl input::-moz-range-track{height:4px;border-radius:2px;background:var(--border)}.tn-sl b{min-width:34px;color:var(--fm-lime)}' +
      '.tn-wrap{position:relative;flex:1;min-height:0}#tnCv{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab}' +
      '.tn-busy{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(0,0,0,.45)}.tn-prog{width:220px;height:6px;border-radius:3px;background:var(--border);overflow:hidden}.tn-prog i{display:block;height:100%;width:0;background:var(--fm-lime)}' +
      '.tn-hint{padding:6px 12px;font-size:11px;color:var(--text-muted);border-top:1px solid var(--border)}' +
      '@media (max-width:700px){.tn-sl input{width:80px}.tn-hint{display:none}.tn-top .tn-name{display:none}}';
    document.head.appendChild(s);
  }
  window.addEventListener('resize', tuneDraw);
}
function tuneSyncBar() { const k = $('tnKey'), s = $('tnScale'); if (k) k.value = TUNE.key; if (s) s.value = TUNE.scale; }

/* ---------- drawing ---------- */
function tuneGeom() {
  const cv = $('tnCv'); if (!cv) return null;
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const keyW = 46, W = r.width, H = r.height, span = TUNE.view.hi - TUNE.view.lo;
  const fit = Math.max(20, (W - keyW - 10) / Math.max(0.5, TUNE.secs));
  const pxs = TUNE.zoom ? fit * TUNE.zoom : fit;
  return { cv, dpr, keyW, W, H, rowH: H / span, pxs, x: s => keyW + (s - (TUNE.scroll || 0)) * pxs, y: m => H - (m - TUNE.view.lo) * (H / span), s: px => (px - keyW) / pxs + (TUNE.scroll || 0), m: py => TUNE.view.lo + (H - py) / (H / span) };
}
function tuneInKey(m) { return TUNE_SCALES[TUNE.scale].includes((((Math.round(m) - TUNE.key) % 12) + 12) % 12); }
function tuneDraw() {
  const g = tuneGeom(); if (!g || !TUNE.frames) return;
  const ctx = g.cv.getContext('2d'), css = getComputedStyle(document.documentElement);
  const col = k => css.getPropertyValue(k).trim(), lime = col('--fm-lime') || '#8AA82C';
  ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0); ctx.clearRect(0, 0, g.W, g.H);
  for (let m = Math.floor(TUNE.view.lo); m <= TUNE.view.hi; m++) {
    const y = g.y(m + 0.5), black = [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
    ctx.fillStyle = tuneInKey(m) ? (black ? 'rgba(127,127,127,0.10)' : 'rgba(127,127,127,0.05)') : 'rgba(0,0,0,0.18)';
    ctx.fillRect(g.keyW, y, g.W - g.keyW, g.rowH);
    ctx.fillStyle = black ? '#1b1d21' : '#d9dde3'; ctx.fillRect(0, y, g.keyW - 2, g.rowH - 1);
    if (((m % 12) + 12) % 12 === 0 || g.rowH > 13) { ctx.fillStyle = black ? '#cfd3d8' : '#2a2d33'; ctx.font = Math.min(11, g.rowH - 2) + 'px Inter, sans-serif'; ctx.fillText(TUNE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1), 4, y + g.rowH - 3); }
  }
  // the take's loudness, faint, along the bottom
  const { rms, f0, hopSec } = TUNE.frames; let pk = 1e-6; for (let i = 0; i < rms.length; i++) pk = Math.max(pk, rms[i]);
  ctx.fillStyle = 'rgba(127,127,127,0.18)';
  for (let f = 0; f < rms.length; f += 2) { const x = g.x(f * hopSec); if (x < g.keyW || x > g.W) continue; const h = rms[f] / pk * g.H * 0.25; ctx.fillRect(x, g.H - h, Math.max(1, 2 * hopSec * g.pxs), h); }
  // notes
  TUNE.notes.forEach((n, i) => {
    const x0 = g.x(n.f0 * hopSec), x1 = g.x(n.f1 * hopSec); if (x1 < g.keyW || x0 > g.W) return;
    const m = n.center + n.shift, y = g.y(m + 0.5), on = i === TUNE.sel, ok = Math.abs(m - Math.round(m)) < 0.08 && tuneInKey(m);
    ctx.fillStyle = on ? lime : ok ? 'rgba(138,168,44,0.55)' : 'rgba(255,190,60,0.55)';
    ctx.strokeStyle = on ? '#fff' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = on ? 2 : 1;
    const h = Math.max(8, g.rowH * 0.9);
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, y + (g.rowH - h) / 2, Math.max(4, x1 - x0), h, Math.min(8, h / 2)) : ctx.rect(x0, y + (g.rowH - h) / 2, Math.max(4, x1 - x0), h); ctx.fill(); ctx.stroke();
    // its pitch line: grey as sung, white as it will sound
    {
      ctx.beginPath(); let first = true; ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1;
      for (let f = n.f0; f < n.f1; f++) if (f0[f]) { const px = g.x(f * hopSec), py = g.y(tuneHz2m(f0[f]) + 0.5) + g.rowH / 2; first ? ctx.moveTo(px, py) : ctx.lineTo(px, py); first = false; }
      ctx.stroke();
      ctx.beginPath(); first = true; ctx.strokeStyle = on ? '#fff' : 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.5;
      for (let f = n.f0; f < n.f1; f++) if (f0[f]) { const px = g.x(f * hopSec), py = g.y(tuneEditedMidi(n, f) + 0.5) + g.rowH / 2; first ? ctx.moveTo(px, py) : ctx.lineTo(px, py); first = false; }
      ctx.stroke();
    }
  });
  if (TUNE.player) { const x = g.x(TUNE.playPos || 0); ctx.fillStyle = '#fff'; ctx.fillRect(x, 0, 2, g.H); }
}

/* ---------- editing ---------- */
function tunePush() { TUNE.undo.push(JSON.stringify(TUNE.notes)); if (TUNE.undo.length > 80) TUNE.undo.shift(); }
function tuneHit(ev) {
  const g = tuneGeom(), r = g.cv.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top, hs = TUNE.frames.hopSec;
  for (let i = TUNE.notes.length - 1; i >= 0; i--) {
    const n = TUNE.notes[i], x0 = g.x(n.f0 * hs), x1 = g.x(n.f1 * hs), y = g.y(n.center + n.shift + 0.5);
    if (px >= x0 - 3 && px <= x1 + 3 && py >= y - 6 && py <= y + g.rowH + 6) return { i, px, py, g };
  }
  return { i: -1, px, py, g };
}
function tuneDown(ev) {
  if (!TUNE.frames) return;
  const h = tuneHit(ev); ev.target.setPointerCapture(ev.pointerId);
  TUNE.sel = h.i; const n = TUNE.notes[h.i];
  if (n) { tunePush(); TUNE.drag = { kind: 'note', y: ev.clientY, start: n.shift, g: h.g }; $('tnStr').value = Math.round(n.straight * 100); $('tnStrV').textContent = Math.round(n.straight * 100) + '%'; if (navigator.vibrate) navigator.vibrate(8); }
  else TUNE.drag = { kind: 'pan', x: ev.clientX, y: ev.clientY, scroll: TUNE.scroll || 0, lo: TUNE.view.lo, g: h.g };
  tuneDraw();
}
function tuneMove(ev) {
  const d = TUNE.drag; if (!d) return;
  if (d.kind === 'note') {
    const n = TUNE.notes[TUNE.sel], dm = -(ev.clientY - d.y) / d.g.rowH;
    let target = n.center + d.start + dm;
    if (!ev.shiftKey) target = Math.round(target);
    n.shift = target - n.center; TUNE.dirty = true;
  } else {
    const span = TUNE.view.hi - TUNE.view.lo, dm = (ev.clientY - d.y) / d.g.rowH;
    TUNE.view.lo = Math.round(d.lo + dm); TUNE.view.hi = TUNE.view.lo + span;
    if (TUNE.zoom > 1) TUNE.scroll = Math.max(0, Math.min(TUNE.secs - 1, d.scroll - (ev.clientX - d.x) / d.g.pxs));
  }
  tuneDraw();
}
function tuneUp() { if (TUNE.drag && TUNE.drag.kind === 'note' && TUNE.notes[TUNE.sel] && TUNE.notes[TUNE.sel].shift === TUNE.drag.start) TUNE.undo.pop(); TUNE.drag = null; }
function tuneSplit(ev) {
  const h = tuneHit(ev); if (h.i < 0) return;
  const n = TUNE.notes[h.i], f = Math.round(h.g.s(h.px) / TUNE.frames.hopSec);
  if (f - n.f0 < 4 || n.f1 - f < 4) return;
  tunePush();
  const med = (a, b) => { const s = []; for (let k = a; k < b; k++) if (TUNE.frames.f0[k]) s.push(tuneHz2m(TUNE.frames.f0[k])); s.sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : n.center; };
  const b = { f0: f, f1: n.f1, center: med(f, n.f1), shift: 0, straight: n.straight };
  b.shift = n.center + n.shift - b.center; b.shift = Math.round(b.center + b.shift) - b.center;
  n.f1 = f; const c0 = n.center; n.center = med(n.f0, f); n.shift = c0 + n.shift - n.center;
  TUNE.notes.splice(h.i + 1, 0, b); TUNE.dirty = true; tuneDraw();
}
function tuneSnapAll() {
  tunePush(); const amt = +$('tnSnap').value / 100;
  (TUNE.sel >= 0 ? [TUNE.notes[TUNE.sel]] : TUNE.notes).forEach(n => {
    let best = Math.round(n.center), bd = 99;
    for (let m = Math.floor(n.center) - 2; m <= Math.ceil(n.center) + 2; m++) if (tuneInKey(m) && Math.abs(m - n.center) < bd) { bd = Math.abs(m - n.center); best = m; }
    n.shift = (best - n.center) * amt;
  });
  TUNE.dirty = true; tuneDraw(); showToast(TUNE.sel >= 0 ? 'Note snapped to the key' : 'Every note snapped to ' + TUNE_NAMES[TUNE.key] + ' ' + (TUNE.scale === 'chromatic' ? '' : TUNE.scale));
}

/* ---------- listening ---------- */
function tuneStop() { if (TUNE.player) { try { TUNE.player.stop(); } catch (e) {} TUNE.player = null; } cancelAnimationFrame(TUNE.raf); const b = document.querySelector('[data-tn="play"]'); if (b) b.innerHTML = '&#9654; Play'; tuneDraw(); }
function tunePlay() {
  if (TUNE.player) return tuneStop();
  const ctx = ensureAudio().ctx; if (ctx.state === 'suspended') ctx.resume();
  let buf;
  if (TUNE.orig) { const b = runtime.buffers[TUNE.src], a = Math.floor(TUNE.off * b.sampleRate), n = Math.min(b.length - a, Math.floor(TUNE.secs * b.sampleRate)); buf = ctx.createBuffer(b.numberOfChannels, n, b.sampleRate); for (let c = 0; c < b.numberOfChannels; c++) buf.getChannelData(c).set(b.getChannelData(c).subarray(a, a + n)); }
  else buf = tuneRender();
  const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination);
  const from = TUNE.sel >= 0 ? Math.max(0, TUNE.notes[TUNE.sel].f0 * TUNE.frames.hopSec - 0.3) : 0;
  s.start(0, from); TUNE.player = s; TUNE.playFrom = from; TUNE.playAt = ctx.currentTime;
  s.onended = () => { if (TUNE.player === s) tuneStop(); };
  const b = document.querySelector('[data-tn="play"]'); if (b) b.innerHTML = '&#9632; Stop';
  const tick = () => { if (!TUNE.player) return; TUNE.playPos = TUNE.playFrom + ctx.currentTime - TUNE.playAt; tuneDraw(); TUNE.raf = requestAnimationFrame(tick); };
  tick();
}

/* ---------- printing into the clip ---------- */
function tuneApply() {
  const { tr, c } = TUNE; if (!c) return;
  tuneStop();
  const out = tuneRender(), meta = project.samples[TUNE.src] || {}, id = uid('s');
  commit();
  runtime.buffers[id] = out; runtime.blobs[id] = encodeWav24(out); runtime.peaks[id] = computePeaks(out);
  project.samples[id] = { name: (meta.name || 'Audio').replace(/ \(tuned\)$/, '') + ' (tuned)', dur: out.duration, path: null, type: 'audio/wav', tuneOf: TUNE.src };
  const edits = TUNE.notes.map((n, i) => ({ i, f0: n.f0, shift: +n.shift.toFixed(3), straight: +n.straight.toFixed(2) })).filter(e => e.shift || e.straight);
  c.tune = { src: TUNE.src, off: TUNE.off, key: TUNE.key, scale: TUNE.scale, notes: edits };
  c.sample = id; c.offset = 0;
  TUNE.dirty = false;
  renderPlaylist(); if (isPanelOpen('audioPanel')) renderAudioPanel(); markDirty();
  closeTune(); showToast('Tuned and printed to the clip. Open Tune again any time to change it.');
}
function tuneResetClip(c) {
  if (!c || !c.tune) return false;
  commit(); c.sample = c.tune.src; c.offset = c.tune.off; delete c.tune;
  renderPlaylist(); if (isPanelOpen('audioPanel')) renderAudioPanel(); markDirty(); return true;
}
function tuneClick(ev) {
  const b = ev.target.closest('[data-tn]'); if (!b) return;
  const a = b.dataset.tn;
  if (a === 'x') { if (TUNE.dirty && !confirm('Close without printing your changes?')) return; return closeTune(); }
  if (a === 'play') return tunePlay();
  if (a === 'ab') { TUNE.orig = !TUNE.orig; b.classList.toggle('on', TUNE.orig); b.textContent = TUNE.orig ? 'A/B: as sung' : 'A/B'; if (TUNE.player) { tuneStop(); tunePlay(); } return; }
  if (a === 'undo') { const s = TUNE.undo.pop(); if (s) { TUNE.notes = JSON.parse(s); tuneDraw(); } return; }
  if (a === 'reset') { tunePush(); TUNE.notes.forEach(n => { n.shift = 0; n.straight = 0; }); $('tnStr').value = 0; $('tnStrV').textContent = '0%'; TUNE.dirty = true; return tuneDraw(); }
  if (a === 'snapall') return tuneSnapAll();
  if (a === 'apply') {
    if (TUNE.c.tune && !TUNE.notes.some(n => n.shift || n.straight)) { tuneResetClip(TUNE.c); closeTune(); return showToast('Back to the take as sung'); }
    return tuneApply();
  }
  if (a === 'zi' || a === 'zo') { TUNE.zoom = Math.max(1, Math.min(16, (TUNE.zoom || 1) * (a === 'zi' ? 1.6 : 1 / 1.6))); if (TUNE.zoom === 1) TUNE.scroll = 0; return tuneDraw(); }
}

/* ---------- way in: the Pitch card in the Audio panel ---------- */
function wireTune() {
  const _r = window.renderAudioPanel;
  window.renderAudioPanel = function () {
    const out = _r.apply(this, arguments);
    try {
      const card = [...document.querySelectorAll('#audioPanel [data-ax="p1"]')].map(b => b.closest('.ap-row')).find(Boolean);
      if (card && !card.parentElement.querySelector('[data-tn-open]')) {
        const sel = state.selClip, tr = sel && trackById(sel.trackId), c = tr && tr.clips[sel.index];
        const row = document.createElement('div'); row.className = 'ap-row';
        row.innerHTML = '<button class="action-btn" data-tn-open title="See every note and fix it by hand">&#127908; Tune the notes</button>' + (c && c.tune ? '<button class="mini-btn" data-tn-off>Back to as sung</button>' : '');
        card.parentElement.appendChild(row);
      }
    } catch (e) {}
    return out;
  };
  document.addEventListener('click', ev => {
    const o = ev.target.closest('[data-tn-open],[data-tn-off]'); if (!o) return;
    ev.stopPropagation();
    const sel = state.selClip, tr = sel && trackById(sel.trackId), c = tr && tr.clips[sel.index];
    if (o.hasAttribute('data-tn-off')) { if (tuneResetClip(c)) showToast('Back to the take as sung'); return; }
    openTune(tr, c);
  }, true);
  document.addEventListener('keydown', ev => {
    if (!TUNE.open) return;
    if (ev.key === 'Escape') { ev.preventDefault(); if (!TUNE.dirty || confirm('Close without printing your changes?')) closeTune(); }
    else if (ev.key === ' ') { ev.preventDefault(); tunePlay(); }
    else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.stopPropagation(); const s = TUNE.undo.pop(); if (s) { TUNE.notes = JSON.parse(s); tuneDraw(); } }
    else if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && TUNE.sel >= 0) { ev.preventDefault(); ev.stopPropagation(); tunePush(); TUNE.notes[TUNE.sel].shift += (ev.key === 'ArrowUp' ? 1 : -1) * (ev.shiftKey ? 0.1 : 1); TUNE.dirty = true; tuneDraw(); }
  }, true);
}
