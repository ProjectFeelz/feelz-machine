/* FM Studio core: config, plugin registry, built-in plugins, project model, history.
   Every file in /studio/js shares these globals. Load order: core, engine, ui, panels, tracker, cloud. */
'use strict';

const FM_CONFIG = {
  version: '0.4.0',
  site: 'https://www.feelzmachine.com',
  upgradeUrl: '/upgrade',
  loginUrl: '/login',
  // The pill shows only while a Music Dev stream is live on Feelz Machine.
  live: { label: 'Music Dev: Live', url: '/live', kind: 'music_dev' },
  feedback: { endpoint: null },
  drops: { manifest: 'stream-drops/manifest.json' },
  supabase: {
    url: 'https://bycdnwenbjusxpowojdb.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ5Y2Rud2VuYmp1c3hwb3dvamRiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk1MjIzOTYsImV4cCI6MjA4NTA5ODM5Nn0.ixUISqTydgNOKJn9w_p7po15mG9kE25yL0HbHprRHj4'
  }
};

/* Plugin faces: every plugin and instrument face is 720 x 420. Design wallpapers at
   1440 x 840 (2x) in Canva. The top 56 px (112 at 2x) is the name and preset bar. */
const FACE_W = 720, FACE_H = 420, FACE_TOP = 56;
const TOTAL_BARS = 64;
const BAR_W = 40;
const MAX_STEPS = 256;
const BAR_OPTIONS = [4, 8, 16, 32];
const TRACK_COLORS = ['#00E5FF', '#A855F7', '#8AA82C', '#FF9F0A', '#3B82F6'];

/* ============================================================
   PLUGIN / CHAIN REGISTRY
   Plugin: { id, name, category, params:[{key,label,min,max,def,fmt}],
             create(ctx, params) -> { input, output, set(key,v), dispose() }, load(ctx)? }
   Chain:  { id, name, category, steps:[{ plugin, params }] }
============================================================ */
const FMStudio = (() => {
  const plugins = new Map();
  const chains = new Map();
  const instruments = new Map();
  const loadedDrops = new Set();
  const listeners = [];
  const notify = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.warn(e); } });
  return {
    registerPlugin(def) {
      if (!def || !def.id || typeof def.create !== 'function') { console.warn('[FM Studio] invalid plugin', def); return false; }
      def.params = def.params || [];
      def.category = def.category || 'Plugins';
      plugins.set(def.id, def); notify(); return true;
    },
    registerChain(def) {
      if (!def || !def.id || !Array.isArray(def.steps)) { console.warn('[FM Studio] invalid chain', def); return false; }
      def.category = def.category || 'Community Chains';
      chains.set(def.id, def); notify(); return true;
    },
    /* Instrument: { id, name, category, params, presets, face,
         create(ctx, params) -> { output, noteOn(midi, vel, time) -> { stop(time) }, set(key,v), dispose() }, load(ctx)? } */
    registerInstrument(def) {
      if (!def || !def.id || typeof def.create !== 'function') { console.warn('[FM Studio] invalid instrument', def); return false; }
      def.params = def.params || [];
      def.category = def.category || 'Instruments';
      instruments.set(def.id, def); notify(); return true;
    },
    getInstrument: id => instruments.get(id),
    listInstruments: () => Array.from(instruments.values()),
    removeChainsWhere(fn) { for (const [k, v] of chains) if (fn(v)) chains.delete(k); notify(); },
    getPlugin: id => plugins.get(id),
    getChain: id => chains.get(id),
    listPlugins: () => Array.from(plugins.values()),
    listChains: () => Array.from(chains.values()),
    defaults(def) { const o = {}; def.params.forEach(p => { o[p.key] = p.def; }); return o; },
    onChange(fn) { listeners.push(fn); },
    /* Stream Drops live in stream-drops/<id>/drop.js and are listed in stream-drops/manifest.json. */
    async readManifest(manifestUrl) {
      if (location.protocol === 'file:') return [];
      try { const res = await fetch(manifestUrl + '?t=' + Date.now(), { cache: 'no-store' }); if (!res.ok) return []; const m = await res.json(); return Array.isArray(m.drops) ? m.drops : []; }
      catch (err) { return []; }
    },
    isDropLoaded: id => loadedDrops.has(id),
    async loadDrop(entry, manifestUrl) {
      if (loadedDrops.has(entry.id)) return true;
      try {
        const base = new URL(manifestUrl || 'stream-drops/manifest.json', location.href);
        const mod = await import(new URL(entry.module, base).href + '?v=' + (entry.version || '1'));
        const fn = mod.default || mod.register;
        if (typeof fn !== 'function') return false;
        fn(FMStudio); loadedDrops.add(entry.id); notify(); return true;
      } catch (err) { console.warn('[FM Studio] drop failed to load:', entry.id, err); return false; }
    },
    async loadDrops(manifestUrl) {
      const list = await FMStudio.readManifest(manifestUrl);
      let n = 0;
      for (const d of list) if (await FMStudio.loadDrop(d, manifestUrl)) n++;
      return n;
    }
  };
})();
window.FMStudio = FMStudio;

