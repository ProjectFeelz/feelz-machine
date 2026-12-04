// Turns the saved map maker data into the game's world file: public/gill/world/gauteng.json
// Everything in world metres (x east, z south). One file the game reads to build the whole map.
const fs = require("fs");
const IN = process.argv[2] || "/tmp/maps_out4", OUT = process.argv[3] || "/tmp/gill/gill/world/gauteng.json";
const read = id => JSON.parse(JSON.parse(fs.readFileSync(`${IN}/${id}.json`)).map);
const W = read("world");
const HOUSES = { rdp: [7, 7], rdp2: [9, 7], matchbox: [8, 8], wendy: [5, 4], townhouse: [12, 8], tuscan: [16, 14], apartments: [14, 14], flats: [13, 13], hostelblock: [22, 10], office: [16, 16], warehouse: [24, 16], shopstrip: [20, 8], spaza: [6, 6], tuckshop: [6, 4], shebeen: [11, 8], church: [12, 18], clinic: [15, 10], school: [20, 12], library: [16, 12], hospital: [22, 18], firestation: [16, 12], studio: [12, 10], gym: [14, 10], mall: [30, 24], ghosthouse: [18, 14], taxirank: [24, 16], filling: [18, 14], trainstation: [34, 14] };
const HOME = ["rdp", "rdp2", "matchbox", "wendy", "townhouse", "tuscan", "apartments", "flats", "hostelblock"];
const ROADW = { highway: 14, main: 10, street: 8, lane: 6 };
const CODES = { main: "MS", tmx7qdp1m: "SW", tmx7rh0gp: "JZ", tpretoria: "PT", tfourways: "FW", tmidrand: "MD" };
// street names, South African style, a different list per town so no two towns share a street
const NAMES = {
  MS: ["Mandela", "Sisulu", "Tambo", "Biko", "Makeba", "Masekela", "Sobukwe", "Luthuli", "Ngoyi", "Kotane", "Fischer", "Joseph", "Mbeki", "Dube", "Plaatje", "Gandhi", "Jabavu", "Mofolo", "Pholo", "Mxenge"],
  SW: ["Vilakazi", "Moema", "Ngakane", "Khumalo", "Mokoena", "Ntsane", "Phiri", "Masilela", "Zondo", "Mahlangu", "Nkosi", "Dlamini", "Sithole", "Mabaso", "Radebe", "Twala", "Molefe", "Hlongwane", "Tshabalala", "Shabangu"],
  JZ: ["Commissioner", "Market", "Jeppe", "Bree", "Pritchard", "Eloff", "Rissik", "Fox", "Main", "Marshall", "Kerk", "Harrison", "Loveday", "Simmonds", "Anderson", "Smal", "Wolmarans", "Juta", "Rahima Moosa", "Albertina Sisulu"],
  PT: ["Church", "Paul Kruger", "Pretorius", "Schoeman", "Burnett", "Hilda", "Festival", "Duncan", "Arcadia", "Stanza Bopape", "Madiba", "Lilian Ngoyi", "Thabo Sehume", "Sophie de Bruyn", "Steve Biko", "Francis Baard", "Jeff Masemola", "Bosman", "Visagie", "Esselen"],
  FW: ["Witkoppen", "Cedar", "Uranium", "Fourways", "Riverside", "Broadacres", "Petra", "Cambridge", "Oxford", "Willow", "Acacia", "Jacaranda", "Protea", "Aloe", "Erica", "Leeukop", "Dainfern", "Montecasino", "Tuscany", "Valley"],
  MD: ["New Road", "Old Pretoria", "Le Roux", "Allandale", "Olifantsfontein", "Lever", "Bekker", "Dobson", "Carlswald", "Vorna", "Noordwyk", "Kyalami", "Waterfall", "Halfway", "Grand Central", "Gallagher", "Bridal Veil", "Sunset", "Glen Austin", "Blue Hills"]
};
const KIND_BASE = { city: 2400, town: 1600, village: 1000 };   // in game credits; jobs pay 30 to 45
const STORY = { q01: "Vilakazi Street", q02: "Maboneng", q03: "Park Station", q04: "Randburg", q05: "Hatfield", q06: "Union Buildings", q07: "City centre@Monte Sole", q08: "The Twin Stacks", q09: "Cosmos City", q10: "Fifty Tower", q11: "Old Ridge Tower", q12: "Mall of the Sun" };
const near = (pts, x, z) => { let b = 1e9, at = null; for (let i = 0; i + 1 < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(x - px, z - pz); if (d < b) { b = d; at = { i, t, px, pz, vx, vz, side: Math.sign(vx * (z - az) - vz * (x - ax)) }; } } return { d: b, at }; };
const out = { v: 1, made: new Date().toISOString(), size: [W.w, W.h], cell: W.cell, ground: W.ground, hub: W.hub, towns: [], roads: [], rails: [], marks: [], plots: [], spawns: {}, speed: [], crowd: [], safe: [], missions: {}, tunnels: [], water: [] };
const groundGrid = (m) => { const c = Math.ceil(m.w / m.cell), g = []; const s = m.ground; let i = 0; const re = /(\d*)([a-z.])/g; let k; while ((k = re.exec(s))) { const n = k[1] ? +k[1] : 1; for (let j = 0; j < n; j++) g.push(k[2]); } return { c, g }; };
// world roads and rails first
for (const r of W.roads) out.roads.push({ id: r.id, name: r.name || "", cls: r.cls, width: ROADW[r.cls] || 10, level: r.level || "ground", points: r.pts, tunnels: r.tunnels || [], town: null, limit: r.cls === "highway" ? 120 : 80 });
for (const r of W.rails || []) out.rails.push({ id: r.id, level: r.level || "ground", points: r.pts, town: null });
for (const k of W.marks) out.marks.push({ ...k, town: null });
for (const t of W.towns) {
  const m = read(t.id), code = CODES[t.id] || t.id.slice(0, 2).toUpperCase(), ox = t.x, oz = t.z, P = ([x, z]) => [+(x + ox).toFixed(1), +(z + oz).toFixed(1)];
  const kind = m.kind || "town", town = { id: t.id, code, name: m.name, kind, x: ox, z: oz, w: m.w, h: m.h, cell: m.cell, ground: m.ground, blocks: [], houses: [] };
  // streets: named ones keep their names; the rest get one from the town's list
  let ni = 0; const used = new Set();
  const streets = m.roads.map(r => { let name = r.name && !/^(Link street|Street|Lane)$/i.test(r.name) ? r.name : null;
    if (!name) { const base = NAMES[code][ni++ % NAMES[code].length]; const suf = r.cls === "highway" ? "Drive" : r.cls === "main" ? "Avenue" : ni > NAMES[code].length ? "Close" : "Street"; name = `${base} ${suf}`; while (used.has(name)) name = `${base} ${["Lane", "Way", "Crescent", "Road"][ni++ % 4]}`; }
    used.add(name);
    const cls = r.inner ? "lane" : r.cls, width = ROADW[cls] || 8;
    // speed: N roads 120, town streets 60, township streets and past schools 40
    const blk = r.inner && m.blocks.find(b => b.id === r.inner), slow = blk && blk.type === "township";
    const o = { id: `${code}-${r.id}`, name, cls, width, level: r.level || "ground", points: r.pts.map(P), tunnels: r.tunnels || [], town: t.id, limit: r.cls === "highway" ? 80 : slow ? 40 : 60 };
    out.roads.push(o); return o; });
  for (const r of m.rails || []) out.rails.push({ id: `${code}-${r.id}`, level: r.level || "ground", points: r.pts.map(P), town: t.id });
  for (const k of m.marks) { const [x, z] = P([k.x, k.z]); out.marks.push({ ...k, x, z, town: t.id }); if (k.type === "tunnel") out.tunnels.push({ x, z, rot: k.rot, road: k.road ? `${code}-${k.road}` : null, town: t.id }); }
  for (const b of m.blocks) { const [x, z] = P([b.x, b.z]); town.blocks.push({ id: `${code}-${b.id}`, name: b.name, type: b.type, x, z, w: b.w, d: b.d }); }
  // every house: its look, its street address and its plot
  let pn = 0; const cx = ox + m.w / 2, cz = oz + m.h / 2;
  const station = out.marks.filter(k => k.type === "station" && k.town === t.id), { c: gc, g: gg } = groundGrid(m);
  const waterNear = (x, z) => { for (let dz = -40; dz <= 40; dz += 10) for (let dx = -40; dx <= 40; dx += 10) { const i = Math.floor((z - oz + dz) / m.cell) * gc + Math.floor((x - ox + dx) / m.cell); if (gg[i] === "w") return true; } return false; };
  const price = (x, z, base) => { let p = base; const main = out.roads.some(r => r.town === t.id && r.cls !== "lane" && near(r.points, x, z).d < 30); if (main) p *= 1.15; if (station.some(s => Math.hypot(s.x - x, s.z - z) < 150)) p *= 1.2; if (waterNear(x, z)) p *= 1.1; const dc = Math.hypot(x - cx, z - cz) / Math.max(m.w, m.h); p *= 1 + Math.max(0, 0.25 - dc * 0.5); return Math.round(p / 10) * 10; };
  const addr = (x, z) => { let best = null; for (const s of streets) { const n = near(s.points, x, z); if (!best || n.d < best.n.d) best = { s, n }; } if (!best) return null;
    // numbered along the street, odd on the left, even on the right, about one number per 10 m
    let along = 0; for (let i = 0; i < best.n.at.i; i++) along += Math.hypot(best.s.points[i + 1][0] - best.s.points[i][0], best.s.points[i + 1][1] - best.s.points[i][1]);
    along += best.n.at.t * Math.hypot(best.n.at.vx, best.n.at.vz); let no = Math.max(1, Math.round(along / 10)); if ((no % 2 === 1) !== (best.n.at.side < 0)) no++;
    return { no, street: best.s.name, road: best.s.id }; };
  for (const h of m.houses) { const [type, hx, hz, rot, look] = h, [x, z] = P([hx, hz]), sz = HOUSES[type] || [8, 8];
    const id = `${code}-${String(++pn).padStart(4, "0")}`, a = addr(x, z), blk = m.blocks.find(b => hx >= b.x && hx <= b.x + b.w && hz >= b.z && hz <= b.z + b.d);
    const home = HOME.includes(type);
    town.houses.push({ id, type, x, z, rot: rot || 0, look: look || 0, w: sz[0], d: sz[1], block: blk ? `${code}-${blk.id}` : null, address: a ? `${a.no} ${a.street}, ${m.name}` : m.name, forSale: home, price: home ? price(x, z, KIND_BASE[kind] || 1600) : null }); }
  // free land and farmland: every square is a plot with its own number and price
  for (const b of m.blocks.filter(b => b.type === "land" || b.type === "farmland")) { const S = b.type === "farmland" ? 50 : 20; let n = 0;
    for (let z = b.z; z + S <= b.z + b.d + 0.1; z += S) for (let x = b.x; x + S <= b.x + b.w + 0.1; x += S) { n++; const [wx, wz] = P([x, z]), a = addr(wx + S / 2, wz + S / 2);
      out.plots.push({ id: `${code}-${b.type === "farmland" ? "F" : "L"}${String(n).padStart(3, "0")}`, kind: b.type === "farmland" ? "farm" : "build", town: t.id, x: wx, z: wz, w: S, d: S, address: a ? `Plot ${n}, ${a.street}, ${m.name}` : `Plot ${n}, ${m.name}`, price: price(wx + S / 2, wz + S / 2, b.type === "farmland" ? 500 : (KIND_BASE[kind] || 1600) * 0.6) }); } }
  // where people walk and drive: by block type, the town's size and its hotspots
  const busy = { cbd: 1, market: 1, flats: 0.8, township: 0.7, suburb: 0.4, industrial: 0.3, services: 0.6, school: 0.7, park: 0.4, base: 0.3, farm: 0.1, farmland: 0.05, land: 0.1 }, k0 = { city: 1, town: 0.65, village: 0.35 }[kind] || 0.6;
  for (const b of town.blocks) out.crowd.push({ x: b.x, z: b.z, w: b.w, d: b.d, people: +((busy[b.type] ?? 0.3) * k0).toFixed(2), cars: +((busy[b.type] ?? 0.3) * k0 * 0.8).toFixed(2) });
  // painted in the map maker's Crowds tool: busy or quiet, people and traffic, cell by cell (these win over the blocks)
  for (const [key, v] of Object.entries(m.life || {})) { const [r, i] = key.split(",").map(Number), pp = +(v.match(/p(\d)/) || [0, 0])[1], cc = +(v.match(/c(\d)/) || [0, 0])[1];
    out.crowd.push({ x: ox + i * m.cell, z: oz + r * m.cell, w: m.cell, d: m.cell, people: pp ? (pp > 1 ? 1.2 : 0.12) : null, cars: cc ? (cc > 1 ? 1.1 : 0.12) : null, paint: true }); }
  // safe: markets, clinics, hospitals and schools (and every home a player owns, added in the game)
  for (const b of town.blocks.filter(b => ["market", "school"].includes(b.type))) out.safe.push({ kind: b.type, x: b.x, z: b.z, w: b.w, d: b.d, town: t.id });
  for (const h of town.houses.filter(h => ["clinic", "hospital", "school"].includes(h.type))) out.safe.push({ kind: h.type, x: h.x - h.w / 2 - 6, z: h.z - h.d / 2 - 6, w: h.w + 12, d: h.d + 12, town: t.id });
  // past schools: 40
  for (const h of town.houses.filter(h => h.type === "school")) out.speed.push({ x: h.x - 60, z: h.z - 60, w: 120, d: 120, limit: 40 });
  // knocked out: the nearest clinic or hospital
  const care = town.houses.filter(h => h.type === "clinic" || h.type === "hospital"); out.spawns[t.id] = care.map(h => ({ x: h.x, z: h.z + h.d / 2 + 4, name: `${h.type === "hospital" ? "Hospital" : "Clinic"}, ${h.address}` }));
  // water: deep in the middle, shallow at the shore (depth in metres per cell)
  const deep = []; for (let i = 0; i < gg.length; i++) if (gg[i] === "w") { const x = i % gc, z = Math.floor(i / gc); let d = 0; for (let r = 1; r <= 4; r++) if ([[r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b2]) => gg[(z + b2) * gc + x + a] === "w")) d = r; deep.push([x, z, [0.6, 1.2, 2.5, 4, 6][d]]); }
  out.water.push({ town: t.id, x: ox, z: oz, cell: m.cell, cells: deep });
  out.towns.push(town);
}
// The N roads run right into each town: every end of a world road is carried on, square to the grid, to the
// nearest way out of a town (a town road's end on the edge of its sheet).
const exits = [];
for (const t of out.towns) for (const r of out.roads.filter(r => r.town === t.id)) for (const p of [r.points[0], r.points[r.points.length - 1]]) {
  const edge = Math.min(p[0] - t.x, t.x + t.w - p[0], p[1] - t.z, t.z + t.h - p[1]); if (edge < 40) exits.push(p); }
