/* FM Studio drop: Vocal Doubler. Scaffold, built live on stream.
   Lives in public/studio/stream-drops/vocal-double/.
   Rules: one folder per drop, never edit the FM Studio core, no em dashes anywhere.
   To test before it ships: www.feelzmachine.com/studio/?drop=vocal-double (admins only).
   To ship: add { "id", "name", "module": "vocal-double/drop.js", "version" } to manifest.json. */

export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'vocal-double',
    name: 'Vocal Doubler',
    category: 'Stream Drops',
    version: '0.1.0',
    author: 'Built live on Music Dev',
    alternativeTo: 'vocal doublers',
    params: [
      { key: 'width', label: 'Width', min: 0, max: 1, def: 0.6 },
      { key: 'detune', label: 'Detune', min: 0, max: 1, def: 0.3 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 0.5 }
    ],
    presets: [],
    face: { accent: '#3B82F6', controls: [] },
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
