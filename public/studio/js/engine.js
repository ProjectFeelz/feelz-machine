/* FM Studio audio engine: master bus, send buses, track strips, voices, synth,
   audio clips, automation, the lookahead scheduler and the offline bounce. */
'use strict';

let live = null; // { ctx, e }

const isOffline = ctx => typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
const pitchMult = () => Math.pow(2, (project.master.pitch - 0.5) * 2 * 0.5);
const anySolo = () => project.tracks.some(t => t.solo);
const audible = tr => (anySolo() ? tr.solo : !tr.muted);

function makeNoise(ctx) {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function buildEngine(ctx) {
  const e = { ctx, strips: {}, sources: [] };
  e.noise = makeNoise(ctx);
  e.master = ctx.createGain();
  e.feel = ctx.createBiquadFilter(); e.feel.type = 'lowpass';
  e.eq = ctx.createBiquadFilter(); e.eq.type = 'peaking'; e.eq.frequency.value = 1200;
  e.pan = ctx.createStereoPanner();
  e.out = ctx.createGain();
  // Send buses: every track sends a little to each, the master knobs set the returns.
  e.revBus = ctx.createGain(); e.verb = ctx.createConvolver(); e.verb.buffer = makeImpulse(ctx, 1.8, 2.5); e.verbReturn = ctx.createGain();
  e.delBus = ctx.createGain(); e.delay = ctx.createDelay(1); e.delay.delayTime.value = 0.32; e.fb = ctx.createGain(); e.fb.gain.value = 0.32; e.delReturn = ctx.createGain();
  e.limiter = ctx.createDynamicsCompressor();
  e.limiter.threshold.value = -3; e.limiter.knee.value = 6; e.limiter.ratio.value = 12; e.limiter.attack.value = 0.003; e.limiter.release.value = 0.15;
  e.meter = ctx.createAnalyser(); e.meter.fftSize = 1024;

  e.master.connect(e.feel).connect(e.eq).connect(e.pan).connect(e.out);
  e.revBus.connect(e.verb).connect(e.verbReturn).connect(e.out);
  e.delBus.connect(e.delay); e.delay.connect(e.fb); e.fb.connect(e.delay); e.delay.connect(e.delReturn).connect(e.out);
  e.out.connect(e.limiter).connect(e.meter).connect(ctx.destination);
  applyMaster(e, true);
  return e;
}

function applyMaster(e, immediate) {
  const ctx = e.ctx, t = ctx.currentTime, m = project.master;
  const put = (p, v) => { if (immediate || isOffline(ctx)) p.value = v; else p.setTargetAtTime(v, t, 0.03); };
  put(e.feel.frequency, 200 + Math.pow(1 - m.feel, 2.2) * 16000);
  put(e.feel.Q, 0.8 + m.resonance * 14);
  put(e.eq.gain, (m.eq - 0.5) * 12);
  put(e.pan.pan, (m.stereo - 0.5) * 2);
  put(e.verbReturn.gain, m.reverbMix * 0.9);
  put(e.delReturn.gain, m.delayMix * 0.7);
  put(e.out.gain, m.vol);
  e.delay.delayTime.value = Math.min(0.99, 60 / project.bpm * 0.75);
}

/* Plugins and instruments with an async load() (AudioWorklet modules) are loaded
   once per audio context. Until then the strip passes audio straight through,
   and rebuilds itself the moment the load finishes. */
const readyCtx = new WeakMap();
function markReady(def, ctx) { let set = readyCtx.get(def); if (!set) { set = new WeakSet(); readyCtx.set(def, set); } set.add(ctx); }
function defReady(def, ctx, onReady) {
  if (typeof def.load !== 'function') return true;
  const set = readyCtx.get(def);
  if (set && set.has(ctx)) return true;
  def.__pending = def.__pending || new WeakMap();
  if (!def.__pending.has(ctx)) {
    def.__pending.set(ctx, Promise.resolve(def.load(ctx)).then(() => { markReady(def, ctx); if (onReady) onReady(); })
      .catch(err => { console.warn('[FM Studio] load failed', def.id, err); if (typeof showToast === 'function') showToast(def.name + ' could not start in this browser'); }));
  } else if (onReady) def.__pending.get(ctx).then(onReady);
  return false;
}
async function loadAllFor(ctx) {
  const defs = FMStudio.listPlugins().concat(FMStudio.listInstruments()).filter(d => typeof d.load === 'function');
  await Promise.all(defs.map(d => Promise.resolve(d.load(ctx)).then(() => markReady(d, ctx)).catch(() => {})));
}

function disposeStrip(s) {
  disposeAll([s.input, s.pan, s.post, s.sendRev, s.sendDel]);
  if (s.instr) { try { s.instr.dispose(); } catch (e) {} }
  s.insts.forEach(x => { try { x.inst.dispose(); } catch (e) {} });
}

function buildStrip(e, tr) {
  const old = e.strips[tr.id];
  if (old) disposeStrip(old);
  const ctx = e.ctx;
  const s = { input: ctx.createGain(), pan: ctx.createStereoPanner(), post: ctx.createGain(), sendRev: ctx.createGain(), sendDel: ctx.createGain(), meter: ctx.createAnalyser(), insts: [] };
  s.meter.fftSize = 512;
  if (tr.type === 'synth') {
    const def = FMStudio.getInstrument(tr.instrument) || FMStudio.getInstrument('fm-synth');
    const params = def.id === 'fm-synth' ? tr.synth : (tr.instParams = Object.assign(FMStudio.defaults(def), tr.instParams));
    if (defReady(def, ctx, () => { if (e.strips[tr.id] === s) buildStrip(e, tr); })) {
      try { s.instr = def.create(ctx, params); s.instr.output.connect(s.input); }
      catch (err) { console.warn('[FM Studio] instrument failed:', def.id, err); }
    }
  }
  s.input.connect(s.pan);
  let last = s.pan;
  if (tr.fx) {
    tr.chain.forEach(item => {
      if (item.enabled === false) return;
      const def = FMStudio.getPlugin(item.plugin);
      if (!def) return;
      if (!defReady(def, ctx, () => { if (e.strips[tr.id] === s) buildStrip(e, tr); })) return;
      try {
        const inst = def.create(ctx, Object.assign(FMStudio.defaults(def), item.params));
        last.connect(inst.input); last = inst.output;
        s.insts.push({ item, inst });
      } catch (err) { console.warn('[FM Studio] plugin failed:', item.plugin, err); }
    });
  }
  last.connect(s.post);
  s.post.connect(e.master); s.post.connect(s.meter);
  s.post.connect(s.sendRev).connect(e.revBus);
  s.post.connect(s.sendDel).connect(e.delBus);
  e.strips[tr.id] = s;
  applyStripMix(e, tr, true);
  return s;
}

function applyStripMix(e, tr, immediate) {
  const s = e.strips[tr.id];
  if (!s) return;
  const g = audible(tr) ? tr.vol : 0;
  const set = (p, v) => { if (immediate || isOffline(e.ctx)) p.value = v; else p.setTargetAtTime(v, e.ctx.currentTime, 0.03); };
  set(s.input.gain, g); set(s.pan.pan, tr.pan); set(s.sendRev.gain, tr.sendRev); set(s.sendDel.gain, tr.sendDel);
}

function applyMixAll() { if (live) project.tracks.forEach(tr => applyStripMix(live.e, tr)); }
function refreshStrip(tr) { if (live) buildStrip(live.e, tr); }
function rebuildAllStrips() {
  if (!live) return;
  Object.keys(live.e.strips).forEach(id => { if (!trackById(id)) { disposeStrip(live.e.strips[id]); delete live.e.strips[id]; } });
  project.tracks.forEach(tr => buildStrip(live.e, tr));
  applyMaster(live.e);
}

function ensureAudio() {
  if (live) { if (live.ctx.state === 'suspended') live.ctx.resume(); return live.e; }
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC({ latencyHint: 'interactive' });
  const e = buildEngine(ctx);
  live = { ctx, e };
  project.tracks.forEach(tr => buildStrip(e, tr));
  // Samples decoded before audio started are re-attached here.
  return e;
}
const stripDest = (e, tr) => { const s = e.strips[tr.id]; return s ? s.input : e.master; };

/* ---- Drum voices ---- */
function voice(e, type, vel, t, dest, pm) {
  const ctx = e.ctx, out = ctx.createGain();
  out.gain.value = vel; out.connect(dest);
  const noise = dur => { const src = ctx.createBufferSource(); src.buffer = e.noise; src.loop = true; src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03); return src; };
  const osc = (kind, dur) => { const o = ctx.createOscillator(); o.type = kind; o.start(t); o.stop(t + dur + 0.03); return o; };
  if (type === 'kick' || type === 'sub') {
    const o = osc('sine', 0.5), g = ctx.createGain();
    const hi = type === 'sub' ? 90 : 145, lo = type === 'sub' ? 32 : 40;
    o.frequency.setValueAtTime(hi * pm, t); o.frequency.exponentialRampToValueAtTime(lo * pm, t + 0.14);
    g.gain.setValueAtTime(1.0, t); g.gain.exponentialRampToValueAtTime(0.001, t + (type === 'sub' ? 0.45 : 0.26));
    o.connect(g).connect(out);
  } else if (type === 'clap' || type === 'snare') {
    const dur = type === 'clap' ? 0.16 : 0.13, src = noise(dur);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = (type === 'clap' ? 1700 : 1200) * pm;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.65, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp).connect(g).connect(out);
    if (type === 'snare') {
      const o = osc('triangle', 0.1), og = ctx.createGain();
      o.frequency.setValueAtTime(220 * pm, t); o.frequency.exponentialRampToValueAtTime(140 * pm, t + 0.08);
      og.gain.setValueAtTime(0.4, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(og).connect(out);
    }
  } else if (type === 'hat' || type === 'crash') {
    const dur = type === 'crash' ? 0.6 : 0.05, src = noise(dur);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6800 * pm;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.33, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(hp).connect(g).connect(out);
  } else if (type === 'bass') {
    const o = osc('sawtooth', 0.26); o.frequency.setValueAtTime(65.4 * pm, t);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    o.connect(lp).connect(g).connect(out);
  } else if (type.startsWith('chord') || type === 'stab') {
    const base = type === 'chordF' ? 349.23 : type === 'chordG' ? 392.0 : 261.63, dur = type === 'stab' ? 0.22 : 0.65;
    [1, 1.25, 1.5].forEach(r => {
      const o = osc(type === 'stab' ? 'sawtooth' : 'triangle', dur); o.frequency.value = base * r * pm;
      const g = ctx.createGain(); g.gain.setValueAtTime(type === 'stab' ? 0.14 : 0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(out);
    });
  } else if (type === 'vox' || type === 'vox2') {
    const o = osc('sawtooth', 0.26); o.frequency.setValueAtTime((type === 'vox' ? 340 : 440) * pm, t);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1000; f.Q.value = 4;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.28, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    o.connect(f).connect(g).connect(out);
  } else if (type === 'perc' || type === 'perc2') {
    const o = osc('triangle', 0.1); o.frequency.setValueAtTime((type === 'perc' ? 560 : 820) * pm, t); o.frequency.exponentialRampToValueAtTime(220 * pm, t + 0.08);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g).connect(out);
  } else if (type === 'riser') {
    const o = osc('sine', 0.62); o.frequency.setValueAtTime(220 * pm, t); o.frequency.exponentialRampToValueAtTime(1400 * pm, t + 0.55);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.5); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(g).connect(out);
  }
}

