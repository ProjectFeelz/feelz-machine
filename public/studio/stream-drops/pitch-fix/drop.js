/* FM Studio drop: Vocal Pitch Corrector. Scaffold, built live on Music Dev stream 1.
   Lives in public/studio/stream-drops/pitch-fix/.
   Architecture: an AudioWorklet (worklet.js) runs on the audio thread. It detects the
   pitch of the incoming voice, works out the nearest note in the chosen key and scale,
   and shifts the voice towards it. SPEED sets how fast it snaps; HUMANIZE keeps sustained
   notes natural; MIX blends the dry voice back in.
   Test before it ships: www.feelzmachine.com/studio/?drop=pitch-fix (admins only). */

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SCALES = ['Major', 'Minor', 'Chromatic'];

export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'pitch-fix',
    name: 'Vocal Pitch Corrector',
    category: 'Stream Drops',
    version: '0.1.0',
    author: 'Built live on Music Dev',
    alternativeTo: 'popular vocal pitch tuners',
    params: [
      { key: 'key', label: 'Key', min: 0, max: 11, def: 0, fmt: v => KEYS[Math.round(v)] },
      { key: 'scale', label: 'Scale', min: 0, max: 2, def: 1, fmt: v => SCALES[Math.round(v)] },
      { key: 'speed', label: 'Speed', min: 0, max: 1, def: 0.5, fmt: v => v > 0.95 ? 'Robot' : Math.round(v * 100) + '%' },
      { key: 'humanize', label: 'Humanize', min: 0, max: 1, def: 0.3 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 1 }
    ],
    presets: [
      // Filled in on stream (prompt 2): Natural Lead, Tight Hook, Robot Mode, Background Stack.
    ],
    face: { accent: '#A855F7', controls: [] },
    async load(ctx) {
      await ctx.audioWorklet.addModule(new URL('worklet.js', import.meta.url).href);
    },
    create(ctx, p) {
      const node = new AudioWorkletNode(ctx, 'fm-pitch-fix', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      const send = () => node.port.postMessage({ type: 'params', params: Object.assign({}, p) });
      send();
      return {
        input: node, output: node,
        set(key, v) { p[key] = v; send(); },
        dispose() { try { node.port.postMessage({ type: 'dispose' }); node.disconnect(); } catch (e) {} }
      };
    }
  });
}
