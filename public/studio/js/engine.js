/* FM Studio audio engine: master bus, send buses, track strips, voices, synth,
   audio clips, automation, the lookahead scheduler and the offline bounce. */
'use strict';

let live = null; // { ctx, e }

const isOffline = ctx => typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
const pitchMult = () => Math.pow(2, (project.master.pitch - 0.5) * 2 * 0.5);
const anySolo = () => project.tracks.some(t => t.solo);
let renderOnly = null; // a set of track ids while stems or a track render are being made
const audible = tr => (renderOnly ? renderOnly.has(tr.id) : (typeof folderGate !== 'function' || folderGate(tr)) && (anySolo() ? tr.solo : !tr.muted));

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
  // Space: pre-delay, then a room whose size and damping shape the tail.
  e.revBus = ctx.createGain(); e.preDelay = ctx.createDelay(0.5); e.verb = ctx.createConvolver(); e.verbReturn = ctx.createGain();
  e.verbWidth = ctx.createStereoPanner ? null : null;
  // Delay: tempo-synced, two sides so it can ping-pong, with a tone control on the repeats.
  e.delBus = ctx.createGain();
  e.dL = ctx.createDelay(4); e.dR = ctx.createDelay(4);
  e.fbLL = ctx.createGain(); e.fbRR = ctx.createGain(); e.fbLR = ctx.createGain(); e.fbRL = ctx.createGain(); e.inR = ctx.createGain();
  e.dTone = ctx.createBiquadFilter(); e.dTone.type = 'lowpass';
  e.dMerge = ctx.createChannelMerger(2); e.delReturn = ctx.createGain();
  e.limiter = ctx.createDynamicsCompressor();
  e.limiter.threshold.value = -3; e.limiter.knee.value = 6; e.limiter.ratio.value = 12; e.limiter.attack.value = 0.003; e.limiter.release.value = 0.15;
  e.meter = ctx.createAnalyser(); e.meter.fftSize = 1024;

  e.master.connect(e.feel).connect(e.eq).connect(e.pan).connect(e.out);
  e.revBus.connect(e.preDelay).connect(e.verb).connect(e.verbReturn).connect(e.out);
  e.delBus.connect(e.dL); e.delBus.connect(e.inR).connect(e.dR);
  e.dL.connect(e.fbLL).connect(e.dL); e.dR.connect(e.fbRR).connect(e.dR);
  e.dL.connect(e.fbLR).connect(e.dR); e.dR.connect(e.fbRL).connect(e.dL);
  e.dL.connect(e.dMerge, 0, 0); e.dR.connect(e.dMerge, 0, 1);
  e.dMerge.connect(e.dTone).connect(e.delReturn).connect(e.out);
  // Master inserts sit between the master bus and the limiter.
  e.mIn = ctx.createGain(); e.mOut = ctx.createGain(); e.mInsts = [];
  e.out.connect(e.mIn); e.mIn.connect(e.mOut); e.mOut.connect(e.limiter); e.limiter.connect(e.meter).connect(ctx.destination);
  if (!isOffline(ctx)) { e.split = ctx.createChannelSplitter(2); e.mL = ctx.createAnalyser(); e.mR = ctx.createAnalyser(); e.mL.fftSize = e.mR.fftSize = 1024; e.limiter.connect(e.split); e.split.connect(e.mL, 0); e.split.connect(e.mR, 1); }
  applyMaster(e, true);
  buildMasterChain(e);
  return e;
}

function applyMaster(e, immediate, at) {
  const ctx = e.ctx, auto = e.mAuto || {}, t = at != null ? at : ctx.currentTime;
  const m = Object.assign({}, project.master); Object.keys(auto).forEach(k => { if (!k.startsWith('fx:')) m[k] = auto[k]; });
  const put = (p, v) => { if (immediate || (isOffline(ctx) && at == null)) p.value = v; else p.setTargetAtTime(v, t, 0.03); };
  put(e.feel.frequency, 200 + Math.pow(1 - m.feel, 2.2) * 16000);
  put(e.feel.Q, 0.8 + m.resonance * 14);
  put(e.eq.gain, (m.eq - 0.5) * 12);
  put(e.pan.pan, (m.stereo - 0.5) * 2);
  put(e.verbReturn.gain, m.reverbMix * 0.9);
  put(e.delReturn.gain, m.delayMix * 0.7);
  put(e.out.gain, m.vol);
  applyMasterFx(e, put, auto);
}

function buildMasterChain(e) {
  try { e.mIn.disconnect(); } catch (err) {}
  e.mInsts.forEach(x => { try { x.inst.dispose(); } catch (err) {} }); e.mInsts = [];
  let last = e.mIn;
  (project.masterChain || []).forEach(item => {
    if (item.enabled === false) return;
    const def = FMStudio.getPlugin(item.plugin); if (!def || !defReady(def, e.ctx, () => buildMasterChain(e))) return;
    try { const inst = def.create(e.ctx, Object.assign(FMStudio.defaults(def), item.params)); last.connect(inst.input); last = inst.output; e.mInsts.push({ item, inst }); } catch (err) {}
  });
  last.connect(e.mOut);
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
  disposeAll([s.input, s.pan, s.post, s.sendRev, s.sendDel, s.split, s.duck].concat(Object.values(s.sendGains || {})).filter(Boolean));
  if (s.instr) { try { s.instr.dispose(); } catch (e) {} }
  s.insts.forEach(x => { try { x.inst.dispose(); } catch (e) {} });
}