/* ---- Built-in synth: morphing shape, unison, sub, noise, moving filter, wobble ---- */
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
const waveCache = new WeakMap();
function shapeWave(ctx, shape) {
  let m = waveCache.get(ctx); if (!m) { m = new Map(); waveCache.set(ctx, m); }
  const q = Math.round(clamp(shape, 0, 1) * 24);
  if (m.has(q)) return m.get(q);
  const N = 48, real = new Float32Array(N), imag = new Float32Array(N);
  const amp = (kind, n) => kind === 0 ? (n === 1 ? 1 : 0)
    : kind === 1 ? (n % 2 ? (8 / (Math.PI * Math.PI * n * n)) * (((n - 1) / 2) % 2 ? -1 : 1) : 0)
    : kind === 2 ? 2 / (Math.PI * n) * (n % 2 ? 1 : -1)
    : (n % 2 ? 4 / (Math.PI * n) : 0);
  const pos = (q / 24) * 3, k0 = Math.min(2, Math.floor(pos)), f = pos - k0;
  for (let n = 1; n < N; n++) imag[n] = amp(k0, n) * (1 - f) + amp(k0 + 1, n) * f;
  const w = ctx.createPeriodicWave(real, imag);
  m.set(q, w); return w;
}
function synthVoice(e, sy, midi, t, vel, dest) {
  const ctx = e.ctx, pm = pitchMult(), f = midiHz(midi) * pm;
  upgradeSynth(sy);
  const voices = 1 + Math.round(sy.thick * 4), spread = sy.thick * 24;
  const mix = ctx.createGain(), filt = ctx.createBiquadFilter(), amp = ctx.createGain(), oscs = [];
  mix.gain.value = 0.34 / Math.sqrt(voices);
  const wave = shapeWave(ctx, sy.shape);
  for (let i = 0; i < voices; i++) {
    const o = ctx.createOscillator(); o.setPeriodicWave(wave);
    o.detune.value = voices === 1 ? 0 : (i / (voices - 1) - 0.5) * 2 * spread;
    if (sy.drop > 0) { o.frequency.setValueAtTime(f * (1 + sy.drop * 1.5), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06 + sy.drop * 0.08); }
    else o.frequency.setValueAtTime(f, t);
    if (voices > 1 && ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = (i / (voices - 1) - 0.5) * 1.4 * sy.thick; o.connect(pn).connect(mix); } else o.connect(mix);
    oscs.push(o);
  }
  if (sy.sub > 0) { const s = ctx.createOscillator(), g = ctx.createGain(); s.type = 'sine'; s.frequency.setValueAtTime(f / 2, t); g.gain.value = sy.sub * 0.45; s.connect(g).connect(mix); oscs.push(s); }
  if (sy.noise > 0 && e.noise !== undefined) {
    const n = ctx.createBufferSource(), g = ctx.createGain();
    n.buffer = e.noise || (e.noise = makeNoise(ctx)); n.loop = true; g.gain.value = sy.noise * 0.3; n.connect(g).connect(mix); oscs.push(n);
  }
  filt.type = 'lowpass'; filt.Q.value = 0.7 + sy.reso * 14;
  const base = 120 + Math.pow(sy.cutoff, 2) * 14000, peak = Math.min(18000, base * (1 + sy.move * 6));
  filt.frequency.setValueAtTime(peak, t);
  filt.frequency.setTargetAtTime(base, t + sy.attack, Math.max(0.02, sy.decay / 3));
  if (sy.wobble > 0) {
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 0.2 + sy.wobbleRate * sy.wobbleRate * 14; lg.gain.value = base * 0.9 * sy.wobble;
    lfo.connect(lg).connect(filt.frequency); oscs.push(lfo);
  }
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.linearRampToValueAtTime(vel, t + Math.max(0.002, sy.attack));
  amp.gain.setTargetAtTime(Math.max(0.0001, vel * sy.sustain), t + sy.attack, Math.max(0.01, sy.decay / 3));
  let last = mix;
  if (sy.drive > 0) {
    const sh = ctx.createWaveShaper(), n = 256, c = new Float32Array(n), k = 1 + sy.drive * 10;
    for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    sh.curve = c; last.connect(sh); last = sh;
  }
  last.connect(filt).connect(amp).connect(dest);
  oscs.forEach(o => o.start(t));
  return {
    stop(at) {
      const when = Math.max(at, t + 0.003);
      amp.gain.cancelScheduledValues(when);
      amp.gain.setTargetAtTime(0.0001, when, Math.max(0.01, sy.release / 4));
      const end = when + sy.release + 0.15;
      oscs.forEach(o => { try { o.stop(end); } catch (err) {} });
    }
  };
}
function synthNote(e, tr, midi, t, dur, vel) {
  let s = e.strips[tr.id];
  if (!s) s = buildStrip(e, tr);
  if (!s.instr) return;
  const v = s.instr.noteOn(midi, vel, t);
  if (v && v.stop) v.stop(t + dur);
}

