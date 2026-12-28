/* FM Studio drop: Denoiser. Lives in public/studio/stream-drops/denoiser/.
   It learns what the noise sounds like from the quiet parts of the sound (the gaps between words, the room
   before a take) and turns that noise down, leaving the voice or instrument alone. AMOUNT is the dial: how much
   cleaning, from none to a lot. SENSITIVITY is how close to the noise a sound has to be before it is cleaned.
   HOLD NOISE stops it learning, so it keeps the noise it has already learnt (handy when the quiet parts of a
   take have music in them). MIX blends the untouched sound back in.
   The engine runs on the audio thread in worklet.js. It holds the sound back 2048 samples (about 43 ms) to look at it.
   Test before it ships: www.feelzmachine.com/studio/?drop=denoiser (admins only). */

export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'denoiser',
    name: 'Denoiser',
    category: 'Stream Drops',
    version: '1.0.0',
    author: 'Project Feelz',
    alternativeTo: 'popular voice de-noise plug-ins',
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, def: 0.5, fmt: v => v < 0.01 ? 'Off' : Math.round(v * 100) + '%' },
      { key: 'sensitivity', label: 'Sensitivity', min: 0, max: 1, def: 0.5 },
      { key: 'learn', label: 'Hold noise', min: 0, max: 1, def: 0, fmt: v => v >= 0.5 ? 'Holding' : 'Listening' },
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 1 }
    ],
    presets: [
      { name: 'Light clean', params: { amount: 0.3, sensitivity: 0.4, learn: 0, mix: 1 } },
      { name: 'Voice clean', params: { amount: 0.6, sensitivity: 0.5, learn: 0, mix: 1 } },
      { name: 'Heavy hiss', params: { amount: 0.9, sensitivity: 0.75, learn: 0, mix: 1 } },
      { name: 'Room noise, held', params: { amount: 0.6, sensitivity: 0.5, learn: 1, mix: 1 } },
      { name: 'Just a touch', params: { amount: 0.2, sensitivity: 0.3, learn: 0, mix: 0.8 } }
    ],
    face: {
      accent: '#38BDF8',
      controls: [
        { kind: 'meter', src: 'in', x: 24, y: 128, w: 24, h: 250, label: 'IN' },
        { param: 'sensitivity', kind: 'knob', size: 80, x: 96, y: 150, label: 'SENSITIVITY' },
        { param: 'learn', kind: 'toggle', x: 88, y: 300, w: 152, h: 44, label: 'HOLD NOISE' },
        { param: 'amount', kind: 'knob', size: 160, x: 280, y: 140, label: 'AMOUNT' },
        { param: 'mix', kind: 'knob', size: 80, x: 544, y: 150, label: 'MIX' },
        { kind: 'meter', src: 'out', x: 672, y: 128, w: 24, h: 250, label: 'OUT' }
      ]
    },
    async load(ctx) {
      await ctx.audioWorklet.addModule(new URL('worklet.js', import.meta.url).href);
    },
    create(ctx, p) {
      const node = new AudioWorkletNode(ctx, 'fm-denoise', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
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
