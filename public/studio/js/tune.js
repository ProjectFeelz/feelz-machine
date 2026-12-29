/* FM Studio: Tune. Open a whole track (every vocal piece on it) and see each sung note as a block.
   Drag notes to pitch and time, calm drift, keep or tame vibrato, turn single notes up or down,
   hear it with the song, then print it back into the same clips on the same channel.
   The original audio is always kept, so Back to as sung is exact. */
const TUNE = { open: false, tr: null, segs: [], notes: [], undo: [], key: 0, scale: 'major', view: { lo: 48, hi: 72 }, zoom: 1, scroll: 0,
  sel: -1, drag: null, player: null, withSong: true, orig: false, dirty: false, t0: 0, t1: 1, pinch: null, prevAt: 0 };
const TUNE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const TUNE_SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const tuneHz2m = f => 69 + 12 * Math.log2(f / 440);
const tuneDb = d => Math.pow(10, d / 20);

/* ---------- song time ---------- */
const tuneBarSec = b => secondsBetween(0, b);
function tuneSecBar(s) { let b = 0; while (b < 4000 && tuneBarSec(b + 1) <= s) b++; const a = tuneBarSec(b), w = tuneBarSec(b + 1) - a || 1; return b + (s - a) / w; }

/* ---------- note finding (runs in a worker so the app never stalls) ---------- */
function tuneDetectCore(x, fs) {
  const n = x.length, W = 512, hop = 128, tMin = Math.floor(fs / 1000), tMax = Math.ceil(fs / 65);
  const frames = Math.max(0, Math.floor((n - W - tMax) / hop));
  const f0 = new Float32Array(frames), rms = new Float32Array(frames), d = new Float32Array(tMax + 1);
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
  const gate = Math.max(1e-4, peak * 0.03);
  for (let f = 0; f < frames; f++) {
    const s0 = f * hop; let e = 0;
    for (let i = 0; i < W; i++) e += x[s0 + i] * x[s0 + i];
    rms[f] = Math.sqrt(e / W);
    if (rms[f] < gate) continue;
    d[0] = 1; let run = 0;
    for (let t = 1; t <= tMax; t++) { let s = 0; for (let i = 0; i < W; i++) { const v = x[s0 + i] - x[s0 + i + t]; s += v * v; } run += s; d[t] = run ? s * t / run : 1; }
    let best = -1;
    for (let t = tMin; t < tMax; t++) if (d[t] < 0.15 && d[t] <= d[t + 1]) { best = t; break; }
    if (best < 0) { let mv = 1; for (let t = tMin; t < tMax; t++) if (d[t] < mv) { mv = d[t]; best = t; } if (mv > 0.3) continue; }
    const a = d[best - 1], b = d[best], c = d[best + 1], den = a - 2 * b + c;
    f0[f] = fs / (den ? best + 0.5 * (a - c) / den : best);
    if (f % 2000 === 0 && typeof postMessage === 'function' && typeof window === 'undefined') postMessage({ p: f / frames });
  }
  for (let f = 1; f < frames - 1; f++) if (f0[f] && f0[f - 1] && f0[f + 1]) { const r = f0[f] / ((f0[f - 1] + f0[f + 1]) / 2); if (r > 1.8 || r < 0.55) f0[f] = (f0[f - 1] + f0[f + 1]) / 2; }
  return { f0, rms, hopSec: hop / fs };
}
let TUNE_WORKER = null;
function tuneWorker() {
  if (TUNE_WORKER !== null) return TUNE_WORKER;
  try {
    const src = tuneDetectCore.toString() + '\nonmessage = e => { const r = tuneDetectCore(e.data.x, e.data.fs); postMessage({ done: true, f0: r.f0, rms: r.rms, hopSec: r.hopSec }, [r.f0.buffer, r.rms.buffer]); };';
    TUNE_WORKER = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  } catch (e) { TUNE_WORKER = false; }
  return TUNE_WORKER;
}
function tuneMono(buf, off, secs) {
  const sr = buf.sampleRate, a = Math.floor(off * sr), n = Math.max(1, Math.min(buf.length - a, Math.floor(secs * sr)));
  const out = new Float32Array(n), chs = buf.numberOfChannels;
  for (let c = 0; c < chs; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[a + i] / chs; }
  return out;
}
const TUNE_CACHE = new Map();
function tuneIdb() { return new Promise(res => { try { const r = indexedDB.open('fm-tune', 1); r.onupgradeneeded = () => r.result.createObjectStore('a'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } }); }
async function tuneCacheGet(k) {
  if (TUNE_CACHE.has(k)) return TUNE_CACHE.get(k);
  const db = await tuneIdb(); if (!db) return null;
  return new Promise(res => { try { const q = db.transaction('a').objectStore('a').get(k); q.onsuccess = () => { if (q.result) TUNE_CACHE.set(k, q.result); res(q.result || null); }; q.onerror = () => res(null); } catch (e) { res(null); } });
}
async function tuneCachePut(k, v) { TUNE_CACHE.set(k, v); const db = await tuneIdb(); if (!db) return; try { db.transaction('a', 'readwrite').objectStore('a').put(v, k); } catch (e) {} }
async function tuneDetect(mono, sr, onProgress) {
  const dec = Math.max(1, Math.round(sr / 12000)), fs = sr / dec, n = Math.floor(mono.length / dec), x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < dec; k++) s += mono[i * dec + k]; x[i] = s / dec; }
  const w = tuneWorker();
  if (w) return new Promise(res => {
    const on = e => { if (e.data.p != null) { onProgress && onProgress(e.data.p); return; } if (e.data.done) { w.removeEventListener('message', on); res({ f0: e.data.f0, rms: e.data.rms, hopSec: e.data.hopSec }); } };
    w.addEventListener('message', on); w.postMessage({ x, fs }, [x.buffer]);
  });
  await new Promise(r => setTimeout(r, 0));
  return tuneDetectCore(x, fs);
}
function tuneNotes(fr, seg) {
  const { f0, hopSec } = fr, notes = []; let cur = null;
  const close = () => { if (cur && (cur.f1 - cur.f0) * hopSec >= 0.06) notes.push(cur); cur = null; };
  for (let f = 0; f < f0.length; f++) {
    if (!f0[f]) { close(); continue; }
    const m = tuneHz2m(f0[f]);
    if (cur) {
      const last = cur.ms.slice(-5).sort((a, b) => a - b), med = last[Math.floor(last.length / 2)];
      if (Math.abs(m - med) > 0.8) { let stay = 0; for (let k = 1; k <= 3 && f + k < f0.length; k++) if (f0[f + k] && Math.abs(tuneHz2m(f0[f + k]) - m) < 0.6) stay++; if (stay >= 2) close(); }
    }
    if (!cur) cur = { f0: f, f1: f, ms: [] };
    cur.f1 = f + 1; cur.ms.push(m);
  }
  close();
  return notes.map(n => { const s = n.ms.slice().sort((a, b) => a - b); return { seg, f0: n.f0, f1: n.f1, center: s[Math.floor(s.length / 2)], shift: 0, straight: 0, vib: 1, gain: 0, dt: 0, de: 0 }; });
}