/* The in-house synth goes through the same instrument slot a drop uses. */
const SHAPE_NAME = v => v < 0.17 ? 'Smooth' : v < 0.5 ? 'Soft' : v < 0.83 ? 'Buzzy' : 'Hollow';
FMStudio.registerInstrument({
  id: 'fm-synth', name: 'FM Synth', category: 'Instruments',
  params: [
    { key: 'shape', label: 'Shape', min: 0, max: 1, def: 0.3, fmt: SHAPE_NAME },
    { key: 'thick', label: 'Thick', min: 0, max: 1, def: 0.15 },
    { key: 'sub', label: 'Sub', min: 0, max: 1, def: 0.1 },
    { key: 'noise', label: 'Air', min: 0, max: 1, def: 0 },
    { key: 'cutoff', label: 'Bright', min: 0, max: 1, def: 0.62 },
    { key: 'reso', label: 'Bite', min: 0, max: 1, def: 0.1 },
    { key: 'move', label: 'Pluck', min: 0, max: 1, def: 0.35 },
    { key: 'drive', label: 'Dirt', min: 0, max: 1, def: 0 },
    { key: 'attack', label: 'Fade In', min: 0.001, max: 2, def: 0.005, fmt: v => v < 0.02 ? 'Instant' : v.toFixed(2) + ' s' },
    { key: 'decay', label: 'Punch', min: 0.02, max: 2, def: 0.35, fmt: v => v.toFixed(2) + ' s' },
    { key: 'sustain', label: 'Hold', min: 0, max: 1, def: 0.4 },
    { key: 'release', label: 'Fade Out', min: 0.02, max: 3, def: 0.35, fmt: v => v.toFixed(2) + ' s' },
    { key: 'wobble', label: 'Wobble', min: 0, max: 1, def: 0 },
    { key: 'wobbleRate', label: 'Wobble Speed', min: 0, max: 1, def: 0.3, fmt: v => (0.2 + v * v * 14).toFixed(1) + ' Hz' }
  ],
  presets: Object.keys(SYNTH_PRESETS).map(n => ({ name: n, params: SYNTH_PRESETS[n] })),
  // Four rows a child can read: what it sounds like, how bright, how it moves in time, how it wobbles.
  face: { accent: '#8AA82C', controls: [
    { param: 'shape', kind: 'knob', x: 32, y: 72, size: 84, label: 'SHAPE' }, { param: 'thick', kind: 'knob', x: 144, y: 72, size: 84, label: 'THICK' },
    { param: 'sub', kind: 'knob', x: 256, y: 72, size: 84, label: 'SUB' }, { param: 'noise', kind: 'knob', x: 368, y: 72, size: 84, label: 'AIR' },
    { param: 'cutoff', kind: 'knob', x: 488, y: 64, size: 100, label: 'BRIGHT' }, { param: 'reso', kind: 'knob', x: 608, y: 72, size: 84, label: 'BITE' },
    { param: 'attack', kind: 'knob', x: 32, y: 232, size: 72, label: 'FADE IN' }, { param: 'decay', kind: 'knob', x: 128, y: 232, size: 72, label: 'PUNCH' },
    { param: 'sustain', kind: 'knob', x: 224, y: 232, size: 72, label: 'HOLD' }, { param: 'release', kind: 'knob', x: 320, y: 232, size: 72, label: 'FADE OUT' },
    { param: 'move', kind: 'knob', x: 424, y: 232, size: 72, label: 'PLUCK' }, { param: 'drive', kind: 'knob', x: 520, y: 232, size: 72, label: 'DIRT' },
    { param: 'wobble', kind: 'knob', x: 616, y: 224, size: 80, label: 'WOBBLE' }, { param: 'wobbleRate', kind: 'slider', x: 448, y: 352, size: 120, label: 'WOBBLE SPEED' }
  ] },
  create(ctx, params) {
    const out = ctx.createGain(), e = { ctx, noise: null };
    return { output: out, noteOn: (m, v, t) => synthVoice(e, params, m, t, v, out), set(k, v) { params[k] = v; }, dispose() { disposeAll([out]); } };
  }
});

