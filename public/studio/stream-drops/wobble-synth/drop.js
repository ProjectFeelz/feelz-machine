/* FM Studio drop: Feelz Synth. Instrument scaffold, built live on stream. Plays from the piano roll, a MIDI keyboard and the computer keyboard.
   Lives in public/studio/stream-drops/wobble-synth/. Never edit the FM Studio core. */

export default function register(FMStudio) {
  FMStudio.registerInstrument({
    id: 'wobble-synth',
    name: 'Feelz Synth',
    category: 'Stream Drops',
    version: '0.1.0',
    author: 'Built live on Music Dev',
    alternativeTo: 'popular wavetable synths',
    params: [
      { key: 'wave', label: 'Wave', min: 0, max: 1, def: 0.3 },
      { key: 'cutoff', label: 'Cutoff', min: 0, max: 1, def: 0.6 },
      { key: 'lfo', label: 'LFO', min: 0, max: 1, def: 0.3 },
      { key: 'env', label: 'Env', min: 0, max: 1, def: 0.4 },
      { key: 'release', label: 'Release', min: 0.02, max: 3, def: 0.4, fmt: v => v.toFixed(2) + ' s' }
    ],
    presets: [],
    face: { accent: '#8AA82C', controls: [] },
    create(ctx, p) {
      const output = ctx.createGain();
      const hz = m => 440 * Math.pow(2, (m - 69) / 12);
      return {
        output,
        // SCAFFOLD voice so the slot plays from day one. The real engine is built on stream.
        // Called for every note. Return an object with stop(time).
        noteOn(midi, vel, t) {
          const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
          o.frequency.value = hz(midi); f.type = 'lowpass'; f.frequency.value = 300 + (p.tone == null ? 0.6 : p.tone) * 8000;
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel * 0.3, t + 0.005);
          o.connect(f).connect(g).connect(output); o.start(t);
          return { stop(at) { g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0.0001, at, p.release / 4); o.stop(at + p.release + 0.1); } };
        },
        set(key, v) { p[key] = v; },
        dispose() { try { output.disconnect(); } catch (e) {} }
      };
    }
  });
}
