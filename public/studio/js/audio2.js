/* FM Studio Audio tab, following what you click on the playlist:
   - Click an audio TRACK (its name on the left): the whole track shows big, every clip
     on it in place. Click a clip in there to open it.
   - Click an audio CLIP: that clip shows big. Drag its edges to trim, drag the little
     squares at the top to fade, click to drop a marker, double-click to slice there.
   Tools: slice (at the marker, at the hits, every beat or bar), trim silence, pitch with
   fine tune, speed, gain, normalise, flip polarity, reverse, fades, one-click effects,
   and the clip's own mixer channel on the right. Everything keeps the original audio. */
'use strict';

const AX = { mode: null, marker: null, drag: null, view: null, raf: 0 };

/* ---- Time helpers: bars and seconds, with tempo changes respected ---- */
function axBarAfter(start, secs) {
  let lo = start, hi = start + 4096;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (secondsBetween(start, mid) < secs) lo = mid; else hi = mid; }
  return lo;
}
function axBarBefore(end, secs) {
  let lo = Math.max(0, end - 4096), hi = end;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (secondsBetween(mid, end) > secs) lo = mid; else hi = mid; }
  return hi;
}
const axTrack = () => trackById(AX.trackId || state.selected);
function axClip() {
  if (state.selClip) { const tr = trackById(state.selClip.trackId), c = tr && tr.clips[state.selClip.index]; if (c && c.kind === 'audio' && runtime.buffers[c.sample]) return { tr, c, i: state.selClip.index }; }
  return null;
}

/* ---- Slicing ---- */
function axSliceAt(tr, c, bar) {
  if (bar <= c.start + 1 / 192 || bar >= c.start + c.len - 1 / 192) return null;
  const right = Object.assign({}, c, { start: bar, len: c.start + c.len - bar, offset: (c.offset || 0) + secondsBetween(c.start, bar) });
  delete right.fadeIn; c.len = bar - c.start; delete c.fadeOut;
  tr.clips.splice(tr.clips.indexOf(c) + 1, 0, right);
  return right;
}
function axSliceMany(tr, c, bars, what) {
  const pts = bars.filter(b => b > c.start + 1 / 192 && b < c.start + c.len - 1 / 192).sort((a, b) => a - b);
  if (!pts.length) { showToast('Nothing to slice there'); return; }
  commit();
  let cur = c;
  pts.forEach(b => { const r = axSliceAt(tr, cur, b); if (r) cur = r; });
  state.selClip = { trackId: tr.id, index: tr.clips.indexOf(c) };
  renderPlaylist(); renderAudioPanel();
  showToast('Sliced into ' + (pts.length + 1) + ' pieces ' + what + '. Each piece moves on its own now.');
}
/* Hits: where the sound suddenly gets louder (drum hits, words, chops). */
function axHits(buf, off, secs) {
  const sr = buf.sampleRate, hop = Math.round(sr * 0.01), a = Math.floor(off * sr), n = Math.floor(secs * sr / hop);
  const d0 = buf.getChannelData(0), d1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d0, e = new Float32Array(n);
  for (let k = 0; k < n; k++) { let s = 0; const b = a + k * hop; for (let j = 0; j < hop; j++) { const v = (d0[b + j] + d1[b + j]) * 0.5 || 0; s += v * v; } e[k] = Math.sqrt(s / hop); }
  let peak = 0; for (let k = 0; k < n; k++) peak = Math.max(peak, e[k]);
  const out = []; let last = -99;
  for (let k = 3; k < n; k++) {
    const prev = (e[k - 1] + e[k - 2] + e[k - 3]) / 3;
    if (e[k] > peak * 0.12 && e[k] > prev * 1.8 && k - last > 8) { out.push(k * hop / sr); last = k; }
  }
  return out.slice(0, 64);
}
function axTrimSilence(tr, c) {
  const buf = runtime.buffers[c.sample], sr = buf.sampleRate, off = c.offset || 0, secs = apSecs(c, buf);
  const a = Math.floor(off * sr), b = a + Math.floor(secs * sr), d = buf.getChannelData(0);
  let pk = 0; for (let i = a; i < b; i += 4) pk = Math.max(pk, Math.abs(d[i]));
  const th = Math.max(0.0015, pk * 0.02);
  let s = a; while (s < b && Math.abs(d[s]) < th) s++;
  let e = b - 1; while (e > s && Math.abs(d[e]) < th) e--;
  const lead = Math.max(0, (s - a) / sr - 0.005), tail = Math.max(0, (b - e) / sr - 0.02);
  if (lead < 0.01 && tail < 0.01) { showToast('No silence at the ends of this clip'); return; }
  commit();
  if (lead >= 0.01) { const nb = axBarAfter(c.start, lead); c.offset = off + lead; c.len -= nb - c.start; c.start = nb; }
  if (tail >= 0.01) { const end = axBarAfter(c.start, Math.max(0.01, apSecs(c, buf) - tail)); c.len = Math.max(1 / 64, end - c.start); }
  state.selClip = { trackId: tr.id, index: tr.clips.indexOf(c) };
  renderPlaylist(); renderAudioPanel(); showToast('Silence trimmed from the ends');
}

