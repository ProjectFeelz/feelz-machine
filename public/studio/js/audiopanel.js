/* FM Studio Audio panel: the dock tab for audio clips. Reverse, pitch, speed,
   gain, normalise and fades for the selected clip, plus one-click effects for its
   track. Every change keeps the original audio, so it can always be undone. */
'use strict';

const AP = { trackId: null, start: null };

function audioClipsAll() {
  const out = [];
  project.tracks.forEach(tr => tr.clips.forEach((c, i) => { if (c.kind === 'audio' && runtime.buffers[c.sample]) out.push({ tr, c, i }); }));
  return out;
}
function apCurrent() {
  const all = audioClipsAll(); if (!all.length) return null;
  // The clip you clicked wins, then the one shown last, then the first audio clip.
  if (state.selClip) { const tr = trackById(state.selClip.trackId), c = tr && tr.clips[state.selClip.index]; if (c && c.kind === 'audio') { AP.trackId = tr.id; AP.start = c.start; } }
  return all.find(x => x.tr.id === AP.trackId && Math.abs(x.c.start - AP.start) < 1e-6) || all.find(x => x.tr.id === state.selected) || all[0];
}
const apSecs = (c, buf) => Math.max(0.01, Math.min(secondsBetween(c.start, c.start + c.len), buf.duration - (c.offset || 0)));
const apDb = g => g > 0 ? 20 * Math.log10(g) : -60;

function reverseClip(tr, c) {
  const meta = project.samples[c.sample] || {}, buf = runtime.buffers[c.sample];
  const secs = apSecs(c, buf), off = c.offset || 0;
  let id = meta.revOf && runtime.buffers[meta.revOf] ? meta.revOf : Object.keys(project.samples).find(k => project.samples[k].revOf === c.sample && runtime.buffers[k]);
  if (!id) {
    const out = ensureAudio().ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) { const s = buf.getChannelData(ch), d = out.getChannelData(ch), n = s.length; for (let i = 0; i < n; i++) d[i] = s[n - 1 - i]; }
    id = uid('s');
    runtime.buffers[id] = out; runtime.blobs[id] = encodeWav24(out); runtime.peaks[id] = computePeaks(out);
    project.samples[id] = { name: (meta.name || 'Audio').replace(/ \(reversed\)$/, '') + ' (reversed)', dur: out.duration, path: null, type: 'audio/wav', revOf: c.sample };
  }
  commit();
  // The same stretch of audio stays in the clip, played backwards.
  // Going backwards remembers where the clip started, so going forwards again lands
  // exactly there even when the clip runs past the end of its audio.
  if (meta.revOf && c.revOffset != null) { c.offset = c.revOffset; delete c.revOffset; }
  else { if (!meta.revOf) c.revOffset = off; c.offset = Math.max(0, buf.duration - (off + secs)); }
  c.sample = id;
  const fi = c.fadeIn, fo = c.fadeOut; c.fadeIn = fo; c.fadeOut = fi; if (!c.fadeIn) delete c.fadeIn; if (!c.fadeOut) delete c.fadeOut;
  renderPlaylist(); renderAudioPanel(); markDirty();
  showToast(project.samples[id].revOf ? 'Reversed' : 'Playing forwards again');
}
function normaliseClip(c) {
  const buf = runtime.buffers[c.sample], sr = buf.sampleRate, a = Math.floor((c.offset || 0) * sr), b = Math.min(buf.length, a + Math.floor(apSecs(c, buf) * sr));
  let pk = 0; for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = a; i < b; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
  if (pk < 1e-5) { showToast('That clip is silent'); return; }
  commit(); c.gain = +Math.min(8, 0.966 / pk).toFixed(3);
  renderPlaylist(); renderAudioPanel(); markDirty();
  showToast('Peak set to -0.3 dB (' + (apDb(c.gain) >= 0 ? '+' : '') + apDb(c.gain).toFixed(1) + ' dB)');
}
async function speedClip(tr, i, factor) {
  const c = tr.clips[i];
  const len = factor === 'bar' ? Math.max(1, Math.round(c.len)) : clamp(c.len * factor, 1 / 16, TOTAL_BARS - c.start);
  if (Math.abs(len - c.len) < 1e-4) { showToast('Already on the bar'); return; }
  await stretchClip(tr, i, len);
  AP.start = tr.clips[i].start; renderAudioPanel();
}
const QUICK_FX = [['Space', 'reverb'], ['Echo', 'tape-delay'], ['Warmth', 'drive'], ['Lo-fi', 'bitcrush'], ['Chorus', 'chorus'], ['Wobble', 'wobble'], ['Width', 'ms-eq'], ['Lift', 'fm-lift']];

