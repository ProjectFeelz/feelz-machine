/* Record a sound with your mic and use it straight away: chop it, put it on a pad,
   or load it into a new channel. Uses the same input, channel and latency settings
   as vocal recording. Silence at the start and end is trimmed. */
'use strict';
const MS = { on: false, blocks: [], buf: null, t: 0, raf: 0, peak: 0, src: null, ctx: null, n: 0, max: 60 };

function msHook() {
  if (!REC.tap || REC.tap.__ms) return;
  REC.tap.__ms = true;
  REC.tap.port.onmessage = ev => {
    if (REC.on) REC.blocks.push(ev.data);
    if (MS.on) {
      MS.blocks.push(ev.data);
      const a = ev.data.ch[0]; let p = 0; for (let i = 0; i < a.length; i += 8) { const v = Math.abs(a[i]); if (v > p) p = v; }
      MS.peak = Math.max(p, MS.peak * 0.85);
    }
  };
}

function msBuild() {
  const blocks = MS.blocks; if (!blocks.length) return null;
  const ctx = REC.ctx, sr = ctx.sampleRate, chs = blocks[0].ch.length, pick = AUDIO_SET.inputChannel;
  const useCh = pick === 'both' || pick == null || chs === 1 ? null : Math.min(chs - 1, +pick);
  const len = blocks.length * 4096;
  const L = new Float32Array(len), R = new Float32Array(len);
  blocks.forEach((b, k) => {
    const a = useCh == null ? b.ch[0] : b.ch[useCh], c = useCh == null ? (b.ch[1] || b.ch[0]) : a;
    L.set(a, k * 4096); R.set(c, k * 4096);
  });
  // Trim silence: keep 20 ms before the first sound and 120 ms after the last
  const thr = 0.008; let s = 0, e = len - 1;
  while (s < len && Math.abs(L[s]) < thr && Math.abs(R[s]) < thr) s++;
  while (e > s && Math.abs(L[e]) < thr && Math.abs(R[e]) < thr) e--;
  if (e - s < sr * 0.03) return null;
  s = Math.max(0, s - Math.round(sr * 0.02)); e = Math.min(len - 1, e + Math.round(sr * 0.12));
  const out = ctx.createBuffer(2, e - s + 1, sr);
  out.copyToChannel(L.subarray(s, e + 1), 0); out.copyToChannel(R.subarray(s, e + 1), 1);
  // Short fades so the cut never clicks
  const f = Math.min(Math.round(sr * 0.004), out.length >> 2);
  [0, 1].forEach(c => { const d = out.getChannelData(c); for (let i = 0; i < f; i++) { const g = i / f; d[i] *= g; d[d.length - 1 - i] *= g; } });
  return out;
}

function msDraw() {
  const cv = $('msWave'); if (!cv) return;
  const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.max(1, r.width * dpr); cv.height = Math.max(1, r.height * dpr);
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
  const mid = cv.height / 2; g.fillStyle = '#8AA82C';
  if (MS.buf) {
    const d = MS.buf.getChannelData(0), step = d.length / cv.width;
    for (let x = 0; x < cv.width; x++) { let p = 0; for (let i = Math.floor(x * step); i < Math.floor((x + 1) * step); i++) { const v = Math.abs(d[i]); if (v > p) p = v; } const h = Math.max(1, p * mid * 0.95); g.fillRect(x, mid - h, 1, h * 2); }
  } else if (MS.on) {
    const w = cv.width * Math.min(1, MS.peak * 1.6); g.fillStyle = MS.peak > 0.9 ? '#e07060' : '#8AA82C';
    g.fillRect((cv.width - w) / 2, mid - 6 * dpr, w, 12 * dpr);
  }
}

function msTick() {
  if (!MS.on) return;
  const sec = REC.ctx.currentTime - MS.t;
  const t = $('msTime'); if (t) t.textContent = sec.toFixed(1) + ' s';
  msDraw();
  if (sec >= MS.max) { msStop(); return; }
  MS.raf = requestAnimationFrame(msTick);
}