function buildStrip(e, tr) {
  const old = e.strips[tr.id];
  if (old) disposeStrip(old);
  const ctx = e.ctx;
  const s = { input: ctx.createGain(), pan: ctx.createStereoPanner(), post: ctx.createGain(), sendRev: ctx.createGain(), sendDel: ctx.createGain(), meter: ctx.createAnalyser(), insts: [] };
  s.meter.fftSize = 512;
  const frozen = tr.off || (tr.frozen && !e.unfrozen);
  // Mono: the strip sums left and right into one channel before the pan.
  if (tr.mono) { s.input.channelCount = 1; s.input.channelCountMode = 'explicit'; s.input.channelInterpretation = 'speakers'; }
  if (tr.type === 'synth' && !frozen) {
    const def = FMStudio.getInstrument(tr.instrument) || FMStudio.getInstrument('fm-synth');
    const params = def.id === 'fm-synth' ? tr.synth : (tr.instParams = Object.assign(FMStudio.defaults(def), tr.instParams));
    if (defReady(def, ctx, () => { if (e.strips[tr.id] === s) buildStrip(e, tr); })) {
      try { s.instr = def.create(ctx, params); s.instr.output.connect(s.input); }
      catch (err) { console.warn('[FM Studio] instrument failed:', def.id, err); }
    }
  }
  // Channel colour: bitcrush, saturation, then the FEEL filter (all off at zero).
  s.crush = ctx.createWaveShaper(); s.sat = ctx.createWaveShaper(); s.sat.oversample = '4x'; s.satGain = ctx.createGain(); s.tone = ctx.createBiquadFilter(); s.tone.type = 'lowpass';
  s.input.connect(s.pan).connect(s.crush).connect(s.sat).connect(s.satGain).connect(s.tone);
  setStripColour(s, 'crush', tr.crush || 0); setStripColour(s, 'sat', tr.sat || 0); setStripColour(s, 'feel', tr.feel || 0);
  let last = s.tone;
  // A frozen track's render already holds its colour and effects, so it skips them.
  if (frozen) { s.input.disconnect(); s.input.connect(s.pan); s.pan.disconnect(); s.pan.connect(s.post); last = null; }
  if (tr.fx && !frozen) {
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
  if (last) last.connect(s.post);
  // Routing: out to the master or a bus, plus the sends; the duck gain sits last for sidechain.
  s.duck = ctx.createGain();
  const busOut = tr.out && e.strips[tr.out];
  s.post.connect(s.duck).connect(busOut ? busOut.input : e.master); s.post.connect(s.meter);
  s.sendGains = {};
  Object.keys(tr.sends || {}).forEach(sid => { const dst = e.strips[sid]; if (!dst || sid === tr.id) return; const g = ctx.createGain(); g.gain.value = tr.sends[sid]; s.duck.connect(g).connect(dst.input); s.sendGains[sid] = g; });
  // Left and right meters for the mixer
  if (!isOffline(ctx)) { s.split = ctx.createChannelSplitter(2); s.mL = ctx.createAnalyser(); s.mR = ctx.createAnalyser(); s.mL.fftSize = s.mR.fftSize = 512; s.post.connect(s.split); s.split.connect(s.mL, 0); s.split.connect(s.mR, 1); }
  s.post.connect(s.sendRev).connect(e.revBus);
  s.post.connect(s.sendDel).connect(e.delBus);
  e.strips[tr.id] = s;
  applyStripMix(e, tr, true);
  return s;
}

/* FEEL closes a warm low-pass with a little resonance; zero leaves the sound untouched. */
const feelFreq = v => 200 + Math.pow(1 - v, 2.2) * 19800;
function setStripColour(s, k, v) {
  if (k === 'feel') { s.tone.frequency.value = feelFreq(v); s.tone.Q.value = 0.7 + v * 5; return; }
  const n = 4096, c = new Float32Array(n);
  if (k === 'crush') {
    if (v < 0.01) { s.crush.curve = null; return; }
    // Audible from the first notch: 10 bits of grit at a touch, down to 2 bits fully up.
    // The curve has enough points for every level to be a hard step.
    const levels = Math.pow(2, 10 - Math.sqrt(v) * 8) / 2, m = 16384, cc = new Float32Array(m);
    for (let i = 0; i < m; i++) { const x = i / (m - 1) * 2 - 1; cc[i] = Math.round(x * levels) / levels; }
    s.crush.curve = cc; return;
  }
  if (k === 'sat') {
    if (v < 0.01) { s.sat.curve = null; s.satGain.gain.value = 1; return; }
    const d = 1 + v * 24, t = Math.tanh(d);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(d * x) / t; }
    s.sat.curve = c; s.satGain.gain.value = 1 - v * 0.35;
  }
}
function applyStripMix(e, tr, immediate) {
  const s = e.strips[tr.id];
  if (!s) return;
  const g = audible(tr) ? tr.vol : 0;
  const set = (p, v) => { if (immediate || isOffline(e.ctx)) p.value = v; else p.setTargetAtTime(v, e.ctx.currentTime, 0.03); };
  set(s.input.gain, g); set(s.pan.pan, tr.pan); set(s.sendRev.gain, tr.sendRev); set(s.sendDel.gain, tr.sendDel);
}