/* ---- Pads and live playing ---- */
function firePad(sound) { const e = ensureAudio(); voice(e, sound, 0.85, e.ctx.currentTime, e.master, pitchMult()); }
const heldNotes = new Map();
function liveNoteOn(tr, midi, vel) {
  if (!tr || tr.type !== 'synth') return;
  const e = ensureAudio();
  liveNoteOff(midi);
  const s = e.strips[tr.id] || buildStrip(e, tr);
  if (s.instr) heldNotes.set(midi, s.instr.noteOn(midi, vel || 0.8, e.ctx.currentTime));
}
function liveNoteOff(midi) { const v = heldNotes.get(midi); if (v && live) { if (v.stop) v.stop(live.ctx.currentTime); heldNotes.delete(midi); } }

/* ---- Audio samples ---- */
function computePeaks(buf, n) {
  n = n || 400;
  const d = buf.getChannelData(0), block = Math.max(1, Math.floor(d.length / n)), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 0; for (let j = i * block, k = Math.min(d.length, j + block); j < k; j += 8) { const a = Math.abs(d[j]); if (a > m) m = a; } out[i] = m; }
  return out;
}
async function decodeToBuffer(arrayBuf) {
  const e = ensureAudio();
  return await e.ctx.decodeAudioData(arrayBuf.slice(0));
}
async function addSampleFromBlob(blob, name) {
  const buf = await decodeToBuffer(await blob.arrayBuffer());
  const id = uid('s');
  runtime.buffers[id] = buf; runtime.blobs[id] = blob; runtime.peaks[id] = computePeaks(buf);
  project.samples[id] = { name: name || 'Audio', dur: buf.duration, path: null, type: blob.type || 'audio/wav' };
  return id;
}

