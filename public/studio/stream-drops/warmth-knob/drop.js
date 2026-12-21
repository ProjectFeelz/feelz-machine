/* FM Studio drop: One-Knob Warmth. Scaffold, built live on stream.
   Lives in public/studio/stream-drops/warmth-knob/.
   Rules: one folder per drop, never edit the FM Studio core, no em dashes anywhere.
   To test before it ships: www.feelzmachine.com/studio/?drop=warmth-knob (admins only).
   To ship: add { "id", "name", "module": "warmth-knob/drop.js", "version" } to manifest.json. */

export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'warmth-knob',
    name: 'One-Knob Warmth',
    category: 'Stream Drops',
    version: '0.1.0',
    author: 'Built live on Music Dev',
    alternativeTo: 'one-knob saturators',
    params: [
      { key: 'warmth', label: 'Warmth', min: 0, max: 1, def: 0.3 }
    ],
    presets: [],
    face: { accent: '#FF9F0A', controls: [] },
    create(ctx, p) {
      // SCAFFOLD: clean pass-through. The sound engine is built in prompt 1 on stream.
      const input = ctx.createGain(), output = ctx.createGain();
      input.connect(output);
      return {
        input, output,
        set(key, v) { p[key] = v; },
        dispose() { [input, output].forEach(n => { try { n.disconnect(); } catch (e) {} }); }
      };
    }
  });
}