/* ---------- the edited note, frame by frame ---------- */
function tuneDrift(n) {
  if (n._drift) return n._drift;
  const fr = TUNE.segs[n.seg].frames, L = n.f1 - n.f0, out = new Float32Array(L), half = Math.max(2, Math.round(0.075 / fr.hopSec));
  for (let i = 0; i < L; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - half); k <= Math.min(L - 1, i + half); k++) { const v = fr.f0[n.f0 + k]; if (v) { s += tuneHz2m(v); c++; } } out[i] = c ? s / c : n.center; }
  return (n._drift = out);
}
function tuneEditedMidi(n, f) {
  const v = TUNE.segs[n.seg].frames.f0[f]; if (!v) return null;
  const m = tuneHz2m(v), dr = tuneDrift(n)[f - n.f0];
  return n.center + n.shift + (dr - n.center) * (1 - n.straight) + (m - dr) * n.vib;
}
const tuneNoteT = n => { const h = TUNE.segs[n.seg].frames.hopSec; return [n.f0 * h + n.dt, n.f1 * h + n.dt + n.de]; };
const tuneSegNotes = si => TUNE.notes.filter(n => n.seg === si).sort((a, b) => a.f0 - b.f0);
const tuneEdited = n => n.shift || n.straight || n.vib !== 1 || n.gain || n.dt || n.de;

/* ---------- printing: TD-PSOLA with a time map, keeps the voice's character ---------- */
function tuneMarks(seg) {
  if (seg.marks) return seg;
  const buf = runtime.buffers[seg.src], sr = buf.sampleRate, n = seg.n, fr = seg.frames, hopS = fr.hopSec * sr;
  const mono = tuneMono(buf, seg.off, seg.secs), sm = new Float32Array(n), flat = Math.round(sr * 0.005);
  { const w = Math.max(2, Math.round(sr / 2000)); let acc = 0; for (let k = 0; k < n; k++) { acc += mono[k]; if (k >= w) acc -= mono[k - w]; sm[k] = acc; } }
  const per = i => { const f = Math.min(fr.f0.length - 1, Math.max(0, Math.floor(i / hopS))); return fr.f0[f] ? sr / fr.f0[f] : 0; };
  const marks = [], pers = []; let i = 0, prev = false;
  while (i < n) {
    const T = per(i);
    if (T) {
      let lo, hi;
      if (prev && marks.length) { const c0 = marks[marks.length - 1] + T; lo = Math.round(c0 - T * 0.2); hi = Math.round(c0 + T * 0.2); } else { lo = i; hi = Math.round(i + T); }
      lo = Math.max(0, lo); hi = Math.min(n - 1, hi);
      let best = lo, bv = -Infinity; for (let k = lo; k <= hi; k++) if (sm[k] > bv) { bv = sm[k]; best = k; }
      if (marks.length && best <= marks[marks.length - 1]) best = marks[marks.length - 1] + Math.round(T);
      if (best >= n) break;
      marks.push(best); pers.push(Math.round(T)); prev = true; i = best + Math.round(T * 0.5);
    } else { marks.push(i); pers.push(flat); i += flat; prev = false; }
  }
  Object.assign(seg, { marks: Int32Array.from(marks), pers: Int32Array.from(pers), flat, per });
  return seg;
}
// What to print for one piece: out samples [A, B) of that piece, with every edit (or an override such as a harmony)
function tuneRenderSeg(si, A, B, over) {
  const seg = tuneMarks(TUNE.segs[si]), buf = runtime.buffers[seg.src], sr = buf.sampleRate, n = seg.n, fr = seg.frames, hop = fr.hopSec;
  A = Math.max(0, A | 0); B = Math.min(n, B == null ? n : B | 0);
  const a0 = Math.floor(seg.off * sr), nf = fr.f0.length;
  const notes = tuneSegNotes(si);
  // the time map: anchors from each note's new place back to where it was sung
  const anchors = [[0, 0]];
  notes.forEach(nt => { const [n0, n1] = tuneNoteT(nt); anchors.push([n0 * sr, nt.f0 * hop * sr], [n1 * sr, nt.f1 * hop * sr]); });
  anchors.push([n, n]);
  for (let k = 1; k < anchors.length; k++) if (anchors[k][0] < anchors[k - 1][0] + 1) anchors[k][0] = anchors[k - 1][0] + 1;
  let ak = 0;
  const map = t => { while (ak < anchors.length - 2 && t > anchors[ak + 1][0]) ak++; while (ak > 0 && t < anchors[ak][0]) ak--; const [x0, y0] = anchors[ak], [x1, y1] = anchors[ak + 1]; return x1 > x0 ? y0 + (t - x0) * (y1 - y0) / (x1 - x0) : y0; };
  // per frame: pitch ratio and level
  const ratio = new Float32Array(nf).fill(1), gain = new Float32Array(nf).fill(1);
  notes.forEach(nt => {
    const sh = over ? over(nt) : 0, g = tuneDb(nt.gain || 0);
    for (let f = nt.f0; f < nt.f1; f++) { const v = fr.f0[f]; gain[f] = g; if (!v) continue; const t = tuneEditedMidi(nt, f) + sh; ratio[f] = Math.pow(2, (t - tuneHz2m(v)) / 12); }
    const ramp = Math.min(4, Math.floor((nt.f1 - nt.f0) / 3));
    for (let k = 0; k < ramp; k++) { const w = (k + 1) / (ramp + 1); [nt.f0 + k, nt.f1 - 1 - k].forEach(f => { ratio[f] = 1 + (ratio[f] - 1) * w; gain[f] = 1 + (gain[f] - 1) * w; }); }
  });
  const frameAt = s => Math.min(nf - 1, Math.max(0, Math.floor(s / (hop * sr))));
  const out = ensureAudio().ctx.createBuffer(buf.numberOfChannels, B - A, sr), norm = new Float32Array(B - A);
  const M = seg.marks, P = seg.pers;
  const nearest = s => { let lo = 0, hi = M.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (M[mid] < s) lo = mid + 1; else hi = mid; } return lo > 0 && Math.abs(M[lo - 1] - s) <= Math.abs(M[lo] - s) ? lo - 1 : lo; };
  const grains = []; let t = Math.max(0, A - 2048);
  while (t < B + 2048 && t < n) {
    const s = map(t), fi = frameAt(s), voiced = !!fr.f0[fi];
    if (voiced && M.length) { const k = nearest(s), T = P[k] === seg.flat ? Math.round(seg.per(s) || seg.flat) : P[k]; grains.push([t, M[k], T, gain[fi]]); t += Math.max(8, Math.round(T / ratio[fi])); }
    else { grains.push([t, Math.round(s), seg.flat, gain[fi]]); t += seg.flat; }
  }
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const sd = buf.getChannelData(ch), d = out.getChannelData(ch);
    for (const [to, from, L, g] of grains) for (let k = -L; k < L; k++) {
      const di = to + k - A, si = a0 + from + k;
      if (di < 0 || di >= B - A || si < a0 || si >= a0 + n) continue;
      const w = 0.5 + 0.5 * Math.cos(Math.PI * k / L);
      d[di] += sd[si] * w * g; if (ch === 0) norm[di] += w;
    }
  }
  for (let ch = 0; ch < out.numberOfChannels; ch++) { const d = out.getChannelData(ch); for (let k = 0; k < d.length; k++) if (norm[k] > 0.05) d[k] /= norm[k]; }
  return out;
}