/* ---- Automation ---- */
function autoValue(points, pos) {
  if (!points.length) return null;
  const pts = points.slice().sort((a, b) => a.bar - b.bar);
  if (pos <= pts[0].bar) return pts[0].v;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (pos >= a.bar && pos <= b.bar) return a.v + (b.v - a.v) * ((pos - a.bar) / Math.max(0.0001, b.bar - a.bar));
  }
  return pts[pts.length - 1].v;
}
function applyAutomation(e, tr, pos, time) {
  const s = e.strips[tr.id]; if (!s) return;
  if (tr.auto.vol.length) { const v = autoValue(tr.auto.vol, pos); s.input.gain.setTargetAtTime(audible(tr) ? v : 0, time, 0.012); }
  if (tr.auto.pan.length) { const v = autoValue(tr.auto.pan, pos); s.pan.pan.setTargetAtTime(v * 2 - 1, time, 0.012); }
}

/* ============================================================
   SCHEDULER
============================================================ */
const clipAt = (tr, bar) => tr.clips.find(c => c.kind !== 'audio' && bar >= c.start && bar < c.start + c.len);
function relBarFor(tr, bar, mode) {
  if (mode === 'pattern') return bar;
  const c = clipAt(tr, bar);
  return c ? bar - c.start + (c.offset || 0) : -1;
}