function drawApWave(cv, c, buf) {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 600, H = cv.clientHeight || 120;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const sr = buf.sampleRate, a = Math.floor((c.offset || 0) * sr), secs = apSecs(c, buf), n = Math.floor(secs * sr), gain = c.gain == null ? 1 : c.gain;
  const tr = trackById(AP.trackId), col = (tr && tr.color) || '#14B8A6';
  g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, H / 2, W, 1);
  g.fillStyle = col;
  const d0 = buf.getChannelData(0), d1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d0, per = Math.max(1, Math.floor(n / W));
  for (let x = 0; x < W; x++) {
    let mn = 0, mx = 0; const s = a + x * per;
    for (let j = 0; j < per; j += Math.max(1, per >> 6)) { const v = (d0[s + j] + d1[s + j]) / 2 || 0; if (v < mn) mn = v; if (v > mx) mx = v; }
    // Fades shape the drawing the way they shape the sound.
    const t = x / W * secs, fade = Math.min(1, c.fadeIn ? t / c.fadeIn : 1, c.fadeOut ? (secs - t) / c.fadeOut : 1);
    const k = Math.min(1, gain * Math.max(0, fade));
    g.fillRect(x, H / 2 - mx * k * H / 2, 1, Math.max(1, (mx - mn) * k * H / 2));
  }
  if (c.fadeIn) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(c.fadeIn / secs * W, 0); g.lineTo(0, H); g.fill(); }
  if (c.fadeOut) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(W, 0); g.lineTo(W - c.fadeOut / secs * W, 0); g.lineTo(W, H); g.fill(); }
}

