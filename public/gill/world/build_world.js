/* public/gill/world/build_world.js: turns the map maker's saved maps into the world the game plays, in the browser.
   The same steps as tools/gill/export_world.js and gen_adapter.js, so a map saved in the map maker can go live
   without a rebuild. window.GILL_BUILD_WORLD(maps, OLD, CL) gives { G, world, clues }. */
window.GILL_BUILD_WORLD = function (maps, OLD, CL) {
  const read = id => { const m = maps[id]; if (!m) throw new Error("missing map " + id); return typeof m === "string" ? JSON.parse(m) : m; };
const W = read("world");
const HOUSES = { rdp: [7, 7], rdp2: [9, 7], matchbox: [8, 8], wendy: [5, 4], townhouse: [12, 8], tuscan: [16, 14], apartments: [14, 14], flats: [13, 13], hostelblock: [22, 10], office: [16, 16], warehouse: [24, 16], shopstrip: [20, 8], spaza: [6, 6], tuckshop: [6, 4], shebeen: [11, 8], church: [12, 18], clinic: [15, 10], school: [20, 12], library: [16, 12], hospital: [22, 18], firestation: [16, 12], studio: [12, 10], gym: [14, 10], mall: [30, 24], ghosthouse: [18, 14], taxirank: [24, 16], filling: [18, 14], trainstation: [34, 14], shisanyama: [14, 10] };
const HOME = ["rdp", "rdp2", "matchbox", "wendy", "townhouse", "tuscan", "apartments", "flats", "hostelblock"];
const ROADW = { highway: 14, main: 10, street: 8, lane: 6, driveway: 6, gravel: 7 };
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
const out = { v: 1, made: new Date().toISOString(), size: [W.w, W.h], cell: W.cell, ground: W.ground, hub: W.hub, towns: [], roads: [], rails: [], marks: [], plots: [], spawns: {}, speed: [], crowd: [], safe: [], missions: {}, tunnels: [], water: [], junctions: [] };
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
    if (!name) { const base = NAMES[code][ni++ % NAMES[code].length]; const suf = r.cls === "highway" ? "Drive" : r.cls === "main" ? "Avenue" : ni > NAMES[code].length ? "Close" : "Street"; name = `${base} ${suf}`; for (let n = 0; used.has(name); n++) name = n < 4 ? `${base} ${["Lane", "Way", "Crescent", "Road"][n]}` : `${base} ${["Lane", "Way", "Crescent", "Road"][n % 4]} ${2 + Math.floor((n - 4) / 4)}`; }   // once a name's four endings are taken, numbered ones
    used.add(name);
    const cls = r.inner ? "lane" : r.cls, width = ROADW[cls] || 8;
    // speed: N roads 120, town streets 60, township streets and past schools 40
    const blk = r.inner && m.blocks.find(b => b.id === r.inner), slow = blk && blk.type === "township";
    const o = { id: `${code}-${r.id}`, name, cls, width, level: r.level || "ground", points: r.pts.map(P), tunnels: r.tunnels || [], town: t.id, limit: r.cls === "highway" ? 80 : slow ? 40 : 60 };
    out.roads.push(o); return o; });
  for (const r of m.rails || []) out.rails.push({ id: `${code}-${r.id}`, level: r.level || "ground", points: r.pts.map(P), town: t.id });
  // the junctions as the map maker worked them out (lights, or which ways in stop): the game uses them as saved
  for (const j of m.junctions || []) { const [x, z] = P([j.x, j.z]); out.junctions.push({ x, z, kind: j.kind, stops: j.stops || [] }); }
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
  // ZONING: homes in a township or a suburb stand in a tidy grid, each on its own plot of the same size (a township
  // RDP plot is about 13 m, a suburb plot 22 m), rows set back from the streets round the block. Each house keeps its
  // own type, number and address; only where it stands is evened out. A block with more homes than plots is left as drawn.
  {
    // a plot is never smaller than the biggest home on the block (their sizes at Koda's scale, as the game lays them,
    // game_gg.js GG_MODEL), so neighbours never run into each other
    const PLOT = { township: 13, suburb: 17, flats: 18, cbd: 20, market: 14, services: 26, industrial: 30 }, EDGE = 5,
      FOOT = { rdp: 11.3, rdp2: 12.5, matchbox: 11.3, wendy: 7.5, townhouse: 16.3, tuscan: 21, spaza: 8.8, tuckshop: 7.5, shebeen: 13.8, apartments: 15, flats: 14, hostelblock: 22,
        office: 17, warehouse: 26, shopstrip: 20, mall: 30, church: 18, clinic: 15, school: 20, library: 16, hospital: 22, firestation: 16, studio: 12, gym: 14, ghosthouse: 18, taxirank: 24, filling: 18, trainstation: 34, shisanyama: 14 };
    // how each kind of block is laid out, and the gap a person on foot can always walk through
    const LAY = { township: "rows", suburb: "rows", flats: "bars", cbd: "wall", market: "wall", services: "strip", industrial: "yard" }, ALLEY = 4;
    // the standing places for one block: rows of homes with streets and walk-throughs between them, a street wall
    // round a town-centre block with lanes cut into it, bars, strips or yards. Every gap is at least ALLEY wide
    // except the one between two homes that back on to each other, which is the rear boundary they share.
    const places = (kind, b, S, need) => {
      const flat = b.w >= b.d, L = flat ? b.w : b.d, W = flat ? b.d : b.w;
      const put = (a, c) => flat ? [b.x + a, b.z + c] : [b.x + c, b.z + a];
      const mid = (arr, span) => { if (!arr.length) return arr; const slack = (span - EDGE * 2 - (arr[arr.length - 1] - arr[0])) / 2; return arr.map(v => v + slack); };
      const out = [];
      if (kind === "wall") {
        for (let ring = 0; ring < 40; ring++) {
          const inset = EDGE + S / 2 + ring * (S + ALLEY);
          if (inset * 2 + S > Math.min(L, W)) break;
          const al = L - inset * 2, ac = W - inset * 2;
          const na = Math.max(1, Math.floor(al / (S + 0.8)) + 1), pa = na > 1 ? al / (na - 1) : 0;
          const nc = Math.max(0, Math.floor(ac / (S + 0.8)) - 1), pc = nc > 0 ? ac / (nc + 1) : 0;
          for (let i = 0; i < na; i++) { if (na > 5 && i === (na >> 1)) continue;   // a lane into the middle
            const a = na > 1 ? inset + i * pa : inset + al / 2;
            out.push(put(a, inset)); if (ac > S) out.push(put(a, inset + ac)); }
          for (let j = 1; j <= nc; j++) { out.push(put(inset, inset + j * pc)); if (al > S) out.push(put(inset + al, inset + j * pc)); }
          if (out.length >= need) break;
        }
        return out;
      }
      const pair = kind === "rows" ? S : 0;                                     // homes back on to each other
      const street = S + ALLEY * (kind === "yard" ? 1.5 : kind === "strip" ? 1.2 : kind === "bars" ? 1.6 : 1.4);
      const cross = []; for (let c = EDGE + S / 2; c <= W - EDGE - S / 2 + 0.01; ) { cross.push(c);
        c += (pair && cross.length % 2 === 1 && c + pair + S / 2 + EDGE <= W) ? pair : street; }
      const step = S + (kind === "yard" ? ALLEY : kind === "strip" ? ALLEY : kind === "bars" ? ALLEY : 1.4);
      const along = []; for (let a = EDGE + S / 2; a <= L - EDGE - S / 2 + 0.01; a += step) { along.push(a);
        if (along.length % 8 === 0) a += ALLEY; }                               // a walk-through every eighth home
      const C = mid(cross, W), A = mid(along, L);
      for (const c of C) for (const a of A) out.push(put(a, c));
      return out;
    };
    for (const b of town.blocks) { if (!PLOT[b.type]) continue;
      const homes = LAY[b.type] === "rows" || LAY[b.type] === "bars";
      const list = town.houses.filter(h => (homes ? HOME.includes(h.type) : true) && h.x >= b.x && h.x <= b.x + b.w && h.z >= b.z && h.z <= b.z + b.d);
      if (list.length < 2) continue;
      // the plot the homes want; on a crowded block, the biggest plot that still gives every home one (the game fits
      // each home to its plot, h.plot)
      // the roads round the block, at the width the game lays them: no plot may reach onto one
      const segs = []; for (const r of out.roads) { if ((r.level || "ground") !== "ground" || r.cls === "driveway") continue; const hw = (r.width || 8) * (r.town ? 1.5 : 2) / 2;
        for (let k = 0; k + 1 < r.points.length; k++) { const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1]; if (Math.max(ax, bx) < b.x - 40 || Math.min(ax, bx) > b.x + b.w + 40 || Math.max(az, bz) < b.z - 40 || Math.min(az, bz) > b.z + b.d + 40) continue; segs.push([ax, az, bx, bz, hw]); } }
      const clearOf = (x, z, half) => segs.every(([ax, az, bx, bz, hw]) => { const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)); return Math.hypot(ax + vx * t - x, az + vz * t - z) > hw + half + 1; });
      // every building is built to fit its plot (h.plot), so a crowded block uses smaller plots, down to the
      // smallest that still reads as that kind of building
      const DOWN = { township: 9, suburb: 9, flats: 9, market: 10, cbd: 14, services: 11, industrial: 12 };
      const HUGE = ["mall", "trainstation"];
      const want = Math.max(PLOT[b.type], ...list.map(h => (FOOT[h.type] || 10) + 1));
      let S = want, free = null, take = list;
      for (; S >= DOWN[b.type]; S -= 0.5) {
        // a mall or a station is too big to stand in a row: it stays where it was drawn, and no plot is laid over it
        const huge = list.filter(h => HUGE.includes(h.type)), fits = list.filter(h => !huge.includes(h));
        const clearBig = (x, z, half) => huge.every(g => { const gf = (FOOT[g.type] || 10) / 2 + half + 1; return Math.abs(g.x - x) > gf || Math.abs(g.z - z) > gf; });
        const f = places(LAY[b.type], b, S, fits.length).filter(([x, z]) => clearOf(x, z, (S - 0.8) / 2) && clearBig(x, z, (S - 0.8) / 2));
        if (f.length >= fits.length) { free = f; take = fits; break; } }
      // a block drawn with more homes than rows and alleys can hold falls back to the old even grid, so it is at
      // least tidy
      if (!free) for (let s2 = Math.max(...list.map(h => (FOOT[h.type] || 10) + 1)); s2 >= 7.5; s2 -= 0.5) {
        // even rows, but still cut through every sixth home and every fourth row
        const line = (span, every) => { const v = []; for (let p = EDGE + s2 / 2, k = 0; p <= span - EDGE - s2 / 2 + 0.01; p += s2, k++) { v.push(p); if ((k + 1) % every === 0) p += ALLEY; } return v; };
        const cols = line(b.w, 6), rows = line(b.d, 4);
        if (!cols.length || !rows.length || cols.length * rows.length < list.length) continue;
        const ox = (b.w - EDGE * 2 - (cols[cols.length - 1] - cols[0])) / 2, oz = (b.d - EDGE * 2 - (rows[rows.length - 1] - rows[0])) / 2, f = [];
        for (const r of rows) for (const c of cols) { const x = b.x + c + ox, z = b.z + r + oz; if (clearOf(x, z, (s2 - 0.8) / 2)) f.push([x, z]); }
        // the plot is a touch smaller than the pitch, so there is always a gap to walk down between two homes
        if (f.length >= list.length) { free = f; take = list; S = s2 - 1.2; break; } }
      // and a block too full even for that keeps the old even grid rather than the muddle it was drawn as
      if (!free) for (let s2 = Math.max(...list.map(h => (FOOT[h.type] || 10) + 1)); s2 >= 9; s2 -= 0.5) {
        const cols = Math.floor((b.w - EDGE * 2) / s2), rows = Math.floor((b.d - EDGE * 2) / s2);
        if (cols < 1 || rows < 1 || cols * rows < list.length) continue;
        const gx = b.x + (b.w - cols * s2) / 2 + s2 / 2, gz = b.z + (b.d - rows * s2) / 2 + s2 / 2, f = [];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const x = gx + c * s2, z = gz + r * s2; if (clearOf(x, z, (s2 - 0.8) / 2)) f.push([x, z]); }
        // the plot is a touch smaller than the pitch, so there is always a gap to walk down between two homes
        if (f.length >= list.length) { free = f; take = list; S = s2 - 1.2; break; } }
      if (!free) continue;
      // each building takes the free plot nearest where it was drawn (the outer plots, on the streets, first)
      const edge = ([x, z]) => Math.min(x - b.x, b.x + b.w - x, z - b.z, b.z + b.d - z);
      take.sort((p, q) => edge([p.x, p.z]) - edge([q.x, q.z]));
      for (const h of take) { let bi = 0, bd = Infinity; free.forEach(([x, z], i) => { const d = Math.hypot(x - h.x, z - h.z) + edge([x, z]) * 0.15; if (d < bd) { bd = d; bi = i; } }); const [x, z] = free.splice(bi, 1)[0]; h.x = +x.toFixed(1); h.z = +z.toFixed(1); h.gridded = true; h.plot = S; }
    }
  }
  // SERVICES: every neighbourhood gets what a well-run town gives it, within a walk or a short drive of every home.
  // Where a block of homes is too far from one, a home on the block's corner becomes it (the way a township spaza
  // starts in a front room), keeping its number and address:
  //   a shop (spaza)              within SERVE.shop m      a place to eat (shisanyama)   within SERVE.food m
  //   a clinic                    within SERVE.clinic m    a filling station             within SERVE.fuel m (needs a big plot)
  {
    const SERVE = { shop: 260, food: 520, clinic: 1100, fuel: 1600 };
    const KINDS = { shop: ["spaza", "tuckshop", "shopstrip", "mall"], food: ["shisanyama", "shebeen", "shopstrip", "mall", "taxirank"], clinic: ["clinic", "hospital"], fuel: ["filling"] };
    const MAKE = { shop: "spaza", food: "shisanyama", clinic: "clinic", fuel: "filling" };
    const homeBlocks = town.blocks.filter(b => ["township", "suburb", "flats"].includes(b.type));
    const inBlock = (h, b) => h.x >= b.x && h.x <= b.x + b.w && h.z >= b.z && h.z <= b.z + b.d;
    for (const need of ["clinic", "fuel", "shop", "food"]) {
      for (const b of homeBlocks) {
        const cx = b.x + b.w / 2, cz = b.z + b.d / 2;
        if (town.houses.some(h => KINDS[need].includes(h.type) && Math.hypot(h.x - cx, h.z - cz) < SERVE[need])) continue;
        const make = MAKE[need], [mw, md] = HOUSES[make];
        // the home nearest a corner of the block (on the street), on a plot big enough for what it becomes
        const plot = b.type === "suburb" ? 22 : b.type === "flats" ? 18 : 13;
        if (Math.max(mw, md) > plot + 3) continue;
        const corners = [[b.x, b.z], [b.x + b.w, b.z], [b.x, b.z + b.d], [b.x + b.w, b.z + b.d]];
        const homes = town.houses.filter(h => HOME.includes(h.type) && inBlock(h, b));
        if (homes.length < 4) continue;   // a block this small stays homes
        let pick = null, pd = Infinity; for (const h of homes) { const d = Math.min(...corners.map(([x, z]) => Math.hypot(h.x - x, h.z - z))); if (d < pd) { pd = d; pick = h; } }
        if (!pick) continue;
        Object.assign(pick, { type: make, w: mw, d: md, forSale: false, price: null, zoned: need });
      }
    }
  }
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
void ("world road ends joined to town exits:", joined);
// A town's way out that no N road reaches is a road to nowhere: it goes.
const wr = out.roads.filter(r => !r.town), touches = p => wr.some(r => r.points.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 3));
const before = out.roads.length;
out.roads = out.roads.filter(r => { if (!r.town || !/^(North|South|East|West) road$/i.test(r.name)) return true; const t = out.towns.find(t => t.id === r.town);
  return [r.points[0], r.points[r.points.length - 1]].some(p => Math.min(p[0] - t.x, t.x + t.w - p[0], p[1] - t.z, t.z + t.h - p[1]) >= 40 ? false : touches(p)); });