let joined = 0;
for (const r of out.roads.filter(r => !r.town)) for (const end of [0, 1]) {
  const pts = r.points, p = end ? pts[pts.length - 1] : pts[0];
  let best = null, bd = 700; for (const e of exits) { const d = Math.hypot(e[0] - p[0], e[1] - p[1]); if (d < bd) { bd = d; best = e; } }
  if (!best || bd < 3) continue;
  const prev = end ? pts[pts.length - 2] : pts[1], alongX = Math.abs(p[0] - prev[0]) > Math.abs(p[1] - prev[1]);
  const mid = alongX ? [best[0], p[1]] : [p[0], best[1]], add = [mid, best].filter((q, i, a) => Math.hypot(q[0] - (i ? a[0][0] : p[0]), q[1] - (i ? a[0][1] : p[1])) > 1);
  if (end) pts.push(...add); else pts.unshift(...add.reverse());
  joined++;
}
console.log("world road ends joined to town exits:", joined);
// A town's way out that no N road reaches is a road to nowhere: it goes.
const wr = out.roads.filter(r => !r.town), touches = p => wr.some(r => r.points.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 3));
const before = out.roads.length;
out.roads = out.roads.filter(r => { if (!r.town || !/^(North|South|East|West) road$/i.test(r.name)) return true; const t = out.towns.find(t => t.id === r.town);
  return [r.points[0], r.points[r.points.length - 1]].some(p => Math.min(p[0] - t.x, t.x + t.w - p[0], p[1] - t.z, t.z + t.h - p[1]) >= 40 ? false : touches(p)); });