async function msStart() {
  if (state.recording) { showToast('Stop the vocal recording first'); return; }
  try { await ensureRecChain(); } catch (e) { console.warn(e); showToast('The microphone could not be opened'); return; }
  msHook(); msHear(false);
  MS.blocks = []; MS.buf = null; MS.peak = 0; MS.t = REC.ctx.currentTime; MS.on = true;
  msUi('rec'); MS.raf = requestAnimationFrame(msTick);
}
function msStop() {
  if (!MS.on) return;
  MS.on = false; cancelAnimationFrame(MS.raf);
  setTimeout(() => {
    MS.buf = msBuild();
    if (!MS.buf) { msUi('idle'); showToast('Nothing was heard. Check your input in Audio settings.'); return; }
    msUi('done'); msDraw(); msHear(true);
  }, 150);
}
function msHear(play) {
  try { if (MS.src) { MS.src.stop(); MS.src = null; } } catch (e) {}
  if (!play || !MS.buf) return;
  const e = ensureAudio(), s = e.ctx.createBufferSource(); s.buffer = MS.buf; s.connect(e.ctx.destination); s.start(); MS.src = s;
}

async function msUse(where) {
  if (!MS.buf) return;
  msHear(false);
  const name = 'Mic take ' + (++MS.n);
  const id = await addSampleFromBlob(encodeWav24(MS.buf), name);
  if (typeof renderSamples === 'function') renderSamples();
  msClose();
  if (where === 'chop') { openChopper(null, -1, id); return; }
  let tr;
  if (where === 'pad') tr = ensurePadChannel(MS.pad);
  else {
    commit();
    const n = project.tracks.length + 1;
    tr = newTrack({ num: String(n).padStart(2, '0'), name, group: 'Drums', type: 'drum', sound: null, sample: id, color: TRACK_COLORS[n % TRACK_COLORS.length], bars: project.patBars, steps: mkSteps([]) });
    project.tracks.push(tr); if (live) buildStrip(live.e, tr);
  }
  await loadIntoChannel(tr, id, name);
  if (where === 'pad' && typeof renderPadsPanel === 'function') renderPadsPanel();
}

function msUi(mode) {
  const m = $('msSheet'); if (!m) return;
  m.dataset.mode = mode;
  const b = $('msRec');
  b.setAttribute('aria-label', mode === 'rec' ? 'Stop' : 'Record');
  $('msHint').textContent = mode === 'rec' ? 'Recording. Tap to stop.' : mode === 'done' ? 'Keep it, or tap record to try again.' : 'Tap to record. Silence at the start and end is trimmed.';
  if (mode !== 'done') { const t = $('msTime'); if (t && mode === 'idle') t.textContent = '0.0 s'; }
  m.querySelectorAll('[data-ms-use]').forEach(x => x.disabled = mode !== 'done');
  $('msPlay').disabled = mode !== 'done';
  if (mode === 'idle') { MS.buf = null; msDraw(); }
}

function openMicSampler(opts) {
  opts = opts || {}; MS.pad = opts.pad;
  let m = $('msSheet');
  if (!m) {
    m = document.createElement('div'); m.id = 'msSheet'; m.className = 'ms-sheet'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Record a sound');
    document.body.appendChild(m);
    m.addEventListener('click', ev => { if (ev.target === m) msClose(); });
  }
  const padBtn = MS.pad != null ? '<button class="ms-use primary" data-ms-use="pad">On pad ' + esc(padDef(MS.pad).key) + '</button>' : '';
  m.innerHTML = '<div class="ms-card">' +
    '<div class="ms-top"><b>Record a sound</b><button class="mini-btn" id="msClose" aria-label="Close">&#10005;</button></div>' +
    '<canvas id="msWave" class="ms-wave"></canvas>' +
    '<div class="ms-row"><button class="ms-rec" id="msRec" aria-label="Record"><span></span></button>' +
    '<div class="ms-info"><div id="msTime" class="ms-time">0.0 s</div><div id="msHint" class="ms-hint"></div></div>' +
    '<button class="mini-btn" id="msPlay" title="Hear it">&#9654; Play</button></div>' +
    '<div class="ms-uses">' + padBtn +
    '<button class="ms-use' + (padBtn ? '' : ' primary') + '" data-ms-use="chop">Chop it</button>' +
    '<button class="ms-use" data-ms-use="chan">New channel</button></div></div>';
  m.classList.add('open');
  $('msClose').onclick = msClose;
  $('msRec').onclick = () => MS.on ? msStop() : msStart();
  $('msPlay').onclick = () => msHear(true);
  m.querySelectorAll('[data-ms-use]').forEach(x => x.onclick = () => msUse(x.dataset.msUse));
  msUi('idle');
}
function msClose() {
  if (MS.on) { MS.on = false; cancelAnimationFrame(MS.raf); }
  msHear(false);
  const m = $('msSheet'); if (m) m.classList.remove('open');
}

