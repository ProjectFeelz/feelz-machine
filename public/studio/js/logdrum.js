/* FM Log Drum: the amapiano log drum, built the way producers make it on a DX10.
   Two-operator FM (a sine bending a sine) with a fast "tone" envelope on the
   modulation, a pitch drop on the hit, a wooden knock, a sub under it, drive,
   and glide so a run of notes slides like a played log. */
'use strict';

(function () {
  const RATIO = v => [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4][Math.round(v)] || 1;
  let noiseBuf = null;
  function knockBuffer(ctx) {
    if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
    const n = Math.floor(ctx.sampleRate * 0.05), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let seed = 7; for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; d[i] = ((seed / 2147483647) * 2 - 1) * Math.pow(1 - i / n, 3); }
    return (noiseBuf = b);
  }
  function driveCurve(amount) {
    const k = 1 + amount * 18, n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    return c;
  }
  const P = (name, o) => ({ name, params: o });
  FMStudio.registerInstrument({
    id: 'fm-logdrum', name: 'Log Drum', category: 'Instruments', version: '1.0.0', author: 'FM Studio',
    alternativeTo: 'DX10 log drums',
    params: [
      { key: 'tone', label: 'Tone', min: 0, max: 7, def: 1, fmt: v => 'x' + RATIO(v) },
      { key: 'depth', label: 'Growl', min: 0, max: 1, def: 0.45, fmt: v => Math.round(v * 100) + '%' },
      { key: 'toneDecay', label: 'Growl Time', min: 0.01, max: 1, def: 0.14, fmt: v => Math.round(v * 1000) + ' ms' },
      { key: 'drop', label: 'Drop', min: 0, max: 24, def: 7, fmt: v => Math.round(v) + ' st' },
      { key: 'dropTime', label: 'Drop Time', min: 0.005, max: 0.3, def: 0.045, fmt: v => Math.round(v * 1000) + ' ms' },
      { key: 'decay', label: 'Length', min: 0.05, max: 2.5, def: 0.5, fmt: v => v.toFixed(2) + ' s' },
      { key: 'knock', label: 'Knock', min: 0, max: 1, def: 0.35 },
      { key: 'sub', label: 'Sub', min: 0, max: 1, def: 0.35 },
      { key: 'drive', label: 'Drive', min: 0, max: 1, def: 0.25 },
      { key: 'glide', label: 'Glide', min: 0, max: 0.4, def: 0.05, fmt: v => v < 0.005 ? 'Off' : Math.round(v * 1000) + ' ms' },
      { key: 'tune', label: 'Tune', min: -12, max: 12, def: 0, fmt: v => (Math.round(v) > 0 ? '+' : '') + Math.round(v) + ' st' },
      { key: 'level', label: 'Level', min: 0, max: 1, def: 0.75 }
    ],
    presets: [
      P('Classic Log', { tone: 1, depth: 0.45, toneDecay: 0.14, drop: 7, dropTime: 0.045, decay: 0.5, knock: 0.35, sub: 0.35, drive: 0.25, glide: 0.05, tune: 0, level: 0.75 }),
      P('Deep Log', { tone: 1, depth: 0.3, toneDecay: 0.2, drop: 5, dropTime: 0.06, decay: 0.9, knock: 0.15, sub: 0.7, drive: 0.15, glide: 0.08, tune: 0, level: 0.75 }),
      P('Wood Log', { tone: 3, depth: 0.6, toneDecay: 0.06, drop: 9, dropTime: 0.025, decay: 0.32, knock: 0.7, sub: 0.15, drive: 0.35, glide: 0.03, tune: 0, level: 0.7 }),
      P('Sliding Log', { tone: 1, depth: 0.5, toneDecay: 0.18, drop: 4, dropTime: 0.05, decay: 0.75, knock: 0.3, sub: 0.4, drive: 0.3, glide: 0.18, tune: 0, level: 0.75 }),
      P('Private School', { tone: 2, depth: 0.35, toneDecay: 0.1, drop: 6, dropTime: 0.04, decay: 0.42, knock: 0.45, sub: 0.3, drive: 0.2, glide: 0.06, tune: 0, level: 0.72 }),
      P('Dark Growl', { tone: 1, depth: 0.85, toneDecay: 0.3, drop: 12, dropTime: 0.07, decay: 0.7, knock: 0.2, sub: 0.5, drive: 0.6, glide: 0.07, tune: 0, level: 0.65 }),
      P('Short Bounce', { tone: 1, depth: 0.4, toneDecay: 0.08, drop: 8, dropTime: 0.03, decay: 0.22, knock: 0.5, sub: 0.25, drive: 0.3, glide: 0, tune: 0, level: 0.75 })
    ],
    face: { accent: '#06B6D4', controls: [
      { param: 'tone', kind: 'knob', x: 16, y: 72, size: 64, label: 'TONE' },
      { param: 'depth', kind: 'knob', x: 104, y: 72, size: 64, label: 'GROWL' },
      { param: 'toneDecay', kind: 'knob', x: 192, y: 72, size: 64, label: 'GROWL TIME' },
      { param: 'drop', kind: 'knob', x: 280, y: 72, size: 64, label: 'DROP' },
      { param: 'dropTime', kind: 'knob', x: 368, y: 72, size: 64, label: 'DROP TIME' },
      { param: 'glide', kind: 'knob', x: 456, y: 72, size: 64, label: 'GLIDE' },
      { param: 'decay', kind: 'knob', x: 16, y: 196, size: 64, label: 'LENGTH' },
      { param: 'knock', kind: 'knob', x: 104, y: 196, size: 64, label: 'KNOCK' },
      { param: 'sub', kind: 'knob', x: 192, y: 196, size: 64, label: 'SUB' },
      { param: 'drive', kind: 'knob', x: 280, y: 196, size: 64, label: 'DRIVE' },
      { param: 'tune', kind: 'knob', x: 368, y: 196, size: 64, label: 'TUNE' },
      { param: 'level', kind: 'knob', x: 456, y: 196, size: 64, label: 'LEVEL' }
    ] },
    create(ctx, p) {
      const output = ctx.createGain(), shaper = ctx.createWaveShaper(), bus = ctx.createGain(), trim = ctx.createGain();
      shaper.oversample = '2x';
      let curveFor = -1;
      const applyDrive = () => { if (curveFor !== p.drive) { curveFor = p.drive; shaper.curve = driveCurve(p.drive || 0); trim.gain.value = 1 / (1 + (p.drive || 0) * 0.9); } };
      applyDrive();
      bus.connect(shaper).connect(trim).connect(output);
      const last = { f: 0, end: 0 };
      const hz = m => 440 * Math.pow(2, (m + Math.round(p.tune || 0) - 69) / 12);
      return {
        output,
        noteOn(midi, vel, t) {
          applyDrive();
          const f0 = hz(midi), ratio = RATIO(p.tone), len = Math.max(0.05, p.decay), end = t + len * 1.8 + 0.08;
          const v = Math.max(0.05, vel) * (p.level == null ? 0.75 : p.level);
          const car = ctx.createOscillator(), mod = ctx.createOscillator(), modG = ctx.createGain(), amp = ctx.createGain();
          const sub = ctx.createOscillator(), subG = ctx.createGain();
          car.type = 'sine'; mod.type = 'sine'; sub.type = 'sine';
          // Pitch: glide from the last note while it still rings, otherwise the drop on the hit.
          const sliding = p.glide > 0.005 && last.end > t && last.f > 0;
          const startF = sliding ? last.f : f0 * Math.pow(2, (p.drop || 0) / 12);
          const bendT = sliding ? p.glide : Math.max(0.005, p.dropTime);
          [[car.frequency, 1], [mod.frequency, ratio], [sub.frequency, 0.5]].forEach(([fq, r]) => {
            fq.setValueAtTime(startF * r, t); fq.exponentialRampToValueAtTime(f0 * r, t + bendT);
          });
          // Growl: the modulation index jumps on the hit and falls away.
          const idx = (p.depth || 0) * 9 * f0;
          modG.gain.setValueAtTime(idx, t); modG.gain.setTargetAtTime(idx * 0.06, t + 0.002, Math.max(0.005, p.toneDecay) / 3);
          mod.connect(modG).connect(car.frequency);
          amp.gain.setValueAtTime(0.0001, t); amp.gain.linearRampToValueAtTime(v * 0.55, t + 0.002);
          amp.gain.setTargetAtTime(0.0001, t + 0.004, len / 3.5);
          subG.gain.value = (p.sub || 0) * 0.6;
          car.connect(amp); sub.connect(subG).connect(amp); amp.connect(bus);
          // Knock: the stick hitting the wood.
          let kn = null;
          if ((p.knock || 0) > 0.01) {
            kn = ctx.createBufferSource(); kn.buffer = knockBuffer(ctx);
            const bp = ctx.createBiquadFilter(), kg = ctx.createGain(); bp.type = 'bandpass'; bp.frequency.value = Math.min(6000, 1400 + f0 * 6); bp.Q.value = 1.2;
            kg.gain.value = p.knock * v * 0.9; kn.connect(bp).connect(kg).connect(bus); kn.start(t); kn.stop(t + 0.05);
          }
          [car, mod, sub].forEach(o => { o.start(t); o.stop(end); });
          last.f = f0; last.end = t + len * 1.2;
          let stopped = false;
          return {
            stop(at) {
              // A log drum rings for its Length; a short note in the roll cuts it like a muted hit.
              if (stopped || at >= t + len * 1.2) return; stopped = true;
              amp.gain.cancelScheduledValues(at); amp.gain.setTargetAtTime(0.0001, Math.max(at, t + 0.01), 0.035);
              [car, mod, sub].forEach(o => { try { o.stop(Math.max(at, t + 0.01) + 0.25); } catch (e) {} });
              if (last.end > at) last.end = at + 0.02;
            }
          };
        },
        set(key, val) { p[key] = val; if (key === 'drive') applyDrive(); },
        dispose() { try { output.disconnect(); bus.disconnect(); } catch (e) {} }
      };
    }
  });
})();