void ("dead-end ways out removed:", before - out.roads.length);
// new players start at Ghost House HQ in Monte Sole
const ms = out.towns.find(t => t.id === (W.hub || "main")), hq = ms && ms.houses.find(h => h.type === "ghosthouse");
out.spawns.start = hq ? { x: hq.x, z: hq.z + hq.d / 2 + 6, name: "Ghost House HQ, " + hq.address } : { x: ms.x + ms.w / 2, z: ms.z + ms.h / 2 };
const air = out.marks.find(k => k.type === "airport"); out.spawns.airfield = air ? { x: air.x, z: air.z, rot: air.rot || 0 } : null;
// the story's places, found by name: each mission follows its place wherever it is moved on the map
for (const [q, name] of Object.entries(STORY)) { const [bn, tn] = name.split("@"); let hit = null;
  for (const t of out.towns) { if (tn && t.name !== tn) continue; const b = t.blocks.find(b => b.name.toLowerCase() === bn.toLowerCase()); if (b) { hit = { town: t.id, block: b.id, x: b.x, z: b.z, w: b.w, d: b.d }; break; } }
  out.missions[q] = hit; }

  const G = out;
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
// NO DOUBLES. Where a road was traced along another one (a town street drawn down the middle or edge of a main road),
// the two lay side by side as one wide field of tar with two sets of lines, and cars ran in both. The narrower road
// gives way: the stretch of it whose tar overlaps the wider road's (running the same way) is taken out, and what is left of it meets that
// road (the ends are joined up by the next pass). Widths here are as the game lays them (town roads x1.5, others x2).
// It runs again once the corners are rounded, so nothing the later passes made lies on top of another road either.
// A street drawn as a closed ring (round a block) has no ends: no pass treats its start and finish as a loose end.
const isLoop = r => r.points.length > 3 && Math.hypot(r.points[0][0] - r.points[r.points.length - 1][0], r.points[0][1] - r.points[r.points.length - 1][1]) < 1;
const undouble = () => {
  const gw = r => (r.width || 8) * (r.town ? 1.5 : 2);
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2 && r.cls !== "driveway");
  const nearOn = (o, x, z) => { let b = { d: 1e9, ux: 0, uz: 0 }; const P = o.points; for (let k = 0; k + 1 < P.length; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1], vx = bx - ax, vz = bz - az, L = Math.hypot(vx, vz) || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (L * L))), d = Math.hypot(ax + vx * t - x, az + vz * t - z); if (d < b.d) b = { d, ux: vx / L, uz: vz / L }; } return b; };
  const out = []; let cut = 0;
  for (const r of ground) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, z] of r.points) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } const m = gw(r); r._bb = [a - m, b - m, c + m, d + m]; }
  for (const A of ground) {
    const wa = gw(A), wider = ground.filter(B => B !== A && (gw(B) > wa || (gw(B) === wa && String(B.id) < String(A.id))));
    if (!wider.length) continue;
    // the road walked every 2 m: inside another, wider road's tar and running its way, or not
    const S = []; const P = A.points;
    for (let k = 0; k + 1 < P.length; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue; const ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let s = 0; s < L; s += 2) { const x = ax + ux * s, z = az + uz * s; let inside = false, by = null; for (const B of wider) { if (x < B._bb[0] || z < B._bb[1] || x > B._bb[2] || z > B._bb[3]) continue; const q = nearOn(B, x, z); if (q.d < (gw(B) + wa) / 2 - 0.5 && Math.abs(q.ux * ux + q.uz * uz) > 0.9) { inside = true; by = B; break; } } S.push({ x, z, inside, by, k }); } }
    const last = P[P.length - 1]; S.push({ x: last[0], z: last[1], inside: S.length ? S[S.length - 1].inside : false, k: P.length - 1 });
    // runs of 12 m or more inside are taken out
    const drop = new Array(S.length).fill(false); for (let i = 0; i < S.length;) { if (!S[i].inside) { i++; continue; } let j = i; while (j < S.length && S[j].inside) j++; if ((j - i) * 2 >= 12) for (let t = i; t < j; t++) drop[t] = true; i = j; }
    if (!drop.some(Boolean)) continue;
    // what's left, kept to its own corners: each kept stretch from its first sample to its last
    // each piece that stops where a dropped stretch began turns in to meet the wider road's middle: a proper T
    const meet = (B, x, z) => { let b = null; const Q = B.points; for (let k = 0; k + 1 < Q.length; k++) { const [ax, az] = Q[k], [bx, bz] = Q[k + 1], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(px - x, pz - z); if (!b || d < b.d) b = { d, p: [px, pz] }; } return b ? b.p : null; };
    const pieces = []; let cur = null;
    for (let i = 0; i < S.length; i++) { if (drop[i]) { if (cur) { const m = S[i].by && meet(S[i].by, cur[cur.length - 1][0], cur[cur.length - 1][1]); if (m) cur.push(m); pieces.push(cur); cur = null; } continue; }
      if (!cur) { cur = [[S[i].x, S[i].z]]; if (i > 0 && drop[i - 1] && S[i - 1].by) { const m = meet(S[i - 1].by, S[i].x, S[i].z); if (m) cur.unshift(m); } }
      else { const prevK = S[i - 1].k; for (let k = prevK + 1; k <= S[i].k && k < P.length; k++) if (k > prevK) cur.push(P[k].slice()); cur.push([S[i].x, S[i].z]); } }
    if (cur) pieces.push(cur);
    const keep = pieces.map(p => p.filter((q, i) => i === 0 || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > 0.3)).filter(p => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L >= 10; });
    A.gone = true; cut++;
    keep.forEach((p, n) => out.push({ ...A, gone: false, id: n ? A.id + "-" + n : A.id, points: p }));
    (G.undoubled = G.undoubled || []).push(A.id);
  }
  for (const r of ground) delete r._bb; for (const r of out) delete r._bb;
  if (cut) { for (let i = G.roads.length - 1; i >= 0; i--) if (G.roads[i].gone) G.roads.splice(i, 1); G.roads.push(...out); }
};
undouble();
// NO LOOSE ENDS. A road that stops just short of another (the map maker's town streets end a few metres from the
// road out of town, or a link road stops at the town's edge) is carried on to it: the end runs on, the way it was
// heading, to the nearest point of another road within JOIN_MAX metres ahead of it. Driveways are left as they are.
{
  const JOIN_MAX = 70, TOUCH = 4;
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2);
  const nearOn = (r, x, z) => { let b = null; const P = r.points; for (let i = 0; i + 1 < P.length; i++) { const [ax, az] = P[i], [bx, bz] = P[i + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(px - x, pz - z); if (!b || d < b.d) b = { d, x: px, z: pz }; } return b; };
  for (const r of ground) { if (r.cls === "driveway" || isLoop(r)) continue;
    for (const e of [0, 1]) {
      const P = r.points, end = e ? P[P.length - 1] : P[0], prev = e ? P[P.length - 2] : P[1];
      const touching = ground.some(o => { if (o === r) return false; const n = nearOn(o, end[0], end[1]); return n && n.d < TOUCH + (o.width || 8) / 2; });
      if (touching) continue;
      const hx = end[0] - prev[0], hz = end[1] - prev[1], hl = Math.hypot(hx, hz) || 1;
      let best = null;
      for (const o of ground) { if (o === r) continue; const n = nearOn(o, end[0], end[1]); if (!n || n.d > JOIN_MAX) continue;
        const cos = ((n.x - end[0]) * hx + (n.z - end[1]) * hz) / (hl * (n.d || 1)); if (cos < (n.d < 46 ? -0.1 : 0.35)) continue;   // ahead of it (or, when it's close, off to the side: a street stopping just short of the one beside it), never behind
        if (!best || n.d < best.d) best = n; }
      if (!best) continue;
      // never through a house: the new stretch must run over open ground
      // never through a building; a small home standing in the way of a street left short of its junction makes way
      // for the street (the town's roads must all join up), anything bigger and the street stays as it is
      const SMALL = new Set(["rdp", "rdp2", "matchbox", "wendy", "townhouse", "tuscan", "spaza", "tuckshop"]), moves = [];
      const L = best.d, clear = (() => { for (let u = 2; u < L - 1; u += 2) { const x = end[0] + (best.x - end[0]) * u / L, z = end[1] + (best.z - end[1]) * u / L;
        for (const t of G.towns) for (const h of t.houses || []) if (Math.abs(h.x - x) < (h.w || 8) / 2 + 1 && Math.abs(h.z - z) < (h.d || 8) / 2 + 1) { if (!SMALL.has(h.type)) return false; if (!moves.some(m => m.h === h)) moves.push({ t, h }); } } return true; })();
      if (!clear || moves.length > 3) continue;
      for (const { t, h } of moves) { const i = t.houses.indexOf(h); if (i >= 0) t.houses.splice(i, 1); }
      const pt = [+best.x.toFixed(1), +best.z.toFixed(1)];
      if (e) P.push(pt); else P.unshift(pt);
      (G.joined = G.joined || []).push({ road: r.id, at: pt, gap: +best.d.toFixed(1) });
    }
  }
}
// NO JOGS. Two map sheets that meet a little out of line leave a road stepping sideways at the seam (a short
// square leg between two parallel stretches), which reads as a notch in the tar. The step becomes a long, gentle
// S-bend instead: the road eases across over several times the offset and meets the next road head on.
{
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2 && r.cls !== "driveway");
  const ends = []; for (const r of ground) if (!isLoop(r)) for (const e of [0, 1]) ends.push({ r, e, p: e ? r.points[r.points.length - 1] : r.points[0] });
  const done = new Set(); let eased = 0;
  for (const A0 of ends) {
    const a = A0.r; if (done.has(a.id + A0.e)) continue;
    const E = A0.p, B0 = ends.find(o => o.r !== a && Math.hypot(o.p[0] - E[0], o.p[1] - E[1]) < 3); if (!B0) continue;
    // which way the other road leaves the seam
    const BP = B0.e ? B0.r.points.slice().reverse() : B0.r.points; let q = BP.find(p => Math.hypot(p[0] - E[0], p[1] - E[1]) >= 8); if (!q) continue;
    let dx = q[0] - E[0], dz = q[1] - E[1], dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
    // this road, walked back from the seam: the leg, then the stretch running parallel to the other road
    const A = A0.e ? a.points.slice() : a.points.slice().reverse(), n = A.length;
    let i = n - 2, leg = 0;
    const par = k => { const ux = A[k + 1][0] - A[k][0], uz = A[k + 1][1] - A[k][1], L = Math.hypot(ux, uz) || 1; return (ux * dx + uz * dz) / L >= 0.97 && L > 0.5; };
    while (i >= 0 && !par(i)) { leg += Math.hypot(A[i + 1][0] - A[i][0], A[i + 1][1] - A[i][1]); i--; }
    if (i < 0 || leg < 0.5 || leg > 45) continue;
    const O = A[i + 1], nx = -dz, nz = dx, off = (E[0] - O[0]) * nx + (E[1] - O[1]) * nz, g = (E[0] - O[0]) * dx + (E[1] - O[1]) * dz;
    if (Math.abs(off) < 1.5 || Math.abs(off) > 40 || g < -5 || g > 45) continue;
    let k = i, avail = 0; while (k >= 0 && par(k)) { avail += Math.hypot(A[k + 1][0] - A[k][0], A[k + 1][1] - A[k][1]); k--; }
    const S = Math.min(Math.max(5 * Math.abs(off), 40), avail + g - 1); if (S < 4 * Math.abs(off)) continue;   // too tight to ease gently: leave it
    const s0 = g - S, sOf = p => (p[0] - O[0]) * dx + (p[1] - O[1]) * dz;
    let cut = i + 1; while (cut > 0 && sOf(A[cut]) > s0) cut--;
    const out = A.slice(0, cut + 1), STEPS = Math.max(10, Math.round(S / 6));
    for (let t = 0; t <= STEPS; t++) { const u = t / STEPS, w = u * u * (3 - 2 * u), s = s0 + u * S; out.push([+(O[0] + dx * s + nx * off * w).toFixed(1), +(O[1] + dz * s + nz * off * w).toFixed(1)]); }
    out[out.length - 1] = E.slice();
    // a road joining the old corner would come adrift: leave that seam as it is
    const gone = A.slice(cut + 1, n - 1);
    if (ends.some(o => o.r !== a && o.r !== B0.r && gone.some(p => Math.hypot(p[0] - o.p[0], p[1] - o.p[1]) < 8 + (o.r.width || 8) / 2))) continue;
    // never through a house: the eased stretch must run over open ground
    const hw = (a.width || 8) / 2 + 1;
    if (out.slice(cut + 1).some(([x, z]) => G.towns.some(t => (t.houses || []).some(h => Math.abs(h.x - x) < (h.w || 8) / 2 + hw && Math.abs(h.z - z) < (h.d || 8) / 2 + hw)))) continue;
    a.points = A0.e ? out : out.reverse(); done.add(a.id + A0.e); done.add(B0.r.id + B0.e); eased++;
    (G.eased = G.eased || []).push({ road: a.id, cls: a.cls, to: B0.r.id, ta: a.town || "", tb: B0.r.town || "", at: E, off: +off.toFixed(1), over: Math.round(S) });
  }
}
// FLOWING CORNERS. Two roads of the same kind that just meet end to end (an L, nothing else joining there) become one
// road, so its lines run round the bend instead of crossing over each other; then every sharp bend in a road is
// rounded off (wider roads, wider curves). A bend where another road joins stays a corner, so nothing comes adrift.
{
  // How wide a curve each kind of road turns on. These are long, flowing curves, not corners with the edge taken
  // off: a highway sweeps round over about 80 m, a main road over 36. A curve is still cut back to fit the
  // stretches either side of it, so a short street corner stays a street corner.
  const RAD = { street: 14, lane: 9, main: 36, highway: 80, gravel: 12, driveway: 5 };
  const key = p => Math.round(p[0]) + "," + Math.round(p[1]);
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2);
  for (let pass = 0; pass < 4; pass++) {
    const ends = new Map();
    for (const r of ground) if (!r.gone && !isLoop(r)) for (const e of [0, 1]) { const k = key(e ? r.points[r.points.length - 1] : r.points[0]); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([r, e]); }
    let merged = 0; const used = new Set();   // a road joins one other per pass: its ends move when it does
    for (const [k, l] of ends) {
      if (l.length !== 2) continue;
      const [[a, ea], [b, eb]] = l;
      if (a === b || used.has(a) || used.has(b) || a.gone || b.gone || a.cls !== b.cls || a.width !== b.width || (a.town || "") !== (b.town || "")) continue;
      // a road from somewhere else passing right by this spot means it's a junction, not an L
      const [kx, kz] = k.split(",").map(Number);
      if (ground.some(r => r !== a && r !== b && !r.gone && r.points.some(p => Math.hypot(p[0] - kx, p[1] - kz) < 6))) continue;
      const A = ea ? a.points : a.points.slice().reverse(), Bp = eb ? b.points.slice().reverse() : b.points;
      a.points = A.concat(Bp.slice(1)); b.gone = true; used.add(a); used.add(b); merged++;
    }
    if (!merged) break;
  }
  for (let i = G.roads.length - 1; i >= 0; i--) if (G.roads[i].gone) G.roads.splice(i, 1);
  const endsAt = new Set(); for (const r of G.roads) if (r.points.length) { endsAt.add(key(r.points[0])); endsAt.add(key(r.points[r.points.length - 1])); }
  // NO EXTRA POINTS. A point sitting on top of its neighbour, or sitting in a straight line between them, is not a
  // bend. It still stops the curve either side from using the whole stretch, so it goes. A point another road ends
  // on stays where it is.
  const tidy = pts => {
    const o = [];
    for (const p of pts) { const q = o[o.length - 1]; if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.4) continue; o.push(p.slice()); }
    for (let i = o.length - 2; i > 0; i--) {
      const a = o[i - 1], b = o[i], c = o[i + 1];
      if (endsAt.has(key(b))) continue;
      const ax = b[0] - a[0], az = b[1] - a[1], bx = c[0] - b[0], bz = c[1] - b[1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la < 0.01 || lb < 0.01) continue;
      if ((ax * bx + az * bz) / (la * lb) > 0.9995) o.splice(i, 1);
    }
    return o.length >= 2 ? o : pts;
  };
  for (const r of G.roads) if ((r.level || "ground") === "ground" && r.points.length > 2) r.points = tidy(r.points);
  // NO STAIRCASES. A road that steps round a block in a run of short left, right, left corners is one road heading
  // one way the long way round. The whole run is replaced by the straight line between its two ends, so it runs
  // through instead of stopping at every corner. A run that another road meets, or that would have to cross a
  // building, is left exactly as it was.
  {
    const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
    const ang = (a, b, c) => { const ax = a[0] - b[0], az = a[1] - b[1], bx = c[0] - b[0], bz = c[1] - b[1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); return (la < 0.01 || lb < 0.01) ? Math.PI : Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb)))); };
    const seg = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const blocked = (a, b, hw) => { const L = seg(a, b); for (let u = 2; u < L; u += 3) { const x = a[0] + (b[0] - a[0]) * u / L, z = a[1] + (b[1] - a[1]) * u / L;
      for (const t of G.towns) for (const h of t.houses || []) if (Math.abs(h.x - x) < (h.w || 8) / 2 + hw && Math.abs(h.z - z) < (h.d || 8) / 2 + hw) return true; } return false; };
    let straightened = 0;
    for (const r of G.roads) {
      if ((r.level || "ground") !== "ground" || r.cls === "driveway" || isLoop(r) || (r.tunnels && r.tunnels.length)) continue;
      const hw = (r.width || 8) * (r.town ? 1.5 : 2) / 2 + 1;
      for (let guard = 0; guard < 8; guard++) {
        const P = r.points; let did = false;
        for (let i = 1; i + 1 < P.length && !did; i++) {
          if (endsAt.has(key(P[i]))) continue;
          let j = i;
          while (j + 1 < P.length && !endsAt.has(key(P[j]))
            && ang(P[j - 1], P[j], P[j + 1]) < Math.PI * 0.8
            && seg(P[j - 1], P[j]) < 90 && seg(P[j], P[j + 1]) < 90
            && (j === i || side(P[j - 2], P[j - 1], P[j]) === -side(P[j - 1], P[j], P[j + 1]))) j++;
          const turns = j - i;
          if (turns < 3) continue;
          const A = P[i - 1], B = P[j], L = seg(A, B); if (L < 20) continue;
          // the steps must sit close to the line that replaces them, or this is a detour, not a staircase
          const off = Math.max(...P.slice(i, j).map(q => Math.abs((q[0] - A[0]) * (B[1] - A[1]) - (q[1] - A[1]) * (B[0] - A[0])) / L));
          if (off > 60 || blocked(A, B, hw)) continue;
          r.points = P.slice(0, i).concat(P.slice(j)); straightened++; did = true;
        }
        if (!did) break;
      }
    }
    G.straightened = straightened;
  }
  const roundPts = (pts, R, MOVE) => {
    if (!pts || pts.length < 3) return pts;
    const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1;
    const P = closed ? pts.slice(0, -1) : pts.slice(), n = P.length, o = [];
    for (let i = 0; i < n; i++) {
      const cur = P[i];
      if ((!closed && (i === 0 || i === n - 1))) { o.push(cur.slice()); continue; }
      // another road ends right at this bend: leave the corner where it is, so that road still meets this one
      let joined = false; for (let dx = -3; dx <= 3 && !joined; dx++) for (let dz = -3; dz <= 3 && !joined; dz++) if (endsAt.has((Math.round(cur[0]) + dx) + "," + (Math.round(cur[1]) + dz))) joined = true;
      const prev = P[(i - 1 + n) % n], next = P[(i + 1) % n];
      const ax = prev[0] - cur[0], az = prev[1] - cur[1], bx = next[0] - cur[0], bz = next[1] - cur[1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la < 1 || lb < 1) { o.push(cur.slice()); continue; }
      const ang = Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb))));
      if (ang > Math.PI * 0.89) { o.push(cur.slice()); continue; }
      // How much of each stretch either side the curve may use. At the road's own end nothing joins on, so the
      // curve may take nearly the whole of a short last stretch: that is what turns a 20 m stub and a square
      // corner into one sweep instead of a little turn that goes nowhere. In the middle it takes just under
      // half, so two curves next to each other never run into one another.
      const room = (k, l) => (!closed && (k === 0 || k === n - 1)) ? l * 0.92 : l * 0.49;
      let t = Math.min(R / Math.tan(ang / 2), room((i - 1 + n) % n, la), room((i + 1) % n, lb));
      // Another road ends right on this bend. The bend still rounds, so the car is not stopped by a square
      // corner, but only far enough that the corner stays under the mouth of the road joining here: that road
      // still meets this one's tar, so nothing comes adrift.
      if (joined) t = Math.min(t, MOVE / Math.max(0.05, 0.5 * Math.cos(ang / 2)));
      const p0 = [cur[0] + ax / la * t, cur[1] + az / la * t], p2 = [cur[0] + bx / lb * t, cur[1] + bz / lb * t], steps = Math.max(4, Math.round((Math.PI - ang) / 0.15));
      for (let k = 0; k <= steps; k++) { const u = k / steps, w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u; o.push([+(w0 * p0[0] + w1 * cur[0] + w2 * p2[0]).toFixed(1), +(w0 * p0[1] + w1 * cur[1] + w2 * p2[1]).toFixed(1)]); }
    }
    if (closed) o.push(o[0].slice());
    return o;
  };
  for (const r of G.roads) if ((r.level || "ground") === "ground") r.points = roundPts(r.points, RAD[r.cls] || 12, Math.min(12, (r.width || 8) * (r.town ? 1.5 : 2) / 2));
}
undouble();
// THE LAST LOOSE ENDS. After the doubles, jogs and corners are done, any road end still left hanging is dealt with:
// one that has run on past the road it meets (a stub sticking out the far side) is cut back to that road; one that
// stops short of another is carried on to it (small homes in the way make room); a ring of streets standing on its
// own gets a short link to the nearest road, so every street can be driven to.
{
  const gw = r => (r.width || 8) * (r.town ? 1.5 : 2);
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2 && r.cls !== "driveway" && r.cls !== "gravel");
  const nearOn = (o, x, z) => { let b = null; const P = o.points; for (let i = 0; i + 1 < P.length; i++) { const [ax, az] = P[i], [bx, bz] = P[i + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)), qx = ax + vx * t, qz = az + vz * t, d = Math.hypot(qx - x, qz - z); if (!b || d < b.d) b = { d, x: qx, z: qz }; } return b; };
  const touching = (r, x, z) => ground.some(o => { if (o === r) return false; const n = nearOn(o, x, z); return n && n.d < 4 + gw(o) / 2; });
  const nearest = (r, x, z) => { let best = null; for (const o of ground) { if (o === r) continue; const n = nearOn(o, x, z); if (n && (!best || n.d < best.d)) best = Object.assign(n, { o }); } return best; };
  const SMALL = new Set(["rdp", "rdp2", "matchbox", "wendy", "townhouse", "tuscan", "spaza", "tuckshop"]);
  // the houses on a straight stretch: small ones make way, anything bigger and the stretch can't go there
  const makeWay = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), moves = [];
    for (let u = 1; u < L; u += 1.5) { const x = ax + (bx - ax) * u / L, z = az + (bz - az) * u / L;
      for (const t of G.towns) for (const h of t.houses || []) if (Math.abs(h.x - x) < (h.w || 8) / 2 + 1 && Math.abs(h.z - z) < (h.d || 8) / 2 + 1) { if (!SMALL.has(h.type)) return null; if (!moves.some(m => m.h === h)) moves.push({ t, h }); } }
    return moves.length > 4 ? null : moves; };
  const clearOut = moves => { for (const { t, h } of moves) { const i = t.houses.indexOf(h); if (i >= 0) t.houses.splice(i, 1); } };
  const links = []; let fixed = 0;
  for (const r of ground) {
    const P = r.points, ring = Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1;
    if (ring) {
      // a ring on its own: the point of it nearest another road, linked across
      if (P.some(q => touching(r, q[0], q[1]))) continue;
      let best = null; for (const q of P) { const n = nearest(r, q[0], q[1]); if (n && n.d < 45 && (!best || n.d < best.n.d)) best = { q, n }; }
      if (!best) continue; const mv = makeWay(best.q[0], best.q[1], best.n.x, best.n.z); if (!mv) continue; clearOut(mv);
      links.push(Object.assign({}, r, { id: r.id + "-link", name: r.name, points: [best.q.slice(), [+best.n.x.toFixed(1), +best.n.z.toFixed(1)]] })); fixed++; continue;
    }
    for (const e of [0, 1]) {
      const end = e ? P[P.length - 1] : P[0], prev = e ? P[P.length - 2] : P[1];
      if (touching(r, end[0], end[1])) continue;
      const n = nearest(r, end[0], end[1]); if (!n || n.d > 45) continue;
      const hx = end[0] - prev[0], hz = end[1] - prev[1], hl = Math.hypot(hx, hz) || 1, cos = ((n.x - end[0]) * hx + (n.z - end[1]) * hz) / (hl * (n.d || 1));
      if (cos < -0.5) {
        // run on past it: cut back to where it crosses that road
        const o = n.o, pts = e ? P.slice().reverse() : P.slice(); let cut = null;
        for (let k = 0; k + 1 < pts.length && !cut; k++) { const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az);
          for (let u = 0; u <= L; u += 1) { const x = ax + (bx - ax) * u / L, z = az + (bz - az) * u / L, q = nearOn(o, x, z); if (q && q.d < gw(o) / 2) { cut = { k, x: q.x, z: q.z }; break; } } }
        if (!cut) continue;
        const kept = [[+cut.x.toFixed(1), +cut.z.toFixed(1)]].concat(pts.slice(cut.k + 1)); if (kept.length < 2) continue;
        r.points = e ? kept.reverse() : kept; fixed++;
      } else {
        const mv = makeWay(end[0], end[1], n.x, n.z); if (!mv) continue; clearOut(mv);
        const pt = [+n.x.toFixed(1), +n.z.toFixed(1)]; if (e) P.push(pt); else P.unshift(pt); fixed++;
      }
    }
  }
  G.roads.push(...links); G.lastEnds = fixed;
}
// NO STUBS. A short leftover of a road (what's left after its doubled stretch was taken out, and joined up again)
// that lies mostly on top of another, wider road's tar is taken away: it only ever showed as a notch in the kerb.
{
  const gw = r => (r.width || 8) * (r.town ? 1.5 : 2);
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2 && r.cls !== "driveway");
  const lenOf = r => { let L = 0; for (let i = 1; i < r.points.length; i++) L += Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1]); return L; };
  // how far a point is from a road, and whether the road there runs the way given (ux, uz)
  const along = (o, x, z, ux, uz) => { let b = 1e9, par = false; const P = o.points; for (let k = 0; k + 1 < P.length; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)), d = Math.hypot(ax + vx * t - x, az + vz * t - z); if (d < b) { b = d; par = Math.abs((vx * ux + vz * uz) / Math.sqrt(L)) > 0.85; } } return { d: b, par }; };
  const gone = new Set();
  for (const A of ground) { const L = lenOf(A); if (L >= 45 || isLoop(A)) continue;
    const others = ground.filter(B => B !== A && !gone.has(B) && gw(B) >= gw(A)); let n = 0, inside = 0;
    // only a stretch running along the other road counts (a short link across from one road to the next stays)
    for (let k = 0; k + 1 < A.points.length; k++) { const [ax, az] = A.points[k], [bx, bz] = A.points[k + 1], l = Math.hypot(bx - ax, bz - az); if (l < 0.01) continue; const ux = (bx - ax) / l, uz = (bz - az) / l; for (let s2 = 0; s2 < l; s2 += 1.5) { const x = ax + ux * s2, z = az + uz * s2; n++;
      if (others.some(B => { const q = along(B, x, z, ux, uz); return q.par && q.d < gw(B) / 2 - 0.5; })) inside++; } }
    if (n && inside / n > 0.5) gone.add(A); }
  if (gone.size) { for (let i = G.roads.length - 1; i >= 0; i--) if (gone.has(G.roads[i])) G.roads.splice(i, 1); G.stubs = gone.size; }
}
// NO JUNCTIONS ON A BEND. A short link street whose end sits right on a wider road's sharp bend (the corner and
// the street's mouth overlap, which leaves a step in the kerb) is taken away, as long as the streets it joins can
// still reach that road another way. Its traffic light or stop signs at the bend go with it.
{
  const gw = r => (r.width || 8) * (r.town ? 1.5 : 2);
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2 && r.cls !== "driveway");
  const lenOf = r => { let L = 0; for (let i = 1; i < r.points.length; i++) L += Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1]); return L; };
  const dist = (r, x, z) => { let b = 1e9; const P = r.points; for (let k = 0; k + 1 < P.length; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)); b = Math.min(b, Math.hypot(ax + vx * t - x, az + vz * t - z)); } return b; };
  // a road's sharp bends: where its heading, measured 6 m either side, turns by more than 35 degrees
  const bends = r => { const P = r.points, out = []; const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const at = s => { let i = 1; while (i < P.length - 1 && cum[i] < s) i++; const f = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f]; };
    let last = -1e9; for (let i = 1; i < P.length - 1; i++) { const s = cum[i]; if (s < 6 || s > cum[cum.length - 1] - 6) continue; const a = at(s - 6), b = P[i], c = at(s + 6);
      const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]); let d = Math.abs(h2 - h1); if (d > Math.PI) d = 2 * Math.PI - d;
      if (d > 0.61 && s - last > 8) { out.push(b); last = s; } } return out; };
  const touches = (r, x, z) => ground.filter(o => o !== r && dist(o, x, z) < 1.5);
  // can the street at the other end still get to the wide road without this link? (looked for within 400 m)
  const reach = (from, to, without, cx, cz) => { const pool = ground.filter(o => o.points.some(p => Math.abs(p[0] - cx) < 400 && Math.abs(p[1] - cz) < 400));
    const seen = new Set([from, without]), q = [from]; while (q.length) { const r = q.pop(); if (r === to) return true;
      for (const p of [r.points[0], r.points[r.points.length - 1]]) for (const o of pool) if (!seen.has(o) && dist(o, p[0], p[1]) < 1.5) { seen.add(o); q.push(o); }
      for (const o of pool) if (!seen.has(o) && (dist(r, o.points[0][0], o.points[0][1]) < 1.5 || dist(r, o.points[o.points.length - 1][0], o.points[o.points.length - 1][1]) < 1.5)) { seen.add(o); q.push(o); } }
    return false; };
  const wide = ground.filter(r => !r.town).map(r => ({ r, b: bends(r) })).filter(o => o.b.length);
  const gone = new Set(), spots = [];
  for (const A of ground) { if (!A.town || isLoop(A) || lenOf(A) >= 35) continue;
    for (const end of [0, 1]) { const E = end ? A.points[A.points.length - 1] : A.points[0], O = end ? A.points[0] : A.points[A.points.length - 1];
      const hit = wide.find(({ r, b }) => gw(r) > gw(A) && dist(r, E[0], E[1]) < gw(r) / 2 && b.some(v => Math.hypot(v[0] - E[0], v[1] - E[1]) < gw(r)));
      if (!hit) continue; const others = touches(A, O[0], O[1]).filter(o => o !== hit.r); if (!others.length) continue;
      if (!reach(others[0], hit.r, A, E[0], E[1])) continue;
      gone.add(A); spots.push(E); break; } }
  if (gone.size) {
    for (let i = G.roads.length - 1; i >= 0; i--) if (gone.has(G.roads[i])) G.roads.splice(i, 1);
    if (G.junctions) G.junctions = G.junctions.filter(j => !spots.some(([x, z]) => Math.hypot(j.x - x, j.z - z) < 8));
    G.bendLinks = [...gone].map(r => r.id); }
}
// NOTHING ON THE ROAD. With every road in its final place, a home whose plot still reaches onto one (a road that
// was carried on or joined up after the homes were laid out, or one drawn hard against a house) steps back off it
// a few metres, or, where there's no room to, is fitted to the room it has (h.plot, which the game keeps to).
{
  const FOOT = { rdp: 11.3, rdp2: 12.5, matchbox: 11.3, wendy: 7.5, townhouse: 16.3, tuscan: 21, spaza: 8.8, tuckshop: 7.5, shebeen: 13.8 };
  const segs = []; for (const r of G.roads) { if ((r.level || "ground") !== "ground" || r.cls === "driveway") continue; const hw = (r.width || 8) * (r.town ? 1.5 : 2) / 2; for (let k = 0; k + 1 < r.points.length; k++) segs.push([...r.points[k], ...r.points[k + 1], hw]); }
  const grid = new Map(); segs.forEach((g, i) => { for (let z = Math.floor(Math.min(g[1], g[3]) / 50) - 1; z <= Math.floor(Math.max(g[1], g[3]) / 50) + 1; z++) for (let x = Math.floor(Math.min(g[0], g[2]) / 50) - 1; x <= Math.floor(Math.max(g[0], g[2]) / 50) + 1; x++) { const k = x * 100003 + z; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(g); } });
  const nearest = (x, z) => { let b = null; for (const [ax, az, bx, bz, hw] of grid.get(Math.floor(x / 50) * 100003 + Math.floor(z / 50)) || []) { const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(px - x, pz - z) - hw; if (!b || d < b.d) b = { d, px, pz }; } return b; };
  for (const t of G.towns) for (const h of t.houses) { const F = FOOT[h.type]; if (!F) continue; const half = (h.plot ? Math.min(F, h.plot - 0.8) : F) / 2;
    // the whole yard, front fence and all, stays behind the kerb and the pavement (KERB metres clear of the road)
    const KERB = 1.8;
    for (let tries = 0; tries < 3; tries++) { const q = nearest(h.x, h.z); if (!q || q.d >= half + KERB) break; const gap = half + KERB - q.d;
      if (gap <= 4) { const dx = h.x - q.px, dz = h.z - q.pz, l = Math.hypot(dx, dz) || 1; h.x = +(h.x + dx / l * (gap + 0.3)).toFixed(1); h.z = +(h.z + dz / l * (gap + 0.3)).toFixed(1); }
      else { h.plot = Math.max(7, 2 * (q.d - KERB) + 0.8); break; } } }
}
// NO FRAGMENTS. What is left when a doubled stretch is taken out, and nothing further along to join it to, is a
// short piece of road hanging in the air. At a main road's width a 20 m piece is almost square, and the game lays
// it with a kerb and a round end, so it reads as a sharp lump stuck on the end of whatever it touches. A piece
// shorter than its own width, or shorter than 25 m with an end that meets nothing, is taken away. A short link
// that joins two roads at both ends stays, because that is a real piece of road.
{
  const gw = r => (r.width || 8) * (r.town ? 1.5 : 2);
  const ground = G.roads.filter(r => (r.level || "ground") === "ground" && r.points.length >= 2 && r.cls !== "driveway");
  const lenOf = r => { let L = 0; for (let i = 1; i < r.points.length; i++) L += Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1]); return L; };
  const touchAt = (o, x, z) => { for (let k = 0; k + 1 < o.points.length; k++) { const [ax, az] = o.points[k], [bx, bz] = o.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)); if (Math.hypot(ax + vx * t - x, az + vz * t - z) < gw(o) / 2 + 2) return true; } return false; };
  const hits = (r, p) => ground.filter(o => o !== r && touchAt(o, p[0], p[1]));
  const gone = new Set();
  for (const r of ground) {
    if (isLoop(r)) continue;
    const L = lenOf(r), P = r.points;
    if (L < 1) { gone.add(r); continue; }
    if (L >= gw(r) * 1.3) continue;   // longer than it is wide: a road, however short
    const A = hits(r, P[0]), B = hits(r, P[P.length - 1]);
    // nothing at one end, or the same road at both ends: either way it leads nowhere a car could not already go
    if (!A.length || !B.length || A.some(o => B.includes(o))) gone.add(r);
  }
  if (gone.size) { for (let i = G.roads.length - 1; i >= 0; i--) if (gone.has(G.roads[i])) G.roads.splice(i, 1); }
  G.fragments = gone.size;
}
// NOT ONE POINT MORE THAN THE SHAPE NEEDS. The curves are drawn with a lot of little steps. Any point the road
// would pass within 20 cm of anyway is dropped, which is nothing on the ground and a third off the size of the
// map the game has to load. The two ends of every road are always kept, so nothing that meets it comes adrift.
{
  const thin = (P, eps) => {
    if (P.length < 3) return P;
    // A road drawn as a ring starts and finishes in the same place, so the line between its two ends is no line
    // at all and everything in between would measure as being on it. A ring is thinned in two halves instead.
    if (Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1) {
      const h = P.length >> 1;
      return thin(P.slice(0, h + 1), eps).concat(thin(P.slice(h), eps).slice(1));
    }
    const keep = new Array(P.length).fill(false); keep[0] = keep[P.length - 1] = true;
    const stack = [[0, P.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); if (b - a < 2) continue;
      const ax = P[a][0], az = P[a][1], L = Math.hypot(P[b][0] - ax, P[b][1] - az) || 1;
      let far = -1, fd = eps;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((P[i][0] - ax) * (P[b][1] - az) - (P[i][1] - az) * (P[b][0] - ax)) / L; if (d > fd) { fd = d; far = i; } }
      if (far < 0) continue;
      keep[far] = true; stack.push([a, far], [far, b]);
    }
    return P.filter((p, i) => keep[i]);
  };
  const runLen = P => { let s = 0; for (let i = 1; i < P.length; i++) s += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return s; };
  let before = 0, after = 0, kept = 0;
  for (const r of G.roads) {
    if (r.points.length < 3) continue;
    const was = runLen(r.points), t = thin(r.points, 0.2);
    // a road that came out of this shorter than it went in has lost a piece of its shape, so it keeps all its points
    if (t.length < 2 || runLen(t) < was * 0.99) { kept++; continue; }
    before += r.points.length; after += t.length; r.points = t;
  }
  G.thinned = [before, after, kept];
}
const roads = G.roads.filter(r => r.level !== "under" && r.level !== "sky" && r.points.length >= 2).map(r => ({ name: r.name || r.cls, width: r.width, points: r.points, cls: r.cls, town: r.town, limit: r.limit, gid: r.id }));
const world = { size: G.size, regions: Object.values(REG).map(n => ({ name: n, note: "", colour: "#9a9a9a" })), zones, roads, river: [], bridges: [], songs: OLD.songs, gauteng: true };

  return { G, world, clues };
};