function applyMixAll() { if (live) allStrips().forEach(tr => applyStripMix(live.e, tr)); }
/* Buses and send channels are mixer strips too; they are built first so tracks can feed them. */
const allStrips = () => (project.buses || []).concat(project.tracks);
const stripOwner = id => trackById(id) || (project.buses || []).find(b => b.id === id);
function buildAllStrips(e) { (project.buses || []).forEach(b => buildStrip(e, b)); project.tracks.forEach(tr => buildStrip(e, tr)); }
function refreshStrip(tr) {
  if (!live) return;
  buildStrip(live.e, tr);
  // A rebuilt bus has new inputs, so everything feeding it reconnects.
  if (tr.type === 'bus' || tr.type === 'send') project.tracks.concat(project.buses || []).forEach(t => { if (t !== tr && (t.out === tr.id || (t.sends && t.sends[tr.id] != null))) buildStrip(live.e, t); });
}
function rebuildAllStrips() {
  if (!live) return;
  Object.keys(live.e.strips).forEach(id => { if (!stripOwner(id)) { disposeStrip(live.e.strips[id]); delete live.e.strips[id]; } });
  buildAllStrips(live.e);
  applyMaster(live.e);
}

function ensureAudio() {
  if (live) { if (live.ctx.state === 'suspended') live.ctx.resume(); return live.e; }
  const AC = window.AudioContext || window.webkitAudioContext;
  const lh = typeof AUDIO_SET !== 'undefined' ? AUDIO_SET.latency : 'interactive';
  // Lowest delay on every device, phones included. Safe and Balanced stay in Audio settings for slow devices.
  const opts = { latencyHint: !isNaN(+lh) ? +lh : lh };
  if (typeof AUDIO_SET !== 'undefined' && AUDIO_SET.rate) opts.sampleRate = AUDIO_SET.rate;
  let ctx; try { ctx = new AC(opts); } catch (e) { ctx = new AC({ latencyHint: 'interactive' }); }
  const e = buildEngine(ctx);
  live = { ctx, e };
  buildAllStrips(e);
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
/* A preset can carry its own wave (harmonics), like the Feelz Keys rebuilt from Vital. */
function harmWave(ctx, h) {
  let m = waveCache.get(ctx); if (!m) { m = new Map(); waveCache.set(ctx, m); }
  const key = 'h' + h.im.slice(0, 8).join(',') + h.re.slice(0, 4).join(',');
  if (!m.has(key)) m.set(key, ctx.createPeriodicWave(new Float32Array(h.re), new Float32Array(h.im)));
  return m.get(key);
}
function synthVoice(e, sy, midi, t, vel, dest) {
  const ctx = e.ctx, pm = pitchMult(), f = midiHz(midi) * pm;
  upgradeSynth(sy);
  const voices = 1 + Math.round(sy.thick * 4), spread = sy.thick * 24;
  const mix = ctx.createGain(), filt = ctx.createBiquadFilter(), amp = ctx.createGain(), oscs = [];
  const voiceOscs = [];
  mix.gain.value = 0.34 / Math.sqrt(voices);
  const wave = sy.harm && sy.harm.im ? harmWave(ctx, sy.harm) : shapeWave(ctx, sy.shape);
  let vib = null;
  if (sy.vibrato > 0) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 5.2; lg.gain.value = sy.vibrato * 30; l.connect(lg); vib = lg; oscs.push(l); }
  for (let i = 0; i < voices; i++) {
    const o = ctx.createOscillator(); o.setPeriodicWave(wave);
    o.detune.value = voices === 1 ? 0 : (i / (voices - 1) - 0.5) * 2 * spread;
    if (sy.drop > 0) { o.frequency.setValueAtTime(f * (1 + sy.drop * 1.5), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06 + sy.drop * 0.08); }
    else o.frequency.setValueAtTime(f, t);
    if (voices > 1 && ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = (i / (voices - 1) - 0.5) * 1.4 * sy.thick; o.connect(pn).connect(mix); } else o.connect(mix);
    oscs.push(o); voiceOscs.push(o);
  }
  if (sy.osc2Mix > 0) {
    const o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o2.setPeriodicWave(shapeWave(ctx, sy.shape2)); o2.frequency.setValueAtTime(f * Math.pow(2, Math.round(sy.osc2Semi) / 12), t); o2.detune.value = 4;
    g2.gain.value = sy.osc2Mix * 0.34; o2.connect(g2).connect(mix); oscs.push(o2); voiceOscs.push(o2);
  }
  if (vib) voiceOscs.forEach(o => vib.connect(o.detune));
  if (sy.sub > 0) { const s = ctx.createOscillator(), g = ctx.createGain(); s.type = 'sine'; s.frequency.setValueAtTime(f / 2, t); g.gain.value = sy.sub * 0.45; s.connect(g).connect(mix); oscs.push(s); voiceOscs.push(s); }
  // One bend for the whole voice (note slides, pitch wheel and MPE) in cents.
  const bendSrc = ctx.createConstantSource ? ctx.createConstantSource() : null;
  if (bendSrc) { bendSrc.offset.value = 0; voiceOscs.forEach(o => bendSrc.connect(o.detune)); oscs.push(bendSrc); }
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
  const press = ctx.createGain(); press.gain.value = 1;
  last.connect(filt).connect(amp).connect(press).connect(dest);
  oscs.forEach(o => o.start(t));
  return {
    // Glide to a pitch (semitones from the note) by a given time.
    bend(semis, at, glide) {
      if (!bendSrc) return;
      const p = bendSrc.offset, a = Math.max(at, t);
      p.cancelScheduledValues(a); p.setValueAtTime(p.value, a);
      if (glide > 0.002) p.linearRampToValueAtTime(semis * 100, a + glide); else p.setValueAtTime(semis * 100, a);
    },
    // Key pressure (MPE or channel aftertouch) swells the note.
    pressure(v, at) { press.gain.setTargetAtTime(0.7 + v * 0.6, Math.max(at, t), 0.02); },
    stop(at) {
      const when = Math.max(at, t + 0.003);
      amp.gain.cancelScheduledValues(when);
      amp.gain.setTargetAtTime(0.0001, when, Math.max(0.01, sy.release / 4));
      const end = when + sy.release + 0.15;
      oscs.forEach(o => { try { o.stop(end); } catch (err) {} });
    }
  };
}
function synthNote(e, tr, midi, t, dur, vel, note) {
  let s = e.strips[tr.id];
  if (!s) s = buildStrip(e, tr);
  if (!s.instr) return;
  const v = s.instr.noteOn(midi, vel, t);
  // A slide note glides to its target pitch over the first part of the note.
  if (v && v.bend && note && note.slide) v.bend(note.slide, t + dur * (note.slideAt == null ? 0.15 : note.slideAt), Math.max(0.03, dur * 0.45));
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
    { key: 'decay', label: 'Punch', min: 0.02, max: 8, def: 0.35, fmt: v => v.toFixed(2) + ' s' },
    { key: 'sustain', label: 'Hold', min: 0, max: 1, def: 0.4 },
    { key: 'release', label: 'Fade Out', min: 0.02, max: 3, def: 0.35, fmt: v => v.toFixed(2) + ' s' },
    { key: 'wobble', label: 'Wobble', min: 0, max: 1, def: 0 },
    { key: 'wobbleRate', label: 'Wobble Speed', min: 0, max: 1, def: 0.3, fmt: v => (0.2 + v * v * 14).toFixed(1) + ' Hz' },
    { key: 'shape2', label: 'Shape 2', min: 0, max: 1, def: 0.66, fmt: SHAPE_NAME },
    { key: 'osc2Mix', label: 'Layer', min: 0, max: 1, def: 0 },
    { key: 'osc2Semi', label: 'Layer Pitch', min: -24, max: 24, def: 12, fmt: v => (Math.round(v) > 0 ? '+' : '') + Math.round(v) + ' st' },
    { key: 'vibrato', label: 'Vibrato', min: 0, max: 1, def: 0 },
    { key: 'chorus', label: 'Chorus', min: 0, max: 1, def: 0 },
    { key: 'ripple', label: 'Ripple', min: 0, max: 1, def: 0 },
    { key: 'echo', label: 'Echo', min: 0, max: 1, def: 0 },
    { key: 'echoDiv', label: 'Echo Time', min: 0, max: 6, def: 2, fmt: v => ['1/16', '1/8', '1/8 dotted', '1/4', '1/4 dotted', '1/2', '1 bar'][Math.round(v)] },
    { key: 'echoFeedback', label: 'Echo Repeats', min: 0, max: 0.9, def: 0.35 },
    { key: 'space', label: 'Space', min: 0, max: 1, def: 0 },
    { key: 'spaceSize', label: 'Space Size', min: 0, max: 1, def: 0.5 }
  ],
  presets: Object.keys(SYNTH_PRESETS).map(n => ({ name: n, params: SYNTH_PRESETS[n] })),
  // Four rows a child can read: what it sounds like, how bright, how it moves in time, how it wobbles.
  // Three rows a child can read: the sound itself, how it moves, then the space around it.
  face: { accent: '#8AA82C', controls: [
    { param: 'shape', kind: 'knob', x: 16, y: 72, size: 56, label: 'SHAPE' },
    { param: 'shape2', kind: 'knob', x: 94, y: 72, size: 56, label: 'SHAPE 2' },
    { param: 'osc2Mix', kind: 'knob', x: 172, y: 72, size: 56, label: 'LAYER' },
    { param: 'osc2Semi', kind: 'knob', x: 250, y: 72, size: 56, label: 'LAYER PITCH' },
    { param: 'thick', kind: 'knob', x: 328, y: 72, size: 56, label: 'THICK' },
    { param: 'sub', kind: 'knob', x: 406, y: 72, size: 56, label: 'SUB' },
    { param: 'noise', kind: 'knob', x: 484, y: 72, size: 56, label: 'AIR' },
    { param: 'vibrato', kind: 'knob', x: 562, y: 72, size: 56, label: 'VIBRATO' },
    { param: 'drive', kind: 'knob', x: 640, y: 72, size: 56, label: 'DIRT' },
    { param: 'cutoff', kind: 'knob', x: 16, y: 184, size: 56, label: 'BRIGHT' },
    { param: 'reso', kind: 'knob', x: 94, y: 184, size: 56, label: 'BITE' },
    { param: 'move', kind: 'knob', x: 172, y: 184, size: 56, label: 'PLUCK' },
    { param: 'wobble', kind: 'knob', x: 250, y: 184, size: 56, label: 'WOBBLE' },
    { param: 'wobbleRate', kind: 'knob', x: 328, y: 184, size: 56, label: 'WOB SPEED' },
    { param: 'attack', kind: 'knob', x: 406, y: 184, size: 56, label: 'FADE IN' },
    { param: 'decay', kind: 'knob', x: 484, y: 184, size: 56, label: 'PUNCH' },
    { param: 'sustain', kind: 'knob', x: 562, y: 184, size: 56, label: 'HOLD' },
    { param: 'release', kind: 'knob', x: 640, y: 184, size: 56, label: 'FADE OUT' },
    { param: 'chorus', kind: 'knob', x: 16, y: 296, size: 56, label: 'CHORUS' },
    { param: 'ripple', kind: 'knob', x: 94, y: 296, size: 56, label: 'RIPPLE' },
    { param: 'echo', kind: 'knob', x: 172, y: 296, size: 56, label: 'ECHO' },
    { param: 'echoDiv', kind: 'knob', x: 250, y: 296, size: 56, label: 'ECHO TIME' },
    { param: 'echoFeedback', kind: 'knob', x: 328, y: 296, size: 56, label: 'REPEATS' },
    { param: 'space', kind: 'knob', x: 406, y: 296, size: 56, label: 'SPACE' },
    { param: 'spaceSize', kind: 'knob', x: 484, y: 296, size: 56, label: 'SPACE SIZE' }
  ] },
  create(ctx, params) {
    const out = ctx.createGain(), e = { ctx, noise: null }, auto = {};
    const fx = synthFxChain(ctx, out);
    const P = () => { upgradeSynth(params); return Object.keys(auto).length ? Object.assign({}, params, auto) : params; };
    fx.apply(P());
    return {
      output: fx.input,
      noteOn: (m, v, t) => synthVoice(e, P(), m, t, v, fx.input),
      set(k, v, isAuto) { if (isAuto) auto[k] = v; else params[k] = v; fx.apply(P()); },
      clearAuto() { Object.keys(auto).forEach(k => delete auto[k]); fx.apply(P()); },
      dispose() { fx.dispose(); disposeAll([out]); }
    };
  }
});