/* ---------- finding the vocal ---------- */
function tuneAudioTracks() { return project.tracks.filter(t => !t.off && (t.clips || []).some(c => c.kind === 'audio' && (runtime.buffers[c.sample] || (c.tune && runtime.buffers[c.tune.src])))); }
function tuneVoiceScore(tr) {
  let score = /vox|vocal|voice|lead|verse|hook|chorus|adlib|sing|rap/i.test(tr.name) ? 2 : 0;
  if (tr.group && /voice|vocal/i.test(tr.group)) score += 1;
  const c = tr.clips.find(x => x.kind === 'audio' && runtime.buffers[x.sample]); if (!c) return score;
  // a quick look: a voice is one clear note at a time, with gaps between phrases
  const buf = runtime.buffers[c.sample], sr = buf.sampleRate, d = buf.getChannelData(0), step = Math.floor(sr * 0.25);
  let pitched = 0, total = 0;
  for (let p = Math.floor((c.offset || 0) * sr); p + 2048 < d.length && total < 40; p += step) {
    let e = 0; for (let i = 0; i < 1024; i++) e += d[p + i] * d[p + i]; if (e < 1e-4) continue; total++;
    let best = 0, bt = 0; for (let t = Math.floor(sr / 1000); t < Math.floor(sr / 70); t += 2) { let s = 0; for (let i = 0; i < 1024; i += 2) s += d[p + i] * d[p + i + t]; if (s > best) { best = s; bt = t; } }
    if (best / e > 0.55) pitched++;
  }
  return score + (total ? pitched / total * 3 : 0);
}
function tuneFindVocal(anchor) {
  const list = tuneAudioTracks(); if (!list.length) return showToast('Record or drop a vocal on a track first');
  const ranked = list.map(t => [t, tuneVoiceScore(t)]).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 1 || ranked[0][1] - ranked[1][1] > 1.2) return openTuneTrack(ranked[0][0]);
  const r = anchor ? anchor.getBoundingClientRect() : { left: 80, bottom: 80 };
  openCtxMenu(r.left, r.bottom + 4, ranked.slice(0, 8).map(([t]) => ({ label: 'Tune ' + t.num + ' ' + t.name, run: () => openTuneTrack(t) })));
}

/* ---------- open / close ---------- */
async function openTuneTrack(tr, onlyClip) {
  const clips = (tr.clips || []).filter(c => c.kind === 'audio' && (!onlyClip || c === onlyClip)).sort((a, b) => a.start - b.start);
  if (!clips.length) return showToast('No audio on ' + tr.name + ' yet');
  const segs = [];
  for (const c of clips) {
    const keep = c.tune && runtime.buffers[c.tune.src] ? c.tune : null, src = keep ? keep.src : c.sample, buf = runtime.buffers[src];
    if (!buf) continue;
    const secs = Math.min(apSecs(c, runtime.buffers[c.sample]), buf.duration - (keep ? keep.off : (c.offset || 0)));
    if (secs <= 0.05) continue;
    segs.push({ c, src, off: keep ? keep.off : (c.offset || 0), secs, n: Math.floor(secs * buf.sampleRate), song: tuneBarSec(c.start), keep });
  }
  if (!segs.length) return showToast('That audio is still loading');
  Object.assign(TUNE, { open: true, tr, segs, notes: [], undo: [], sel: -1, orig: false, dirty: false, zoom: 1, scroll: 0 });
  TUNE.t0 = segs[0].song; TUNE.t1 = Math.max(...segs.map(s => s.song + s.secs));
  tuneShell();
  const bar = $('tuneBusy'); bar.style.display = 'flex';
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i], buf = runtime.buffers[s.src], key = s.src + '|' + s.off.toFixed(3) + '|' + s.secs.toFixed(3);
    bar.querySelector('span').textContent = 'Finding the notes' + (segs.length > 1 ? ' in piece ' + (i + 1) + ' of ' + segs.length : '') + '...';
    let fr = await tuneCacheGet(key);
    if (!fr) { fr = await tuneDetect(tuneMono(buf, s.off, s.secs), buf.sampleRate, p => { const q = bar.querySelector('i'); if (q) q.style.width = Math.round((i + p) / segs.length * 100) + '%'; }); tuneCachePut(key, { f0: fr.f0, rms: fr.rms, hopSec: fr.hopSec }); }
    s.frames = fr;
    const ns = tuneNotes(fr, i);
    if (s.keep && s.keep.notes) s.keep.notes.forEach(e => { const n = ns.find(q => Math.abs(q.f0 - e.f0) < 3); if (n) Object.assign(n, { shift: e.shift || 0, straight: e.straight || 0, vib: e.vib == null ? 1 : e.vib, gain: e.gain || 0, dt: e.dt || 0, de: e.de || 0 }); });
    TUNE.notes.push(...ns);
  }
  if (!TUNE.open) return;
  bar.style.display = 'none';
  if (!TUNE.notes.length) showToast('No sung notes found on ' + tr.name);
  const first = segs.find(s => s.keep);
  if (first) { TUNE.key = first.keep.key || 0; TUNE.scale = first.keep.scale || 'major'; }
  else if (typeof RT !== 'undefined' && (RT.scale === 'major' || RT.scale === 'minor')) { TUNE.key = RT.key; TUNE.scale = RT.scale; }
  else tuneGuessKey();
  const cs = TUNE.notes.map(n => n.center + n.shift), lo = cs.length ? Math.min(...cs) : 55, hi = cs.length ? Math.max(...cs) : 70;
  TUNE.view = { lo: Math.floor(lo) - 4, hi: Math.ceil(hi) + 5 };
  tuneSyncBar(); tuneDraw();
}
function openTune(tr, c) { return openTuneTrack(tr, c && c.kind === 'audio' && tr.clips.filter(x => x.kind === 'audio').length > 1 ? null : c); }
function tuneGuessKey() {
  const w = new Float32Array(12); TUNE.notes.forEach(n => { w[((Math.round(n.center) % 12) + 12) % 12] += n.f1 - n.f0; });
  let best = 0, bs = -1, mode = 'major';
  for (let k = 0; k < 12; k++) for (const m of ['major', 'minor']) { const s = TUNE_SCALES[m].reduce((a, p) => a + w[(k + p) % 12], 0); if (s > bs) { bs = s; best = k; mode = m; } }
  TUNE.key = best; TUNE.scale = mode;
}
function closeTune() { tuneStop(); TUNE.open = false; document.body.classList.remove('tune-open'); const m = $('tuneModal'); if (m) m.remove(); window.removeEventListener('resize', tuneDraw); }