const disposeAll = nodes => nodes.forEach(n => { try { n.disconnect(); } catch (e) {} });

/* ---- Built-in plugins ---- */
FMStudio.registerPlugin({
  id: 'drive', name: 'Soft Drive', category: 'Plugins',
  params: [{ key: 'drive', label: 'Drive', min: 0, max: 1, def: 0.35 }],
  create(ctx, p) {
    const input = ctx.createGain(), shaper = ctx.createWaveShaper(), output = ctx.createGain();
    const curve = amt => { const n = 512, c = new Float32Array(n), k = 1 + amt * 18; for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); } return c; };
    shaper.curve = curve(p.drive); shaper.oversample = '2x';
    input.connect(shaper).connect(output);
    return { input, output, set(k, v) { if (k === 'drive') shaper.curve = curve(v); }, dispose() { disposeAll([input, shaper, output]); } };
  }
});

/* Bit Crusher runs on the audio thread so it can drop the sample rate as well as the bits. */
const CRUSH_WORKLET = `
class FMCrush extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [
    { name: 'bits', defaultValue: 6, minValue: 1, maxValue: 16 },
    { name: 'rate', defaultValue: 0.5, minValue: 0, maxValue: 1 },
    { name: 'mix', defaultValue: 1, minValue: 0, maxValue: 1 } ]; }
  constructor() { super(); this.hold = [0, 0]; this.count = [0, 0]; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0];
    const bits = p.bits[0], steps = Math.pow(2, bits - 1);
    const every = Math.max(1, Math.round(1 + Math.pow(p.rate[0], 2) * 39));
    const mix = p.mix[0];
    for (let ch = 0; ch < out.length; ch++) {
      const src = inp[ch] || inp[0], dst = out[ch];
      if (!src) { dst.fill(0); continue; }
      for (let i = 0; i < dst.length; i++) {
        if (this.count[ch]++ % every === 0) this.hold[ch] = Math.round(src[i] * steps) / steps;
        dst[i] = src[i] * (1 - mix) + this.hold[ch] * mix;
      }
    }
    return true;
  }
}
registerProcessor('fm-crush', FMCrush);`;
let crushUrl = null;
FMStudio.registerPlugin({
  id: 'bitcrush', name: 'Bit Crusher', category: 'Plugins',
  params: [
    { key: 'bits', label: 'Bits', min: 1, max: 16, def: 6, fmt: v => Math.round(v) + ' bit' },
    { key: 'rate', label: 'Crush', min: 0, max: 1, def: 0.4, fmt: v => Math.round(44100 / Math.max(1, Math.round(1 + v * v * 39))) + ' Hz' },
    { key: 'mix', label: 'Mix', min: 0, max: 1, def: 1 }
  ],
  async load(ctx) {
    crushUrl = crushUrl || URL.createObjectURL(new Blob([CRUSH_WORKLET], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(crushUrl);
  },
  create(ctx, p) {
    const node = new AudioWorkletNode(ctx, 'fm-crush', { outputChannelCount: [2] });
    const set = (k, v) => { const prm = node.parameters.get(k); if (prm) prm.value = k === 'bits' ? Math.round(v) : v; };
    set('bits', p.bits); set('rate', p.rate == null ? 0.4 : p.rate); set('mix', p.mix == null ? 1 : p.mix);
    return { input: node, output: node, set, dispose() { try { node.disconnect(); } catch (e) {} } };
  }
});

FMStudio.registerPlugin({
  id: 'tape-delay', name: 'Tape Delay', category: 'Plugins',
  params: [
    { key: 'time', label: 'Time', min: 0.05, max: 0.8, def: 0.28, fmt: v => Math.round(v * 1000) + ' ms' },
    { key: 'feedback', label: 'Feedback', min: 0, max: 0.85, def: 0.35 },
    { key: 'mix', label: 'Mix', min: 0, max: 1, def: 0.3 }
  ],
  create(ctx, p) {
    const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
    const delay = ctx.createDelay(1), fb = ctx.createGain(), tone = ctx.createBiquadFilter();
    tone.type = 'lowpass'; tone.frequency.value = 3200;
    delay.delayTime.value = p.time; fb.gain.value = p.feedback; wet.gain.value = p.mix;
    input.connect(dry).connect(output);
    input.connect(delay); delay.connect(tone); tone.connect(fb); fb.connect(delay); tone.connect(wet).connect(output);
    return { input, output,
      set(k, v) { if (k === 'time') delay.delayTime.value = v; if (k === 'feedback') fb.gain.value = v; if (k === 'mix') wet.gain.value = v; },
      dispose() { disposeAll([input, output, dry, wet, delay, fb, tone]); } };
  }
});

FMStudio.registerPlugin({
  id: 'eq3', name: 'Basic EQ', category: 'Plugins',
  params: [
    { key: 'low', label: 'Low (120 Hz)', min: -12, max: 12, def: 0, fmt: v => v.toFixed(1) + ' dB' },
    { key: 'mid', label: 'Mid', min: -12, max: 12, def: 0, fmt: v => v.toFixed(1) + ' dB' },
    { key: 'midf', label: 'Mid freq', min: 200, max: 5000, def: 1000, fmt: v => Math.round(v) + ' Hz' },
    { key: 'high', label: 'High (8 kHz)', min: -12, max: 12, def: 0, fmt: v => v.toFixed(1) + ' dB' },
    { key: 'hpf', label: 'Low cut', min: 20, max: 400, def: 20, fmt: v => Math.round(v) + ' Hz' }
  ],
  create(ctx, p) {
    const hp = ctx.createBiquadFilter(), lo = ctx.createBiquadFilter(), mid = ctx.createBiquadFilter(), hi = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = p.hpf;
    lo.type = 'lowshelf'; lo.frequency.value = 120; lo.gain.value = p.low;
    mid.type = 'peaking'; mid.frequency.value = p.midf; mid.Q.value = 0.9; mid.gain.value = p.mid;
    hi.type = 'highshelf'; hi.frequency.value = 8000; hi.gain.value = p.high;
    hp.connect(lo).connect(mid).connect(hi);
    return { input: hp, output: hi,
      set(k, v) { if (k === 'low') lo.gain.value = v; if (k === 'mid') mid.gain.value = v; if (k === 'midf') mid.frequency.value = v; if (k === 'high') hi.gain.value = v; if (k === 'hpf') hp.frequency.value = v; },
      dispose() { disposeAll([hp, lo, mid, hi]); } };
  }
});

FMStudio.registerPlugin({
  id: 'comp', name: 'Basic Comp', category: 'Plugins',
  params: [
    { key: 'threshold', label: 'Threshold', min: -50, max: 0, def: -18, fmt: v => Math.round(v) + ' dB' },
    { key: 'ratio', label: 'Ratio', min: 1, max: 20, def: 4, fmt: v => v.toFixed(1) + ':1' },
    { key: 'attack', label: 'Attack', min: 0.001, max: 0.1, def: 0.01, fmt: v => Math.round(v * 1000) + ' ms' },
    { key: 'makeup', label: 'Makeup', min: 0, max: 18, def: 4, fmt: v => v.toFixed(1) + ' dB' }
  ],
  create(ctx, p) {
    const c = ctx.createDynamicsCompressor(), g = ctx.createGain();
    c.threshold.value = p.threshold; c.ratio.value = p.ratio; c.attack.value = p.attack; c.release.value = 0.18; c.knee.value = 6;
    g.gain.value = Math.pow(10, p.makeup / 20);
    c.connect(g);
    return { input: c, output: g,
      set(k, v) { if (k === 'threshold') c.threshold.value = v; if (k === 'ratio') c.ratio.value = v; if (k === 'attack') c.attack.value = v; if (k === 'makeup') g.gain.value = Math.pow(10, v / 20); },
      dispose() { disposeAll([c, g]); } };
  }
});

function makeImpulse(ctx, secs, decay) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * secs));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
  return buf;
}