function renderAudioPanel() {
  const body = $('audioBody'); if (!body || !isPanelOpen('audioPanel')) return;
  const cur = apCurrent();
  if (!cur) { body.innerHTML = '<div class="list-empty">Add audio to the playlist (record, import, or drag a sound in), then click its clip to shape it here.</div>'; return; }
  const { tr, c, i } = cur, buf = runtime.buffers[c.sample], meta = project.samples[c.sample] || {};
  AP.trackId = tr.id; AP.start = c.start;
  const secs = apSecs(c, buf), gain = c.gain == null ? 1 : c.gain, maxFade = +(secs / 2).toFixed(2);
  const all = audioClipsAll();
  body.innerHTML =
    '<div class="ap-top"><select id="apPick" class="cr-select" title="Which clip">' + all.map(x => '<option value="' + x.tr.id + '|' + x.c.start + '"' + (x === cur || (x.tr === tr && x.c === c) ? ' selected' : '') + '>TRK ' + x.tr.num + ' · ' + esc(x.tr.name) + ' · bar ' + (Math.floor(x.c.start) + 1) + '</option>').join('') + '</select>' +
      '<span class="ap-name">' + esc(meta.name || 'Audio') + (meta.revOf ? ' <b class="ap-chip">REVERSED</b>' : '') + (c.semis ? ' <b class="ap-chip">' + (c.semis > 0 ? '+' : '') + c.semis + ' st</b>' : '') + '</span>' +
      '<button class="mini-btn" data-ap="play" title="Hear this clip">▶ Play</button></div>' +
    '<canvas class="ap-wave" id="apWave"></canvas>' +
    '<div class="ap-grid">' +
      '<div class="ap-box"><div class="ap-lbl">Direction</div><button class="mini-btn' + (meta.revOf ? ' active' : '') + '" data-ap="rev">Reverse</button></div>' +
      '<div class="ap-box"><div class="ap-lbl">Pitch</div><div class="ap-row"><button class="mini-btn" data-ap="p-12">-12</button><button class="mini-btn" data-ap="p-1">-1</button><b class="ap-val">' + ((c.semis || 0) > 0 ? '+' : '') + (c.semis || 0) + '</b><button class="mini-btn" data-ap="p1">+1</button><button class="mini-btn" data-ap="p12">+12</button></div><small>Like a turntable: higher is also faster</small></div>' +
      '<div class="ap-box"><div class="ap-lbl">Speed (same pitch)</div><div class="ap-row"><button class="mini-btn" data-ap="s0.5">Double speed</button><button class="mini-btn" data-ap="s2">Half speed</button><button class="mini-btn" data-ap="sbar">Fit to bars</button></div></div>' +
      '<div class="ap-box"><div class="ap-lbl">Gain <b class="ap-val" id="apGainV">' + (apDb(gain) >= 0 ? '+' : '') + apDb(gain).toFixed(1) + ' dB</b></div><input type="range" id="apGain" min="-24" max="12" step="0.5" value="' + Math.max(-24, apDb(gain)).toFixed(1) + '"><button class="mini-btn" data-ap="norm">Normalise</button></div>' +
      '<div class="ap-box"><div class="ap-lbl">Fade in <b class="ap-val" id="apFiV">' + (c.fadeIn || 0).toFixed(2) + ' s</b></div><input type="range" id="apFi" min="0" max="' + maxFade + '" step="0.01" value="' + Math.min(maxFade, c.fadeIn || 0) + '">' +
        '<div class="ap-lbl">Fade out <b class="ap-val" id="apFoV">' + (c.fadeOut || 0).toFixed(2) + ' s</b></div><input type="range" id="apFo" min="0" max="' + maxFade + '" step="0.01" value="' + Math.min(maxFade, c.fadeOut || 0) + '"></div>' +
      '<div class="ap-box"><div class="ap-lbl">Track</div><div class="ap-row"><button class="mini-btn' + (tr.mono ? ' active' : '') + '" data-ap="mono">Mono</button><button class="mini-btn" data-ap="chop">Chop it</button><button class="mini-btn" data-ap="reset">Reset clip</button></div></div>' +
    '</div>' +
    '<div class="ap-fx"><span class="ap-lbl">One-click effects on ' + esc(tr.name) + '</span>' + QUICK_FX.filter(([, id]) => FMStudio.getPlugin(id)).map(([l, id]) => '<button class="mini-btn' + ((tr.chain || []).some(f => f.plugin === id) ? ' active' : '') + '" data-fx="' + id + '">' + l + '</button>').join('') + '<button class="mini-btn" data-ap="mixer">All effects</button></div>';
  requestAnimationFrame(() => { const cv = $('apWave'); if (cv) drawApWave(cv, c, buf); });

  $('apPick').onchange = ev => { const [id, st] = ev.target.value.split('|'); AP.trackId = id; AP.start = parseFloat(st); state.selClip = null; renderAudioPanel(); };
  const bindSlider = (id, key, fmt) => {
    const el = $(id);
    el.addEventListener('pointerdown', () => commit());
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      if (key === 'gain') c.gain = +Math.pow(10, v / 20).toFixed(4); else if (v > 0) c[key] = v; else delete c[key];
      $(id + 'V').textContent = fmt(v); drawApWave($('apWave'), c, buf); markDirty();
    });
    el.addEventListener('change', () => renderPlaylist());
  };
  bindSlider('apGain', 'gain', v => (v >= 0 ? '+' : '') + v.toFixed(1) + ' dB');
  bindSlider('apFi', 'fadeIn', v => v.toFixed(2) + ' s');
  bindSlider('apFo', 'fadeOut', v => v.toFixed(2) + ' s');
  body.onclick = ev => {
    const fx = ev.target.closest('[data-fx]');
    if (fx) {
      const id = fx.dataset.fx, at = (tr.chain || []).findIndex(f => f.plugin === id);
      if (at >= 0) { commit(); tr.chain.splice(at, 1); tr.fx = tr.chain.length > 0; refreshStrip(tr); renderPlaylist(); showToast(FMStudio.getPlugin(id).name + ' off ' + tr.name); }
      else addPluginToTrack(tr, id, true);
      setTimeout(renderAudioPanel, 50); return;
    }
    const b = ev.target.closest('[data-ap]'); if (!b) return;
    const a = b.dataset.ap;
    if (a === 'play') { const e = ensureAudio(), src = e.ctx.createBufferSource(), g = e.ctx.createGain(); stopPreview(); src.buffer = buf; if (c.semis) src.detune.value = c.semis * 100; g.gain.value = gain; src.connect(g).connect(e.ctx.destination); src.start(0, c.offset || 0, secs); previewSrc = src; }
    else if (a === 'rev') reverseClip(tr, c);
    else if (a[0] === 'p') { commit(); c.semis = clamp((c.semis || 0) + parseInt(a.slice(1), 10), -24, 24); if (!c.semis) delete c.semis; renderPlaylist(); renderAudioPanel(); markDirty(); }
    else if (a === 'sbar') speedClip(tr, i, 'bar');
    else if (a[0] === 's') speedClip(tr, i, parseFloat(a.slice(1)));
    else if (a === 'norm') normaliseClip(c);
    else if (a === 'mono') { commit(); tr.mono = !tr.mono; refreshStrip(tr); applyMixAll(); renderAudioPanel(); showToast(tr.name + (tr.mono ? ' is mono' : ' is stereo')); }
    else if (a === 'chop') openChopper(tr.id, i);
    else if (a === 'mixer') showDock('mixer');
    else if (a === 'reset') {
      commit();
      if (meta.revOf && runtime.buffers[meta.revOf]) { c.offset = c.revOffset != null ? c.revOffset : Math.max(0, buf.duration - ((c.offset || 0) + secs)); c.sample = meta.revOf; delete c.revOffset; }
      ['semis', 'gain', 'fadeIn', 'fadeOut'].forEach(k => delete c[k]);
      renderPlaylist(); renderAudioPanel(); markDirty(); showToast('Clip back to how it came in. Stretching stays; Ctrl+Z undoes that.');
    }
  };
}

