/* FM Studio sampler.
   - Sample channels: any one-shot can sit on a Channel Rack row (and be chopped from a longer sound).
   - FM Sampler: a playable instrument built from one sample, the same shape as a Decent Sampler
     preset (root note, envelope, filter, chorus, reverb, delay), so Feelz packs carry over exactly.
   - Sound Packs: Feelz packs with cover art, listed in the Track Explorer.
   - The Chopper: double-click an audio clip to highlight, tap and auto-slice it, fit it to the
     tempo, then send the slices to the FEEL pads, each pad its own channel with its own mixer
     strip and effects. Hold a pad with Stutter on to retrigger it in time. */
'use strict';

/* ---------- Sample channels ---------- */
function playDrum(e, tr, vel, when, pm) {
  const buf = tr.sample && runtime.buffers[tr.sample];
  if (!buf) { voice(e, tr.sound || 'kick', vel, when, stripDest(e, tr), (pm || 1) * Math.pow(2, (tr.tune || 0) / 12)); return; }
  const src = e.ctx.createBufferSource(), g = e.ctx.createGain();
  src.buffer = buf;
  src.playbackRate.value = (tr.rate || 1) * Math.pow(2, (tr.tune || 0) / 12) * (pm || 1);
  const from = tr.sliceStart || 0, to = tr.sliceEnd || buf.duration;
  g.gain.value = vel;
  src.connect(g).connect(stripDest(e, tr));
  src.start(when, from, Math.max(0.005, to - from) / src.playbackRate.value);
  (e.sources = e.sources || []).push(src);
  src.onended = () => { const i = e.sources.indexOf(src); if (i >= 0) e.sources.splice(i, 1); };
}
/* Load a sound into a channel (from the explorer, My Sounds, your PC or a chop). */
async function loadIntoChannel(tr, sampleId, name) {
  commit();
  tr.sample = sampleId; tr.sound = null; tr.sliceStart = 0; tr.sliceEnd = 0;
  if (name) tr.name = name.slice(0, 24);
  state.loadInto = null;
  renderAll();
  const e = ensureAudio(); playDrum(e, tr, 0.85, e.ctx.currentTime, 1);
  showToast('Loaded into TRK ' + tr.num);
}