/* Effects built into every FM Synth sound: chorus, ripple (a phaser), tempo echo and a space. */
function synthFxChain(ctx, out) {
  const input = ctx.createGain(), dry = ctx.createGain();
  // ripple: four allpass stages swept by a slow LFO
  const rIn = ctx.createGain(), rWet = ctx.createGain(), rl = ctx.createOscillator(), rlg = ctx.createGain(), stages = [];
  let node = rIn;
  for (let i = 0; i < 4; i++) { const ap = ctx.createBiquadFilter(); ap.type = 'allpass'; ap.frequency.value = 700; ap.Q.value = 0.6; node.connect(ap); node = ap; stages.push(ap); rlg.connect(ap.frequency); }
  node.connect(rWet); rl.frequency.value = 0.35; rl.connect(rlg); rlg.gain.value = 500; rl.start();
  // chorus
  const cIn = ctx.createGain(), cWet = ctx.createGain(), cl = ctx.createOscillator(), clg = ctx.createGain(), c1 = ctx.createDelay(0.05), c2 = ctx.createDelay(0.05), cm = ctx.createChannelMerger(2);
  c1.delayTime.value = 0.013; c2.delayTime.value = 0.019; cl.frequency.value = 0.6; clg.gain.value = 0.003; cl.connect(clg); clg.connect(c1.delayTime); clg.connect(c2.delayTime); cl.start();
  cIn.connect(c1).connect(cm, 0, 0); cIn.connect(c2).connect(cm, 0, 1); cm.connect(cWet);
  const pre = ctx.createGain();
  input.connect(dry).connect(pre); input.connect(rIn); rWet.connect(pre); pre.connect(cIn); cWet.connect(out); pre.connect(out);
  // echo and space after the tone
  const eD = ctx.createDelay(4), eFb = ctx.createGain(), eWet = ctx.createGain(), sV = ctx.createConvolver(), sWet = ctx.createGain();
  pre.connect(eD); eD.connect(eFb).connect(eD); eD.connect(eWet).connect(out);
  pre.connect(sV).connect(sWet).connect(out); cWet.connect(sV);
  let roomKey = '';
  const divs = [0.25, 0.5, 0.75, 1, 1.5, 2, 4];
  return {
    input,
    apply(p) {
      rWet.gain.value = (p.ripple || 0) * 0.9; dry.gain.value = 1 - (p.ripple || 0) * 0.35;
      cWet.gain.value = (p.chorus || 0) * 0.8;
      eWet.gain.value = (p.echo || 0) * 0.6; eFb.gain.value = p.echoFeedback == null ? 0.35 : p.echoFeedback;
      eD.delayTime.value = Math.min(3.9, 60 / (project ? project.bpm : 120) * divs[clamp(Math.round(p.echoDiv == null ? 2 : p.echoDiv), 0, 6)]);
      sWet.gain.value = (p.space || 0) * 0.9;
      const k = (p.spaceSize == null ? 0.5 : p.spaceSize).toFixed(2);
      if ((p.space || 0) > 0 && k !== roomKey) { roomKey = k; sV.buffer = makeRoom(ctx, 0.6 + (+k) * 5, 0.45, 1); }
    },
    dispose() { try { rl.stop(); cl.stop(); } catch (e) {} disposeAll([input, dry, rIn, rWet, cIn, cWet, pre, eD, eFb, eWet, sV, sWet].concat(stages)); }
  };
}