FMStudio.registerPlugin({
  id: 'reverb', name: 'Basic Reverb', category: 'Plugins',
  params: [
    { key: 'size', label: 'Size', min: 0.3, max: 4, def: 1.4, fmt: v => v.toFixed(1) + ' s' },
    { key: 'mix', label: 'Mix', min: 0, max: 1, def: 0.25 }
  ],
  create(ctx, p) {
    const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), conv = ctx.createConvolver();
    conv.buffer = makeImpulse(ctx, p.size, 2.6); wet.gain.value = p.mix; dry.gain.value = 1 - p.mix * 0.5;
    input.connect(dry).connect(output); input.connect(conv).connect(wet).connect(output);
    return { input, output,
      set(k, v) { if (k === 'mix') { wet.gain.value = v; dry.gain.value = 1 - v * 0.5; } if (k === 'size') conv.buffer = makeImpulse(ctx, v, 2.6); },
      dispose() { disposeAll([input, output, dry, wet, conv]); } };
  }
});

FMStudio.registerPlugin({
  id: 'sibilance', name: 'Sibilance Tamer', category: 'Plugins',
  params: [
    { key: 'amount', label: 'Amount', min: 0, max: 12, def: 4, fmt: v => '-' + v.toFixed(1) + ' dB' },
    { key: 'freq', label: 'Frequency', min: 4000, max: 10000, def: 6500, fmt: v => (v / 1000).toFixed(1) + ' kHz' }
  ],
  create(ctx, p) {
    const f = ctx.createBiquadFilter(); f.type = 'peaking'; f.Q.value = 2.2; f.frequency.value = p.freq; f.gain.value = -p.amount;
    return { input: f, output: f, set(k, v) { if (k === 'amount') f.gain.value = -v; if (k === 'freq') f.frequency.value = v; }, dispose() { disposeAll([f]); } };
  }
});