function scheduleAudioClips(e, tr, bar, step, time, run) {
  tr.clips.forEach(c => {
    if (c.kind !== 'audio' || bar < c.start || bar >= c.start + c.len) return;
    const buf = runtime.buffers[c.sample]; if (!buf) return;
    const atStart = bar === c.start && step === 0;
    if (!atStart && !run.first) return;
    const key = c.sample + '@' + c.start;
    if (run.started.has(key)) return;
    run.started.add(key);
    const elapsed = atStart ? 0 : secondsBetween(c.start, bar) + step * stepDurAt(bar);
    const clipSecs = secondsBetween(c.start, c.start + c.len);
    const offset = (c.offset || 0) + elapsed;
    const dur = clipSecs - elapsed;
    if (offset >= buf.duration || dur <= 0) return;
    const src = e.ctx.createBufferSource(), g = e.ctx.createGain();
    src.buffer = buf; g.gain.value = c.gain == null ? 1 : c.gain;
    src.connect(g).connect(stripDest(e, tr));
    src.start(time, offset, Math.min(dur, buf.duration - offset));
    e.sources.push(src);
    src.onended = () => { const i = e.sources.indexOf(src); if (i >= 0) e.sources.splice(i, 1); };
  });
}

function scheduleStep(e, bar, step, time, mode, run) {
  const spb = stepsPerBar();
  const sd = mode === 'song' ? stepDurAt(bar) : 60 / project.bpm / 4;
  const n = bar * spb + step;
  const when = time + (n % 2 === 1 ? project.swing * sd : 0);
  const pm = pitchMult();
  project.tracks.forEach(tr => {
    if (mode === 'song') applyAutomation(e, tr, bar + step / spb, time);
    if (!audible(tr)) return;
    if (tr.type === 'audio') { if (mode === 'song') scheduleAudioClips(e, tr, bar, step, time, run); return; }
    const rel = relBarFor(tr, bar, mode);
    if (rel < 0) return;
    const ps = (rel % project.patBars) * spb + step;
    if (tr.type === 'synth') tr.notes.forEach(nt => { if (nt.s === ps) synthNote(e, tr, nt.p, when, nt.l * sd, nt.v || 0.8, stripDest(e, tr)); });
    else if (tr.steps[ps]) voice(e, tr.sound, 0.9, when, stripDest(e, tr), pm);
  });
  run.first = false;
}

