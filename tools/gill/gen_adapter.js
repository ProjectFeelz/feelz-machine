// Writes public/gill/world/gauteng.js: the map maker's world in the shape the game reads
// (window.GILL_WORLD, GILL_REAL, GILL_CLUES), plus the whole world file as window.GILL_GAUTENG.
const fs = require("fs");
const G = JSON.parse(fs.readFileSync(process.argv[2] || "/tmp/gill/gill/world/gauteng.json"));
global.window = {}; require("/tmp/gill/gill/world.js"); require("/tmp/gill/gill/clues.js");
const OLD = window.GILL_WORLD, CL = window.GILL_CLUES;
const REG = { main: "Monte Sole", tmx7qdp1m: "Soweto", tmx7rh0gp: "Jozi", tpretoria: "Pitori", tfourways: "Fourways", tmidrand: "Midrand" };
const DIST = { cbd: "mc", market: "mc", flats: "mc", township: "lc", industrial: "lc", suburb: "rc", park: "uc", base: "uc", services: "mc" };
const zones = [];
for (const z of OLD.zones) { const m = G.missions[z.id]; if (!m) continue; const t = G.towns.find(t => t.id === m.town), b = t.blocks.find(b => b.id === m.block);
  zones.push({ ...z, x: m.x, z: m.z, w: m.w, d: m.d, elev: 0, region: REG[m.town] || z.region, district: DIST[b.type] || z.district, block: m.block }); }
// the clue spots and walk-in rooms keep their place inside their zone, scaled to the new block
const move = (id, x, z) => { const o = OLD.zones.find(q => q.id === id), n = zones.find(q => q.id === id); if (!o || !n) return null;
  return [+(n.x + (x - o.x) / o.w * n.w).toFixed(1), +(n.z + (z - o.z) / o.d * n.d).toFixed(1)]; };
const clues = {};
for (const [k, v] of Object.entries(CL)) { if (k === "rooms") continue; clues[k] = v.map(s => { const p = move(k, s.x, s.z); return p ? { ...s, x: p[0], z: p[1] } : s; }); }
clues.rooms = (CL.rooms || []).map(r => { const id = r.id.replace("room-", ""), p = move(id, r.x, r.z); return p ? { ...r, x: p[0], z: p[1] } : r; });
const roads = G.roads.filter(r => r.level !== "under" && r.level !== "sky" && r.points.length >= 2).map(r => ({ name: r.name || r.cls, width: r.width, points: r.points, cls: r.cls, town: r.town, limit: r.limit, gid: r.id }));
const world = { size: G.size, regions: Object.values(REG).map(n => ({ name: n, note: "", colour: "#9a9a9a" })), zones, roads, river: [], bridges: [], songs: OLD.songs, gauteng: true };
const js = `/* public/gill/world/gauteng.js: made by tools/gill/export_world.js and gen_adapter.js from the map maker. Do not edit by hand. */
window.GILL_GAUTENG = ${JSON.stringify(G)};
window.GILL_WORLD = ${JSON.stringify(world)};
window.GILL_REAL = {};
window.GILL_CLUES = ${JSON.stringify(clues)};
`;
fs.writeFileSync(process.argv[3] || "/tmp/gill/gill/world/gauteng.js", js);
console.log("zones", zones.length, "roads", roads.length, "kb", (js.length / 1024).toFixed(0));