function tuneShell() {
  const old = $('tuneModal'); if (old) old.remove();
  const m = document.createElement('div'); m.id = 'tuneModal';
  m.innerHTML = '<div class="tn-top"><b>&#127908; Tune</b><span class="tn-name">' + esc(TUNE.tr.num + ' ' + TUNE.tr.name) + (TUNE.segs.length > 1 ? ' &bull; ' + TUNE.segs.length + ' pieces' : '') + '</span>' +
    '<button class="d3-tb" data-tn="play">&#9654; Play</button><button class="d3-tb on" data-tn="song" title="Play with the rest of the song, or the vocal on its own">With song</button><button class="d3-tb" data-tn="ab" title="Hear it as it was sung">A/B</button>' +
    '<span class="tn-sp"></span><button class="d3-tb tn-fold" data-tn="fold">Tools &#9662;</button><button class="d3-tb" data-tn="undo">&#8630;</button><button class="d3-tb" data-tn="more">More &#9662;</button>' +
    '<button class="d3-tb on" data-tn="apply">&#10003; Print</button><button class="mini-btn" data-tn="x" aria-label="Close">&#10005;</button></div>' +
    '<div class="tn-tools"><label>Key <select id="tnKey">' + TUNE_NAMES.map((n, i) => '<option value="' + i + '">' + n + '</option>').join('') + '</select></label>' +
    '<select id="tnScale"><option value="major">Major</option><option value="minor">Minor</option><option value="chromatic">Every note</option></select>' +
    '<label class="tn-sl">Snap <input type="range" id="tnSnap" min="0" max="100" value="100"><b id="tnSnapV">100%</b></label><button class="d3-tb" data-tn="snapall">Snap to key</button>' +
    '<label class="tn-sl" title="Calms the slow wander in a note">Drift <input type="range" id="tnStr" min="0" max="100" value="0"><b id="tnStrV">0%</b></label>' +
    '<label class="tn-sl" title="Keeps, tames or deepens the shake in a note">Vibrato <input type="range" id="tnVib" min="0" max="200" value="100"><b id="tnVibV">100%</b></label>' +
    '<label class="tn-sl" title="Turns the picked note up or down">Volume <input type="range" id="tnGain" min="-12" max="12" step="0.5" value="0"><b id="tnGainV">0 dB</b></label>' +
    '<span class="tn-sp"></span><button class="d3-tb" data-tn="zo">&#8722;</button><button class="d3-tb" data-tn="zi">&#43;</button></div>' +
    '<div class="tn-wrap"><canvas id="tnCv"></canvas><div class="tn-busy" id="tuneBusy"><span>Finding the notes...</span><div class="tn-prog"><i></i></div></div></div>' +
    '<div class="tn-hint">Drag a note up or down for pitch, sideways for timing, its right edge for length &bull; Shift for fine steps &bull; double-click to split &bull; the sliders work on the picked note, or on every note when none is picked</div>';
  document.body.appendChild(m); document.body.classList.add('tune-open');
  m.addEventListener('click', tuneClick);
  $('tnKey').onchange = e => { TUNE.key = +e.target.value; tuneDraw(); };
  $('tnScale').onchange = e => { TUNE.scale = e.target.value; tuneDraw(); };
  $('tnSnap').oninput = e => { $('tnSnapV').textContent = e.target.value + '%'; };
  const slider = (id, key, fmt, scale) => {
    const el = $(id); el.oninput = () => {
      const v = +el.value * scale; $(id + 'V').textContent = fmt(+el.value);
      if (!TUNE.sliding) { tunePush(); TUNE.sliding = true; }
      (TUNE.sel >= 0 ? [TUNE.notes[TUNE.sel]] : TUNE.notes).forEach(n => { n[key] = v; }); TUNE.dirty = true; tuneDraw();
    };
    el.onchange = () => { TUNE.sliding = false; };
  };
  slider('tnStr', 'straight', v => v + '%', 0.01); slider('tnVib', 'vib', v => v + '%', 0.01); slider('tnGain', 'gain', v => (v > 0 ? '+' : '') + v + ' dB', 1);
  const cv = $('tnCv');
  cv.addEventListener('pointerdown', tuneDown); cv.addEventListener('pointermove', tuneMove); cv.addEventListener('pointerup', tuneUp); cv.addEventListener('pointercancel', tuneUp);
  cv.addEventListener('dblclick', tuneSplit);
  cv.addEventListener('wheel', ev => {
    ev.preventDefault();
    if (ev.ctrlKey) { tuneZoom(ev.deltaY < 0 ? 1.25 : 0.8, ev.clientX); return; }
    if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) { const g = tuneGeom(); TUNE.scroll = Math.max(0, Math.min(TUNE.t1 - TUNE.t0, TUNE.scroll + (ev.deltaX || ev.deltaY) / g.pxs)); }
    else { const k = ev.deltaY > 0 ? -1 : 1; TUNE.view.lo += k; TUNE.view.hi += k; }
    tuneDraw();
  }, { passive: false });
  if (!$('tuneCss')) {
    const s = document.createElement('style'); s.id = 'tuneCss';
    s.textContent = '#tuneModal{position:fixed;inset:0;z-index:9000;background:var(--bg-app);display:flex;flex-direction:column;color:var(--text-primary)}' +
      '.tn-top,.tn-tools{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--border);flex-wrap:wrap}.tn-top{background:var(--bg-panel)}.tn-name{color:var(--text-secondary);font-size:12px;max-width:30vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tn-sp{flex:1}.tn-fold{display:none}' +
      '.tn-tools{font-size:12px;color:var(--text-secondary)}.tn-tools select{background:var(--bg-input);color:var(--text-primary);border:1px solid var(--border);border-radius:8px;padding:5px 8px;font:inherit}.tn-sl{display:flex;align-items:center;gap:6px}' +
      '.tn-sl input{width:96px;height:18px;background:transparent}.tn-sl input::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:var(--border)}.tn-sl input::-webkit-slider-thumb{margin-top:-5px;width:14px;height:14px}.tn-sl input::-moz-range-track{height:4px;border-radius:2px;background:var(--border)}.tn-sl b{min-width:40px;color:var(--fm-lime)}' +
      '.tn-wrap{position:relative;flex:1;min-height:0}#tnCv{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab}' +
      '.tn-busy{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(0,0,0,.45)}.tn-prog{width:220px;height:6px;border-radius:3px;background:var(--border);overflow:hidden}.tn-prog i{display:block;height:100%;width:0;background:var(--fm-lime)}' +
      'body.tune-open .d3-offer,body.tune-open #d3Offer{display:none!important}' +
      '.tn-hint{padding:6px 12px;font-size:11px;color:var(--text-muted);border-top:1px solid var(--border)}' +
      '@media (max-width:760px){.tn-fold{display:inline-flex}.tn-tools{display:none}#tuneModal.tools .tn-tools{display:flex}.tn-sl input{width:90px}.tn-hint{display:none}.tn-top .tn-name{display:none}.tn-top{gap:6px;padding:6px 8px}}';
    document.head.appendChild(s);
  }
  window.addEventListener('resize', tuneDraw);
}
function tuneSyncBar() { const k = $('tnKey'), s = $('tnScale'); if (k) k.value = TUNE.key; if (s) s.value = TUNE.scale; tuneSyncSliders(); }
function tuneSyncSliders() {
  const n = TUNE.sel >= 0 ? TUNE.notes[TUNE.sel] : TUNE.notes[0]; if (!n || !$('tnStr')) return;
  [['tnStr', Math.round(n.straight * 100), v => v + '%'], ['tnVib', Math.round(n.vib * 100), v => v + '%'], ['tnGain', n.gain, v => (v > 0 ? '+' : '') + v + ' dB']].forEach(([id, v, f]) => { $(id).value = v; $(id + 'V').textContent = f(v); });
}