FMStudio.registerPlugin({
  id: 'chorus', name: 'Basic Chorus', category: 'Plugins',
  params: [
    { key: 'rate', label: 'Rate', min: 0.1, max: 5, def: 0.8, fmt: v => v.toFixed(1) + ' Hz' },
    { key: 'depth', label: 'Depth', min: 0, max: 1, def: 0.5 },
    { key: 'mix', label: 'Mix', min: 0, max: 1, def: 0.4 }
  ],
  create(ctx, p) {
    const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
    const dl = ctx.createDelay(0.05), dr = ctx.createDelay(0.05), mL = ctx.createChannelMerger(2);
    const lfo = ctx.createOscillator(), lg = ctx.createGain(), lg2 = ctx.createGain();
    dl.delayTime.value = 0.018; dr.delayTime.value = 0.022; lfo.frequency.value = p.rate;
    lg.gain.value = 0.004 * p.depth; lg2.gain.value = -0.004 * p.depth;
    lfo.connect(lg).connect(dl.delayTime); lfo.connect(lg2).connect(dr.delayTime); lfo.start();
    wet.gain.value = p.mix;
    input.connect(dry).connect(output);
    input.connect(dl).connect(mL, 0, 0); input.connect(dr).connect(mL, 0, 1); mL.connect(wet).connect(output);
    return { input, output,
      set(k, v) { if (k === 'rate') lfo.frequency.value = v; if (k === 'depth') { lg.gain.value = 0.004 * v; lg2.gain.value = -0.004 * v; } if (k === 'mix') wet.gain.value = v; },
      dispose() { try { lfo.stop(); } catch (e) {} disposeAll([input, output, dry, wet, dl, dr, mL, lfo, lg, lg2]); } };
  }
});

FMStudio.registerPlugin({
  id: 'limiter', name: 'Basic Limiter', category: 'Plugins',
  params: [{ key: 'ceiling', label: 'Ceiling', min: -12, max: 0, def: -1, fmt: v => v.toFixed(1) + ' dB' }, { key: 'gain', label: 'Input gain', min: 0, max: 12, def: 0, fmt: v => '+' + v.toFixed(1) + ' dB' }],
  create(ctx, p) {
    const g = ctx.createGain(), c = ctx.createDynamicsCompressor();
    g.gain.value = Math.pow(10, p.gain / 20);
    c.threshold.value = p.ceiling; c.ratio.value = 20; c.knee.value = 0; c.attack.value = 0.002; c.release.value = 0.08;
    g.connect(c);
    return { input: g, output: c, set(k, v) { if (k === 'ceiling') c.threshold.value = v; if (k === 'gain') g.gain.value = Math.pow(10, v / 20); }, dispose() { disposeAll([g, c]); } };
  }
});

FMStudio.registerPlugin({
  id: 'wobble', name: 'FM Wobble Filter', category: 'Plugins',
  params: [
    { key: 'rate', label: 'Rate', min: 0.2, max: 12, def: 3, fmt: v => v.toFixed(1) + ' Hz' },
    { key: 'depth', label: 'Depth', min: 0, max: 1, def: 0.6 },
    { key: 'base', label: 'Base Cutoff', min: 0.05, max: 1, def: 0.35 }
  ],
  create(ctx, p) {
    const input = ctx.createGain(), output = ctx.createGain(), lp = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
    const baseHz = b => 200 + b * b * 7000;
    const st = { base: p.base, depth: p.depth };
    lp.type = 'lowpass'; lp.Q.value = 6; lp.frequency.value = baseHz(st.base);
    lfo.frequency.value = p.rate; lfoGain.gain.value = baseHz(st.base) * 0.8 * st.depth;
    lfo.connect(lfoGain).connect(lp.frequency); lfo.start();
    input.connect(lp).connect(output);
    const sync = () => { lp.frequency.value = baseHz(st.base); lfoGain.gain.value = baseHz(st.base) * 0.8 * st.depth; };
    return { input, output,
      set(k, v) { if (k === 'rate') lfo.frequency.value = v; if (k === 'depth') { st.depth = v; sync(); } if (k === 'base') { st.base = v; sync(); } },
      dispose() { try { lfo.stop(); } catch (e) {} disposeAll([input, output, lp, lfo, lfoGain]); } };
  }
});