/* ---- The channel that's sounding glows, in the rack and on the playlist ---- */
function wireSoundingGlow() {
  // The glow follows the level in four steps and is only touched when the step changes,
  // and a channel keeps glowing for a moment between hits, so the page repaints a few
  // times a beat instead of thirty times a second.
  let last = 0; const lit = new Map();   // element -> { q, seen }
  const clear = () => { lit.forEach((v, el) => { el.classList.remove('sounding'); el.style.removeProperty('--lvl'); }); lit.clear(); };
  const tick = t => {
    requestAnimationFrame(tick);
    if (!state.isPlaying || !live) { if (lit.size) clear(); return; }
    if (t - last < 50) return; last = t;
    project.tracks.forEach(tr => {
      const s = live.e.strips[tr.id]; if (!s || !s.meter) return;
      const lvl = meterLevel(s.meter); if (lvl < 0.3) return;
      const q = Math.min(1, Math.ceil(lvl * 4) / 4);
      document.querySelectorAll('.cr-row[data-id="' + tr.id + '"] .cr-badge, .track-row[data-id="' + tr.id + '"] .th-name').forEach(el => {
        const cur = lit.get(el);
        if (!cur) { el.classList.add('sounding'); el.style.setProperty('--lvl', q); lit.set(el, { q, seen: t }); return; }
        cur.seen = t;
        if (cur.q !== q) { cur.q = q; el.style.setProperty('--lvl', q); }
      });
    });
    lit.forEach((v, el) => { if (t - v.seen > 180 || !el.isConnected) { el.classList.remove('sounding'); el.style.removeProperty('--lvl'); lit.delete(el); } });
  };
  requestAnimationFrame(tick);
}

/* ---- The Mixer and the Chopper open taller; the dock goes back to your height after ----
   The Mixer leaves just the playlist's snap bar showing (you rarely arrange while you
   mix). The Chopper leaves about three playlist rows. A height you set yourself on
   either tab is remembered for that tab. */
const DOCK_TALL = { mixer: 56, chop: 250, roll: 56 };
function wireTallDocks() {
  const show = window.showDock, close = window.closeDock;
  const root = document.documentElement, cur = () => parseInt(getComputedStyle(root).getPropertyValue('--dock-h'), 10) || 0;
  const tallFor = id => { const ta = document.querySelector('.timeline-area'); const top = ta ? ta.getBoundingClientRect().top : 160; return Math.max(320, Math.round(window.innerHeight - top - DOCK_TALL[id])); };
  let saved = null, tab = null, setTo = 0;
  const leave = () => {
    if (saved == null) return;
    const now = cur(); if (now && Math.abs(now - setTo) > 4) try { localStorage.setItem('fm-dock-h-' + tab, String(now)); } catch (e) {}
    root.style.setProperty('--dock-h', saved + 'px'); saved = null; tab = null;
    if (isPanelOpen('rollPanel')) renderPianoRoll();
  };
  window.showDock = function (id) {
    if (id !== tab) leave();
    const r = show.apply(this, arguments);
    if (DOCK_TALL[id] && !isMobile() && saved == null) {
      saved = cur(); tab = id;
      let h = tallFor(id); try { const mine = parseInt(localStorage.getItem('fm-dock-h-' + id), 10); if (mine) h = Math.min(mine, window.innerHeight - 140); } catch (e) {}
      setTo = h; root.style.setProperty('--dock-h', h + 'px');
      setTimeout(() => { if (id === 'mixer' && typeof renderMixer === 'function') renderMixer(); if (id === 'chop' && typeof drawChop === 'function' && typeof chop !== 'undefined' && chop.buf) drawChop(); }, 30);
    }
    return r;
  };
  window.closeDock = function () { leave(); return close.apply(this, arguments); };
  // Opening a track's notes (clip double-click, the rack's piano-roll preview) skips
  // showDock, so the roll gets its height here too.
  const roll = window.openPianoRoll;
  window.openPianoRoll = function () {
    const r = roll.apply(this, arguments);
    if (tab !== 'roll' && isPanelOpen('rollPanel') && !isMobile()) {
      if (tab) leave();
      saved = cur(); tab = 'roll';
      let h = tallFor('roll'); try { const mine = parseInt(localStorage.getItem('fm-dock-h-roll'), 10); if (mine) h = Math.min(mine, window.innerHeight - 140); } catch (e) {}
      setTo = h; root.style.setProperty('--dock-h', h + 'px'); renderPianoRoll();
    }
    return r;
  };
}