const sched = { timer: null, raf: 0, nextBar: 0, nextStep: 0, nextTime: 0, queue: [], run: null };
const LOOKAHEAD = 0.12;

function loopBars() { return state.mode === 'pattern' ? project.patBars : songBars(); }

function schedulerTick() {
  const e = live.e, ctx = live.ctx;
  while (sched.nextTime < ctx.currentTime + LOOKAHEAD) {
    scheduleStep(e, sched.nextBar, sched.nextStep, sched.nextTime, state.mode, sched.run);
    sched.queue.push({ bar: sched.nextBar, step: sched.nextStep, time: sched.nextTime });
    sched.nextTime += state.mode === 'song' ? stepDurAt(sched.nextBar) : 60 / project.bpm / 4;
    sched.nextStep++;
    if (sched.nextStep >= stepsPerBar()) {
      sched.nextStep = 0; sched.nextBar++;
      if (sched.nextBar >= loopBars()) {
        if (state.isLooping && !state.recording) { sched.nextBar = 0; sched.run.started.clear(); }
        else { sched.queue.push({ stop: true, time: sched.nextTime }); clearInterval(sched.timer); sched.timer = null; return; }
      }
    }
  }
}

function uiLoop() {
  if (!state.isPlaying) return;
  const ctx = live.ctx;
  let latest = null;
  while (sched.queue.length && sched.queue[0].time <= ctx.currentTime) {
    const q = sched.queue.shift();
    if (q.stop) { stopTransport(); return; }
    latest = q;
  }
  if (latest) { state.bar = latest.bar; state.step = latest.step; updatePlayheadUI(true); }
  sched.raf = requestAnimationFrame(uiLoop);
}

function startTransport(mode) {
  ensureAudio();
  stopTransport(true);
  state.mode = mode; state.isPlaying = true;
  const startBar = mode === 'song' ? Math.min(state.cursorBar, Math.max(0, songBars() - 1)) : 0;
  sched.nextBar = startBar; sched.nextStep = 0;
  sched.nextTime = live.ctx.currentTime + 0.06;
  sched.queue = [];
  sched.run = { first: true, started: new Set() };
  if (state.armed && mode === 'song') startRecording(startBar, sched.nextTime);
  syncPlayIcons();
  schedulerTick();
  sched.timer = setInterval(schedulerTick, 25);
  sched.raf = requestAnimationFrame(uiLoop);
}

function stopTransport(keepPosition) {
  clearInterval(sched.timer); sched.timer = null;
  cancelAnimationFrame(sched.raf);
  sched.queue = [];
  if (live) { live.e.sources.forEach(s => { try { s.stop(); } catch (e) {} }); live.e.sources = []; }
  if (state.recording) stopRecording();
  state.isPlaying = false;
  if (!keepPosition) { state.bar = state.cursorBar; state.step = 0; }
  syncPlayIcons(); updatePlayheadUI();
}
function togglePlay(mode) { if (state.isPlaying && state.mode === mode) stopTransport(); else startTransport(mode); }