/* ---- The big clip view ---- */
function axViewFor(c, buf) {
  const off = c.offset || 0, secs = apSecs(c, buf), pad = Math.max(0.05, secs * 0.12);
  return { t0: Math.max(0, off - pad), t1: Math.min(buf.duration, off + secs + pad) };
}
function axDrawClip(cv, tr, c, buf) {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 600, H = cv.clientHeight || 150;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const v = AX.view = axViewFor(c, buf), sr = buf.sampleRate, span = v.t1 - v.t0;
  const off = c.offset || 0, secs = apSecs(c, buf), X = t => (t - v.t0) / span * W;
  const gain = Math.abs(c.gain == null ? 1 : c.gain);
  const d0 = buf.getChannelData(0), d1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d0;
  const x0 = X(off), x1 = X(off + secs);
  g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(x0, 0, x1 - x0, H);
  g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, H / 2, W, 1);
  for (let x = 0; x < W; x++) {
    const t = v.t0 + x / W * span, s = Math.floor(t * sr), per = Math.max(1, Math.floor(span * sr / W));
    let mn = 0, mx = 0;
    for (let j = 0; j < per; j += Math.max(1, per >> 6)) { const val = (d0[s + j] + d1[s + j]) / 2 || 0; if (val < mn) mn = val; if (val > mx) mx = val; }
    const inside = t >= off && t <= off + secs, rt = t - off;
    const fade = inside ? Math.min(1, c.fadeIn ? rt / c.fadeIn : 1, c.fadeOut ? (secs - rt) / c.fadeOut : 1) : 1;
    const k = Math.min(1.4, (inside ? gain : 1) * Math.max(0, fade));
    g.fillStyle = inside ? tr.color : 'rgba(255,255,255,0.16)';
    g.fillRect(x, H / 2 - mx * k * H * 0.46, 1, Math.max(1, (mx - mn) * k * H * 0.46));
  }
  // Fade shapes and their handles
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1.5;
  const fiX = X(off + (c.fadeIn || 0)), foX = X(off + secs - (c.fadeOut || 0));
  g.beginPath(); g.moveTo(x0, H); g.lineTo(fiX, 6); g.lineTo(foX, 6); g.lineTo(x1, H); g.stroke();
  g.fillStyle = '#fff'; g.fillRect(fiX - 5, 1, 10, 10); g.fillRect(foX - 5, 1, 10, 10);
  // Trim edges
  g.fillStyle = tr.color; g.fillRect(x0 - 2, 0, 4, H); g.fillRect(x1 - 2, 0, 4, H);
  g.fillStyle = '#0a0a0a'; [x0, x1].forEach(x => { g.fillRect(x - 1, H / 2 - 9, 2, 18); });
  // Marker
  if (AX.marker != null && AX.marker > off && AX.marker < off + secs) { const mx = X(AX.marker); g.fillStyle = '#FACC15'; g.fillRect(mx - 1, 0, 2, H); g.beginPath(); g.moveTo(mx - 6, 0); g.lineTo(mx + 6, 0); g.lineTo(mx, 8); g.fill(); }
}
function axWireClipCanvas(cv, tr, c, buf) {
  const pos = ev => { const r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top, W: r.width }; };
  const T = (x, W) => AX.view.t0 + x / W * (AX.view.t1 - AX.view.t0);
  cv.onpointerdown = ev => {
    const p = pos(ev), off = c.offset || 0, secs = apSecs(c, buf), X = t => (t - AX.view.t0) / (AX.view.t1 - AX.view.t0) * p.W;
    const fiX = X(off + (c.fadeIn || 0)), foX = X(off + secs - (c.fadeOut || 0));
    let mode = null;
    if (p.y < 16 && Math.abs(p.x - fiX) < 9) mode = 'fi';
    else if (p.y < 16 && Math.abs(p.x - foX) < 9) mode = 'fo';
    else if (Math.abs(p.x - X(off)) < 8) mode = 'l';
    else if (Math.abs(p.x - X(off + secs)) < 8) mode = 'r';
    if (!mode) { const t = T(p.x, p.W); AX.marker = t > off && t < off + secs ? t : null; axDrawClip(cv, tr, c, buf); return; }
    ev.preventDefault(); commit(); cv.setPointerCapture(ev.pointerId);
    const o = { start: c.start, len: c.len, off, end: c.start + c.len };
    const mv = e2 => {
      const t = clamp(T(pos(e2).x, p.W), 0, buf.duration), s2 = apSecs(c, buf);
      if (mode === 'fi') { const v = clamp(t - (c.offset || 0), 0, s2 - (c.fadeOut || 0)); if (v > 0.002) c.fadeIn = +v.toFixed(3); else delete c.fadeIn; }
      else if (mode === 'fo') { const v = clamp((c.offset || 0) + s2 - t, 0, s2 - (c.fadeIn || 0)); if (v > 0.002) c.fadeOut = +v.toFixed(3); else delete c.fadeOut; }
      else if (mode === 'l') {
        // Moving the left edge keeps the end where it is on the playlist.
        const endT = o.off + secondsBetween(o.start, o.end), nOff = clamp(t, 0, endT - 0.01);
        const ns = axBarBefore(o.end, endT - nOff);
        if (ns <= 0 && nOff < o.off - 1e-6 && secondsBetween(0, o.end) < endT - nOff) return;
        if (ns >= o.end - 1 / 192) return;
        const prev = tr.clips.find(x => x !== c && x.start < c.start && x.start + x.len > ns + 1e-6); if (prev) return;
        c.offset = nOff; c.start = ns; c.len = o.end - ns;
      } else if (mode === 'r') {
        const ne = axBarAfter(c.start, clamp(t - (c.offset || 0), 0.01, buf.duration - (c.offset || 0)));
        const next = tr.clips.find(x => x !== c && x.start > c.start && x.start < ne - 1e-6); if (next) return;
        c.len = Math.max(1 / 192, ne - c.start);
      }
      axDrawClip(cv, tr, c, buf); markDirty();
    };
    const up = () => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); state.selClip = { trackId: tr.id, index: tr.clips.indexOf(c) }; renderPlaylist(); renderAudioPanel(); };
    cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up);
  };
  cv.ondblclick = ev => { const p = pos(ev), t = T(p.x, p.W), off = c.offset || 0; if (t <= off || t >= off + apSecs(c, buf)) return; AX.marker = null; axSliceMany(tr, c, [axBarAfter(c.start, t - off)], 'at that point'); };
  cv.onwheel = null;
}