/* ---------- drawing ---------- */
function tuneGeom() {
  const cv = $('tnCv'); if (!cv) return null;
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const keyW = 46, rulerH = 18, W = r.width, H = r.height, span = TUNE.view.hi - TUNE.view.lo;
  const pxs = Math.max(10, (W - keyW - 10) / Math.max(0.5, TUNE.t1 - TUNE.t0)) * TUNE.zoom, rowH = (H - rulerH) / span;
  return { cv, dpr, keyW, rulerH, W, H, rowH, pxs, x: s => keyW + (s - TUNE.t0 - TUNE.scroll) * pxs, y: m => H - (m - TUNE.view.lo) * rowH, s: px => (px - keyW) / pxs + TUNE.scroll + TUNE.t0 };
}
function tuneScaleArr() { return TUNE_SCALES[TUNE.scale] || TUNE_SCALES.chromatic; }
function tuneInKey(m) { return tuneScaleArr().includes((((Math.round(m) - TUNE.key) % 12) + 12) % 12); }
function tuneDraw() {
  const g = tuneGeom(); if (!g || !TUNE.segs.length) return;
  const ctx = g.cv.getContext('2d'), lime = getComputedStyle(document.documentElement).getPropertyValue('--fm-lime').trim() || '#A78BFA';
  ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0); ctx.clearRect(0, 0, g.W, g.H);
  const coarse = matchMedia('(pointer: coarse)').matches;
  for (let m = Math.floor(TUNE.view.lo); m <= TUNE.view.hi; m++) {
    const y = g.y(m + 1), pc = ((m % 12) + 12) % 12, black = [1, 3, 6, 8, 10].includes(pc);
    if (y > g.H || y + g.rowH < g.rulerH) continue;
    ctx.fillStyle = tuneInKey(m) ? (black ? 'rgba(127,127,127,0.10)' : 'rgba(127,127,127,0.05)') : 'rgba(0,0,0,0.18)';
    ctx.fillRect(g.keyW, y, g.W - g.keyW, g.rowH);
    ctx.fillStyle = black ? '#1b1d21' : '#d9dde3'; ctx.fillRect(0, y, g.keyW - 2, g.rowH - 1);
    if (pc === 0 || g.rowH > 13) { ctx.fillStyle = black ? '#cfd3d8' : '#2a2d33'; ctx.font = Math.min(11, g.rowH - 2) + 'px Inter, sans-serif'; ctx.fillText(TUNE_NAMES[pc] + (Math.floor(m / 12) - 1), 4, y + g.rowH - 3); }
  }
  // bars and beats from the song
  ctx.save(); ctx.beginPath(); ctx.rect(g.keyW, 0, g.W - g.keyW, g.H); ctx.clip();
  const b0 = Math.floor(tuneSecBar(Math.max(0, g.s(g.keyW)))), b1 = Math.ceil(tuneSecBar(g.s(g.W))) + 1, beats = project.beats || 4;
  for (let b = b0; b <= b1; b++) for (let q = 0; q < beats; q++) {
    const x = g.x(tuneBarSec(b) + (tuneBarSec(b + 1) - tuneBarSec(b)) * q / beats);
    if (q && (tuneBarSec(b + 1) - tuneBarSec(b)) / beats * g.pxs < 10) continue;
    ctx.fillStyle = q ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.14)'; ctx.fillRect(x, g.rulerH, 1, g.H);
    if (!q) { ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '10px Inter, sans-serif'; ctx.fillText(String(b + 1), x + 3, 12); }
  }
  // each piece: its place, its loudness, its notes
  const sel = TUNE.notes[TUNE.sel];
  TUNE.segs.forEach((s, si) => {
    const xs = g.x(s.song), xe = g.x(s.song + s.secs);
    ctx.fillStyle = 'rgba(167,139,250,0.06)'; ctx.fillRect(xs, g.rulerH, xe - xs, g.H);
    ctx.fillStyle = 'rgba(167,139,250,0.5)'; ctx.fillRect(xs, g.rulerH - 3, xe - xs, 3);
    if (!s.frames) return;
    const { rms, hopSec } = s.frames; let pk = 1e-6; for (let i = 0; i < rms.length; i++) pk = Math.max(pk, rms[i]);
    ctx.fillStyle = 'rgba(127,127,127,0.16)';
    for (let f = 0; f < rms.length; f += 2) { const x = g.x(s.song + f * hopSec); if (x < g.keyW - 4 || x > g.W) continue; const h = rms[f] / pk * g.H * 0.2; ctx.fillRect(x, g.H - h, Math.max(1, 2 * hopSec * g.pxs), h); }
  });
  TUNE.notes.forEach((n, i) => {
    const s = TUNE.segs[n.seg], [t0, t1] = tuneNoteT(n), x0 = g.x(s.song + t0), x1 = g.x(s.song + t1); if (x1 < g.keyW || x0 > g.W) return;
    const m = n.center + n.shift, on = n === sel, ok = Math.abs(m - Math.round(m)) < 0.08 && tuneInKey(m);
    const h = Math.max(coarse ? 18 : 9, g.rowH * 0.9), y = g.y(m + 1) + (g.rowH - h) / 2;
    ctx.globalAlpha = 0.45 + 0.55 * Math.min(1, tuneDb(n.gain) / 1.5);
    ctx.fillStyle = on ? lime : ok ? 'rgba(167,139,250,0.6)' : 'rgba(255,190,60,0.6)';
    ctx.strokeStyle = on ? '#fff' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = on ? 2 : 1;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x0, y, Math.max(4, x1 - x0), h, Math.min(8, h / 2)); else ctx.rect(x0, y, Math.max(4, x1 - x0), h); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 1;
    if (on) { ctx.fillStyle = '#fff'; ctx.fillRect(x1 - 3, y + 3, 2, h - 6); }
    // pitch lines: grey as sung, white as it will sound
    const fr = s.frames, sc = (t1 - t0) / ((n.f1 - n.f0) * fr.hopSec || 1);
    [[false, 'rgba(255,255,255,0.25)', 1], [true, on ? '#fff' : 'rgba(255,255,255,0.85)', 1.5]].forEach(([edited, col, lw]) => {
      ctx.beginPath(); let first = true; ctx.strokeStyle = col; ctx.lineWidth = lw;
      for (let f = n.f0; f < n.f1; f++) {
        const v = fr.f0[f]; if (!v) { first = true; continue; }
        const px = edited ? g.x(s.song + t0 + (f - n.f0) * fr.hopSec * sc) : g.x(s.song + f * fr.hopSec), mm = edited ? tuneEditedMidi(n, f) : tuneHz2m(v), py = g.y(mm + 0.5);
        first ? ctx.moveTo(px, py) : ctx.lineTo(px, py); first = false;
      }
      ctx.stroke();
    });
  });
  if (TUNE.player) { const x = g.x(TUNE.playPos || 0); ctx.fillStyle = '#fff'; ctx.fillRect(x, 0, 2, g.H); }
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(g.keyW, 0, g.W - g.keyW, g.rulerH);
}

