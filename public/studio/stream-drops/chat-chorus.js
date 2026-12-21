/*
  FM Studio Stream Drop module: Chat Chorus
  File path in repo: stream-drops/chat-chorus.js

  How to ship a new drop after a stream:
  1. Copy this file, change the id, name and create() body.
  2. Add one line to stream-drops/manifest.json.
  3. Deploy. FM Studio loads every module in the manifest on startup.

  A module exports a default function that receives the FMStudio registry.
  create(ctx, params) must build its nodes synchronously and return:
    { input, output, set(key, value), dispose() }
  If a drop needs an AudioWorklet, add an async load(ctx) method to the
  plugin definition and call ctx.audioWorklet.addModule() inside it.
*/
export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'chat-chorus',
    name: 'Chat Chorus',
    category: 'Stream Drops',
    version: '1.0.0',
    author: 'Built live with chat',
    params: [
      { key: 'rate',  label: 'Rate',  min: 0.1, max: 6, def: 1.2, fmt: v => v.toFixed(1) + ' Hz' },
      { key: 'depth', label: 'Depth', min: 0,   max: 1, def: 0.5 },
      { key: 'mix',   label: 'Mix',   min: 0,   max: 1, def: 0.5 }
    ],
    create(ctx, p) {
      const input = ctx.createGain();
      const output = ctx.createGain();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const delay = ctx.createDelay(0.1);
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();

      delay.delayTime.value = 0.022;
      lfo.frequency.value = p.rate;
      lfoGain.gain.value = 0.008 * p.depth;
      dry.gain.value = 1 - p.mix * 0.5;
      wet.gain.value = p.mix;

      input.connect(dry).connect(output);
      input.connect(delay).connect(wet).connect(output);
      lfo.connect(lfoGain).connect(delay.delayTime);
      lfo.start();

      return {
        input,
        output,
        set(key, v) {
          if (key === 'rate') lfo.frequency.value = v;
          if (key === 'depth') lfoGain.gain.value = 0.008 * v;
          if (key === 'mix') { wet.gain.value = v; dry.gain.value = 1 - v * 0.5; }
        },
        dispose() {
          try { lfo.stop(); } catch (e) {}
          [input, output, dry, wet, delay, lfoGain].forEach(n => { try { n.disconnect(); } catch (e) {} });
        }
      };
    }
  });
}
