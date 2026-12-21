/* FM Studio: time-stretch that keeps the pitch (WSOLA).
   Stretch mode (the Stretch button by Snap, or hold Shift while you drag a clip's right edge)
   makes the audio itself longer or shorter instead of trimming it.
   Loops with a tempo in their name ("Creeping - 143bpm") are matched to your project tempo
   when they land in the playlist. Every stretch starts from the original audio, so stretching
   again never stacks up quality loss. */
'use strict';

/* ratio > 1 makes it longer (slower), < 1 shorter (faster). Same pitch either way. */
function stretchBuffer(buf, ratio) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
  const N = sr > 60000 ? 4096 : 2048, Hs = N / 2, Ha = Hs / ratio, tol = N / 4;
  const outLen = Math.max(N, Math.round(n * ratio));
  const ctx = ensureAudio().ctx;
  const out = ctx.createBuffer(ch, outLen, sr);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  const ins = [], outs = [];
  for (let c = 0; c < ch; c++) { ins.push(buf.getChannelData(c)); outs.push(out.getChannelData(c)); }
  // A mono copy, used only to find where each grain lines up best.
  const mono = new Float32Array(n); for (let c = 0; c < ch; c++) { const d = ins[c]; for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
  const norm = new Float32Array(outLen + N);
  let prev = 0;
  for (let k = 0, op = 0; op < outLen; k++, op += Hs) {
    const nominal = Math.round(k * Ha);
    let best = nominal;
    if (k > 0) {
      const want = prev + Hs; let bestC = -Infinity;
      const lo = Math.max(0, nominal - tol), hi = Math.min(n - N, nominal + tol);
      for (let cand = lo; cand <= hi; cand += 4) {
        let s = 0; for (let j = 0; j < N; j += 8) { const a = want + j < n ? mono[want + j] : 0; s += a * mono[cand + j]; }
        if (s > bestC) { bestC = s; best = cand; }
      }
    }
    best = Math.max(0, Math.min(best, n - 1));
    for (let c = 0; c < ch; c++) {
      const src = ins[c], dst = outs[c];
      for (let j = 0; j < N && op + j < outLen; j++) { const si = best + j; if (si < n) dst[op + j] += src[si] * win[j]; }
    }
    for (let j = 0; j < N && op + j < outLen; j++) norm[op + j] += win[j];
    prev = best;
  }
  for (let c = 0; c < ch; c++) { const d = outs[c]; for (let i = 0; i < outLen; i++) if (norm[i] > 1e-3) d[i] /= norm[i]; }
  return out;
}

/* Make a stretched copy of a sample. The copy remembers the original, so the next stretch
   works from the original again. */
function stretchedSample(srcId, ratio) {
  const base = project.samples[srcId] && project.samples[srcId].stretchOf && runtime.buffers[project.samples[srcId].stretchOf] ? project.samples[srcId].stretchOf : srcId;
  const baseRatio = base === srcId ? 1 : (project.samples[srcId].ratio || 1);
  const total = baseRatio * ratio;
  if (Math.abs(total - 1) < 0.002) return base;
  const buf = stretchBuffer(runtime.buffers[base], total);
  const id = uid('s'), blob = encodeWav24(buf);
  runtime.buffers[id] = buf; runtime.blobs[id] = blob; runtime.peaks[id] = computePeaks(buf);
  const nm = project.samples[base].name;
  project.samples[id] = { name: nm, dur: buf.duration, path: null, type: 'audio/wav', stretchOf: base, ratio: total };
  return id;
}

/* Stretch one clip so its audio fills newLen bars. */
async function stretchClip(tr, ci, newLen) {
  const c = tr.clips[ci]; if (!c || c.kind !== 'audio' || !runtime.buffers[c.sample]) return;
  const oldSecs = secondsBetween(c.start, c.start + c.len), newSecs = secondsBetween(c.start, c.start + newLen);
  const ratio = newSecs / oldSecs; if (Math.abs(ratio - 1) < 0.002) return;
  showToast('Stretching...'); await new Promise(r => setTimeout(r, 30));
  commit();
  const id = stretchedSample(c.sample, ratio);
  const next = Object.assign({}, c, { sample: id, len: newLen, offset: (c.offset || 0) * ratio, fadeIn: (c.fadeIn || 0) * ratio, fadeOut: (c.fadeOut || 0) * ratio });
  tr.clips[ci] = next; state.selClip = { trackId: tr.id, index: ci };
  pruneStretched(); renderAll(); markDirty();
  showToast('Stretched to ' + Math.round(ratio * 100) + '%. Same pitch.');
}

/* Match a loop to the project tempo, using the BPM in its name. */
function tempoMatchClip(tr, clip, fromBpm, quiet) {
  if (!fromBpm || !clip || Math.abs(fromBpm - project.bpm) < 0.5) return false;
  const ratio = fromBpm / project.bpm;
  const id = stretchedSample(clip.sample, ratio);
  clip.sample = id; clip.offset = (clip.offset || 0) * ratio;
  const bars = Math.max(1 / 16, Math.round(barAtSeconds(project.samples[id].dur - clip.offset) * 16) / 16);
  const nextStart = Math.min(TOTAL_BARS, ...tr.clips.filter(o => o !== clip && o.start > clip.start).map(o => o.start));
  clip.len = Math.min(bars, nextStart - clip.start);
  if (!quiet) showToast('Matched ' + fromBpm + ' BPM to your ' + project.bpm + ' BPM. Ctrl+Z puts it back.');
  return true;
}
function sampleBpm(id) { const s = project.samples[id]; return s ? (s.bpm || (typeof pathTags === 'function' ? pathTags(s.name).bpm : 0)) : 0; }

/* The Stretch button lives next to Snap. */
function wireStretch() {
  try { state.stretch = localStorage.getItem('fm-stretch') === '1'; } catch (e) {}
  const bar = $('zoomBar'); if (!bar || $('stretchBtn')) return;
  const b = document.createElement('button'); b.id = 'stretchBtn'; b.className = 'zb-btn zb-wide' + (state.stretch ? ' active' : '');
  b.textContent = 'Stretch';
  b.title = 'On: dragging the right edge of an audio clip stretches the audio (same pitch). Off: it trims. Hold Shift to do the other one.';
  b.addEventListener('click', () => { state.stretch = !state.stretch; b.classList.toggle('active', state.stretch); try { localStorage.setItem('fm-stretch', state.stretch ? '1' : '0'); } catch (e) {} showToast(state.stretch ? 'Stretch on: drag a clip edge to stretch it' : 'Stretch off: drag a clip edge to trim it'); });
  bar.insertBefore(b, bar.querySelector('[data-z]'));
}

/* Stretched copies nothing uses any more are not saved (Undo can still bring them back). */
function pruneStretched() {
  const used = new Set(); project.tracks.forEach(t => (t.clips || []).forEach(c => { if (c.sample) used.add(c.sample); }));
  Object.keys(project.samples).forEach(id => { if (project.samples[id].stretchOf && !used.has(id)) delete project.samples[id]; });
}