function wireAudioPanel() {
  if ($('audioPanel')) return;
  const sec = document.createElement('section');
  sec.className = 'float-panel'; sec.id = 'audioPanel'; sec.setAttribute('aria-label', 'Audio');
  sec.innerHTML = '<div class="fp-head"><div class="ttl">Audio</div><div class="ctl"><button class="mini-btn" data-dock-close title="Fold the panel down" aria-label="Close">&#10005;</button></div></div><div class="fp-body ap-body" id="audioBody"></div>';
  const chop = $('chopPanel'); chop.parentNode.insertBefore(sec, chop);
  const css = document.createElement('style');
  css.textContent =
    '.ap-body{padding:10px 14px;overflow:auto}.ap-top{display:flex;gap:10px;align-items:center;margin-bottom:8px}.ap-top select{max-width:300px}.ap-name{flex:1;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.ap-chip{font-size:9px;padding:1px 5px;border-radius:3px;background:#3B82F6;color:#fff;margin-left:4px;font-family:var(--font-mono)}' +
    '.ap-wave{width:100%;height:110px;display:block;background:var(--bg-app);border:1px solid var(--border);border-radius:8px}' +
    '.ap-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px;margin-top:10px}.ap-box{background:var(--bg-surface);border:1px solid var(--border-subtle);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px}' +
    '.ap-box small{opacity:.55;font-size:10px}.ap-lbl{font-size:10px;letter-spacing:.06em;text-transform:uppercase;opacity:.7;display:flex;justify-content:space-between}.ap-row{display:flex;gap:4px;flex-wrap:wrap;align-items:center}.ap-val{font-family:var(--font-mono);font-size:11px;color:#8AA82C;text-transform:none;letter-spacing:0}' +
    '.cr-badge.sounding,.th-name.sounding{box-shadow:0 0 calc(4px + var(--lvl,0.5) * 16px) var(--trk-color),inset 0 0 calc(var(--lvl,0.5) * 10px) color-mix(in srgb,var(--trk-color) 45%,transparent);border-color:var(--trk-color);color:#fff}' +
    '.th-name.sounding{border-radius:6px;padding:0 4px}' +
    '.ap-box input[type=range]{width:100%}.ap-fx{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px}.ap-fx .ap-lbl{margin-right:4px}.ap-body .mini-btn.active{background:#8AA82C;color:#0E1115}';
  document.head.appendChild(css);
  // The tab sits between Piano Roll and Pads.
  const at = DOCK_TABS.findIndex(t => t.id === 'pads');
  DOCK_TABS.splice(at < 0 ? DOCK_TABS.length : at, 0, { id: 'audio', label: 'Audio', key: 'Shift+F7', el: 'audioPanel', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0"/></svg>' });
  document.querySelectorAll('.dock-tabs').forEach(el => { el.outerHTML = dockTabsHtml(); });
  sec.querySelector('.ttl').innerHTML = dockTabsHtml();
  new MutationObserver(syncDockButtons).observe(sec, { attributes: true, attributeFilter: ['class'] });
  const show = window.showDock;
  window.showDock = function (id, trackId) {
    if (id !== 'audio') return show.apply(this, arguments);
    DOCK_TABS.forEach(t => { if (t.id !== 'audio') hideDockEl(t); });
    dockTab = 'audio'; openPanel('audioPanel'); renderAudioPanel(); syncDockButtons();
  };
  // The panel follows the clip you click on the playlist.
  $('tracksContainer').addEventListener('pointerup', ev => { if (ev.target.closest('.pl-clip') && isPanelOpen('audioPanel')) setTimeout(renderAudioPanel, 0); });
  window.addEventListener('keydown', ev => { if (ev.key === 'F7' && ev.shiftKey && !typingTarget(ev.target)) { ev.preventDefault(); ev.stopImmediatePropagation(); const cur = currentDock(); if (cur && cur.id === 'audio') closeDock(); else showDock('audio'); } }, true);
  window.addEventListener('resize', () => { if (isPanelOpen('audioPanel')) renderAudioPanel(); });
  wireSoundingGlow(); wireTallDocks();
}