/* ============================================================
   RECORDING (mic or audio input into an audio track)
============================================================ */
const rec = { stream: null, recorder: null, chunks: [], startBar: 0, trackId: null };
async function armRecording(on) {
  if (!on) { state.armed = false; syncRecButton(); return; }
  try {
    if (!rec.stream) rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    state.armed = true; syncRecButton();
    showToast('Armed. Press play to record into the playlist');
  } catch (err) { state.armed = false; syncRecButton(); showToast('Microphone access was not allowed'); }
}
function startRecording(startBar) {
  if (!rec.stream || typeof MediaRecorder === 'undefined') return;
  let tr = trackById(state.selected);
  if (!tr || tr.type !== 'audio') {
    commit();
    tr = newTrack({ name: 'Rec ' + String(project.tracks.filter(t => t.type === 'audio').length + 1), type: 'audio', group: 'Voice', sound: null, color: '#EF4444' });
    project.tracks.push(tr); state.selected = tr.id;
    if (live) buildStrip(live.e, tr);
    renderAll();
  }
  rec.trackId = tr.id; rec.startBar = startBar; rec.chunks = [];
  rec.recorder = new MediaRecorder(rec.stream);
  rec.recorder.ondataavailable = ev => { if (ev.data && ev.data.size) rec.chunks.push(ev.data); };
  rec.recorder.onstop = finishRecording;
  rec.recorder.start();
  state.recording = true; syncRecButton();
}
function stopRecording() { if (rec.recorder && rec.recorder.state !== 'inactive') rec.recorder.stop(); state.recording = false; syncRecButton(); }
async function finishRecording() {
  if (!rec.chunks.length) return;
  const blob = new Blob(rec.chunks, { type: rec.recorder.mimeType || 'audio/webm' });
  try {
    const tr = trackById(rec.trackId); if (!tr) return;
    commit();
    const id = await addSampleFromBlob(blob, tr.name + ' take');
    const latency = live ? (live.ctx.outputLatency || 0) + (live.ctx.baseLatency || 0) : 0;
    const bars = Math.max(1, Math.ceil((project.samples[id].dur - latency) / secondsBetween(rec.startBar, rec.startBar + 1)));
    placeAudioClip(tr, rec.startBar, id, bars, latency);
    renderAll(); showToast('Take added to ' + tr.name);
  } catch (err) { console.warn(err); showToast('That take could not be decoded'); }
}

function placeAudioClip(tr, start, sampleId, len, offset) {
  // Keep clips from overlapping: shorten to the next clip, or move after one we land in.
  let at = start, inside;
  while ((inside = tr.clips.find(c => at >= c.start && at < c.start + c.len))) at = inside.start + inside.len;
  const next = Math.min(TOTAL_BARS, ...tr.clips.filter(c => c.start > at).map(c => c.start));
  const l = Math.max(1, Math.min(len, next - at));
  if (at >= TOTAL_BARS) return null;
  const clip = { start: at, len: l, kind: 'audio', sample: sampleId, offset: offset || 0, gain: 1 };
  tr.clips.push(clip); tr.clips.sort((a, b) => a.start - b.start);
  return clip;
}

/* ============================================================
   OFFLINE BOUNCE -> 24-bit WAV
============================================================ */
async function renderSong(onProgress) {
  const bars = songBars(), spb = stepsPerBar(), sr = 44100;
  const dur = secondsBetween(0, bars);
  const ctx = new OfflineAudioContext(2, Math.ceil((dur + 2.5) * sr), sr);
  const e = buildEngine(ctx);
  await loadAllFor(ctx);
  project.tracks.forEach(tr => buildStrip(e, tr));
  const run = { first: true, started: new Set() };
  let t = 0;
  for (let bar = 0; bar < bars; bar++) {
    const sd = stepDurAt(bar);
    for (let step = 0; step < spb; step++) { scheduleStep(e, bar, step, t, 'song', run); t += sd; }
  }
  onProgress && onProgress(0.4);
  const buf = await ctx.startRendering();
  onProgress && onProgress(0.85);
  return buf;
}

function encodeWav24(buf) {
  const ch = 2, len = buf.length, sr = buf.sampleRate;
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  let peak = 0;
  for (let i = 0; i < len; i++) { const a = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (a > peak) peak = a; }
  const gain = peak > 0.98 ? 0.98 / peak : 1;
  const dataSize = len * ch * 3, ab = new ArrayBuffer(44 + dataSize), dv = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + dataSize, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 3, true); dv.setUint16(32, ch * 3, true); dv.setUint16(34, 24, true);
  str(36, 'data'); dv.setUint32(40, dataSize, true);
  let o = 44;
  const put = x => { let v = Math.round(Math.max(-1, Math.min(1, x * gain)) * 8388607); if (v < 0) v += 16777216; dv.setUint8(o, v & 255); dv.setUint8(o + 1, (v >> 8) & 255); dv.setUint8(o + 2, (v >> 16) & 255); o += 3; };
  for (let i = 0; i < len; i++) { put(L[i]); put(R[i]); }
  return new Blob([ab], { type: 'audio/wav' });
}

function meterLevel(an) {
  if (!an) return 0;
  const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d);
  let p = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
  const db = 20 * Math.log10(p || 1e-6);
  return clamp((db + 48) / 48, 0, 1);
}
