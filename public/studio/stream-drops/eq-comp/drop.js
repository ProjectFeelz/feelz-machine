/* FM Studio drop: Pro EQ and Clean Comp. Scaffold, built live on stream.
   Lives in public/studio/stream-drops/eq-comp/.
   Rules: one folder per drop, never edit the FM Studio core, no em dashes anywhere.
   To test before it ships: www.feelzmachine.com/studio/?drop=eq-comp (admins only).
   To ship: add { "id", "name", "module": "eq-comp/drop.js", "version" } to manifest.json. */

export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'eq-comp',
    name: 'Pro EQ and Clean Comp',
    category: 'Stream Drops',
    version: '0.1.0',
    author: 'Built live on Music Dev',
    alternativeTo: 'mastering EQs and FET compressors',
    params: [
      { key: 'low', label: 'Low', min: -12, max: 12, def: 0 },
      { key: 'mid', label: 'Mid', min: -12, max: 12, def: 0 },
      { key: 'high', label: 'High', min: -12, max: 12, def: 0 },
      { key: 'comp', label: 'Comp', min: 0, max: 1, def: 0.3 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 1 }
    ],
    presets: [],
    face: { accent: '#00E5FF', controls: [] },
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