/* ---- The big track view: every clip on the track ---- */
function axDrawTrack(cv, tr) {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 600, H = cv.clientHeight || 150;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const clips = tr.clips.filter(c => c.kind === 'audio');
  const endBar = Math.max(4, Math.ceil(Math.max(...clips.map(c => c.start + c.len), 1)) + 1);
  const X = b => b / endBar * W; AX.trackEnd = endBar;
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let b = 0; b <= endBar; b++) { g.fillRect(X(b), 0, 1, H); if (endBar <= 64 || b % 4 === 0) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = '10px monospace'; g.fillText(String(b + 1), X(b) + 3, 11); g.fillStyle = 'rgba(255,255,255,0.05)'; } }
  clips.forEach(c => {
    const buf = runtime.buffers[c.sample], x0 = X(c.start), x1 = X(c.start + c.len);
    const sel = state.selClip && state.selClip.trackId === tr.id && tr.clips[state.selClip.index] === c;
    g.fillStyle = sel ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)'; g.fillRect(x0, 16, x1 - x0 - 1, H - 18);
    g.strokeStyle = sel ? '#fff' : tr.color; g.lineWidth = sel ? 2 : 1; g.strokeRect(x0 + 0.5, 16.5, x1 - x0 - 2, H - 19);
    if (!buf) return;
    const off = c.offset || 0, secs = apSecs(c, buf), sr = buf.sampleRate, d = buf.getChannelData(0), mid = 16 + (H - 18) / 2, amp = (H - 22) / 2;
    g.fillStyle = tr.color;
    const gain = Math.abs(c.gain == null ? 1 : c.gain);
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, x1 - 1); x++) {
      const t = off + (x - x0) / (x1 - x0) * secs, s = Math.floor(t * sr), per = Math.max(1, Math.floor(secs * sr / Math.max(1, x1 - x0)));
      let mx = 0; for (let j = 0; j < per; j += Math.max(1, per >> 5)) { const v = Math.abs(d[s + j] || 0); if (v > mx) mx = v; }
      const h = Math.min(1, mx * gain) * amp; g.fillRect(x, mid - h, 1, Math.max(1, h * 2));
    }
  });
}

