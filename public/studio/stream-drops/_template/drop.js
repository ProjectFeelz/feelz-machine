/* FM Studio drop template: EFFECT.
   Copy this folder to public/studio/stream-drops/<drop-id>/ and fill it in on stream.
   Rules: one folder per drop, never edit the FM Studio core, no em dashes anywhere.
   To test before it ships: www.feelzmachine.com/studio/?drop=<drop-id> (admins only).
   To ship: add { "id", "name", "module": "<drop-id>/drop.js", "version" } to manifest.json. */

export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'drop-id',
    name: 'Drop Name',
    category: 'Stream Drops',
    version: '1.0.0',
    author: 'Built live on Music Dev',
    alternativeTo: 'what producers use today',
    params: [
      // { key, label, min, max, def, fmt: v => text }
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 1 }
    ],
    presets: [
      // { name: 'Preset Name', params: { mix: 0.8 } }
    ],
    // Paste the code from the face editor here. Wallpaper: face.png, 1440 x 840, in this folder.
    face: null,
    // Optional: async load(ctx) { await ctx.audioWorklet.addModule(new URL('worklet.js', import.meta.url).href); },
    create(ctx, p) {
      const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
      // The sound engine goes between input and wet.
      input.connect(wet).connect(output);
      input.connect(dry).connect(output);
      const mix = v => { wet.gain.value = v; dry.gain.value = 1 - v; };
      mix(p.mix);
      return {
        input, output,
        set(key, v) { if (key === 'mix') mix(v); },
        dispose() { [input, output, dry, wet].forEach(n => { try { n.disconnect(); } catch (e) {} }); }
      };
    }
  });
}