/* ---- Pads and live playing ---- */
function firePad(sound) { const e = ensureAudio(); voice(e, sound, 0.85, e.ctx.currentTime, e.master, pitchMult()); }
const heldNotes = new Map();
function liveNoteOn(tr, midi, vel, ch) {
  if (!tr || tr.type !== 'synth') return;
  const e = ensureAudio();
  liveNoteOff(midi);
  const s = e.strips[tr.id] || buildStrip(e, tr);
  if (s.instr) {
    // Every instrument bends: whatever oscillators and samples a note starts are caught here,
    // so the pitch wheel and the mod wheel reach Sound Packs, the Log Drum and every drop too.
    const caught = [], ctx = e.ctx, oo = ctx.createOscillator, ob = ctx.createBufferSource;
    ctx.createOscillator = function () { const n = oo.apply(this, arguments); caught.push(n); return n; };
    ctx.createBufferSource = function () { const n = ob.apply(this, arguments); caught.push(n); return n; };
    let v;
    try { v = s.instr.noteOn(midi, vel || 0.8, ctx.currentTime); } finally { ctx.createOscillator = oo; ctx.createBufferSource = ob; }
    if (v) {
      v.midiCh = ch || 0;
      const nodes = caught.filter(n => n.detune), base = nodes.map(n => n.detune.value);
      if (!v.bend && nodes.length) v.bend = (semis, at, glide) => nodes.forEach((n, i) => { try { n.detune.cancelScheduledValues(at); n.detune.setTargetAtTime(base[i] + semis * 100, at, Math.max(0.004, (glide || 0) / 3)); } catch (er) {} });
      if (nodes.length && typeof modWheelNode === 'function') { const mw = modWheelNode(ctx); nodes.forEach(n => { try { mw.connect(n.detune); } catch (er) {} }); const st = v.stop; v.stop = function (at) { setTimeout(() => nodes.forEach(n => { try { mw.disconnect(n.detune); } catch (er) {} }), Math.max(0, (at - ctx.currentTime) * 1000) + 3000); return st.apply(this, arguments); }; }
      const b = (typeof liveBend !== 'undefined') && liveBend[v.midiCh]; if (b && v.bend) v.bend(b, ctx.currentTime, 0);
    }
    heldNotes.set(midi, v);
  }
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

/* The click: a short woodblock tick, higher on the first beat of each bar. Never in exports. */
function clickAt(e, t, accent) {
  const ctx = e.ctx, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = 'square'; o.frequency.value = accent ? 1760 : 1175; f.type = 'bandpass'; f.frequency.value = accent ? 1760 : 1175; f.Q.value = 6;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(state.clickVol || 0.35, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(f).connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.07);
}

/* Sidechain: a track set to duck under another dips each time that one plays. */
function duckFrom(e, srcId, t) {
  project.tracks.forEach(tr => {
    if (!tr.duck || tr.duck.from !== srcId) return;
    const s = e.strips[tr.id]; if (!s || !s.duck) return;
    const amt = clamp(tr.duck.amount == null ? 0.6 : tr.duck.amount, 0, 1), rel = tr.duck.release || 0.18;
    s.duck.gain.cancelScheduledValues(t);
    s.duck.gain.setTargetAtTime(1 - amt, t, 0.004);
    s.duck.gain.setTargetAtTime(1, t + 0.02, rel / 3);
  });
}

/* ============================================================
   SCHEDULER
============================================================ */
/* Clips can start on beats or steps, so positions are worked out in steps. */
const EPS = 1e-6;
const clipAt = (tr, pos) => tr.clips.find(c => c.kind !== 'audio' && pos >= c.start - EPS && pos < c.start + c.len - EPS);
function relStepFor(tr, bar, step, mode) {
  const spb = stepsPerBar();
  if (mode === 'pattern') return ((bar * spb + step) % patSteps());
  const pos = bar + step / spb, c = clipAt(tr, pos);
  if (!c) return -1;
  const rel = Math.round((pos - c.start) * spb) + Math.round((c.offset || 0) * spb);
  return ((rel % patSteps()) + patSteps()) % patSteps();
}
/* Which pattern step plays in this tick, and how far into the tick (0..1 of a step).
   Clips placed off the step grid (Alt) still play every hit at its exact time. */
function patternHit(tr, bar, step, mode) {
  if (mode === 'pattern') return { ps: relStepFor(tr, bar, step, mode), lag: 0 };
  const spb = stepsPerBar(), pos = bar + step / spb;
  const c = tr.clips.find(cl => cl.kind !== 'audio' && pos + 1 / spb > cl.start + EPS && pos < cl.start + cl.len - EPS);
  if (!c) return null;
  const rel = (pos - c.start) * spb, k = Math.ceil(rel - EPS);
  if (k >= rel + 1 - EPS || k < 0 || k >= c.len * spb - EPS) return null;
  const n = k + Math.round((c.offset || 0) * spb), P = patSteps();
  return { ps: ((n % P) + P) % P, lag: k - rel };
}
function relBarFor(tr, bar, mode) { const r = relStepFor(tr, bar, 0, mode); return r < 0 ? -1 : Math.floor(r / stepsPerBar()); }

function scheduleAudioClips(e, tr, bar, step, time, run) {
  const spb = stepsPerBar(), pos = bar + step / spb, stepEnd = pos + 1 / spb, sd = stepDurAt(bar);
  tr.clips.forEach(c => {
    if (c.kind !== 'audio' || pos >= c.start + c.len - EPS || c.start >= stepEnd - EPS) return;
    const buf = runtime.buffers[c.sample]; if (!buf) return;
    const startsHere = c.start >= pos - EPS && c.start < stepEnd - EPS;
    if (!startsHere && !run.first) return;
    const key = c.sample + '@' + c.start;
    if (run.started.has(key)) return;
    run.started.add(key);
    const lead = startsHere ? (c.start - pos) * spb * sd : 0;
    const elapsed = startsHere ? 0 : secondsBetween(c.start, pos);
    const clipSecs = secondsBetween(c.start, c.start + c.len);
    const offset = (c.offset || 0) + elapsed;
    const dur = Math.min(clipSecs - elapsed, buf.duration - offset);
    if (offset >= buf.duration || dur <= 0) return;
    const at = time + lead;
    const src = e.ctx.createBufferSource(), g = e.ctx.createGain();
    src.buffer = buf;
    if (c.rate && c.rate !== 1) src.playbackRate.value = c.rate;
    if (c.semis || c.cents) src.detune.value = (c.semis || 0) * 100 + (c.cents || 0);
    // Gain, with the polarity flipped when the clip asks for it.
    const gain = (c.gain == null ? 1 : c.gain) * (c.invert ? -1 : 1);
    // Fades: seconds at each end of the clip, drawn with the handles on the clip corners.
    const fi = Math.max(0, (c.fadeIn || 0) - elapsed), fo = Math.min(dur, c.fadeOut || 0);
    g.gain.setValueAtTime(fi > 0 ? 0.0001 : gain, at);
    if (fi > 0) g.gain.linearRampToValueAtTime(gain, at + fi);
    if (fo > 0) { g.gain.setValueAtTime(gain, at + Math.max(fi, dur - fo)); g.gain.linearRampToValueAtTime(0.0001, at + dur); }
    src.connect(g).connect(stripDest(e, tr));
    src.start(at, offset, dur);
    e.sources.push(src);
    src.onended = () => { const i = e.sources.indexOf(src); if (i >= 0) e.sources.splice(i, 1); };
  });
}

/* A frozen track plays its render as one audio clip from bar 1. */
function scheduleFrozen(e, tr, bar, step, time, run) {
  const f = tr.frozen; if (!f || !runtime.buffers[f.sample]) return;
  const saved = tr.clips;
  tr.clips = [{ kind: 'audio', sample: f.sample, start: 0, len: f.len, offset: 0 }];
  try { scheduleAudioClips(e, tr, bar, step, time, run); } finally { tr.clips = saved; }
}

/* One drum hit with its own pitch (semitones), filter (0 closed to 1 open) and pan.
   The hit plays through a small filter and panner into its channel. */
function playHitShaped(e, tr, hv, at, pm) {
  const vel = hv.v != null ? hv.v : 0.9, m = (pm || 1) * Math.pow(2, (hv.p || 0) / 12), s = e.strips[tr.id];
  if (!s || (hv.f == null && !hv.pan)) { playDrum(e, tr, vel, at, m); return; }
  const ctx = e.ctx, f = ctx.createBiquadFilter(), pn = ctx.createStereoPanner();
  f.type = 'lowpass'; f.frequency.value = hv.f == null ? 20000 : 120 * Math.pow(160, clamp(hv.f, 0, 1)); f.Q.value = 0.8; pn.pan.value = clamp(hv.pan || 0, -1, 1);
  f.connect(pn).connect(s.input);
  const real = s.input; s.input = f;
  try { playDrum(e, tr, vel, at, m); } finally { s.input = real; }
  if (!isOffline(ctx)) setTimeout(() => { try { f.disconnect(); pn.disconnect(); } catch (err) {} }, Math.max(0, at - ctx.currentTime) * 1000 + 6000);
}
function scheduleStep(e, bar, step, time, mode, run) {
  const spb = stepsPerBar();
  const sd = mode === 'song' ? stepDurAt(bar) : 60 / project.bpm / 4;
  const n = bar * spb + step;
  const when = time + (n % 2 === 1 ? project.swing * sd : 0);
  const pm = pitchMult();
  if (mode === 'song') applyLanes(e, bar + step / spb, time);
  if (state.click && !(typeof OfflineAudioContext !== 'undefined' && e.ctx instanceof OfflineAudioContext) && step % 4 === 0) clickAt(e, time, step === 0);
  project.tracks.forEach(tr => {
    if (!audible(tr) || tr.off) return;
    if (tr.frozen && !e.unfrozen) { if (mode === 'song') scheduleFrozen(e, tr, bar, step, time, run); return; }
    if (tr.type === 'audio') { if (mode === 'song') scheduleAudioClips(e, tr, bar, step, time, run); return; }
    const hitAt = patternHit(tr, bar, step, mode);
    if (!hitAt) return;
    const ps = hitAt.ps, lag = hitAt.lag * sd;
    let fired = false;
    // Notes and hits can sit off the grid: a note at 4.3 plays 0.3 of a step after step 4.
    if (tr.type === 'synth') tr.notes.forEach(nt => { const s0 = Math.floor(nt.s + 1e-6); if (s0 === ps) { fired = true; synthNote(e, tr, nt.p, Math.max(e.ctx.currentTime, when + lag + (nt.s - s0) * sd), nt.l * sd, nt.v || 0.8, nt); } });
    else if (tr.steps[ps]) { const sv = tr.steps[ps], hv = typeof sv === 'object' ? sv : null; fired = true; const at = Math.max(e.ctx.currentTime, when + lag + (hv && hv.n ? hv.n * sd : 0)); if (hv && (hv.p || hv.f != null || hv.pan)) playHitShaped(e, tr, hv, at, pm); else playDrum(e, tr, hv && hv.v != null ? hv.v : 0.9, at, pm); }
    if (fired) duckFrom(e, tr.id, when + lag);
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
  // Draw the playhead where you hear it, not where the engine is.
  const heardAt = ctx.currentTime - (typeof heardDelay === 'function' ? heardDelay() : 0);
  while (sched.queue.length && (sched.queue[0].stop ? sched.queue[0].time <= ctx.currentTime : sched.queue[0].time <= heardAt)) {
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
  if (typeof restoreAutomated === 'function') restoreAutomated();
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
    if (!rec.stream) rec.stream = await navigator.mediaDevices.getUserMedia(micConstraints());
    state.armed = true; syncRecButton();
    showToast('Armed. Press play to record into the playlist');
  } catch (err) { state.armed = false; syncRecButton(); showToast('Microphone access was not allowed'); }
}
function startRecording(startBar) {
  state.recording = true; syncRecButton();
  // Only armed tracks record. MIDI tracks capture notes; the first armed audio track takes the mic.
  const tr = project.tracks.find(t => t.arm && t.type === 'audio');
  if (!tr || !rec.stream || typeof MediaRecorder === 'undefined') return;
  rec.trackId = tr.id; rec.startBar = startBar; rec.chunks = [];
  rec.recorder = new MediaRecorder(rec.stream);
  rec.recorder.ondataavailable = ev => { if (ev.data && ev.data.size) rec.chunks.push(ev.data); };
  rec.recorder.onstop = finishRecording;
  rec.recorder.start();
}
function stopRecording() { if (rec.recorder && rec.recorder.state !== 'inactive') rec.recorder.stop(); rec.recorder = null; state.recording = false; state.armed = project.tracks.some(t => t.arm); syncRecButton(); if (typeof renderPlaylist === 'function') renderPlaylist(); }
async function finishRecording() {
  if (!rec.chunks.length) return;
  rec.recorder = rec.recorder || { mimeType: rec.chunks[0].type };
  const blob = new Blob(rec.chunks, { type: rec.recorder.mimeType || 'audio/webm' });
  try {
    const tr = trackById(rec.trackId); if (!tr) return;
    commit();
    const id = await addSampleFromBlob(blob, tr.name + ' take');
    const latency = (typeof measuredRoundTrip === 'function' && measuredRoundTrip()) || (live ? (live.ctx.outputLatency || 0) + (live.ctx.baseLatency || 0) : 0);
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
  const bars = songBars(), spb = stepsPerBar(), sr = (typeof AUDIO_SET !== 'undefined' && AUDIO_SET.exportRate) || 44100;
  const dur = secondsBetween(0, bars);
  const ctx = new OfflineAudioContext(2, Math.ceil((dur + 2.5) * sr), sr);
  const e = buildEngine(ctx);
  await loadAllFor(ctx);
  buildAllStrips(e);
  const run = { first: true, started: new Set() };
  let t = 0;
  for (let bar = 0; bar < bars; bar++) {
    const sd = stepDurAt(bar);
    for (let step = 0; step < spb; step++) { scheduleStep(e, bar, step, t, 'song', run); t += sd; }
  }
  // Plugin and instrument automation changes settings that are not audio params,
  // so the render pauses at each change and applies it in time.
  const q = 128 / sr, groups = new Map();
  (e.deferred || []).forEach(d => { const t = Math.ceil(Math.max(q, d.time) / q) * q; if (t >= ctx.length / sr) return; (groups.get(t) || groups.set(t, []).get(t)).push(d.fn); });
  groups.forEach((fns, t) => { ctx.suspend(t).then(() => { fns.forEach(f => { try { f(); } catch (err) {} }); ctx.resume(); }); });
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