const MIC_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

function wireMicSampler() {
  // Sounds: next to Import Audio
  const imp = $('importAudioBtn');
  if (imp && !$('micSampleBtn')) {
    const b = document.createElement('button'); b.className = 'add-track-btn'; b.id = 'micSampleBtn'; b.innerHTML = MIC_SVG + ' Record'; b.title = 'Record a sound with your mic';
    imp.after(b); b.onclick = () => openMicSampler();
  }
  // Chopper: on the empty page
  const ce = window.renderChopEmpty;
  if (ce) window.renderChopEmpty = function () {
    const r = ce.apply(this, arguments);
    const z = $('chDropZone');
    if (z && !$('chMicBtn')) { const b = document.createElement('button'); b.className = 'action-btn primary ch-mic'; b.id = 'chMicBtn'; b.innerHTML = MIC_SVG + ' Record with your mic'; b.onclick = ev => { ev.stopPropagation(); openMicSampler(); }; z.appendChild(b); }
    return r;
  };
  // Pads: under the selected pad
  const ps = window.renderPadSide;
  if (ps) window.renderPadSide = function () {
    const r = ps.apply(this, arguments);
    const side = $('padSide');
    if (side && !side.querySelector('.ps-mic')) { const b = document.createElement('button'); b.className = 'mini-btn ps-mic'; b.innerHTML = MIC_SVG + ' Record into this pad'; b.onclick = () => openMicSampler({ pad: padUi.sel }); side.appendChild(b); }
    return r;
  };
  const css = document.createElement('style');
  css.textContent =
    '.ms-sheet{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.55);display:none;align-items:flex-end;justify-content:center}' +
    '.ms-sheet.open{display:flex}' +
    '@media(min-width:700px){.ms-sheet{align-items:center}}' +
    '.ms-card{width:min(480px,100%);background:#141418;border:1px solid var(--border);border-radius:18px 18px 0 0;padding:16px;display:flex;flex-direction:column;gap:14px;box-shadow:0 -10px 40px rgba(0,0,0,.5)}' +
    '@media(min-width:700px){.ms-card{border-radius:18px}}' +
    '.ms-top{display:flex;align-items:center;justify-content:space-between;font-size:16px}' +
    '.ms-wave{width:100%;height:84px;background:#0c0c0f;border-radius:12px;border:1px solid var(--border)}' +
    '.ms-row{display:flex;align-items:center;gap:14px}' +
    '.ms-rec{width:68px;height:68px;border-radius:50%;border:3px solid #fff3;background:#1c1c22;display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none}' +
    '.ms-rec span{width:30px;height:30px;border-radius:50%;background:#e0453a;transition:all .15s}' +
    '.ms-sheet[data-mode="rec"] .ms-rec{border-color:#e0453a}' +
    '.ms-sheet[data-mode="rec"] .ms-rec span{width:24px;height:24px;border-radius:6px;animation:msPulse 1s infinite}' +
    '@keyframes msPulse{50%{opacity:.55}}' +
    '.ms-info{flex:1;min-width:0}.ms-time{font:700 22px/1 var(--mono,monospace);color:#fff}.ms-hint{font-size:12px;color:var(--text-muted);margin-top:4px}' +
    '.ms-uses{display:flex;gap:8px;flex-wrap:wrap}' +
    '.ms-use{flex:1 1 0;min-width:110px;padding:12px 10px;border-radius:12px;border:1px solid var(--border);background:#1b1d22;color:#fff;font-weight:700;font-size:14px;cursor:pointer}' +
    '.ms-use.primary{background:#8AA82C;color:#000;border-color:#8AA82C}.ms-use:disabled{opacity:.35;cursor:default}' +
    '.ch-mic{margin-top:14px;display:inline-flex;align-items:center;gap:8px}.ps-mic{display:inline-flex;align-items:center;gap:6px;margin-top:8px}' +
    '#micSampleBtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;grid-column:1/-1;flex:1 1 100%}';
  document.head.appendChild(css);
}
