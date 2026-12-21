/* FM Studio drop: Free Air Exciter. Scaffold, built live on stream.
   Lives in public/studio/stream-drops/air-exciter/.
   Rules: one folder per drop, never edit the FM Studio core, no em dashes anywhere.
   To test before it ships: www.feelzmachine.com/studio/?drop=air-exciter (admins only).
   To ship: add { "id", "name", "module": "air-exciter/drop.js", "version" } to manifest.json. */

export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'air-exciter',
    name: 'Free Air Exciter',
    category: 'Stream Drops',
    version: '0.1.0',
    author: 'Built live on Music Dev',
    alternativeTo: 'popular vocal air exciters',
    params: [
      { key: 'air', label: 'Air', min: 0, max: 1, def: 0.4 },
      { key: 'presence', label: 'Presence', min: 0, max: 1, def: 0.3 },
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