FMStudio.registerPlugin({
  id: 'bit-vox', name: 'FM Bit Vox', category: 'Plugins',
  params: [{ key: 'bits', label: 'Bits', min: 3, max: 10, def: 6, fmt: v => Math.round(v) + ' bit' }, { key: 'focus', label: 'Focus', min: 0, max: 1, def: 0.5 }],
  create(ctx, p) {
    const input = ctx.createGain(), output = ctx.createGain(), shaper = ctx.createWaveShaper(), bp = ctx.createBiquadFilter();
    const curve = bits => { const n = 1024, c = new Float32Array(n), s = Math.pow(2, Math.round(bits) - 1); for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; c[i] = Math.round(x * s) / s; } return c; };
    shaper.curve = curve(p.bits); bp.type = 'bandpass'; bp.Q.value = 0.9; bp.frequency.value = 500 + p.focus * 2500;
    input.connect(shaper).connect(bp).connect(output);
    return { input, output, set(k, v) { if (k === 'bits') shaper.curve = curve(v); if (k === 'focus') bp.frequency.value = 500 + v * 2500; }, dispose() { disposeAll([input, output, shaper, bp]); } };
  }
});

FMStudio.registerChain({ id: 'lofi-tape', name: 'Lo-Fi Tape Bus', category: 'Community Chains', author: 'FM Studio',
  steps: [{ plugin: 'drive', params: { drive: 0.25 } }, { plugin: 'bitcrush', params: { bits: 10 } }, { plugin: 'tape-delay', params: { time: 0.34, feedback: 0.3, mix: 0.22 } }] });
FMStudio.registerChain({ id: 'wobble-bus', name: 'Wobble Bus', category: 'Community Chains', author: 'FM Studio',
  steps: [{ plugin: 'wobble', params: { rate: 2.5, depth: 0.7, base: 0.4 } }, { plugin: 'drive', params: { drive: 0.4 } }] });
FMStudio.registerChain({ id: 'clean-vocal', name: 'Clean Vocal Starter', category: 'Community Chains', author: 'FM Studio',
  steps: [{ plugin: 'eq3', params: { hpf: 90, mid: -2, midf: 300, high: 3 } }, { plugin: 'comp', params: { threshold: -20, ratio: 4 } }, { plugin: 'sibilance', params: { amount: 4 } }, { plugin: 'reverb', params: { size: 1.2, mix: 0.15 } }] });

/* ============================================================
   SYNTH PRESETS
============================================================ */
/* FM Synth presets. shape morphs Smooth > Soft > Buzzy > Hollow; thick is unison;
   bright and bite are the filter; move is how far the filter opens on each note;
   wobble moves the filter in time. */
const SYNTH_PRESETS = {
  'Feelz Keys': { shape: 0.3, thick: 0.15, sub: 0.1, noise: 0, cutoff: 0.62, reso: 0.1, move: 0.35, attack: 0.005, decay: 0.35, sustain: 0.4, release: 0.35, wobble: 0, wobbleRate: 0.3, drive: 0, drop: 0 },
  'Lead Saw': { shape: 0.66, thick: 0.45, sub: 0.15, noise: 0, cutoff: 0.66, reso: 0.25, move: 0.3, attack: 0.01, decay: 0.25, sustain: 0.6, release: 0.2, wobble: 0, wobbleRate: 0.3, drive: 0.15, drop: 0 },
  '808 Sub': { shape: 0, thick: 0, sub: 0, noise: 0, cutoff: 0.35, reso: 0, move: 0.1, attack: 0.003, decay: 0.8, sustain: 0.5, release: 0.4, wobble: 0, wobbleRate: 0.3, drive: 0.45, drop: 0.15 },
  'Pluck': { shape: 0.9, thick: 0.25, sub: 0, noise: 0.03, cutoff: 0.5, reso: 0.3, move: 0.6, attack: 0.002, decay: 0.16, sustain: 0, release: 0.15, wobble: 0, wobbleRate: 0.3, drive: 0, drop: 0 },
  'Soft Pad': { shape: 0.55, thick: 0.8, sub: 0.15, noise: 0.04, cutoff: 0.42, reso: 0.1, move: 0.15, attack: 0.45, decay: 0.5, sustain: 0.75, release: 1.2, wobble: 0.15, wobbleRate: 0.15, drive: 0, drop: 0 },
  'Log Drum': { shape: 0.15, thick: 0, sub: 0.2, noise: 0, cutoff: 0.5, reso: 0.4, move: 0.5, attack: 0.002, decay: 0.35, sustain: 0, release: 0.2, wobble: 0, wobbleRate: 0.3, drive: 0.3, drop: 0.5 },
  'Wobble Bass': { shape: 0.7, thick: 0.35, sub: 0.6, noise: 0, cutoff: 0.32, reso: 0.45, move: 0.1, attack: 0.005, decay: 0.3, sustain: 0.9, release: 0.15, wobble: 0.75, wobbleRate: 0.45, drive: 0.35, drop: 0 },
  'Bright Bell': { shape: 0.45, thick: 0.2, sub: 0, noise: 0, cutoff: 0.85, reso: 0.15, move: 0.2, attack: 0.002, decay: 0.9, sustain: 0.1, release: 0.8, wobble: 0, wobbleRate: 0.3, drive: 0, drop: 0 },
  'Air Lead': { shape: 0.95, thick: 0.6, sub: 0, noise: 0.12, cutoff: 0.6, reso: 0.2, move: 0.25, attack: 0.05, decay: 0.3, sustain: 0.7, release: 0.4, wobble: 0.1, wobbleRate: 0.6, drive: 0.1, drop: 0 }
};
/* Older projects stored wave names; they map onto the shape dial. */
const WAVE_SHAPE = { sine: 0, triangle: 0.33, sawtooth: 0.66, square: 1 };
function upgradeSynth(sy) {
  if (!sy) return sy;
  if (sy.shape == null) sy.shape = WAVE_SHAPE[sy.wave] != null ? WAVE_SHAPE[sy.wave] : 0.3;
  if (sy.thick == null) sy.thick = Math.min(1, (sy.detune || 0) / 20);
  const d = SYNTH_PRESETS['Feelz Keys'];
  Object.keys(d).forEach(k => { if (sy[k] == null) sy[k] = d[k]; });
  return sy;
}