console.log("dead-end ways out removed:", before - out.roads.length);
// new players start at Ghost House HQ in Monte Sole
const ms = out.towns.find(t => t.id === (W.hub || "main")), hq = ms && ms.houses.find(h => h.type === "ghosthouse");
out.spawns.start = hq ? { x: hq.x, z: hq.z + hq.d / 2 + 6, name: "Ghost House HQ, " + hq.address } : { x: ms.x + ms.w / 2, z: ms.z + ms.h / 2 };
const air = out.marks.find(k => k.type === "airport"); out.spawns.airfield = air ? { x: air.x, z: air.z, rot: air.rot || 0 } : null;
// the story's places, found by name: each mission follows its place wherever it is moved on the map
for (const [q, name] of Object.entries(STORY)) { const [bn, tn] = name.split("@"); let hit = null;
  for (const t of out.towns) { if (tn && t.name !== tn) continue; const b = t.blocks.find(b => b.name.toLowerCase() === bn.toLowerCase()); if (b) { hit = { town: t.id, block: b.id, x: b.x, z: b.z, w: b.w, d: b.d }; break; } }
  out.missions[q] = hit; }
fs.mkdirSync(require("path").dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out));
const H = out.towns.reduce((n, t) => n + t.houses.length, 0);
console.log(`world ${out.size} towns ${out.towns.length} roads ${out.roads.length} houses ${H} for sale ${out.towns.reduce((n, t) => n + t.houses.filter(h => h.forSale).length, 0)} plots ${out.plots.length} safe ${out.safe.length} speed ${out.speed.length} tunnels ${out.tunnels.length}`);
console.log("missions", JSON.stringify(Object.fromEntries(Object.entries(out.missions).map(([k, v]) => [k, v ? v.town + ":" + v.block : null]))));
console.log("start", JSON.stringify(out.spawns.start), "clinics", Object.entries(out.spawns).filter(([k]) => !["start", "airfield"].includes(k)).map(([k, v]) => k + ":" + v.length).join(" "));
const ex = out.towns[1].houses.slice(0, 3).map(h => `${h.id} ${h.type} look${h.look} "${h.address}" ${h.price}`); console.log(ex.join("\n")); console.log(JSON.stringify(out.plots.slice(0, 2)));
console.log("size", (fs.statSync(OUT).size / 1e6).toFixed(2), "MB");