/* ---------- editing ---------- */
function tunePush() { TUNE.undo.push(JSON.stringify(TUNE.notes.map(n => ({ ...n, _drift: undefined })))); if (TUNE.undo.length > 80) TUNE.undo.shift(); }
function tunePop() { const s = TUNE.undo.pop(); if (!s) return; TUNE.notes = JSON.parse(s); TUNE.dirty = true; tuneSyncSliders(); tuneDraw(); }
function tuneHit(ev) {
  const g = tuneGeom(), r = g.cv.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top, coarse = matchMedia('(pointer: coarse)').matches, pad = coarse ? 10 : 4;
  for (let i = TUNE.notes.length - 1; i >= 0; i--) {
    const n = TUNE.notes[i], s = TUNE.segs[n.seg], [t0, t1] = tuneNoteT(n), x0 = g.x(s.song + t0), x1 = g.x(s.song + t1), y = g.y(n.center + n.shift + 1);
    if (px >= x0 - pad && px <= x1 + pad && py >= y - pad && py <= y + g.rowH + pad) return { i, px, py, g, edge: px > x1 - (coarse ? 14 : 7) && x1 - x0 > 16 };
  }
  return { i: -1, px, py, g };
}
const TUNE_PTRS = new Map();
function tuneDown(ev) {
  if (!TUNE.notes.length && !TUNE.segs.length) return;
  ev.target.setPointerCapture(ev.pointerId); TUNE_PTRS.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (TUNE_PTRS.size === 2) { const [a, b] = [...TUNE_PTRS.values()]; TUNE.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: TUNE.zoom, mid: (a.x + b.x) / 2 }; TUNE.drag = null; return; }
  const h = tuneHit(ev); TUNE.sel = h.i; const n = TUNE.notes[h.i];
  if (n) { tunePush(); TUNE.drag = { kind: h.edge ? 'len' : 'note', axis: h.edge ? 'x' : null, x: ev.clientX, y: ev.clientY, shift: n.shift, dt: n.dt, de: n.de, g: h.g, last: Math.round(n.center + n.shift), moved: false }; tuneSyncSliders(); if (navigator.vibrate) navigator.vibrate(8); }
  else TUNE.drag = { kind: 'pan', x: ev.clientX, y: ev.clientY, scroll: TUNE.scroll, lo: TUNE.view.lo, g: h.g };
  tuneDraw();
}
function tuneLimits(n) {
  const list = tuneSegNotes(n.seg), i = list.indexOf(n), prev = list[i - 1], next = list[i + 1], seg = TUNE.segs[n.seg];
  return { lo: prev ? tuneNoteT(prev)[1] + 0.01 : 0, hi: next ? tuneNoteT(next)[0] - 0.01 : seg.secs };
}
function tuneMove(ev) {
  if (TUNE_PTRS.has(ev.pointerId)) TUNE_PTRS.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (TUNE.pinch && TUNE_PTRS.size === 2) { const [a, b] = [...TUNE_PTRS.values()], d = Math.hypot(a.x - b.x, a.y - b.y); tuneZoom(TUNE.pinch.zoom * d / TUNE.pinch.d / TUNE.zoom, TUNE.pinch.mid); return; }
  const d = TUNE.drag; if (!d) return;
  const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
  if (d.kind === 'pan') {
    const span = TUNE.view.hi - TUNE.view.lo; TUNE.view.lo = Math.round(d.lo + dy / d.g.rowH); TUNE.view.hi = TUNE.view.lo + span;
    TUNE.scroll = Math.max(0, Math.min(Math.max(0, TUNE.t1 - TUNE.t0 - 0.5), d.scroll - dx / d.g.pxs));
    return tuneDraw();
  }
  if (!d.axis) { if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return; d.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x'; }
  const n = TUNE.notes[TUNE.sel], h = TUNE.segs[n.seg].frames.hopSec, base0 = n.f0 * h, base1 = n.f1 * h;
  d.moved = true; TUNE.dirty = true;
  if (d.kind === 'len') { const L = tuneLimits(n); n.de = Math.max(0.05 - (base1 - base0), Math.min(L.hi - (base1 + n.dt), d.de + dx / d.g.pxs)); }
  else if (d.axis === 'y') {
    let target = n.center + d.shift - dy / d.g.rowH; if (!ev.shiftKey) target = Math.round(target);
    n.shift = target - n.center;
    const r = Math.round(target); if (r !== d.last) { d.last = r; tunePreviewNote(n); }
  } else {
    const L = tuneLimits(n); let dt = d.dt + dx / d.g.pxs;
    if (!ev.shiftKey && !ev.altKey) { const s = TUNE.segs[n.seg], at = s.song + base0 + dt, bar = tuneSecBar(at), sixteenth = (tuneBarSec(Math.floor(bar) + 1) - tuneBarSec(Math.floor(bar))) / ((project.beats || 4) * 4), snap = tuneBarSec(Math.floor(bar)) + Math.round((at - tuneBarSec(Math.floor(bar))) / sixteenth) * sixteenth; if (Math.abs(snap - at) < sixteenth * 0.3) dt += snap - at; }
    n.dt = Math.max(L.lo - base0, Math.min(L.hi - (base1 + n.de), dt));
  }
  tuneDraw();
}
function tuneUp(ev) {
  TUNE_PTRS.delete(ev.pointerId); if (TUNE_PTRS.size < 2) TUNE.pinch = null;
  const d = TUNE.drag; if (d && d.kind !== 'pan' && !d.moved) TUNE.undo.pop();
  TUNE.drag = null;
}
function tuneZoom(f, cx) {
  const g = tuneGeom(); if (!g) return;
  const at = cx != null ? g.s(cx - g.cv.getBoundingClientRect().left) : g.s((g.W + g.keyW) / 2);
  TUNE.zoom = Math.max(1, Math.min(40, TUNE.zoom * f));
  const g2 = tuneGeom(), px = cx != null ? cx - g.cv.getBoundingClientRect().left : (g.W + g.keyW) / 2;
  TUNE.scroll = Math.max(0, at - TUNE.t0 - (px - g2.keyW) / g2.pxs);
  if (TUNE.zoom === 1) TUNE.scroll = 0;
  tuneDraw();
}
function tuneSplit(ev) {
  const h = tuneHit(ev); if (h.i < 0) return;
  const n = TUNE.notes[h.i], s = TUNE.segs[n.seg], fr = s.frames, [t0, t1] = tuneNoteT(n);
  const frac = (h.g.s(h.px) - s.song - t0) / (t1 - t0), f = Math.round(n.f0 + frac * (n.f1 - n.f0));
  if (f - n.f0 < 4 || n.f1 - f < 4) return;
  tunePush();
  const med = (a, b) => { const v = []; for (let k = a; k < b; k++) if (fr.f0[k]) v.push(tuneHz2m(fr.f0[k])); v.sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : n.center; };
  const target = n.center + n.shift, b = Object.assign({}, n, { f0: f, center: med(f, n.f1), _drift: null }); b.shift = Math.round(target) - b.center + (target - Math.round(target));
  n.f1 = f; n.center = med(n.f0, f); n.shift = target - n.center; n.de = 0; b.dt = n.dt; n._drift = null;
  TUNE.notes.splice(h.i + 1, 0, b); TUNE.dirty = true; tuneDraw();
}
function tuneSnapAll() {
  tunePush(); const amt = +$('tnSnap').value / 100;
  (TUNE.sel >= 0 ? [TUNE.notes[TUNE.sel]] : TUNE.notes).forEach(n => {
    let best = Math.round(n.center), bd = 99;
    for (let m = Math.floor(n.center) - 2; m <= Math.ceil(n.center) + 2; m++) if (tuneInKey(m) && Math.abs(m - n.center) < bd) { bd = Math.abs(m - n.center); best = m; }
    n.shift = (best - n.center) * amt;
  });
  TUNE.dirty = true; tuneDraw(); showToast(TUNE.sel >= 0 ? 'Note snapped to the key' : 'Every note snapped to ' + TUNE_NAMES[TUNE.key] + (TUNE.scale === 'chromatic' ? '' : ' ' + TUNE.scale));
}

/* ---------- listening ---------- */
function tuneStop() {
  if (TUNE.player) { try { TUNE.player.stop(); } catch (e) {} TUNE.player = null; }
  if (TUNE.songOn) { TUNE.songOn = false; try { stopTransport(); } catch (e) {} TUNE.preview = null; }
  cancelAnimationFrame(TUNE.raf); TUNE.playPos = null;
  const b = document.querySelector('[data-tn="play"]'); if (b) b.innerHTML = '&#9654; Play'; tuneDraw();
}
function tuneSegBuffer(si, original) {
  const s = TUNE.segs[si], b = runtime.buffers[s.src], a = Math.floor(s.off * b.sampleRate);
  if (original || !TUNE.notes.some(n => n.seg === si && tuneEdited(n))) { const o = ensureAudio().ctx.createBuffer(b.numberOfChannels, s.n, b.sampleRate); for (let c = 0; c < b.numberOfChannels; c++) o.getChannelData(c).set(b.getChannelData(c).subarray(a, a + s.n)); return o; }
  return tuneRenderSeg(si, 0, s.n);
}
function tunePlay() {
  if (TUNE.player || TUNE.songOn) return tuneStop();
  const ctx = ensureAudio().ctx; if (ctx.state === 'suspended') ctx.resume();
  const sel = TUNE.notes[TUNE.sel], from = sel ? Math.max(TUNE.t0, TUNE.segs[sel.seg].song + tuneNoteT(sel)[0] - 1) : TUNE.t0;
  const bufs = TUNE.segs.map((s, i) => tuneSegBuffer(i, TUNE.orig));
  const b = document.querySelector('[data-tn="play"]'); if (b) b.innerHTML = '&#9632; Stop';
  if (TUNE.withSong) {
    // the song plays as normal, with this track's pieces swapped for what Tune will print
    TUNE.preview = new Map(TUNE.segs.map((s, i) => [s.c, bufs[i]]));
    const bar = Math.floor(tuneSecBar(from)); state.cursorBar = bar;
    const t0 = ctx.currentTime + 0.06; TUNE.songOn = true; startTransport('song');
    const base = tuneBarSec(bar);
    const tick = () => { if (!TUNE.songOn) return; if (!state.isPlaying) return tuneStop(); TUNE.playPos = base + (ctx.currentTime - t0); tuneDraw(); TUNE.raf = requestAnimationFrame(tick); };
    tick(); return;
  }
  // the vocal alone
  const merged = ctx.createGain(); merged.connect(ctx.destination); const t0 = ctx.currentTime + 0.05;
  let last = null;
  TUNE.segs.forEach((s, i) => {
    const end = s.song + s.secs; if (end <= from) return;
    const src = ctx.createBufferSource(); src.buffer = bufs[i]; src.connect(merged);
    const lead = Math.max(0, s.song - from), off = Math.max(0, from - s.song); src.start(t0 + lead, off); last = src;
  });
  if (!last) return tuneStop();
  TUNE.player = { stop: () => merged.disconnect() }; last.onended = () => { if (TUNE.player) tuneStop(); };
  const tick = () => { if (!TUNE.player) return; TUNE.playPos = from + ctx.currentTime - t0; tuneDraw(); TUNE.raf = requestAnimationFrame(tick); };
  tick();
}
// while dragging a note up or down, hear just that note at its new pitch
function tunePreviewNote(n) {
  const now = performance.now(); if (now - TUNE.prevAt < 140 || TUNE.songOn || TUNE.player) return; TUNE.prevAt = now;
  const s = TUNE.segs[n.seg], sr = runtime.buffers[s.src].sampleRate, [t0, t1] = tuneNoteT(n);
  const buf = tuneRenderSeg(n.seg, Math.floor(t0 * sr), Math.min(Math.floor((t0 + Math.min(0.9, t1 - t0)) * sr), s.n));
  const ctx = ensureAudio().ctx, src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = buf; src.connect(g).connect(ctx.destination);
  g.gain.setValueAtTime(0.9, ctx.currentTime); g.gain.setTargetAtTime(0, ctx.currentTime + buf.duration - 0.06, 0.02);
  if (TUNE.nudge) try { TUNE.nudge.stop(); } catch (e) {}
  TUNE.nudge = src; src.start();
}

/* ---------- printing into the same clips on the same channel ---------- */
function tunePrint() {
  tuneStop();
  commit();
  let printed = 0;
  TUNE.segs.forEach((s, si) => {
    const c = s.c, mine = TUNE.notes.filter(n => n.seg === si);
    if (!mine.some(tuneEdited)) { if (c.tune) { c.sample = c.tune.src; c.offset = c.tune.off; delete c.tune; } return; }
    const out = tuneRenderSeg(si, 0, s.n), meta = project.samples[s.src] || {}, id = uid('s');
    runtime.buffers[id] = out; runtime.blobs[id] = encodeWav24(out); runtime.peaks[id] = computePeaks(out);
    project.samples[id] = { name: (meta.name || 'Audio').replace(/ \(tuned\)$/, '') + ' (tuned)', dur: out.duration, path: null, type: 'audio/wav', tuneOf: s.src };
    const notes = []; mine.forEach(n => { if (tuneEdited(n)) notes.push({ f0: n.f0, shift: +n.shift.toFixed(3), straight: +n.straight.toFixed(2), vib: +n.vib.toFixed(2), gain: n.gain, dt: +n.dt.toFixed(3), de: +n.de.toFixed(3) }); });
    c.tune = { src: s.src, off: s.off, key: TUNE.key, scale: TUNE.scale, notes };
    c.sample = id; c.offset = 0; printed++;
  });
  TUNE.dirty = false;
  renderPlaylist(); if (isPanelOpen('audioPanel')) renderAudioPanel(); markDirty();
  closeTune(); showToast(printed ? 'Tuned ' + printed + ' piece' + (printed > 1 ? 's' : '') + ' on ' + TUNE.tr.name + '. Open Tune again any time to change it.' : 'Back to the take as sung');
}
function tuneResetTrack(tr) {
  let n = 0; commit();
  tr.clips.forEach(c => { if (c.tune) { c.sample = c.tune.src; c.offset = c.tune.off; delete c.tune; n++; } });
  renderPlaylist(); if (isPanelOpen('audioPanel')) renderAudioPanel(); markDirty(); return n;
}

/* ---------- melody to the piano roll, and a harmony line ---------- */
function tuneToMidi() {
  const notes = TUNE.notes.map(n => { const s = TUNE.segs[n.seg], [t0, t1] = tuneNoteT(n); return { a: s.song + t0, b: s.song + t1, p: Math.round(n.center + n.shift) }; }).sort((x, y) => x.a - y.a);
  if (!notes.length) return showToast('No notes to send');
  const spb = stepsPerBar(), startBar = Math.floor(tuneSecBar(notes[0].a)), endBar = Math.ceil(tuneSecBar(notes[notes.length - 1].b)), bars = Math.max(1, endBar - startBar);
  const step = s => Math.round((tuneSecBar(s) - startBar) * spb);
  commit();
  const tr = newTrack({ name: (TUNE.tr.name + ' melody').slice(0, 24), group: 'Instruments', type: 'synth', sound: null, color: TUNE.tr.color, synth: Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']), vol: 0.7, bars,
    clips: [{ start: startBar, len: bars, kind: 'pattern', offset: 0 }], notes: notes.map(n => ({ s: step(n.a), l: Math.max(1, step(n.b) - step(n.a)), p: n.p, v: 0.75 })) });
  project.tracks.splice(project.tracks.indexOf(TUNE.tr) + 1, 0, tr); renumber();
  if (live) buildStrip(live.e, tr);
  renderAll(); markDirty(); showToast('Melody sent to ' + tr.name + ' in the piano roll');
}
function tuneHarmony(degrees) {
  const sc = tuneScaleArr(), label = degrees === 2 ? 'third' : degrees === 4 ? 'fifth' : 'sixth';
  const over = n => {
    const m = Math.round(n.center + n.shift), rel = (((m - TUNE.key) % 12) + 12) % 12;
    let idx = sc.indexOf(rel); if (idx < 0) { idx = sc.findIndex(v => v > rel); if (idx < 0) idx = 0; }
    const j = idx + degrees, up = sc[j % sc.length] + 12 * Math.floor(j / sc.length);
    return (up - sc[idx]) + (sc[idx] - rel);
  };
  tuneStop(); commit();
  const tr = newTrack({ name: (TUNE.tr.name + ' harmony').slice(0, 24), type: 'audio', group: 'Voice', sound: null, color: TUNE.tr.color, vol: 0.55, pan: 0 });
  TUNE.segs.forEach((s, si) => {
    const out = tuneRenderSeg(si, 0, s.n, over), id = uid('s');
    runtime.buffers[id] = out; runtime.blobs[id] = encodeWav24(out); runtime.peaks[id] = computePeaks(out);
    project.samples[id] = { name: ((project.samples[s.src] || {}).name || 'Vocal') + ' (' + label + ' up)', dur: out.duration, path: null, type: 'audio/wav' };
    tr.clips.push({ start: s.c.start, len: s.c.len, kind: 'audio', sample: id, offset: 0, gain: 1 });
  });
  project.tracks.splice(project.tracks.indexOf(TUNE.tr) + 1, 0, tr); renumber();
  if (live) buildStrip(live.e, tr);
  renderAll(); markDirty(); showToast('Harmony a ' + label + ' up on ' + tr.name + '. Open Tune on it to fix any note by hand.');
}

function tuneClick(ev) {
  const b = ev.target.closest('[data-tn]'); if (!b) return;
  const a = b.dataset.tn;
  if (a === 'x') { if (TUNE.dirty && !confirm('Close without printing your changes?')) return; return closeTune(); }
  if (a === 'play') return tunePlay();
  if (a === 'song') { TUNE.withSong = !TUNE.withSong; b.classList.toggle('on', TUNE.withSong); b.textContent = TUNE.withSong ? 'With song' : 'Vocal only'; if (TUNE.player || TUNE.songOn) { tuneStop(); tunePlay(); } return; }
  if (a === 'ab') { TUNE.orig = !TUNE.orig; b.classList.toggle('on', TUNE.orig); b.textContent = TUNE.orig ? 'A/B: as sung' : 'A/B'; if (TUNE.player || TUNE.songOn) { tuneStop(); tunePlay(); } return; }
  if (a === 'fold') { $('tuneModal').classList.toggle('tools'); return requestAnimationFrame(tuneDraw); }
  if (a === 'undo') return tunePop();
  if (a === 'snapall') return tuneSnapAll();
  if (a === 'apply') return tunePrint();
  if (a === 'zi' || a === 'zo') return tuneZoom(a === 'zi' ? 1.6 : 1 / 1.6);
  if (a === 'more') {
    const r = b.getBoundingClientRect();
    openCtxMenu(r.left, r.bottom + 4, [
      { label: 'Send the melody to the piano roll', run: tuneToMidi },
      { label: 'Harmony: a third up', run: () => tuneHarmony(2) },
      { label: 'Harmony: a fifth up', run: () => tuneHarmony(4) },
      { label: 'Harmony: a sixth up', run: () => tuneHarmony(5) },
      { sep: true },
      { label: 'Reset every note', run: () => { tunePush(); TUNE.notes.forEach(n => Object.assign(n, { shift: 0, straight: 0, vib: 1, gain: 0, dt: 0, de: 0 })); TUNE.dirty = true; tuneSyncSliders(); tuneDraw(); } },
      { label: 'Pick no note (sliders change every note)', run: () => { TUNE.sel = -1; tuneDraw(); } }
    ]);
  }
}

/* ---------- ways in ---------- */
function wireTune() {
  // the song plays Tune's version of this track while Tune is listening with the song
  const _sac = window.scheduleAudioClips;
  window.scheduleAudioClips = function (e, tr, ...rest) {
    if (!TUNE.preview || tr !== TUNE.tr) return _sac.call(this, e, tr, ...rest);
    const swaps = [];
    tr.clips.forEach(c => { const b = TUNE.preview.get(c); if (!b) return; const id = '__tune_' + tr.clips.indexOf(c); runtime.buffers[id] = b; swaps.push([c, c.sample, c.offset]); c.sample = id; c.offset = 0; });
    try { return _sac.call(this, e, tr, ...rest); } finally { swaps.forEach(([c, s, o]) => { c.sample = s; c.offset = o; }); }
  };
  // Audio panel: Tune the notes (this track), Back to as sung
  const _r = window.renderAudioPanel;
  window.renderAudioPanel = function () {
    const out = _r.apply(this, arguments);
    try {
      const sel = state.selClip, tr = (sel && trackById(sel.trackId)) || (typeof AX !== 'undefined' && AX.trackId && trackById(AX.trackId));
      const host = document.querySelector('#audioPanel [data-ax="p1"]') ? document.querySelector('#audioPanel [data-ax="p1"]').closest('.ap-row').parentElement : document.querySelector('#audioPanel [data-ax="mono"]') ? document.querySelector('#audioPanel [data-ax="mono"]').closest('.ap-row').parentElement : null;
      if (host && tr && !host.querySelector('[data-tn-open]')) {
        const row = document.createElement('div'); row.className = 'ap-row';
        row.innerHTML = '<button class="action-btn" data-tn-open title="Every vocal piece on this track, as notes you can move">&#127908; Tune this track</button>' + (tr.clips.some(c => c.tune) ? '<button class="mini-btn" data-tn-off>Back to as sung</button>' : '');
        host.appendChild(row);
      }
    } catch (e) {}
    return out;
  };
  // track menu and the mixer strip's name menu
  const addItem = (tr) => { const m = $('trackMenu'); if (!m || !tr || !tr.clips.some(c => c.kind === 'audio') || m.querySelector('[data-tn-menu]')) return; const b = document.createElement('button'); b.dataset.tnMenu = '1'; b.innerHTML = '&#127908; Tune this track'; b.onclick = ev => { ev.stopPropagation(); m.remove(); openTuneTrack(tr); }; m.insertBefore(b, m.firstChild); };
  if (typeof openTrackMenu === 'function') { const _tm = window.openTrackMenu; window.openTrackMenu = function (tr) { const r = _tm.apply(this, arguments); addItem(tr); return r; }; }
  if (typeof chpMenu === 'function') { const _cm = window.chpMenu; window.chpMenu = function (tr) { const r = _cm.apply(this, arguments); addItem(tr); return r; }; }
  // a Tune button on the playlist bar finds the vocal
  if (typeof d3Tools === 'function') {
    const _t = window.d3Tools;
    window.d3Tools = function () {
      const r = _t.apply(this, arguments), bar = $('d3Ctx');
      if (bar && !bar.querySelector('.d3-tune')) bar.insertAdjacentHTML('beforeend', '<button class="d3-tb d3-tune d3-mod" title="Find the vocal and tune it">&#127908; Tune</button>');
      return r;
    };
    try { d3Tools(); } catch (e) {}
  }
  document.addEventListener('click', ev => {
    const t = ev.target.closest('.d3-tune'); if (t) { ev.stopPropagation(); return tuneFindVocal(t); }
    const o = ev.target.closest('[data-tn-open],[data-tn-off]'); if (!o) return;
    ev.stopPropagation();
    const sel = state.selClip, tr = (sel && trackById(sel.trackId)) || (typeof AX !== 'undefined' && AX.trackId && trackById(AX.trackId)); if (!tr) return;
    if (o.hasAttribute('data-tn-off')) { if (tuneResetTrack(tr)) showToast('Back to the takes as sung'); return; }
    openTuneTrack(tr);
  }, true);
  document.addEventListener('keydown', ev => {
    if (!TUNE.open || ev.target.closest('input,select,textarea')) return;
    if (ev.key === 'Escape') { ev.preventDefault(); if (!TUNE.dirty || confirm('Close without printing your changes?')) closeTune(); }
    else if (ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); tunePlay(); }
    else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.stopPropagation(); tunePop(); }
    else if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && TUNE.sel >= 0) { ev.preventDefault(); ev.stopPropagation(); tunePush(); const n = TUNE.notes[TUNE.sel]; n.shift += (ev.key === 'ArrowUp' ? 1 : -1) * (ev.shiftKey ? 0.1 : 1); TUNE.dirty = true; tunePreviewNote(n); tuneDraw(); }
    else if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && TUNE.sel >= 0) { ev.preventDefault(); ev.stopPropagation(); tunePush(); const n = TUNE.notes[TUNE.sel], L = tuneLimits(n), h = TUNE.segs[n.seg].frames.hopSec; n.dt = Math.max(L.lo - n.f0 * h, Math.min(L.hi - (n.f1 * h + n.de), n.dt + (ev.key === 'ArrowRight' ? 1 : -1) * (ev.shiftKey ? 0.005 : 0.03))); TUNE.dirty = true; tuneDraw(); }
  }, true);
}