/* ============================================================
   PROJECT MODEL
============================================================ */
const runtime = { buffers: {}, blobs: {}, peaks: {} };   // per sample id, never saved as JSON
let project = null;

const uid = (p) => (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const mkSteps = arr => { const s = new Array(MAX_STEPS).fill(0); (arr || []).forEach((v, i) => { s[i] = v; }); return s; };
const stepsPerBar = () => project.beats * 4;
const patSteps = () => project.patBars * stepsPerBar();
const trackById = id => project.tracks.find(t => t.id === id);

function newTrack(o) {
  const n = (project ? project.tracks.length : 0) + 1;
  return Object.assign({
    id: uid('t'), num: String(n).padStart(2, '0'), name: 'Track ' + n, group: 'Drums', type: 'drum',
    color: TRACK_COLORS[(n - 1) % TRACK_COLORS.length], sound: 'kick', synth: null, instrument: 'fm-synth', instParams: {}, wallpapers: {},
    vol: 0.8, pan: 0, muted: false, solo: false, fx: false, chain: [], sendRev: 0.3, sendDel: 0.2,
    bars: 4, view: 'normal', steps: mkSteps([]), notes: [], clips: [], auto: { vol: [], pan: [] }
  }, o);
}

function blankProject(title) {
  return { v: 2, title: title || 'Untitled project', bpm: 124, beats: 4, swing: 0.12, patBars: 2, tempoMap: [],
    master: { feel: 0, feelV: 2, resonance: 0.2, pitch: 0.5, eq: 0.65, delayMix: 0.5, reverbMix: 0.5, stereo: 0.5, vol: 0.85 },
    tracks: [], samples: {} };
}

function chordNotes(root, s, l, kind) { const iv = kind === 'min' ? [0, 3, 7] : [0, 4, 7]; return iv.map(i => ({ s, l, p: root + i, v: 0.7 })); }

const TEMPLATES = {
  starter: { name: 'FM Starter', sub: 'Drums, bass and keys at 124', build() {
    const p = blankProject('FM Studio Session'); project = p;
    p.tracks = [
      newTrack({ num: '01', name: '808 Kick', color: '#00E5FF', sound: 'kick', vol: 0.9, bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,0,0,1,0,0,0,1,0,1,0,1,0,0,0, 1,0,0,0,1,0,0,0,1,0,0,1,1,0,0,0]) }),
      newTrack({ num: '02', name: '808 Clap', color: '#A855F7', sound: 'clap', vol: 0.78, bars: 4, clips: [{ start: 0, len: 4, kind: 'pattern', offset: 0 }], steps: mkSteps([0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0, 0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,1]) }),
      newTrack({ num: '03', name: '808 HiHat', color: '#8AA82C', sound: 'hat', vol: 0.62, pan: 0.15, bars: 16, clips: [{ start: 0, len: 16, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,1,0,1,0,1,1,1,0,1,0,1,1,1,0, 1,0,1,0,1,0,1,0,1,0,1,1,1,1,1,1]) }),
      newTrack({ num: '04', name: '808 Snare', color: '#FF9F0A', sound: 'snare', vol: 0.72, pan: -0.1, bars: 4, clips: [{ start: 4, len: 4, kind: 'pattern', offset: 0 }], steps: mkSteps([0,0,0,0,0,0,1,0,0,0,0,0,1,0,0,1, 0,0,0,0,0,0,1,0,0,0,0,0,1,0,1,0]) }),
      newTrack({ num: '05', name: 'Feelz Keys', group: 'Instruments', type: 'synth', color: '#3B82F6', sound: null, synth: Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']), vol: 0.7, bars: 8,
        clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }],
        notes: [].concat(chordNotes(60, 0, 6, 'maj'), chordNotes(57, 8, 6, 'min'), chordNotes(65, 16, 6, 'maj'), chordNotes(67, 24, 6, 'maj')) })
    ];
    return p; } },
  trap: { name: 'Trap', sub: '140 BPM, rolling hats, 808 sub', build() {
    const p = blankProject('Trap Session'); project = p; p.bpm = 140; p.patBars = 2; p.swing = 0.04;
    p.tracks = [
      newTrack({ num: '01', name: 'Kick', color: '#00E5FF', sound: 'kick', bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0, 1,0,0,0,0,0,0,1,0,0,1,0,0,0,0,0]) }),
      newTrack({ num: '02', name: 'Snare', color: '#FF9F0A', sound: 'snare', bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0]) }),
      newTrack({ num: '03', name: 'Hats', color: '#8AA82C', sound: 'hat', vol: 0.55, bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,1,0,1,0,1,0,1,1,1,1,1,0,1,0, 1,0,1,0,1,0,1,0,1,0,1,1,1,1,1,1]) }),
      newTrack({ num: '04', name: '808 Sub', group: 'Instruments', type: 'synth', color: '#A855F7', synth: Object.assign({ preset: '808 Sub' }, SYNTH_PRESETS['808 Sub']), bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }],
        notes: [{ s: 0, l: 8, p: 36 }, { s: 10, l: 4, p: 36 }, { s: 16, l: 6, p: 39 }, { s: 23, l: 3, p: 34 }, { s: 26, l: 6, p: 36 }] })
    ];
    return p; } },
  amapiano: { name: 'Amapiano', sub: '113 BPM, log drum and shakers', build() {
    const p = blankProject('Amapiano Session'); project = p; p.bpm = 113; p.patBars = 2; p.swing = 0.18;
    p.tracks = [
      newTrack({ num: '01', name: 'Kick', color: '#00E5FF', sound: 'kick', bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0, 1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0]) }),
      newTrack({ num: '02', name: 'Shaker', color: '#8AA82C', sound: 'hat', vol: 0.5, bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([0,1,1,1,0,1,1,1,0,1,1,1,0,1,1,1, 0,1,1,1,0,1,1,1,0,1,1,1,0,1,1,1]) }),
      newTrack({ num: '03', name: 'Perc', color: '#FF9F0A', sound: 'perc', vol: 0.6, bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([0,0,0,1,0,0,1,0,0,0,0,1,0,1,0,0, 0,0,0,1,0,0,1,0,0,0,0,1,0,0,1,0]) }),
      newTrack({ num: '04', name: 'Log Drum', group: 'Instruments', type: 'synth', color: '#A855F7', synth: Object.assign({ preset: 'Log Drum' }, SYNTH_PRESETS['Log Drum']), bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }],
        notes: [{ s: 0, l: 2, p: 41 }, { s: 3, l: 2, p: 41 }, { s: 6, l: 2, p: 44 }, { s: 10, l: 2, p: 39 }, { s: 16, l: 2, p: 41 }, { s: 19, l: 2, p: 41 }, { s: 22, l: 3, p: 46 }, { s: 27, l: 2, p: 44 }] }),
      newTrack({ num: '05', name: 'Pad', group: 'Instruments', type: 'synth', color: '#3B82F6', synth: Object.assign({ preset: 'Soft Pad' }, SYNTH_PRESETS['Soft Pad']), vol: 0.5, bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }],
        notes: [].concat(chordNotes(65, 0, 15, 'min'), chordNotes(63, 16, 15, 'maj')) })
    ];
    return p; } },
  boombap: { name: 'Boom Bap', sub: '90 BPM, swung and dusty', build() {
    const p = blankProject('Boom Bap Session'); project = p; p.bpm = 90; p.patBars = 1; p.swing = 0.28;
    p.tracks = [
      newTrack({ num: '01', name: 'Kick', color: '#00E5FF', sound: 'kick', bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,0,0,0,0,0,1,0,0,1,0,0,0,0,0]) }),
      newTrack({ num: '02', name: 'Snare', color: '#FF9F0A', sound: 'snare', bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0]) }),
      newTrack({ num: '03', name: 'Hat', color: '#8AA82C', sound: 'hat', vol: 0.5, bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0]) }),
      newTrack({ num: '04', name: 'Keys', group: 'Instruments', type: 'synth', color: '#A855F7', synth: Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']), bars: 8, chain: [{ plugin: 'bitcrush', params: { bits: 10 }, enabled: true }], fx: true,
        clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], notes: [].concat(chordNotes(57, 0, 7, 'min'), chordNotes(62, 8, 7, 'min')) })
    ];
    return p; } },
  house: { name: 'House', sub: '124 BPM four on the floor', build() {
    const p = blankProject('House Session'); project = p; p.bpm = 124; p.patBars = 1; p.swing = 0.06;
    p.tracks = [
      newTrack({ num: '01', name: 'Kick', color: '#00E5FF', sound: 'kick', bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0]) }),
      newTrack({ num: '02', name: 'Clap', color: '#A855F7', sound: 'clap', bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0]) }),
      newTrack({ num: '03', name: 'Open Hat', color: '#8AA82C', sound: 'hat', vol: 0.55, bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }], steps: mkSteps([0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0]) }),
      newTrack({ num: '04', name: 'Stab', group: 'Instruments', type: 'synth', color: '#FF9F0A', synth: Object.assign({ preset: 'Pluck' }, SYNTH_PRESETS['Pluck']), bars: 8, clips: [{ start: 0, len: 8, kind: 'pattern', offset: 0 }],
        notes: [].concat(chordNotes(60, 2, 2, 'min'), chordNotes(60, 7, 2, 'min'), chordNotes(63, 12, 2, 'maj')) })
    ];
    return p; } }
};