/* ---------- FM Sampler (Decent Sampler style instrument) ---------- */
const smpCache = new WeakMap();
function smpBuffer(ctx, src) {
  let m = smpCache.get(ctx); if (!m) { m = new Map(); smpCache.set(ctx, m); }
  if (!m.has(src)) m.set(src, fetch(src).then(r => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }).then(ab => ctx.decodeAudioData(ab)).then(b => { m.set(src, b); return b; }));
  const v = m.get(src); return v instanceof AudioBuffer ? v : null;
}
const noteNum = n => { if (typeof n === 'number') return n; const m = /^([A-Ga-g])(#|b)?(-?\d+)$/.exec(String(n)); if (!m) return 60; const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()]; return base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (parseInt(m[3], 10) + 2) * 12; };

FMStudio.registerInstrument({
  id: 'fm-sampler', name: 'FM Sampler', category: 'Instruments',
  params: [
    { key: 'gain', label: 'Level', min: 0, max: 2, def: 1 },
    { key: 'attack', label: 'Fade In', min: 0.001, max: 4, def: 0.01, fmt: v => v.toFixed(2) + ' s' },
    { key: 'decay', label: 'Punch', min: 0.02, max: 10, def: 1, fmt: v => v.toFixed(2) + ' s' },
    { key: 'sustain', label: 'Hold', min: 0, max: 1, def: 1 },
    { key: 'release', label: 'Fade Out', min: 0.02, max: 5, def: 0.6, fmt: v => v.toFixed(2) + ' s' },
    { key: 'cutoff', label: 'Filter', min: 60, max: 22000, def: 22000, fmt: v => v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : Math.round(v) + ' Hz' },
    { key: 'reso', label: 'Sauce', min: 0, max: 1, def: 0.1 },
    { key: 'chorus', label: 'Chorus', min: 0, max: 1, def: 0 },
    { key: 'chorusDepth', label: 'Chorus Depth', min: 0, max: 1, def: 0.2 },
    { key: 'chorusRate', label: 'Chorus Rate', min: 0, max: 1, def: 0.2 },
    { key: 'reverb', label: 'Reverb', min: 0, max: 1, def: 0 },
    { key: 'roomSize', label: 'Reverb Size', min: 0, max: 1, def: 0.3 },
    { key: 'damping', label: 'Reverb Damping', min: 0, max: 1, def: 0.3 },
    { key: 'delay', label: 'Delay', min: 0, max: 1, def: 0 },
    { key: 'delayTime', label: 'Delay Time', min: 0.02, max: 1.5, def: 0.4, fmt: v => Math.round(v * 1000) + ' ms' },
    { key: 'delayFeedback', label: 'Delay Feedback', min: 0, max: 0.9, def: 0.2 },
    { key: 'tune', label: 'Tune', min: -24, max: 24, def: 0, fmt: v => Math.round(v) + ' st' }
  ],
  face: { accent: '#A855F7', controls: [
    { param: 'reverb', kind: 'knob', x: 32, y: 80, size: 80, label: 'REVERB' }, { param: 'roomSize', kind: 'knob', x: 128, y: 80, size: 80, label: 'SIZE' },
    { param: 'damping', kind: 'knob', x: 224, y: 80, size: 80, label: 'DAMPING' }, { param: 'cutoff', kind: 'knob', x: 336, y: 72, size: 96, label: 'FILTER' },
    { param: 'reso', kind: 'knob', x: 448, y: 80, size: 80, label: 'SAUCE' }, { param: 'gain', kind: 'fader', x: 640, y: 80, w: 48, h: 280, label: 'LEVEL' },
    { param: 'chorus', kind: 'knob', x: 32, y: 240, size: 72, label: 'CHORUS' }, { param: 'chorusDepth', kind: 'knob', x: 120, y: 240, size: 72, label: 'DEPTH' },
    { param: 'chorusRate', kind: 'knob', x: 208, y: 240, size: 72, label: 'RATE' }, { param: 'delay', kind: 'knob', x: 312, y: 240, size: 72, label: 'DELAY' },
    { param: 'attack', kind: 'slider', x: 416, y: 224, w: 176, label: 'FADE IN' }, { param: 'release', kind: 'slider', x: 416, y: 288, w: 176, label: 'FADE OUT' },
    { param: 'tune', kind: 'knob', x: 544, y: 80, size: 72, label: 'TUNE' }
  ] },
  async load(ctx) {
    const srcs = new Set();
    if (project) project.tracks.forEach(t => { if (t.instrument === 'fm-sampler' && t.instParams && t.instParams.src) srcs.add(t.instParams.src); });
    await Promise.all([...srcs].map(s => { smpBuffer(ctx, s); return Promise.resolve(smpCache.get(ctx).get(s)).catch(() => null); }));
  },
  create(ctx, params) {
    const out = ctx.createGain(), filt = ctx.createBiquadFilter(), dry = ctx.createGain();
    filt.type = 'lowpass';
    // chorus: two short modulated delays
    const chIn = ctx.createGain(), chWet = ctx.createGain(), lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    const cd1 = ctx.createDelay(0.05), cd2 = ctx.createDelay(0.05), cm = ctx.createChannelMerger(2);
    cd1.delayTime.value = 0.012; cd2.delayTime.value = 0.017;
    lfo.connect(lfoG); lfoG.connect(cd1.delayTime); lfoG.connect(cd2.delayTime); lfo.start();
    chIn.connect(cd1).connect(cm, 0, 0); chIn.connect(cd2).connect(cm, 0, 1); cm.connect(chWet);
    // reverb and delay sends
    const verb = ctx.createConvolver(), vWet = ctx.createGain(), del = ctx.createDelay(2), dFb = ctx.createGain(), dWet = ctx.createGain();
    const sum = ctx.createGain();
    filt.connect(dry).connect(sum); filt.connect(chIn); chWet.connect(sum);
    sum.connect(out); sum.connect(verb).connect(vWet).connect(out);
    sum.connect(del); del.connect(dFb).connect(del); del.connect(dWet).connect(out);
    const auto = {};
    const P = k => (auto[k] != null ? auto[k] : params[k] != null ? params[k] : (FMStudio.getInstrument('fm-sampler').params.find(x => x.key === k) || {}).def);
    let roomKey = '';
    const apply = () => {
      filt.frequency.value = P('cutoff'); filt.Q.value = 0.5 + P('reso') * 14;
      dry.gain.value = 1; chWet.gain.value = P('chorus') * 0.9;
      lfo.frequency.value = 0.1 + P('chorusRate') * 4; lfoG.gain.value = 0.0005 + P('chorusDepth') * 0.006;
      vWet.gain.value = P('reverb') * 1.4; dWet.gain.value = P('delay') * 0.8;
      del.delayTime.value = P('delayTime'); dFb.gain.value = P('delayFeedback');
      out.gain.value = P('gain');
      const k = P('roomSize').toFixed(2) + P('damping').toFixed(2);
      if (k !== roomKey) { roomKey = k; verb.buffer = makeRoom(ctx, 0.5 + P('roomSize') * 5, P('damping'), 1); }
    };
    apply();
    const voices = new Set();
    return {
      output: out,
      noteOn(m, vel, t) {
        const buf = params.src && smpBuffer(ctx, params.src); if (!buf) return null;
        const src = ctx.createBufferSource(), amp = ctx.createGain();
        src.buffer = buf;
        src.playbackRate.value = Math.pow(2, (m - noteNum(params.root || 'C3') + P('tune')) / 12) * pitchMult();
        const a = P('attack'), d = P('decay'), s = P('sustain');
        amp.gain.setValueAtTime(0.0001, t); amp.gain.linearRampToValueAtTime(vel, t + Math.max(0.002, a));
        amp.gain.setTargetAtTime(Math.max(0.0001, vel * s), t + a, Math.max(0.01, d / 3));
        src.connect(amp).connect(filt); src.start(t);
        const v = { stop(at) { const w = Math.max(at, t + 0.003); amp.gain.cancelScheduledValues(w); amp.gain.setTargetAtTime(0.0001, w, Math.max(0.01, P('release') / 4)); try { src.stop(w + P('release') + 0.2); } catch (e) {} } };
        voices.add(v); src.onended = () => voices.delete(v);
        return v;
      },
      set(k, v, isAuto) { if (isAuto) auto[k] = v; else params[k] = v; apply(); },
      clearAuto() { Object.keys(auto).forEach(k => delete auto[k]); apply(); },
      dispose() { try { lfo.stop(); } catch (e) {} disposeAll([out, filt, dry, chIn, chWet, verb, vWet, del, dFb, dWet, sum]); }
    };
  }
});

/* ---------- Sound packs ---------- */
const PACKS = { list: [], loaded: false };
async function loadPacks() {
  try { const r = await fetch('library/packs.json', { cache: 'no-cache' }); PACKS.list = (await r.json()).packs || []; }
  catch (e) { PACKS.list = []; }
  PACKS.loaded = true;
  if (typeof renderSamples === 'function') renderSamples();
}
function packPresetParams(pack, pr) { return Object.assign({ src: 'library/' + pack.dir + '/' + pr.file, root: pr.root || 'C3' }, pr.params || {}); }
async function previewPackPreset(pack, pr) {
  const e = ensureAudio();
  if (pack.kind === 'synth') { const v = synthVoice(e, Object.assign({}, SYNTH_PRESETS['Feelz Keys'], pr.params), 60, e.ctx.currentTime, 0.7, e.master); v.stop(e.ctx.currentTime + 1.2); return; }
  const src = 'library/' + pack.dir + '/' + pr.file;
  smpBuffer(e.ctx, src);
  const buf = await smpCache.get(e.ctx).get(src);
  if (buf && typeof previewBuffer === 'function') previewBuffer(buf);
}
function addPackPresetTrack(pack, pr) {
  commit();
  const n = project.tracks.length + 1, num = String(n).padStart(2, '0');
  const isSynth = pack.kind === 'synth';
  const tr = newTrack({ num, name: pr.name.slice(0, 22), group: 'Instruments', type: 'synth', sound: null, color: pack.color || TRACK_COLORS[(n - 1) % TRACK_COLORS.length], bars: 4,
    instrument: isSynth ? 'fm-synth' : 'fm-sampler',
    instParams: isSynth ? {} : packPresetParams(pack, pr),
    synth: isSynth ? Object.assign({ preset: pr.name }, SYNTH_PRESETS['Feelz Keys'], pr.params) : Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']) });
  if (isSynth) upgradeSynth(tr.synth);
  project.tracks.push(tr); state.selected = tr.id;
  if (live) { const e = live.e; if (!isSynth) smpBuffer(e.ctx, tr.instParams.src); buildStrip(e, tr); }
  renderAll();
  if (typeof showDock === 'function') showDock('roll', tr.id); else openPianoRoll(tr.id);
  showToast(pr.name + ' from ' + pack.name + ' is on TRK ' + num);
}

/* ---------- FEEL pads can point at channels ---------- */
function padChannel(i) { const id = project.pads && project.pads[i]; return id && trackById(id); }
function fireChannel(tr, vel) { const e = ensureAudio(); playDrum(e, tr, vel || 0.85, e.ctx.currentTime, 1); }

/* ---------- The Chopper ---------- */
const chop = { trackId: null, clipIndex: -1, sample: null, buf: null, slices: [], sel: null, stutter: 0, bpm: 0, playing: null, raf: 0, startAt: 0, startOff: 0, held: new Map() };
const STUTTERS = [{ label: 'Off', div: 0 }, { label: '1/8', div: 2 }, { label: '1/16', div: 4 }, { label: '1/32', div: 8 }];

function openChopper(trackId, clipIndex, sampleIdOverride) {
  const tr = trackById(trackId), c = tr && tr.clips[clipIndex];
  const sampleId = sampleIdOverride || (c && c.sample);
  const buf = sampleId && runtime.buffers[sampleId];
  if (!buf) { showToast('That audio is not loaded on this device yet'); return; }
  Object.assign(chop, { trackId, clipIndex, sample: sampleId, buf, sel: null, playing: null });
  chop.slices = (project.samples[sampleId].slices || []).slice();
  chop.bpm = project.samples[sampleId].bpm || estimateBpm(buf);
  let m = $('chopperPage');
  if (!m) { m = document.createElement('div'); m.id = 'chopperPage'; m.className = 'chopper'; $('chopBody').appendChild(m); }
  const empty = $('chopEmpty'); if (empty) empty.hidden = true;
  // Detection: BPM and key from the name, BPM from the audio when the name has none, slices on the hits.
  const tags = typeof pathTags === 'function' ? pathTags(project.samples[sampleId].name) : {};
  if (!project.samples[sampleId].bpm && tags.bpm) chop.bpm = tags.bpm;
  const fresh = !chop.slices.length;
  m.innerHTML = '<div class="ch-main">' +
    '<div class="ch-head"><b>CHOPPER</b><span class="ch-name">' + esc(project.samples[sampleId].name) + ' \u2022 ' + fmtClock(buf.duration) + '</span>' +
      '<span class="fx-note">Drag to highlight. Tap T (or the Tap button) while it plays to drop slices. Double-click a slice line to remove it.</span>' +
      '</div>' +
    '<div class="ch-tools">' +
      '<button class="action-btn" id="chPlay">Play</button><button class="action-btn" id="chPlaySel">Play highlight</button><button class="action-btn" id="chTap">Tap (T)</button>' +
      '<label>Auto slice <select class="cr-select" id="chAuto"><option value="">Choose</option><option value="4">4 equal</option><option value="8">8 equal</option><option value="16">16 equal</option><option value="beats">Every beat</option><option value="hits">On the hits</option></select></label>' +
      '<button class="action-btn ghost" id="chClear">Clear slices</button>' +
      '<label>Sample BPM <input id="chBpm" type="number" min="40" max="220" step="0.1" value="' + (chop.bpm ? chop.bpm.toFixed(1) : '') + '"/></label>' +
      '<button class="action-btn" id="chFit" title="Speed the sample up or down so it matches ' + project.bpm + ' BPM">Fit to ' + project.bpm + ' BPM</button>' +
      '<label>Stutter <select class="cr-select" id="chStutter">' + STUTTERS.map((s, i) => '<option value="' + i + '">' + s.label + '</option>').join('') + '</select></label>' +
    '</div>' +
    '<div class="ch-wave-wrap"><canvas id="chWave" title="Drag to highlight. Click to play from there."></canvas><div class="ch-sel" id="chSel"><span class="ch-grab" id="chGrab" draggable="true" title="Drag the highlight onto a pad">&#10495; Drag to a pad</span></div><div class="ch-head-line" id="chPlayhead"></div></div>' +
    '<div class="ch-detect" id="chDetect"></div>' +
    '<div class="ch-slices" id="chSlices" title="Drag a slice onto a pad"></div></div>' +
    chopRightHtml() +
    '';
  m.classList.add('open'); m.classList.remove('empty');
  if (!(typeof padUi !== 'undefined' && padUi.full)) showDock('chop');
  $('chPlay').onclick = () => chopPlay(0, buf.duration);
  $('chPlaySel').onclick = () => { if (chop.sel) chopPlay(chop.sel[0], chop.sel[1]); else showToast('Drag across the wave to highlight first'); };
  $('chTap').onclick = chopTap;
  $('chAuto').onchange = ev => { autoSlice(ev.target.value); ev.target.value = ''; };
  $('chClear').onclick = () => { chop.slices = []; saveSlices(); drawChop(); renderChopPads(); };
  $('chBpm').onchange = ev => { chop.bpm = parseFloat(ev.target.value) || 0; project.samples[sampleId].bpm = chop.bpm; markDirty(); };
  $('chFit').onclick = fitChopToTempo;
  $('chStutter').onchange = ev => { chop.stutter = +ev.target.value; };
  $('chToChannels').onclick = chopToChannels;
  $('chHighlightClip').onclick = trimClipToHighlight;
  wireChopWave(); wireChopRight();
  $('chGrab').addEventListener('dragstart', ev => { if (!chop.sel) { ev.preventDefault(); return; } ev.dataTransfer.setData('text/fm-slice', JSON.stringify({ sample: chop.sample, from: chop.sel[0], to: chop.sel[1] })); ev.dataTransfer.effectAllowed = 'copy'; });
  if (fresh) autoSlice('hits');
  const nSl = sliceRanges().length;
  $('chDetect').innerHTML = '<span class="det-l">Detected</span>' + [chop.bpm ? '<b>' + chop.bpm.toFixed(chop.bpm % 1 ? 1 : 0) + ' BPM</b><small>' + (tags.bpm && Math.abs(tags.bpm - chop.bpm) < 0.5 ? 'from the name' : 'from the audio') + '</small>' : '', tags.key ? '<b>' + esc(tags.key) + '</b><small>from the name</small>' : '', '<b>' + nSl + ' slice' + (nSl === 1 ? '' : 's') + '</b><small>' + (fresh ? 'cut on the hits' : 'saved') + '</small>', '<b>' + fmtClock(buf.duration) + '</b>'].filter(Boolean).map(x => '<span class="det">' + x + '</span>').join('') + '<span class="fx-note">Wrong? Change the BPM above or slice again.</span>';
  drawChop(); renderChopPads();
}
/* Right side of the Chopper: the pads, always there, so you can drag a highlight or a slice onto one. */
function chopRightHtml() {
  return '<div class="ch-right"><div class="ch-rhead"><b>PADS</b><span class="pad-pages" id="chPages"></span></div><div class="ch-pads" id="chPads"></div>' +
    '<div class="ch-side"><button class="action-btn primary" id="chToChannels" title="Each slice gets its own channel, mixer strip and pad">Make slices into channels</button>' +
    '<button class="action-btn" id="chHighlightClip" title="Only for a clip opened from the playlist">Trim the clip to the highlight</button></div></div>';
}
function wireChopRight() {
  const a = $('chToChannels'), b = $('chHighlightClip');
  if (a) a.onclick = () => { if (!chop.buf) { showToast('Drop a sound in first'); return; } chopToChannels(); };
  if (b) b.onclick = () => { if (!chop.buf) { showToast('Drop a sound in first'); return; } trimClipToHighlight(); };
}
/* The Chopper with nothing loaded: a drop zone, and the pads on the right. */
function renderChopEmpty() {
  const body = $('chopBody'); if (!body || $('chopperPage')) return;
  const empty = $('chopEmpty'); if (empty) empty.hidden = true;
  const m = document.createElement('div'); m.id = 'chopperPage'; m.className = 'chopper empty';
  m.innerHTML = '<div class="ch-main"><div class="ch-drop" id="chDropZone"><svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 26h4l3-10 4 20 4-26 4 30 4-18 3 8 3-4h7"/></svg><b>Drop a sound here to chop it</b><span>From the Track Explorer, your PC, or a clip in the playlist (double-click it). FM Studio finds the BPM, the key and the hits for you.</span></div></div>' + chopRightHtml();
  body.appendChild(m); wireChopRight(); renderChopPads();
}
/* Drop anything onto the Chopper: explorer sounds, loops, files from your PC. */
async function chopDrop(ev) {
  const dt = ev.dataTransfer; if (!dt) return;
  try {
    let id = null;
    const k = dt.getData('text/fm-item');
    if (k && typeof itemRefs !== 'undefined' && itemRefs[k]) {
      const it = itemRefs[k];
      if (it.kind === 'sound') { showToast('Built-in drum sounds are made live, so they cannot be chopped. Try a loop or your own sound.'); return; }
      if (it.kind === 'loop') { const lb = await renderLoop(it.l); id = await addSampleFromBlob(encodeWav24(lb), it.l.name + ' ' + project.bpm); project.samples[id].bpm = project.bpm; }
      else if (['local', 'comm', 'mine', 'audio'].includes(it.kind)) id = await itemSampleId(it);
      else { showToast('Drop a sound or a loop here'); return; }
    } else if (dt.files && dt.files.length) {
      const f = Array.from(dt.files).find(x => /^audio\//.test(x.type) || /\.(wav|mp3|ogg|flac|m4a|aac|aif|aiff)$/i.test(x.name));
      if (!f) { showToast('Drop a WAV, MP3, FLAC or OGG file'); return; }
      showToast('Reading ' + f.name + '...');
      id = await addSampleFromBlob(f, f.name.replace(/\.[^.]+$/, ''));
    }
    if (id) { renderSamples(); openChopper(null, -1, id); }
  } catch (e) { console.warn(e); showToast('That sound could not be opened'); }
}
function closeChopper() { chopStop(); if (typeof closeDock === 'function') closeDock(); }
function saveSlices() { chop.slices.sort((a, b) => a - b); project.samples[chop.sample].slices = chop.slices.slice(); markDirty(); }
function sliceRanges() {
  const pts = [0].concat(chop.slices.filter(s => s > 0.01 && s < chop.buf.duration - 0.01)).concat([chop.buf.duration]);
  const out = []; for (let i = 0; i < pts.length - 1 && out.length < 16; i++) out.push([pts[i], pts[i + 1]]);
  return out;
}
function drawChop() {
  const cv = $('chWave'); if (!cv) return;
  const w = cv.clientWidth, h = cv.clientHeight; cv.width = w * devicePixelRatio; cv.height = h * devicePixelRatio;
  const g = cv.getContext('2d'); g.scale(devicePixelRatio, devicePixelRatio);
  const d = chop.buf.getChannelData(0), per = d.length / w;
  g.fillStyle = '#0b0b0e'; g.fillRect(0, 0, w, h);
  const ranges = sliceRanges(), cols = ['#00E5FF', '#A855F7', '#8AA82C', '#FF9F0A', '#3B82F6'];
  ranges.forEach(([a, b], i) => { g.fillStyle = cols[i % cols.length] + '14'; g.fillRect(a / chop.buf.duration * w, 0, (b - a) / chop.buf.duration * w, h); });
  for (let x = 0; x < w; x++) {
    let mx = 0; for (let j = Math.floor(x * per), k = Math.floor((x + 1) * per); j < k; j += 4) { const a = Math.abs(d[j]); if (a > mx) mx = a; }
    const t = x / w * chop.buf.duration, ri = ranges.findIndex(([a, b]) => t >= a && t < b);
    g.fillStyle = cols[Math.max(0, ri) % cols.length]; g.fillRect(x, h / 2 - mx * h * 0.45, 1, Math.max(1, mx * h * 0.9));
  }
  g.strokeStyle = '#F1F5F9'; g.lineWidth = 2;
  chop.slices.forEach(s => { const x = s / chop.buf.duration * w; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); });
  g.fillStyle = '#F1F5F9'; g.font = '700 10px Inter, sans-serif';
  ranges.forEach(([a], i) => g.fillText(String(i + 1), a / chop.buf.duration * w + 4, 12));
  const sel = $('chSel');
  if (chop.sel) { sel.style.display = 'block'; sel.style.left = (chop.sel[0] / chop.buf.duration * 100) + '%'; sel.style.width = ((chop.sel[1] - chop.sel[0]) / chop.buf.duration * 100) + '%'; } else sel.style.display = 'none';
}
function wireChopWave() {
  const cv = $('chWave'), t = ev => { const r = cv.getBoundingClientRect(); return clamp((ev.clientX - r.left) / r.width, 0, 1) * chop.buf.duration; };
  cv.addEventListener('pointerdown', ev => {
    const t0 = t(ev); cv.setPointerCapture(ev.pointerId); let moved = false;
    const mv = e2 => { const t1 = t(e2); if (Math.abs(t1 - t0) > chop.buf.duration / 400) { moved = true; chop.sel = [Math.min(t0, t1), Math.max(t0, t1)]; drawChop(); } };
    const up = () => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); if (!moved) { chop.sel = null; drawChop(); chopPlay(t0, chop.buf.duration); } };
    cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up);
  });
  cv.addEventListener('dblclick', ev => {
    const x = t(ev), tol = chop.buf.duration / 120, i = chop.slices.findIndex(s => Math.abs(s - x) < tol);
    if (i >= 0) { chop.slices.splice(i, 1); saveSlices(); drawChop(); renderChopPads(); }
  });
  window.addEventListener('resize', () => { if ($('chopperPage')) drawChop(); });
}
function chopStop() { if (chop.playing) { try { chop.playing.stop(); } catch (e) {} chop.playing = null; } cancelAnimationFrame(chop.raf); const ph = $('chPlayhead'); if (ph) ph.style.display = 'none'; }
function chopPlay(from, to) {
  const e = ensureAudio(); chopStop();
  const src = e.ctx.createBufferSource(); src.buffer = chop.buf; src.connect(e.master);
  src.start(e.ctx.currentTime, from, Math.max(0.01, to - from));
  chop.playing = src; chop.startAt = e.ctx.currentTime; chop.startOff = from;
  src.onended = () => { if (chop.playing === src) chopStop(); };
  const ph = $('chPlayhead'); ph.style.display = 'block';
  const tick = () => { if (chop.playing !== src) return; const pos = chop.startOff + (e.ctx.currentTime - chop.startAt); ph.style.left = (pos / chop.buf.duration * 100) + '%'; chop.raf = requestAnimationFrame(tick); };
  tick();
}
function chopNow() { return chop.playing && live ? chop.startOff + (live.ctx.currentTime - chop.startAt) : null; }
function chopTap() {
  const now = chopNow();
  if (now == null) { chopPlay(0, chop.buf.duration); showToast('Playing. Tap T on every hit you want to slice.'); return; }
  if (chop.slices.length >= 15) { showToast('16 slices is the most, one per pad'); return; }
  chop.slices.push(now); saveSlices(); drawChop(); renderChopPads();
}
function autoSlice(how) {
  if (!how) return;
  const dur = chop.buf.duration, from = chop.sel ? chop.sel[0] : 0, to = chop.sel ? chop.sel[1] : dur;
  let pts = [];
  if (how === 'beats') { const b = 60 / (chop.bpm || project.bpm); for (let t = from + b; t < to - 0.01 && pts.length < 15; t += b) pts.push(t); }
  else if (how === 'hits') pts = detectHits(chop.buf, from, to).slice(0, 15);
  else { const n = +how; for (let i = 1; i < n; i++) pts.push(from + (to - from) * i / n); }
  if (chop.sel && from > 0.01) pts.unshift(from);
  chop.slices = pts.slice(0, 15); saveSlices(); drawChop(); renderChopPads();
}
/* Hits: jumps in short-term energy. */
function detectHits(buf, from, to) {
  const d = buf.getChannelData(0), sr = buf.sampleRate, win = Math.floor(sr * 0.01), out = [];
  let prev = 0, last = -1;
  for (let i = Math.floor(from * sr); i < Math.floor(to * sr) - win; i += win) {
    let e = 0; for (let j = i; j < i + win; j++) e += d[j] * d[j];
    e = Math.sqrt(e / win);
    if (e > prev * 1.8 && e > 0.04 && (i / sr - last) > 0.09) { if (i / sr > from + 0.02) out.push(i / sr); last = i / sr; }
    prev = prev * 0.6 + e * 0.4;
  }
  return out;
}
/* A rough tempo guess from the spacing of the hits; type the real one in if you know it. */
function estimateBpm(buf) {
  const hits = detectHits(buf, 0, Math.min(buf.duration, 30)); if (hits.length < 4) return 0;
  const counts = {};
  for (let i = 1; i < hits.length; i++) for (let j = i; j < Math.min(hits.length, i + 4); j++) {
    let bpm = 60 / (hits[j] - hits[i - 1]); while (bpm < 70) bpm *= 2; while (bpm > 180) bpm /= 2;
    const k = Math.round(bpm); counts[k] = (counts[k] || 0) + 1;
  }
  const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  return best ? +best : 0;
}
function fitChopToTempo() {
  if (!chop.bpm) { showToast('Type the sample\'s BPM first'); return; }
  const rate = project.bpm / chop.bpm, tr = trackById(chop.trackId), c = tr && tr.clips[chop.clipIndex];
  commit();
  if (c) { c.rate = rate; c.len = Math.max(1 / 16, Math.round(barAtSeconds(chop.buf.duration / rate - (c.offset || 0)) * 16) / 16); }
  project.tracks.filter(t => t.sample === chop.sample).forEach(t => { t.rate = rate; });
  renderAll();
  showToast('Plays at ' + Math.round(rate * 100) + '% speed to sit at ' + project.bpm + ' BPM. Pitch moves with the speed, like a turntable.');
}
function trimClipToHighlight() {
  const tr = trackById(chop.trackId), c = tr && tr.clips[chop.clipIndex];
  if (!c || !chop.sel) { showToast('Highlight part of the wave first'); return; }
  commit();
  const rate = c.rate || 1;
  c.offset = chop.sel[0]; c.len = Math.max(1 / 16, Math.round(barAtSeconds((chop.sel[1] - chop.sel[0]) / rate) * 16) / 16);
  renderAll(); showToast('Clip trimmed to the highlight');
}
function renderChopPads() {
  const box = $('chPads'), chips = $('chSlices'); if (!box) return;
  const pg = $('chPages');
  if (pg) { pg.innerHTML = Array.from({ length: PAD_PAGES }, (_, p) => '<button class="' + (p === padUi.page ? 'on' : '') + '" data-pp="' + p + '">' + 'ABCD'[p] + '</button>').join(''); pg.querySelectorAll('[data-pp]').forEach(b => b.onclick = () => setPadPage(+b.dataset.pp)); }
  const ranges = chop.buf ? sliceRanges() : [];
  if (chips) chips.innerHTML = ranges.map(([a, b], i) => '<span class="ch-chip" draggable="true" data-si="' + i + '" style="--pad-color:' + PAD_DEFS[i % 16].color + '" title="Drag onto a pad, or click to hear it">Slice ' + (i + 1) + '</span>').join('') || '<span class="fx-note">Slice the sound first: Tap, or Auto slice.</span>';
  if (chips) chips.querySelectorAll('.ch-chip').forEach(c => {
    const r = ranges[+c.dataset.si];
    c.addEventListener('dragstart', ev => ev.dataTransfer.setData('text/fm-slice', JSON.stringify({ sample: chop.sample, from: r[0], to: r[1] })));
    c.addEventListener('click', () => chopPlay(r[0], r[1]));
  });
  const base = padUi.page * 16;
  box.innerHTML = Array.from({ length: 16 }, (_, k) => base + k).map(i => { const p = padDef(i), t = padTrack(i); return '<button class="pad ch-pad' + (t ? ' linked' : '') + '" data-pi="' + i + '" style="--pad-color:' + (t ? t.color : p.color) + '" title="Drop a slice or your highlight here. Click to play."><span class="pad-name">' + esc(padName(i)) + '</span><span class="pad-key">' + p.key + '</span></button>'; }).join('');
  box.querySelectorAll('.ch-pad').forEach(b => {
    const i = +b.dataset.pi;
    b.addEventListener('pointerdown', ev => { ev.preventDefault(); if (chop.stutter && padTrack(i)) chopPadDown(i); else hitPad(i, 0.85); });
    const up = () => chopPadUp(i);
    b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up);
    b.addEventListener('dragover', ev => { ev.preventDefault(); b.classList.add('drop'); });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', ev => { ev.preventDefault(); b.classList.remove('drop'); dropOnPad(i, ev.dataTransfer); renderChopPads(); });
  });
}
function chopPadDown(i) {
  const tr = typeof padTrack === 'function' ? padTrack(i) : null;
  if (tr && chop.stutter) {
    const e = ensureAudio(), every = 60 / project.bpm / STUTTERS[chop.stutter].div; let next = e.ctx.currentTime;
    const timer = setInterval(() => { while (next < e.ctx.currentTime + 0.1) { playDrum(e, tr, 0.85, next, 1); next += every; } }, 25);
    chop.held.set(i, timer); return;
  }
  const r = sliceRanges()[i]; if (!r) return;
  const e = ensureAudio();
  const once = at => { const s = e.ctx.createBufferSource(); s.buffer = chop.buf; s.connect(e.master); s.start(at, r[0], r[1] - r[0]); return s; };
  const st = STUTTERS[chop.stutter];
  if (!st.div) { once(e.ctx.currentTime); return; }
  const every = 60 / project.bpm / st.div, len = Math.min(every, r[1] - r[0]);
  let next = e.ctx.currentTime;
  const timer = setInterval(() => { while (next < e.ctx.currentTime + 0.1) { const s = e.ctx.createBufferSource(); s.buffer = chop.buf; s.connect(e.master); s.start(next, r[0], len); next += every; } }, 25);
  chop.held.set(i, timer);
}
function chopPadUp(i) { const t = chop.held.get(i); if (t) { clearInterval(t); chop.held.delete(i); } }
function chopToChannels() {
  const ranges = sliceRanges(); if (!ranges.length) return;
  commit();
  project.pads = project.pads || [];
  const base = project.samples[chop.sample].name.slice(0, 14), made = [];
  ranges.forEach(([a, b], i) => {
    const n = project.tracks.length + 1;
    const tr = newTrack({ num: String(n).padStart(2, '0'), name: base + ' ' + (i + 1), group: 'Chops', type: 'drum', sound: null, sample: chop.sample, sliceStart: a, sliceEnd: b,
      color: TRACK_COLORS[i % TRACK_COLORS.length], bars: project.patBars, steps: mkSteps([]), rate: (project.tracks.find(t => t.id === chop.trackId) || {}).rate || 1 });
    project.tracks.push(tr); made.push(tr); project.pads[i] = tr.id;
    if (live) buildStrip(live.e, tr);
  });
  renderAll(); if (typeof renderPads === 'function') renderPads();
  showToast(made.length + ' channels made and mapped to the FEEL pads. Each has its own mixer strip and FX.');
}
document.addEventListener('keydown', ev => {
  const m = $('chopperPage'); if (!m || !(isPanelOpen('chopPanel') || (typeof padUi !== 'undefined' && padUi.full)) || (ev.target.closest && ev.target.closest('input,select,textarea'))) return;
  const k = ev.key.toLowerCase();
  if (k === 't') { if (!chop.buf) return; ev.preventDefault(); ev.stopImmediatePropagation(); chopTap(); return; }

  if (ev.code === 'Space') { ev.preventDefault(); ev.stopImmediatePropagation(); if (chop.playing) chopStop(); else chopPlay(chop.sel ? chop.sel[0] : 0, chop.sel ? chop.sel[1] : chop.buf.duration); return; }
  if (!chop.buf && ev.code === 'Space') return;
  const i0 = PAD_DEFS.findIndex(p => p.key.toLowerCase() === k), i = i0 < 0 ? -1 : i0 + padUi.page * 16;
  if (i >= 0 && !ev.repeat) { ev.preventDefault(); ev.stopImmediatePropagation(); if (chop.stutter && padTrack(i)) chopPadDown(i); else hitPad(i, 0.85); const up = e2 => { if (e2.key.toLowerCase() === k) { chopPadUp(i); window.removeEventListener('keyup', up, true); } }; window.addEventListener('keyup', up, true); }
}, true);