/* ---- Rendering the tab ---- */
function axToolCard(icon, title, body) { return '<div class="ax-card"><div class="ax-card-h"><i>' + icon + '</i><b>' + title + '</b></div>' + body + '</div>'; }
function renderAudioTab() {
  const body = $('audioBody'); if (!body || !isPanelOpen('audioPanel')) return;
  const clipSel = axClip(), selTr = trackById(state.selected);
  let mode = AX.mode;
  if (mode === 'clip' && !clipSel) mode = null;
  if (!mode) mode = clipSel ? 'clip' : (selTr && selTr.type === 'audio' ? 'track' : null);
  if (mode === 'track' && !(selTr && selTr.type === 'audio')) mode = clipSel ? 'clip' : null;
  AX.mode = mode;
  body.classList.toggle('ap-split', !!mode);
  if (!mode) {
    body.innerHTML = '<div class="aps-empty"><div class="aps-title">Click some audio on the playlist</div><div class="aps-cards">' +
      [['&#9776;', 'Click an audio track', 'See the whole track big, every clip on it'], ['&#9646;', 'Click an audio clip', 'See just that clip: trim, slice, fade, pitch'], ['&#127908;', 'No audio yet?', 'Record vocals, or drag a loop straight onto the playlist']].map(([i, t, s]) => '<div class="aps-card"><i>' + i + '</i><b>' + t + '</b><span>' + s + '</span></div>').join('') + '</div></div>';
    return;
  }
  const tr = mode === 'clip' ? clipSel.tr : selTr;
  AX.trackId = tr.id;
  let main = '';
  if (mode === 'track') {
    const clips = tr.clips.filter(c => c.kind === 'audio');
    main = '<div class="ax-top"><span class="ax-dot" style="background:' + tr.color + '"></span><b>TRK ' + tr.num + ' ' + esc(tr.name) + '</b><span class="ax-sub">' + clips.length + ' clip' + (clips.length === 1 ? '' : 's') + ' &bull; click one to open it</span></div>' +
      '<canvas class="ax-wave ax-track" id="axCanvas"></canvas>' +
      '<div class="ax-grid">' +
        axToolCard('&#9881;', 'Whole track', '<div class="ap-row"><button class="mini-btn' + (tr.mono ? ' active' : '') + '" data-ax="mono">Mono</button><button class="mini-btn" data-ax="normall" title="Every clip to the same peak level">Even out levels</button><button class="mini-btn" data-ax="fadeall" title="A short fade at both ends of every clip, so nothing clicks">Soft edges</button><button class="mini-btn" data-ax="quantall">Quantize clips</button></div>') +
        axToolCard('&#11015;', 'Bounce', '<div class="ap-row"><button class="mini-btn" data-ax="consol" title="The whole track as one audio clip, effects included">Glue into one clip</button><button class="mini-btn" data-ax="stem">Export stem</button></div>') +
      '</div>';
  } else {
    const { c } = clipSel, buf = runtime.buffers[c.sample], meta = project.samples[c.sample] || {}, gain = c.gain == null ? 1 : c.gain;
    const secs = apSecs(c, buf), maxFade = +(secs / 2).toFixed(2), all = tr.clips.filter(x => x.kind === 'audio');
    main = '<div class="ax-top"><button class="mini-btn" data-ax="totrack" title="See the whole track">&#8592; ' + esc(tr.name) + '</button><b>' + esc(meta.name || 'Audio') + '</b>' +
        (meta.revOf ? '<b class="ap-chip">REVERSED</b>' : '') + (c.semis || c.cents ? '<b class="ap-chip">' + ((c.semis || 0) > 0 ? '+' : '') + (c.semis || 0) + (c.cents ? ' ' + (c.cents > 0 ? '+' : '') + c.cents + 'c' : '') + '</b>' : '') + (c.invert ? '<b class="ap-chip">FLIPPED</b>' : '') +
        '<span class="ax-sub">' + secs.toFixed(2) + ' s &bull; clip ' + (all.indexOf(c) + 1) + ' of ' + all.length + '</span>' +
        '<span class="ax-nav"><button class="mini-btn" data-ax="prev" title="Previous clip">&#9664;</button><button class="mini-btn" data-ax="next" title="Next clip">&#9654;&#65038;</button></span>' +
        '<button class="action-btn" data-ax="play">&#9654; Play</button></div>' +
      '<div class="ax-wave-wrap"><canvas class="ax-wave" id="axCanvas"></canvas><div class="ax-hint">Drag the edges to trim &bull; drag the white squares to fade &bull; click for a marker, double-click to slice</div></div>' +
      '<div class="ax-grid">' +
        axToolCard('&#9986;', 'Slice', '<div class="ap-row"><button class="mini-btn" data-ax="slmark"' + (AX.marker == null ? ' disabled title="Click the wave to drop a marker first"' : '') + '>At the marker</button><button class="mini-btn" data-ax="slhits" title="Cut at every hit: drums, words, chops">At the hits</button><button class="mini-btn" data-ax="slbeat">Every beat</button><button class="mini-btn" data-ax="slbar">Every bar</button></div>') +
        axToolCard('&#8596;', 'Trim', '<div class="ap-row"><button class="mini-btn" data-ax="trimsil">Trim silence</button><button class="mini-btn" data-ax="trimstart"' + (AX.marker == null ? ' disabled' : '') + '>Start at marker</button><button class="mini-btn" data-ax="trimend"' + (AX.marker == null ? ' disabled' : '') + '>End at marker</button></div>') +
        axToolCard('&#127929;', 'Pitch', '<div class="ap-row"><button class="mini-btn" data-ax="p-12">-12</button><button class="mini-btn" data-ax="p-1">-1</button><b class="ap-val">' + ((c.semis || 0) > 0 ? '+' : '') + (c.semis || 0) + ' st</b><button class="mini-btn" data-ax="p1">+1</button><button class="mini-btn" data-ax="p12">+12</button></div><div class="ap-lbl">Fine tune <b class="ap-val" id="axCentsV">' + ((c.cents || 0) > 0 ? '+' : '') + (c.cents || 0) + ' cents</b></div><input type="range" id="axCents" min="-100" max="100" step="1" value="' + (c.cents || 0) + '">') +
        axToolCard('&#9201;', 'Speed (same pitch)', '<div class="ap-row"><button class="mini-btn" data-ax="s0.5">Double</button><button class="mini-btn" data-ax="s2">Half</button><button class="mini-btn" data-ax="sbar">Fit to bars</button></div>') +
        axToolCard('&#128266;', 'Level', '<div class="ap-lbl">Gain <b class="ap-val" id="axGainV">' + (apDb(gain) >= 0 ? '+' : '') + apDb(gain).toFixed(1) + ' dB</b></div><input type="range" id="axGain" min="-24" max="12" step="0.5" value="' + Math.max(-24, apDb(gain)).toFixed(1) + '"><div class="ap-row"><button class="mini-btn" data-ax="norm">Normalise</button><button class="mini-btn' + (c.invert ? ' active' : '') + '" data-ax="inv" title="Flip the wave upside down. Fixes thin sound when two mics or layers cancel each other.">Flip polarity</button></div>') +
        axToolCard('&#9698;', 'Fades', '<div class="ap-lbl">In <b class="ap-val" id="axFiV">' + (c.fadeIn || 0).toFixed(2) + ' s</b></div><input type="range" id="axFi" min="0" max="' + maxFade + '" step="0.01" value="' + Math.min(maxFade, c.fadeIn || 0) + '"><div class="ap-lbl">Out <b class="ap-val" id="axFoV">' + (c.fadeOut || 0).toFixed(2) + ' s</b></div><input type="range" id="axFo" min="0" max="' + maxFade + '" step="0.01" value="' + Math.min(maxFade, c.fadeOut || 0) + '">') +
        axToolCard('&#8634;', 'More', '<div class="ap-row"><button class="mini-btn' + (meta.revOf ? ' active' : '') + '" data-ax="rev">Reverse</button><button class="mini-btn" data-ax="dup">Duplicate</button><button class="mini-btn" data-ax="chop">Open in the Chopper</button><button class="mini-btn" data-ax="reset">Reset clip</button></div>') +
      '</div>';
  }
  main += '<div class="ap-fx"><span class="ap-lbl">One-click effects on ' + esc(tr.name) + '</span>' + QUICK_FX.filter(([, id]) => FMStudio.getPlugin(id)).map(([l, id]) => '<button class="mini-btn' + ((tr.chain || []).some(f => f.plugin === id) ? ' active' : '') + '" data-fx="' + id + '">' + l + '</button>').join('') + '<button class="mini-btn" data-ax="mixer">All effects</button></div>';
  body.innerHTML = '<div class="ap-main">' + main + '</div><div class="ap-side"></div>';
  axSide(body.querySelector('.ap-side'), tr, mode === 'clip' ? clipSel.c : null);
  requestAnimationFrame(() => {
    const cv = $('axCanvas'); if (!cv) return;
    if (mode === 'track') {
      axDrawTrack(cv, tr);
      cv.onclick = ev => { const r = cv.getBoundingClientRect(), bar = (ev.clientX - r.left) / r.width * AX.trackEnd; const i = tr.clips.findIndex(c => c.kind === 'audio' && bar >= c.start && bar <= c.start + c.len); if (i >= 0) { state.selClip = { trackId: tr.id, index: i }; AX.mode = 'clip'; AX.marker = null; renderPlaylist(); renderAudioPanel(); } };
    } else { const { c } = clipSel; axDrawClip(cv, tr, c, runtime.buffers[c.sample]); axWireClipCanvas(cv, tr, c, runtime.buffers[c.sample]); }
  });
  if (mode === 'clip') axWireSliders(clipSel.tr, clipSel.c);
  body.onclick = ev => axClick(ev, tr, clipSel);
  if (!APS.raf) APS.raf = requestAnimationFrame(audioStripMeters);
}
function axSide(side, tr, c) {
  const pk = c ? clipPeakDb(c) : null;
  side.innerHTML = '<div class="aps-head"><span class="aps-dot" style="background:' + tr.color + '"></span><b>Channel</b><small>TRK ' + tr.num + '</small></div>' +
    '<div class="aps-level"><div class="aps-big"><div class="aps-bar"><i id="apsL"></i></div><div class="aps-bar"><i id="apsR"></i></div></div>' +
    '<div class="aps-read"><b id="apsDb">-inf</b><span>playing now</span>' + (c ? '<b class="' + (pk != null && pk > -0.3 ? 'hot' : '') + '">' + (pk == null ? '-' : pk === -Infinity ? '-inf' : pk.toFixed(1)) + '</b><span>clip peak dB</span>' : '') + '</div></div>';
  const strip = mixStrip(tr); strip.classList.add('aps-strip'); side.appendChild(strip);
  strip.addEventListener('click', () => setTimeout(() => { if (isPanelOpen('audioPanel')) renderAudioPanel(); }, 40));
}
function axWireSliders(tr, c) {
  const buf = runtime.buffers[c.sample], cv = () => $('axCanvas');
  const bind = (id, fn, fmt) => {
    const el = $(id); if (!el) return;
    el.addEventListener('pointerdown', () => commit());
    el.addEventListener('input', () => { const v = parseFloat(el.value); fn(v); $(id + 'V').textContent = fmt(v); if (cv()) axDrawClip(cv(), tr, c, buf); markDirty(); });
    el.addEventListener('change', () => renderPlaylist());
  };
  bind('axGain', v => { c.gain = +Math.pow(10, v / 20).toFixed(4); }, v => (v >= 0 ? '+' : '') + v.toFixed(1) + ' dB');
  bind('axFi', v => { if (v > 0) c.fadeIn = v; else delete c.fadeIn; }, v => v.toFixed(2) + ' s');
  bind('axFo', v => { if (v > 0) c.fadeOut = v; else delete c.fadeOut; }, v => v.toFixed(2) + ' s');
  bind('axCents', v => { if (v) c.cents = v; else delete c.cents; }, v => (v > 0 ? '+' : '') + v + ' cents');
}
function axClick(ev, tr, sel) {
  const fx = ev.target.closest('[data-fx]');
  if (fx) {
    const id = fx.dataset.fx, at = (tr.chain || []).findIndex(f => f.plugin === id);
    if (at >= 0) { commit(); tr.chain.splice(at, 1); tr.fx = tr.chain.length > 0; refreshStrip(tr); renderPlaylist(); showToast(FMStudio.getPlugin(id).name + ' off ' + tr.name); }
    else addPluginToTrack(tr, id, true);
    setTimeout(renderAudioPanel, 50); return;
  }
  const b = ev.target.closest('[data-ax]'); if (!b || b.disabled) return;
  const a = b.dataset.ax, c = sel && sel.c, i = sel && sel.i;
  const re = () => { renderPlaylist(); renderAudioPanel(); markDirty(); };
  const audioClips = () => tr.clips.map((x, k) => [x, k]).filter(([x]) => x.kind === 'audio');
  if (a === 'totrack') { AX.mode = 'track'; state.selClip = null; state.selected = tr.id; AX.marker = null; return re(); }
  if (a === 'prev' || a === 'next') { const list = audioClips(), at = list.findIndex(([x]) => x === c), nx = list[(at + (a === 'next' ? 1 : -1) + list.length) % list.length]; state.selClip = { trackId: tr.id, index: nx[1] }; AX.marker = null; return re(); }
  if (a === 'mixer') return showDock('mixer');
  if (a === 'mono') { commit(); tr.mono = !tr.mono; refreshStrip(tr); applyMixAll(); renderAudioPanel(); return showToast(tr.name + (tr.mono ? ' is mono' : ' is stereo')); }
  if (a === 'stem') return exportStems([tr.id]);
  if (a === 'consol') return renderTrackToAudio(tr);
  if (a === 'quantall') { state.sel = { from: 0, to: TOTAL_BARS, trackIds: [tr.id], keys: tr.clips.map(x => tr.id + '@' + x.start) }; quantizeClips(tr, 0); return renderAudioPanel(); }
  if (a === 'normall' || a === 'fadeall') {
    commit();
    audioClips().forEach(([x]) => {
      if (a === 'fadeall') { const s = apSecs(x, runtime.buffers[x.sample] || { duration: 1 }), f = Math.min(0.01, s / 4); x.fadeIn = Math.max(x.fadeIn || 0, f); x.fadeOut = Math.max(x.fadeOut || 0, f); return; }
      const pk = clipPeakDb(Object.assign({}, x, { gain: 1 })); if (pk != null && isFinite(pk)) x.gain = +Math.pow(10, (-1 - pk) / 20).toFixed(4);
    });
    re(); return showToast(a === 'fadeall' ? 'Every clip has soft edges now' : 'Every clip peaks at -1 dB now');
  }
  if (!c) return;
  const buf = runtime.buffers[c.sample], off = c.offset || 0, secs = apSecs(c, buf);
  if (a === 'play') { const e = ensureAudio(), src = e.ctx.createBufferSource(), g = e.ctx.createGain(); stopPreview(); src.buffer = buf; src.detune.value = (c.semis || 0) * 100 + (c.cents || 0); g.gain.value = (c.gain == null ? 1 : c.gain) * (c.invert ? -1 : 1); src.connect(g).connect(e.ctx.destination); const from = AX.marker != null ? AX.marker : off; src.start(0, from, off + secs - from); previewSrc = src; return; }
  if (a === 'slmark' && AX.marker != null) { const t = AX.marker; AX.marker = null; return axSliceMany(tr, c, [axBarAfter(c.start, t - off)], 'at the marker'); }
  if (a === 'slhits') return axSliceMany(tr, c, axHits(buf, off, secs).filter(t => t > 0.03).map(t => axBarAfter(c.start, t)), 'at the hits');
  if (a === 'slbeat' || a === 'slbar') { const step = a === 'slbar' ? 1 : 1 / project.beats, pts = []; for (let b2 = Math.ceil((c.start + 1e-6) / step) * step; b2 < c.start + c.len; b2 += step) pts.push(+b2.toFixed(6)); return axSliceMany(tr, c, pts, a === 'slbar' ? 'every bar' : 'every beat'); }
  if (a === 'trimsil') return axTrimSilence(tr, c);
  if ((a === 'trimstart' || a === 'trimend') && AX.marker != null) {
    commit(); const t = AX.marker - off, bar = axBarAfter(c.start, t);
    if (a === 'trimstart') { c.offset = AX.marker; c.len = c.start + c.len - bar; c.start = bar; } else c.len = Math.max(1 / 192, bar - c.start);
    AX.marker = null; state.selClip = { trackId: tr.id, index: tr.clips.indexOf(c) }; return re();
  }
  if (a[0] === 'p' && /^p-?\d+$/.test(a)) { commit(); c.semis = clamp((c.semis || 0) + parseInt(a.slice(1), 10), -24, 24); if (!c.semis) delete c.semis; return re(); }
  if (a === 'sbar') return speedClip(tr, i, 'bar');
  if (a[0] === 's' && /^s[\d.]+$/.test(a)) return speedClip(tr, i, parseFloat(a.slice(1)));
  if (a === 'norm') return normaliseClip(c);
  if (a === 'inv') { commit(); if (c.invert) delete c.invert; else c.invert = true; re(); return showToast(c.invert ? 'Polarity flipped' : 'Polarity back to normal'); }
  if (a === 'rev') return reverseClip(tr, c);
  if (a === 'dup') { state.selClip = { trackId: tr.id, index: i }; duplicateClip(); return renderAudioPanel(); }
  if (a === 'chop') return openChopper(tr.id, i);
  if (a === 'reset') {
    commit();
    const meta = project.samples[c.sample] || {};
    if (meta.revOf && runtime.buffers[meta.revOf]) { c.offset = c.revOffset != null ? c.revOffset : Math.max(0, buf.duration - (off + secs)); c.sample = meta.revOf; delete c.revOffset; }
    ['semis', 'cents', 'gain', 'fadeIn', 'fadeOut', 'invert'].forEach(k => delete c[k]);
    re(); return showToast('Clip back to how it came in. Slices and trims stay; Ctrl+Z undoes those.');
  }
}

/* ---- Follow the playlist: a track click shows the track, a clip click shows the clip ---- */
function wireAudio2() {
  window.renderAudioPanel = renderAudioTab;
  const st = window.selectTrack;
  window.selectTrack = function (id) { const t = trackById(id); if (t && t.type === 'audio') { AX.mode = 'track'; state.selClip = null; AX.marker = null; } const r = st.apply(this, arguments); if (isPanelOpen('audioPanel')) renderAudioPanel(); return r; };
  document.addEventListener('pointerup', ev => {
    const el = ev.target.closest && ev.target.closest('.pl-clip'); if (!el || !isPanelOpen('audioPanel')) return;
    setTimeout(() => { const c = axClip(); if (c) { AX.mode = 'clip'; AX.marker = null; renderAudioPanel(); } }, 0);
  });
}