/* Older or hand-made projects are brought up to the current shape here. */
function normalizeProject(p) {
  const d = blankProject(p.title);
  const out = Object.assign(d, p);
  out.master = Object.assign(blankProject().master, p.master || {});
  // FEEL turns the sound down into the muffle as it goes up. Older projects stored the opposite.
  if (p.master && p.master.feelV !== 2 && typeof p.master.feel === 'number') { out.master.feel = clamp(1 - p.master.feel, 0, 1); out.master.feelV = 2; }
  out.tempoMap = Array.isArray(p.tempoMap) ? p.tempoMap : [];
  out.samples = p.samples || {};
  out.tracks = (p.tracks || []).map(t => {
    const tr = Object.assign(newTrack({}), t);
    tr.steps = mkSteps(t.steps || []);
    tr.notes = Array.isArray(t.notes) ? t.notes : [];
    tr.clips = (t.clips || []).map(c => Object.assign({ kind: tr.type === 'audio' ? 'audio' : 'pattern', offset: 0 }, c));
    tr.auto = Object.assign({ vol: [], pan: [] }, t.auto || {});
    if (tr.type === 'synth' && !tr.synth) tr.synth = Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']);
    if (tr.synth) upgradeSynth(tr.synth);
    tr.instrument = tr.instrument || 'fm-synth';
    tr.instParams = tr.instParams || {};
    return tr;
  });
  return out;
}

/* Tempo helpers */
function bpmAt(bar) {
  let bpm = project.bpm;
  project.tempoMap.slice().sort((a, b) => a.bar - b.bar).forEach(m => { if (m.bar <= bar) bpm = m.bpm; });
  return bpm;
}
const stepDurAt = (bar) => 60 / bpmAt(bar) / 4;
function secondsBetween(fromBar, toBar) {
  let s = 0;
  for (let b = fromBar; b < toBar; b++) s += stepDurAt(b) * stepsPerBar();
  return s;
}
function songBars() {
  let end = 4;
  project.tracks.forEach(t => t.clips.forEach(c => { end = Math.max(end, c.start + c.len); }));
  return Math.min(TOTAL_BARS, end);
}

/* ============================================================
   UI STATE (not saved) AND HISTORY
============================================================ */
const state = {
  isPlaying: false, isLooping: true, armed: false, recording: false, mode: 'song',
  bar: 0, step: 0, cursorBar: 0, barPage: 0, wideRack: false,
  activeCat: 'ALL', theme: 'dark', selected: null, fxTrack: null, pianoTrack: null,
  selClip: null, clipboard: null, autoEdit: null, dirty: false, cloudId: null, shareCode: null,
  lastSaved: null, access: { open: false, signed_in: false, pro: false, tier: 'free' }
};

const undoStack = { undo: [], redo: [] };
function snapshot() { return JSON.stringify(project); }
function commit() {
  undoStack.undo.push(snapshot());
  if (undoStack.undo.length > 120) undoStack.undo.shift();
  undoStack.redo.length = 0;
  markDirty();
}
function markDirty() { state.dirty = true; if (typeof updateSaveState === 'function') updateSaveState(); if (typeof syncUndoButtons === 'function') syncUndoButtons(); }
function undo() {
  if (!undoStack.undo.length) return;
  undoStack.redo.push(snapshot());
  project = normalizeProject(JSON.parse(undoStack.undo.pop()));
  afterProjectSwap(); markDirty();
}
function redo() {
  if (!undoStack.redo.length) return;
  undoStack.undo.push(snapshot());
  project = normalizeProject(JSON.parse(undoStack.redo.pop()));
  afterProjectSwap(); markDirty();
}

/* ============================================================
   SMALL HELPERS
============================================================ */
const $ = id => document.getElementById(id);
const isMobile = () => window.matchMedia('(max-width: 900px)').matches;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let toastTimer = null;
function showToast(msg) {
  const el = $('toast'); if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
function safeName(s) { return (s || 'fm-studio-session').trim().replace(/[^A-Za-z0-9 _-]+/g, '').replace(/\s+/g, '_') || 'fm-studio-session'; }
function fmtTime(secs) { secs = Math.round(secs); return Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'); }
