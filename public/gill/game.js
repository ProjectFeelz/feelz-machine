/* ---------------------------------------------------------------------------
   G.I.L.L. (Good Intentions Last Longest)

   A top-down action game on the Feelz Engine's 3D pieces: the same three.js
   build, models and moves as Feelz Run, seen from an angled 3/4 camera.

   The game is played mission by mission, one song each, in album order. A
   mission lights up four quadrants of the city. Each quadrant holds one part
   of the song; finish its task and the part joins the mix. The order you
   finish them in is the order the song builds up, so every run produces its
   own version of the track. Missions are scored and graded.

   Story words and mission data live in story.js (GILL_STORY).
--------------------------------------------------------------------------- */

import * as THREE from "../run/vendor/three-0.160.0/three.module.min.js";
import { GLTFLoader, MeshoptDecoder, RoomEnvironment } from "../run/vendor/three-0.160.0/gltf-lib.js";
// the map as it was last saved in the map maker (world/live.js), when it can be fetched in time
if (window.GILL_WORLD_READY) await window.GILL_WORLD_READY;

const S = window.GILL_STORY;
// Film mode (?film=all or ?film=opening, add &tall=1 for 9:16): plays the cutscenes and saves each as a video.
const FILM = !/iPhone|iPad|Android/i.test(navigator.userAgent) && new URLSearchParams(location.search).get("film");
const REAL = window.GILL_REAL || {};   // real street layouts (real.js), from OpenStreetMap
const MODELS = "../run/assets/models/";
const $ = id => document.getElementById(id);
const phone = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
// A strong PC fills the city: more traffic, more people, more animals. Phones keep it light.
const BUSY = !phone && (navigator.hardwareConcurrency || 4) >= 6 && !/[?&]light=1/.test(location.search);

// The rebuilt city first (made in Meshy, clean and lived in), then the older Feelz Run blocks.
const BUILDINGS = ["matchbox", "rdp", "spaza", "flats", "townhouse", "cafe", "church", "taxirank", "filling", "warehouse", "tuscan", "lc-flats", "lc-tavern", "lc-hostel", "lc-rows", "mc-apt5", "mc-deco", "tenement", "hostel", "kodas-building", "lc-b1", "lc-b2", "lc-b4", "lc-b5", "lc-b6", "lc-b7",
  "mc-b2", "mc-b4", "mc-b6", "mc-b7", "mc-b8", "rc-b1", "rc-b3", "rc-b4", "rc-b5", "uc-b1", "uc-b2", "uc-b3", "uc-b4",
  "de-b1", "de-b3", "de-b4",
  "shebeen", "tuckshop", "barbershop", "wendy", "rdp2", "clinic", "school", "hall", "carwash", "office", "trainstation",
  "phoneshop", "shisanyama", "churchhall", "hostelblock", "mall", "rankbig", "ranksmall",
  "firestation", "safetystation", "library", "apartments", "shopstrip", "hospital", "watertower", "studio", "radiostation", "gym"];
const ENEMIES = { sentinel: 2.1, guard: 1.85, "street-warden": 1.9, hunter: 1.85, handler: 1.9, gilded: 2.0 };
const TOWNSFOLK = ["neighbour_1_elder", "neighbour_2_woman", "neighbour_3_man", "family_mother", "dock_foreman",
  "musician_street", "musician_can_drum", "musician_wire_guitar", "koda_brother", "crew_4_heavy"];
const PART_COLOURS = [0x5ad1ff, 0xf2b544, 0xd58cff, 0x7fe39a];

/* ---------- small helpers ---------- */
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function angleLerp(a, b, t) { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function zoneAt(x, z) {
  for (const q of S.quadrants) if (x >= q.x0 && x <= q.x0 + q.w && z >= q.z0 && z <= q.z0 + q.d) return q;
  return null;
}

/* ---------- the map ----------
   The City of Good Intentions, laid out in world.js (GILL_WORLD): named places (the
   zones missions happen in), roads, the mud river and its bridges. The land rises and
   falls between places; inside a place the ground is flat at its own height. */
const WD = window.GILL_WORLD;
const WORLD_W = WD.size[0], WORLD_H = WD.size[1];
// The map maker's world (public/gill/world/gauteng.js), when the game is built from it: towns, roads,
// every house with its address, plots for sale, spawns, safe places and water, all from one file.
const GG = window.GILL_GAUTENG || null;
// Room to pass: roads between towns are twice as wide as drawn on the map, town streets half as wide again.
if (GG) for (const r of WD.roads) if (!r.widened) { r.widened = true; r.width = Math.round(r.width * (r.town ? 1.5 : 2)); }
// What lies on the ground anywhere on the map: a town's own sheet where there is one, the world's sheet
// everywhere else. One letter per cell: m mountain, h hill, f forest, v grass, d desert, w water.
const GGR = GG ? (() => {
  const unrle = (s, n) => { const g = new Array(n); let i = 0; const re = /(\d*)([a-z.])/g; let k; while ((k = re.exec(s)) && i < n) { const c = k[1] ? +k[1] : 1; for (let j = 0; j < c && i < n; j++) g[i++] = k[2]; } return g; };
  const sheet = (x0, z0, w, h, cell, rle) => { const c = Math.ceil(w / cell), r = Math.ceil(h / cell); return { x0, z0, w, h, cell, c, r, g: unrle(rle, c * r) }; };
  const world = sheet(0, 0, GG.size[0], GG.size[1], GG.cell, GG.ground), towns = GG.towns.map(t => sheet(t.x, t.z, t.w, t.h, t.cell, t.ground));
  const at = (x, z) => { for (const t of towns) if (x >= t.x0 && x < t.x0 + t.w && z >= t.z0 && z < t.z0 + t.h) return t.g[Math.floor((z - t.z0) / t.cell) * t.c + Math.floor((x - t.x0) / t.cell)] || "v";
    return world.g[Math.floor(z / world.cell) * world.c + Math.floor(x / world.cell)] || "v"; };
  return { world, towns, at };
})() : null;
const ROAD = 0;
for (const z of WD.zones) {
  const q = S.quadrants.find(k => k.id === z.id);
  if (q) Object.assign(q, { x0: z.x, z0: z.z, w: z.w, d: z.d, elev: z.elev, district: z.district, region: z.region, about: z.about, name: z.name });
}
// A real map's streets can come in pieces (a lane that stops short of the next street). Join each
// loose piece to the rest by a short lane from its nearest point, so every street in a place can
// be driven to: the Union Buildings' terraces, the inner lanes of the townships.
function joinStreets(list, q) {
  const near = (x, z, r) => { let best = null;   // the nearest point on r's line to (x, z)
    for (let k = 0; k + 1 < r.points.length; k++) {
      const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / L, 0, 1), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best[2]) best = [px, pz, d];
    } return best; };
  const touch = (a, b) => a.points.some(([x, z]) => { const n = near(x, z, b); return n && n[2] < (a.width + b.width) / 4 + 1; }) || b.points.some(([x, z]) => { const n = near(x, z, a); return n && n[2] < (a.width + b.width) / 4 + 1; });
  const n = list.length, group = list.map((_, i) => i), root = i => group[i] === i ? i : (group[i] = root(group[i]));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (root(i) !== root(j) && touch(list[i], list[j])) group[root(i)] = root(j);
  const out = [];
  for (let guard = 0; guard < n; guard++) {
    const sets = new Map(); for (let i = 0; i < n; i++) { const r = root(i); (sets.get(r) || sets.set(r, []).get(r)).push(i); }
    if (sets.size < 2) break;
    const all = [...sets.values()].sort((a, b) => b.length - a.length), main = all[0], piece = all[1];
    let best = null;   // the shortest hop from the loose piece to the main streets
    for (const i of piece) for (const [x, z] of list[i].points) for (const j of main) { const m = near(x, z, list[j]); if (m && (!best || m[2] < best[2])) best = [x, z, m[0], m[1], m[2], i, j]; }
    if (!best) break;
    if (best[4] > 0.5) out.push({ name: q.name + " Lane", width: 4.5, points: [[best[0], best[1]], [best[2], best[3]]], street: true, place: q.id });
    group[root(best[5])] = root(best[6]);
  }
  return out;
}
// Streets through every place: each road that reaches a place carries on straight through it
// to the far side, so the roads make one network and running through never breaks off.
(function streetsThroughPlaces() {
  if (GG) return;   // the map maker's towns have their own streets
  const add = [];
  for (const q of S.quadrants) {
    // Real places: their own streets, from the real map (Vilakazi Street, Fox Street, Leyds Street...).
    const real = REAL[q.id];
    if (real && real.streets.length) {
      for (const st of real.streets) add.push({ name: st.name || q.name + " Lane", width: Math.max(4, st.width * 0.55),   // inner streets: narrower than the main roads
        points: st.points, street: true, place: q.id, kind: st.type });
      add.push(...joinStreets(add.filter(r => r.place === q.id), q));
      // Places with only short lanes still get one way through.
      if (real.streets.some(st => st.width >= 7)) continue;
    }
    const xs = new Set(), zs = new Set();
    for (const r of WD.roads) for (const [px, pz] of r.points) {
      const dx = Math.max(q.x0 - px, 0, px - (q.x0 + q.w)), dz = Math.max(q.z0 - pz, 0, pz - (q.z0 + q.d));
      if (Math.hypot(dx, dz) > 12) continue;
      // Which side of the place it comes in from decides the street's direction.
      const onX = px < q.x0 + 4 || px > q.x0 + q.w - 4, onZ = pz < q.z0 + 4 || pz > q.z0 + q.d - 4;
      if (onX && !onZ) zs.add(Math.round(clamp(pz, q.z0 + 8, q.z0 + q.d - 8)));
      else if (onZ && !onX) xs.add(Math.round(clamp(px, q.x0 + 8, q.x0 + q.w - 8)));
    }
    // Every place gets at least one street each way through its middle.
    if (!xs.size) xs.add(Math.round(q.x0 + q.w / 2));
    if (!zs.size) zs.add(Math.round(q.z0 + q.d / 2));
    for (const z of zs) add.push({ name: q.name + " Street", width: 9, points: [[q.x0 - 2, z], [q.x0 + q.w + 2, z]], street: true, place: q.id });
    for (const x of xs) add.push({ name: q.name + " Avenue", width: 9, points: [[x, q.z0 - 2], [x, q.z0 + q.d + 2]], street: true, place: q.id });
  }
  WD.roads.push(...add);
})();
/* Roads between places: every place is joined to its nearest neighbours (all of them reachable
   from Koda's street), and where a way must cross the river it goes over a bridge. Each road
   runs on into the place's own streets, so you can drive anywhere in the city. */
(function connectPlaces() {
  if (GG) return;   // and their own roads between them
  const P = S.quadrants.filter(q => q.w), C = q => ({ x: q.x0 + q.w / 2, z: q.z0 + q.d / 2 });
  const RX0 = Math.min(...WD.river.map(r => r[0])), RX1 = Math.max(...WD.river.map(r => r[2]));
  const west = q => C(q).x < (RX0 + RX1) / 2;
  const bridgesZ = WD.bridges.map(b => (b[1] + b[3]) / 2).filter(z => z > 60 && z < WORLD_H - 60);
  // Pairs: a tree joining every place, plus each place's two nearest.
  const d = (a, b) => Math.hypot(C(a).x - C(b).x, C(a).z - C(b).z), key = (a, b) => [a.id, b.id].sort().join();
  const pairs = new Map(), inTree = new Set([P[0].id]);
  while (inTree.size < P.length) {
    let best = null;
    for (const a of P) if (inTree.has(a.id)) for (const b of P) if (!inTree.has(b.id) && (!best || d(a, b) < best[2])) best = [a, b, d(a, b)];
    pairs.set(key(best[0], best[1]), best); inTree.add(best[1].id);
  }
  for (const a of P) P.filter(b => b !== a).sort((x, y) => d(a, x) - d(a, y)).slice(0, 2).forEach(b => pairs.set(key(a, b), [a, b]));
  // Where a road leaves a place heading for a point: the middle of the side that faces it.
  const exitToward = (q, tx, tz) => {
    const c = C(q), dx = tx - c.x, dz = tz - c.z;
    if (Math.abs(dx) * q.d > Math.abs(dz) * q.w) return [dx > 0 ? q.x0 + q.w : q.x0, clamp(tz, q.z0 + 12, q.z0 + q.d - 12), "x"];
    return [clamp(tx, q.x0 + 12, q.x0 + q.w - 12), dz > 0 ? q.z0 + q.d : q.z0, "z"];
  };
  const out = [];
  for (const [a, b] of pairs.values()) {
    let pts;
    if (west(a) !== west(b)) {
      // Over the river by the nearest bridge.
      const w = west(a) ? a : b, e = west(a) ? b : a, zb = bridgesZ.reduce((m, z) => Math.abs(z - (C(w).z + C(e).z) / 2) < Math.abs(m - (C(w).z + C(e).z) / 2) ? z : m, bridgesZ[0]);
      const ew = exitToward(w, RX0 - 20, zb), ee = exitToward(e, RX1 + 20, zb);
      pts = [[ew[0], ew[1]], [RX0 - 16, ew[1]], [RX0 - 16, zb], [RX1 + 16, zb], [RX1 + 16, ee[1]], [ee[0], ee[1]]];
      if (ew[2] === "z") pts.splice(1, 0, [ew[0], zb > ew[1] ? ew[1] + 10 : ew[1] - 10]), pts[2] = [RX0 - 16, pts[1][1]];
      if (ee[2] === "z") pts.splice(pts.length - 1, 0, [ee[0], zb > ee[1] ? ee[1] + 10 : ee[1] - 10]), pts[pts.length - 3] = [RX1 + 16, pts[pts.length - 2][1]];
    } else {
      const ea = exitToward(a, C(b).x, C(b).z), eb = exitToward(b, C(a).x, C(a).z);
      // A dog-leg: out of one side, across, into the other.
      if (ea[2] === "x") { const mx = (ea[0] + eb[0]) / 2; pts = [[ea[0], ea[1]], [mx, ea[1]], [mx, eb[1]], [eb[0], eb[1]]]; }
      else { const mz = (ea[1] + eb[1]) / 2; pts = [[ea[0], ea[1]], [ea[0], mz], [eb[0], mz], [eb[0], eb[1]]]; }
    }
    // Drop repeated points.
    pts = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.5);
    out.push({ name: a.name + " to " + b.name, width: 9, points: pts, link: true });
    // Into each place's own streets: on to the nearest point of a street inside it.
    for (const [q, end] of [[a, pts[0]], [b, pts[pts.length - 1]]]) {
      let best = null;
      for (const r of WD.roads) {
        if (r.link) continue;
        for (let k = 0; k + 1 < r.points.length; k++) {
          const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
          const t = clamp(((end[0] - ax) * vx + (end[1] - az) * vz) / L, 0, 1), px = ax + vx * t, pz = az + vz * t;
          if (px < q.x0 - 2 || px > q.x0 + q.w + 2 || pz < q.z0 - 2 || pz > q.z0 + q.d + 2) continue;
          const dd = Math.hypot(px - end[0], pz - end[1]);
          if (!best || dd < best[2]) best = [px, pz, dd];
        }
      }
      if (best && best[2] > 2) out.push({ name: q.name + " Road", width: 8, points: [end, [best[0], best[1]]], link: true, place: q.id });
    }
  }
  // On to the N1 ring round the city from every place near it.
  const ring = WD.roads.find(r => r.name === "N1");
  if (ring) for (const q of P) {
    const c = C(q); let best = null;
    for (let k = 0; k + 1 < ring.points.length; k++) {
      const [ax, az] = ring.points[k], [bx, bz] = ring.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
      const t = clamp(((c.x - ax) * vx + (c.z - az) * vz) / L, 0, 1), px = ax + vx * t, pz = az + vz * t, dd = Math.hypot(px - c.x, pz - c.z);
      if (!best || dd < best[2]) best = [px, pz, dd];
    }
    if (!best || best[2] > 150) continue;
    if (west(q) ? best[0] > RX0 - 4 : best[0] < RX1 + 4) continue;   // never across the river this way
    const e = exitToward(q, best[0], best[1]);
    const pts = e[2] === "x" ? [[e[0], e[1]], [best[0], e[1]]] : [[e[0], e[1]], [e[0], best[1]]];
    // Straight out to the ring if it lies square to that side, otherwise a dog-leg onto it.
    if (Math.abs(pts[1][0] - best[0]) > 1 || Math.abs(pts[1][1] - best[1]) > 1) pts.push([best[0], best[1]]);
    out.push({ name: q.name + " Ring Road", width: 9, points: pts, link: true });
    let near = null;
    for (const r of WD.roads) { if (r.link) continue; for (let k = 0; k + 1 < r.points.length; k++) {
      const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
      const t = clamp(((e[0] - ax) * vx + (e[1] - az) * vz) / L, 0, 1), px = ax + vx * t, pz = az + vz * t;
      if (px < q.x0 - 2 || px > q.x0 + q.w + 2 || pz < q.z0 - 2 || pz > q.z0 + q.d + 2) continue;
      const dd = Math.hypot(px - e[0], pz - e[1]); if (!near || dd < near[2]) near = [px, pz, dd]; } }
    if (near && near[2] > 2) out.push({ name: q.name + " Road", width: 8, points: [[e[0], e[1]], [near[0], near[1]]], link: true, place: q.id });
  }
  // No stretch of road with no length (it would have no direction to lay the road along).
  for (const r of out) r.points = r.points.filter((pt, i) => !i || Math.hypot(pt[0] - r.points[i - 1][0], pt[1] - r.points[i - 1][1]) > 0.5);
  WD.roads.push(...out.filter(r => r.points.length >= 2));
})();
const zoneOrigin = q => new THREE.Vector2(q.x0, q.z0);
const zoneCenter = q => new THREE.Vector2(q.x0 + q.w / 2, q.z0 + q.d / 2);
const Q = id => S.quadrants.find(q => q.id === id);
const MUD = -999;   // groundAt's answer for open mud

// Land height: flat inside each place, blending smoothly between places over 60 m.
const TH = { cell: GG ? 6 : 2, w: 0, h: 0, data: null };
// The map maker's land: mountains stand tall, hills roll, lakes and rivers sit low; every road and town
// block is levelled, and the rest is smoothed so the land rises and falls instead of stepping.
const GGH = GG ? (() => {
  // Real land: mountains climb the further in you go (up to about 90 m, with ridges and peaks), hills roll,
  // forest floor and dunes ripple. Towns, roads and railways sit level, and the land eases up from them.
  const C = 10, w = Math.ceil(WORLD_W / C) + 1, h = Math.ceil(WORLD_H / C) + 1, N = w * h, H = new Float32Array(N), flat = new Uint8Array(N), kind = new Array(N);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) kind[j * w + i] = GGR.at(Math.min(i * C, WORLD_W - 1), Math.min(j * C, WORLD_H - 1));
  const mark = (x0, z0, x1, z1) => { for (let j = Math.max(0, Math.floor(z0 / C)); j <= Math.min(h - 1, Math.ceil(z1 / C)); j++) for (let i = Math.max(0, Math.floor(x0 / C)); i <= Math.min(w - 1, Math.ceil(x1 / C)); i++) flat[j * w + i] = 1; };
  for (const t of GG.towns) for (const b of t.blocks) mark(b.x - 6, b.z - 6, b.x + b.w + 6, b.z + b.d + 6);
  for (const r of WD.roads.concat(GG.rails.filter(r => r.level === "ground").map(r => ({ width: 4, points: r.points })))) { const pad = r.width / 2 + 8; for (let k = 0; k + 1 < r.points.length; k++) { const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 4));
    for (let s = 0; s <= n; s++) { const x = ax + (bx - ax) * s / n, z = az + (bz - az) * s / n; mark(x - pad, z - pad, x + pad, z + pad); } } }
  // distance (in cells) to the nearest cell that isn't the same kind, and to the nearest level ground
  const dist = test => { const D = new Float32Array(N); for (let k = 0; k < N; k++) D[k] = test(k) ? 1e6 : 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; if (!D[k]) continue; let v = D[k]; if (i) v = Math.min(v, D[k - 1] + 1); if (j) v = Math.min(v, D[k - w] + 1); if (i && j) v = Math.min(v, D[k - w - 1] + 1.414); if (j && i < w - 1) v = Math.min(v, D[k - w + 1] + 1.414); D[k] = v; }
    for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) { const k = j * w + i; if (!D[k]) continue; let v = D[k]; if (i < w - 1) v = Math.min(v, D[k + 1] + 1); if (j < h - 1) v = Math.min(v, D[k + w] + 1); if (i < w - 1 && j < h - 1) v = Math.min(v, D[k + w + 1] + 1.414); if (j < h - 1 && i) v = Math.min(v, D[k + w - 1] + 1.414); D[k] = v; }
    return D; };
  const dM = dist(k => kind[k] === "m"), dH = dist(k => kind[k] === "m" || kind[k] === "h"), dF = dist(k => !flat[k]);
  const nz = (x, z) => Math.sin(x * 0.011 + Math.sin(z * 0.007) * 2) * Math.cos(z * 0.013 - x * 0.004) + 0.5 * Math.sin(x * 0.031 - z * 0.027) + 0.25 * Math.sin(x * 0.067 + z * 0.059);
  const ridge = (x, z) => 1 - Math.abs(Math.sin(x * 0.0083 + z * 0.0061 + Math.sin(x * 0.003) * 3));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, x = i * C, z = j * C, g = kind[k], n = nz(x, z);
    let y = 0;
    if (g === "m") y = 8 + Math.min(dM[k] * 4.2, 62) * (0.75 + 0.35 * ridge(x, z)) + n * 9;
    else if (g === "h") y = 3 + Math.min(dH[k] * 1.6, 15) + n * 3;
    else if (g === "f") y = 0.8 + n * 1.4;
    else if (g === "d") y = 0.8 + 1.4 * Math.sin(x * 0.045 + Math.sin(z * 0.02) * 2) * Math.sin(z * 0.03);
    else if (g === "w") y = -1.6;
    else y = n * 0.5;
    if (g !== "w") y = Math.max(0, y);
    H[k] = y;
  }
  for (let pass = 0; pass < 2; pass++) { const M = H.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; M[k] = (H[k] * 4 + H[k - 1] + H[k + 1] + H[k - w] + H[k + w]) / 8; } H.set(M); }
  // level where people live and drive, easing up over 80 m from there
  for (let k = 0; k < N; k++) { const t = Math.min(1, dF[k] / 8), e = t * t * (3 - 2 * t); H[k] *= e; }
  return { C, w, h, H, flat, kind };
})() : null;
function ggHeight(x, z) {
  const fx = clamp(x / GGH.C, 0, GGH.w - 1.001), fz = clamp(z / GGH.C, 0, GGH.h - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, D = GGH.H, W = GGH.w;
  return (D[j * W + i] * (1 - u) + D[j * W + i + 1] * u) * (1 - v) + (D[(j + 1) * W + i] * (1 - u) + D[(j + 1) * W + i + 1] * u) * v;
}
function terrainRaw(x, z) {
  if (GG) return ggHeight(x, z);
  let sw = 0, se = 0, mx = 0;
  for (const q of S.quadrants) {
    const dx = Math.max(0, q.x0 - x, x - q.x0 - q.w), dz = Math.max(0, q.z0 - z, z - q.z0 - q.d);
    if (dx === 0 && dz === 0) return q.elev;
    let w = 1 - Math.hypot(dx, dz) / 60; if (w <= 0) continue; w = w * w * (3 - 2 * w);
    sw += w; se += w * q.elev; if (w > mx) mx = w;
  }
  return se / (sw + 0.15 * (1 - mx) + 1e-6);
}
// Borders: every place is ringed by rocky ridges (sand dunes out east), so you come and go
// by its roads. Where the mud river runs past, the river is the border instead.
const RG = { data: null };
function ridgeRaw(x, z) {
  if (GG || inZoneRaw(x, z)) return 0;
  let h = 0;
  for (const q of S.quadrants) {
    const d = Math.hypot(Math.max(0, q.x0 - x, x - q.x0 - q.w), Math.max(0, q.z0 - z, z - q.z0 - q.d));
    if (d < 3 || d > 16) continue;
    const t = (d - 3) / 13, peak = 6.5 + 2.5 * Math.sin(x * 0.07 + z * 0.05) + 1.5 * Math.sin(x * 0.19 - z * 0.13);
    h = Math.max(h, peak * Math.pow(Math.sin(Math.PI * t), 0.6));
  }
  if (!h) return 0;
  // Gaps where the roads come through, and none along the river.
  const r = roadDistRaw(x, z), gate = clamp((r.d - r.half - 3) / 6, 0, 1);
  let river = 1e9; for (const [x0, z0, x1, z1] of WD.river) river = Math.min(river, Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, z0 - z, z - z1)));
  const bank = clamp((river - 14) / 10, 0, 1);
  return h * gate * gate * (3 - 2 * gate) * bank;
}
const inZoneRaw = (x, z) => S.quadrants.some(q => x >= q.x0 && x <= q.x0 + q.w && z >= q.z0 && z <= q.z0 + q.d);
function roadDistRaw(x, z) {
  let best = 1e9, half = 0;
  for (const r of WD.roads) for (let k = 0; k + 1 < r.points.length; k++) {
    const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1];
    const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / L, 0, 1);
    const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
    if (d - r.width / 2 < best - half) { best = d; half = r.width / 2; }
  }
  return { d: best, half };
}
(function bakeTerrain() {
  TH.w = Math.ceil(WORLD_W / TH.cell) + 2; TH.h = Math.ceil(WORLD_H / TH.cell) + 2;
  TH.data = new Float32Array(TH.w * TH.h); RG.data = new Float32Array(TH.w * TH.h);
  for (let j = 0; j < TH.h; j++) for (let i = 0; i < TH.w; i++) {
    const x = i * TH.cell, z = j * TH.cell, rg = ridgeRaw(x, z);
    RG.data[j * TH.w + i] = rg; TH.data[j * TH.w + i] = terrainRaw(x, z) + rg;
  }
})();
// How high the border ridge rises here (0 off the ridges).
function ridgeAt(x, z) {
  const fx = clamp(x / TH.cell, 0, TH.w - 1.001), fz = clamp(z / TH.cell, 0, TH.h - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, D = RG.data, W = TH.w;
  return (D[j * W + i] * (1 - u) + D[j * W + i + 1] * u) * (1 - v) + (D[(j + 1) * W + i] * (1 - u) + D[(j + 1) * W + i + 1] * u) * v;
}
const RIDGE = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, top: 999, base: 0, walk: false, ridge: true, mats: [] };
function terrainAt(x, z) {
  for (const q of S.quadrants) if (x >= q.x0 && x <= q.x0 + q.w && z >= q.z0 && z <= q.z0 + q.d) return q.elev;
  const fx = clamp(x / TH.cell, 0, TH.w - 1.001), fz = clamp(z / TH.cell, 0, TH.h - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, D = TH.data, W = TH.w;
  return (D[j * W + i] * (1 - u) + D[j * W + i + 1] * u) * (1 - v) + (D[(j + 1) * W + i] * (1 - u) + D[(j + 1) * W + i + 1] * u) * v;
}
const roadDist = roadDistRaw;
const onRoad = (x, z, pad = 0) => { const r = roadDist(x, z); return r.d < r.half + pad; };
const onRiver = (x, z, pad = 0) => GG ? [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, b]) => GGR.at(x + a, z + b) === "w" && ggHeight(x + a, z + b) < -0.6) : WD.river.some(([x0, z0, x1, z1]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad);
const inZone = (x, z, pad = 0) => S.quadrants.find(q => x > q.x0 - pad && x < q.x0 + q.w + pad && z > q.z0 - pad && z < q.z0 + q.d + pad) || null;

/* ---------- loading ---------- */
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const buffers = {};
function fetchBuffer(url) {
  if (!buffers[url]) buffers[url] = fetch(url).then(r => { if (!r.ok) throw new Error(url + " " + r.status); return r.arrayBuffer(); });
  return buffers[url];
}
// On a phone every picture on a model is drawn at no more than 512 pixels: a quarter of the
// graphics memory, which is what stops iPhones from closing the page, and less heat.
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// iPhones get less again: pictures at 256, and only the colour picture on each model (no bump,
// shine or metal maps), so the whole city fits in the memory Safari gives a page.
const TEX_MAX = iOS ? 256 : phone ? 512 : 0;
const shrunk = new WeakSet();
function shrinkTextures(root) {
  if (!TEX_MAX) return;
  root.traverse(o => {
    if (!o.isMesh) return;
    if (iOS) for (const mat of Array.isArray(o.material) ? o.material : [o.material]) for (const k of ["normalMap", "roughnessMap", "metalnessMap", "aoMap"]) if (mat && mat[k]) { const t = mat[k]; mat[k] = null; if (t.image && t.image.close) t.image.close(); t.dispose(); mat.needsUpdate = true; }
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap"]) {
      const t = mat && mat[k], img = t && t.image; if (!img || shrunk.has(t)) continue;
      const w = img.width || 0, h = img.height || 0; if (Math.max(w, h) <= TEX_MAX) { shrunk.add(t); continue; }
      const sc = TEX_MAX / Math.max(w, h), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
      try { c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); t.image = c; t.needsUpdate = true; if (img.close) img.close(); } catch (e) { /* keep it as it is */ }
      shrunk.add(t);
    }
  });
}
// On an iPhone models are built one at a time, so the memory each one needs while it's being
// unpacked is never needed for many at once.
let glbQueue = Promise.resolve();
// Meshy's bump pictures are strong: at full strength every wall, car and jacket looks ridged and blotchy like
// moulded plastic. Every model is loaded with its bumps turned well down.
// Models keep the finish they were made with: their own bumps, shine and roughness, as in Meshy's viewer.
function softBumps(g) { return g; }
async function loadGLB(url) {
  if (iOS) { const run = glbQueue.then(() => loadGLB1(url)).then(softBumps); glbQueue = run.catch(() => null); return run; }
  return loadGLB1(url).then(softBumps);
}
async function loadGLB1(url) {
  const buf = await fetchBuffer(url);
  const g = await loader.parseAsync(buf.slice(0), new URL(url, location.href).href);
  shrinkTextures(g.scene);
  if (phone) delete buffers[url];   // the file itself isn't needed again once it's built
  return g;
}
const staticCache = {};
// G.I.L.L.'s own pieces (from the F.I.L.L. kit) live with the game; the rest come from Feelz Run.
const OWN_MODELS = new Set(["x-dash-modern", "x-dash-classic", "x-dash-van", "x-dash-bakkie", "x-seat-front", "x-seat-bench", "x-door", "v-plane", "v-heli", "x-cockpit-plane", "x-cockpit-heli", "v-polo", "w-berrybush", "firestation", "safetystation", "library", "apartments", "shopstrip", "hospital", "watertower", "studio", "radiostation", "gym", "x-tunnel", "x-cave", "x-cliff", "x-hill", "x-roadbridge", "x-railbridge", "x-station", "x-train", "ghosthouse", "x-stairs", "mk-board", "w-hen", "w-beehive", "w-mushrooms", "w-log", "w-boulders", "int-kitchen", "int-bathroom", "int-bookshelf", "int-lamp", "int-plant", "int-rug", "int-shopcounter", "int-grocershelf", "int-barcounter", "int-pooltable", "int-arcade", "int-djbooth", "int-studiodesk", "v-quantum", "v-kombi", "v-golf", "v-jetta", "v-citi", "v-corolla", "phoneshop", "shisanyama", "churchhall", "hostelblock", "mall", "rankbig", "ranksmall", "fence2", "substation", "signpost", "mieliestand", "hawker", "atm", "aloe", "parkbench", "tap", "streetlight", "junglegym", "bleacher", "goal", "fridge", "couchset", "doublebed", "kitchentable", "desk", "shebeen", "tuckshop", "barbershop", "wendy", "rdp2", "clinic", "school", "hall", "carwash", "office", "trainstation", "braai", "palisade", "trafficlight", "wheeliebin", "trolley", "fruitcart", "canopy", "bunkbed", "wardrobe", "tvunit", "v-bakkie", "v-bus", "v-scooter", "dt-large", "dt-medium", "dt-small", "d-cactus", "d-cactus2", "d-aloe", "d-aloe2", "d-succulent", "d-acacia", "d-baobab", "d-tumbleweed", "d-grasstuft", "d-deadtree", "d-bush", "d-springbok", "d-gemsbok", "d-ostrich", "d-jackal", "d-hyena", "d-camel", "d-tortoise", "d-lizard", "d-scorpion", "d-snake", "d-vulture", "stall", "booth", "billboard", "container", "carriage", "hedge", "mast", "turnstile", "valve", "filter", "shrine", "cage", "scanner", "glass",
  "mc-b3", "uc-b5", "de-b2", "generator", "handcart", "washline", "chimney", "vent", "hauler", "shuttle", "skiff", "conveyor", "fountain", "firepit", "rocks",
  "commtower", "lockup", "shelter", "station", "elevator", "skydeck", "tenement2", "hostel2",
  "k-corner", "k-pillar", "k-wall", "k-win-open", "k-win-closed", "k-win-half", "k-roof-flat", "k-roof-gentle", "k-roof-steep", "k-switchback", "k-walkway", "k-lift", "k-washpost",
  "obelisk", "climbtower", "checkpoint", "veilheart",
  "pump", "lampfall", "trafficfall", "carwreck", "cat", "cat2", "busstop", "watertank", "produce", "dish", "phonebox", "barrels", "planter",
  "matchbox", "rdp", "spaza", "taxi", "towers", "union", "lukasrand", "mallgate", "tuscan", "jacaranda", "warehouse", "flats", "taxirank", "filling", "townhouse", "cafe", "church", "v-quantum", "v-kombi", "v-golf", "v-jetta", "v-citi", "v-corolla", "lc-flats", "lc-tavern", "lc-hostel", "lc-rows", "mc-apt5", "mc-deco"]);
// Made for the real places in Meshy: they keep their own colours (no district tint).
/* House paint: the walls take the colour, by the way they face. Anything upright and lit enough
   (plaster, brick, wood) is painted, keeping its texture's shading; roofs, the ground and dark
   window glass stay as they are. */
// The colours a street of houses is painted in, the way township streets are: bright and every one different.
const HOUSE_COLOURS = ["#f4efe6", "#f2d16b", "#f5a623", "#ef6f3c", "#e0474c", "#e94f8b", "#b06ad9", "#6c63ff", "#3a86ff", "#2fb7e8", "#2fb7a8", "#57c26a", "#a3c94f", "#c9a27a"];
// Homes people paint. A house someone painted keeps its colour (kept on this device by where it stands).
const PAINTABLE = new Set(["phoneshop", "shisanyama", "rdp2", "wendy", "shebeen", "tuckshop", "matchbox", "rdp", "spaza", "townhouse", "tuscan", "lc-rows", "lc-tavern"]);
const HOUSE_PAINT = (() => { try { return JSON.parse(localStorage.getItem("gill.housepaint") || "{}"); } catch (e) { return {}; } })();
const paintKey = (x, z) => Math.round(x) + "," + Math.round(z);
function housePaintFor(name, x, z) {
  const k = paintKey(x, z);
  if (k in FRIEND_PAINT) return FRIEND_PAINT[k] || null;
  if (k in HOUSE_PAINT) return HOUSE_PAINT[k] || null;
  // the map maker gave each house a look different from its neighbours: 0 as built, 1 to 5 a colour
  if (typeof GG_LOOK !== "undefined" && GG_LOOK.has(k)) { const l = GG_LOOK.get(k); return l ? HOUSE_COLOURS[(l * 3 + (name.length % 3)) % HOUSE_COLOURS.length] : null; }
  const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  return h < 0.3 ? null : HOUSE_COLOURS[Math.floor(h * 9973) % HOUSE_COLOURS.length];   // some stay as built
}
// Houses friends in the room painted: shown while you play together, never saved on this device.
const FRIEND_PAINT = {};
// Paint a house that's already standing (or strip it back with null), and remember it. A friend's
// paint (mine = false) shows the same but stays theirs.
function repaintBuilding(blk, colour, mine = true) {
  if (!blk || !blk.mesh) return;
  if (mine) { HOUSE_PAINT[blk.paintKey] = colour || ""; delete FRIEND_PAINT[blk.paintKey]; try { localStorage.setItem("gill.housepaint", JSON.stringify(HOUSE_PAINT)); } catch (e) {} }
  else FRIEND_PAINT[blk.paintKey] = colour || "";
  blk.mesh.traverse(o => {
    if (!o.isMesh) return;
    const base = o.userData.unpainted || o.material, i = blk.mats.indexOf(o.material);
    const next = colour ? paintMaterial(base, colour) : base;
    if (i >= 0) { next.transparent = o.material.transparent; next.opacity = o.material.opacity; blk.mats[i] = next; }
    o.material = next;
  });
}
function paintMaterial(mat, colour) {
  const m = mat.clone();
  const u = { uPaint: { value: new THREE.Color(colour) } };
  m.userData.paint = u;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = "uniform vec3 uPaint;\n" + sh.fragmentShader.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      {
        vec3 pW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
        float pL = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float pMx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), pMn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float pSat = (pMx - pMn) / max(pMx, 0.001);
        float pWall = 1.0 - smoothstep(0.32, 0.5, abs(pW.y));
        float pK = pWall * smoothstep(0.05, 0.14, pL) * (1.0 - smoothstep(0.75, 0.95, pSat));
        diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * (0.5 + 0.9 * pL), pK * 0.92);
      }`);
  };
  m.customProgramCacheKey = () => "gill-paint";
  return m;
}

const OWN_LOOK = new Set(["phoneshop", "shisanyama", "churchhall", "hostelblock", "mall", "rankbig", "ranksmall", "fence2", "substation", "signpost", "mieliestand", "hawker", "atm", "aloe", "parkbench", "tap", "streetlight", "junglegym", "bleacher", "goal", "fridge", "couchset", "doublebed", "kitchentable", "desk", "shebeen", "tuckshop", "barbershop", "wendy", "rdp2", "clinic", "school", "hall", "carwash", "office", "trainstation", "braai", "palisade", "trafficlight", "wheeliebin", "trolley", "fruitcart", "canopy", "bunkbed", "wardrobe", "tvunit", "v-bakkie", "v-bus", "v-scooter", "matchbox", "rdp", "spaza", "taxi", "towers", "union", "lukasrand", "mallgate", "tuscan", "jacaranda", "warehouse", "station", "flats", "taxirank", "filling", "townhouse", "cafe", "church", "v-quantum", "v-kombi", "v-golf", "v-jetta", "v-citi", "v-corolla", "lc-flats", "lc-tavern", "lc-hostel", "lc-rows", "mc-apt5", "mc-deco"]);
function staticModel(name) {
  if (!staticCache[name]) staticCache[name] = loadGLB((OWN_MODELS.has(name) ? "models/world/" : MODELS + "world/") + name + ".glb").then(g => {
    // Sharper walls at an angle, less shimmer: anisotropic filtering on every texture.
    const an = Math.min(phone ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
    g.scene.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap"]) if (m[k] && m[k].anisotropy !== an) { m[k].anisotropy = an; m[k].needsUpdate = true; } });
    dressAds(name, g.scene);   // billboards and bus shelters carry ads
    return g.scene;
  }).catch(() => null);
  return staticCache[name];
}

/* ---------- renderer and scene ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: !phone, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = !iOS;   // iPhones: no shadows, so the page stays within the memory Safari allows
renderer.shadowMap.type = phone ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
$("stage").appendChild(renderer.domElement);
// If the phone runs short of graphics memory and drops the picture, let it come back by itself.
renderer.domElement.addEventListener("webglcontextlost", e => { e.preventDefault(); console.warn("[gill] graphics lost, waiting for them to come back"); }, false);
renderer.domElement.addEventListener("webglcontextrestored", () => console.warn("[gill] graphics back"), false);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15121c);
scene.fog = new THREE.Fog(0x15121c, 28, 70);
try {
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
} catch (e) { /* lights only */ }

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.9, GG ? 1150 : 520);   // near at 0.9 m: sharper depth, so surfaces don't flicker
const CAM_OFFSET = new THREE.Vector3(0, 11.5, 8.5);

const hemi = new THREE.HemisphereLight(0xb9c8ff, 0x3a2a1c, 0.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd9a8, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
const SH = phone ? 34 : 46;
Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 260 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight(0x7fb8ff, 0.8);
rim.position.set(-30, 25, -40);
scene.add(rim);

addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

/* ---------- ground and streets ---------- */
// Paving and asphalt, drawn once on a canvas and tiled, so the ground reads as a street rather than a flat colour.
// The ground of each Feelz Run district, painted once on a canvas and tiled.
//   asphalt  the streets        lc dusty dirt and broken asphalt   mc concrete slabs
//   uc polished stone tiles     rc grass and garden paving          de wind-rippled sand
function groundTexture(kind) {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d");
  const r = rng(kind.length * 977 + kind.charCodeAt(0));
  const base = { land: "#e6e2da", asphalt: "#3a3a3e", lc: "#a97a58", mc: "#8e9094", uc: "#9c9488", rc: "#4f6a3a", de: "#d6b27a", sandroad: "#c9a46e" }[kind] || "#8a8a8a";
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  const speck = (n, a, sz) => { for (let i = 0; i < n; i++) { const v = r() > 0.5; g.fillStyle = `rgba(${v ? 255 : 0},${v ? 255 : 0},${v ? 255 : 0},${r() * a})`; g.fillRect(r() * 256, r() * 256, 1 + r() * sz, 1 + r() * sz); } };
  const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  if (kind === "asphalt") speck(2600, 0.08, 3);
  else if (kind === "land") {
    // Fine dry earth: soft, wide shading and tiny grit, so nothing on the ground reads bigger than a pebble.
    speck(14000, 0.08, 0.6);   // fine grit only: anything bigger repeats every tile and shows as squares
  }
  else if (kind === "lc") {
    // Packed township dirt: soft darker wear, fine grit and a few hairline cracks.
    speck(16000, 0.1, 0.6);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${r() > 0.5 ? "190,170,140" : "40,32,24"},${0.25 + r() * 0.3})`; g.fillRect(r() * 256, r() * 256, 1, 1); }
    g.strokeStyle = "rgba(20,16,12,.25)"; g.lineWidth = 0.6;
    for (let i = 0; i < 4; i++) { let x = r() * 256, y = r() * 256; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); } g.stroke(); }
  } else if (kind === "mc") {
    // Big concrete slabs with joints and stains.
    speck(2200, 0.07, 3);
    for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(60,60,64,${0.08 + r() * 0.1})`; g.beginPath(); g.ellipse(r() * 256, r() * 256, 20 + r() * 30, 14 + r() * 20, r() * 3, 0, 7); g.fill(); }
    g.strokeStyle = "rgba(40,40,44,.55)"; g.lineWidth = 2;
    for (let y = 0; y <= 256; y += 128) line(0, y, 256, y);
    for (let x = 0; x <= 256; x += 128) line(x, 0, x, 256);
  } else if (kind === "uc") {
    // Polished stone tiles with fine joints and a soft sheen.
    speck(900, 0.05, 2);
    for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) { g.fillStyle = `rgba(255,255,255,${r() * 0.07})`; g.fillRect(x + 1, y + 1, 62, 62); }
    g.strokeStyle = "rgba(90,80,70,.45)"; g.lineWidth = 1;
    for (let y = 0; y <= 256; y += 64) line(0, y, 256, y);
    for (let x = 0; x <= 256; x += 64) line(x, 0, x, 256);
  } else if (kind === "rc") {
    // Grass, with worn garden paving stones through it.
    for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${60 + r() * 60},${90 + r() * 70},${40 + r() * 30},.5)`; g.fillRect(r() * 256, r() * 256, 1, 2 + r() * 3); }
    for (let i = 0; i < 10; i++) { const x = 40 + (i % 5) * 44 + r() * 8, y = i < 5 ? 110 : 150; g.fillStyle = "rgba(170,160,140,.9)"; g.beginPath(); g.ellipse(x, y + r() * 8, 16, 11, r(), 0, 7); g.fill(); }
  } else if (kind === "de" || kind === "sandroad") {
    // Sand, rippled by the wind.
    speck(2500, 0.08, 2);
    g.strokeStyle = "rgba(150,110,60,.35)"; g.lineWidth = 2;
    for (let y = 8; y < 256; y += 14) { g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x / 24 + y) * 4); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const districtOf = q => q.district || "mc";
// Buildings by district, from the Feelz Run kits.
const DISTRICT_BUILDINGS = {
  // The Lower City is face brick and plaster, the way Soweto and Alex look: its own flats, taverns,
  // hostels and rows of houses, drawn from photographs of the real thing.
  lc: ["lc-flats", "lc-tavern", "lc-hostel", "lc-rows", "kodas-building", "lc-flats", "lc-rows", "tenement2", "hostel2", "shebeen", "tuckshop", "barbershop", "rdp2", "shisanyama", "phoneshop", "hostelblock"],
  mc: ["mc-apt5", "mc-deco", "mc-b3", "mc-apt5", "mc-b2", "mc-b4", "mc-deco", "station", "lockup", "clinic", "school", "hall", "carwash", "trainstation", "churchhall", "mall"],
  uc: ["uc-b1", "uc-b2", "uc-b3", "uc-b4", "uc-b5", "skydeck", "office", "office"],
  rc: ["rc-b1", "rc-b3", "rc-b4", "rc-b5", "uc-b5"],
  de: ["de-b1", "de-b2", "de-b3", "de-b4", "shelter"]
};
const pads = {};   // place id -> its ground material (lit up when it is part of the mission)
const DCOLOUR = { lc: 0x8c7556, mc: 0x8d9096, uc: 0x9a90a6, rc: 0x6f8a58, de: 0xcfb07a };
const lamps = [];  // street lamps: lit at night
const lampBulbMat = new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xffb04a, emissiveIntensity: 0.2 });
function ribbon(points, width, y, mat, step = 3) {
  // A strip laid over the land along a path of points.
  const pos = [], uv = [], idx = [];
  let run = 0;
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1];
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / step));
    if (L < 1e-6) continue;
    const nx = -(bz - az) / L, nz = (bx - ax) / L;
    for (let s = 0; s <= n; s++) {
      if (k > 0 && s === 0 && pos.length) continue;
      const t = s / n, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
      for (const side of [-1, 1]) {
        const px = cx + nx * width / 2 * side, pz = cz + nz * width / 2 * side;
        pos.push(px, terrainAt(px, pz) + y, pz);
        uv.push(side < 0 ? 0 : 1, (run + L * t) / width);
      }
    }
    run += L;
  }
  const rows = pos.length / 6;
  // Wind the triangles so they face up whichever way the strip runs.
  const P = i => [pos[i * 3], pos[i * 3 + 2]];
  const [ax0, az0] = P(0), [bx0, bz0] = P(2), [cx0, cz0] = P(1);
  const up = (bz0 - az0) * (cx0 - ax0) - (bx0 - ax0) * (cz0 - az0) > 0;
  for (let r = 0; r + 1 < rows; r++) { const a = r * 2; if (up) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
  return m;
}
// Photo textures (ambientCG, free to use): colour, bumps and shine for real sand and mud.
const texLoader = new THREE.TextureLoader();
function photoTex(name) {
  const load = (suf, srgb) => { const t = texLoader.load(`textures/${name}_${suf}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: load("color", true), normalMap: load("normal", false), roughnessMap: load("rough", false) };
}
const GG_FOREST = new THREE.Color(0x3f5a2e), GG_MUD = new THREE.Color(0x6a5a44), GG_ROCK = new THREE.Color(0x5e5850), GG_PEAK = new THREE.Color(0x8a847a);
const SAND = photoTex("sand"), MUDTEX = photoTex("mud"), WETMUD = photoTex("wetmud");
function buildGround() {
  // The land: one sheet that rises and falls with the places on it.
  const pad = 120, W = WORLD_W + pad * 2, H = WORLD_H + pad * 2, sx = Math.round(W / (GG ? 14 : 4)), sz = Math.round(H / (GG ? 14 : 4));
  const geo = new THREE.PlaneGeometry(W, H, sx, sz); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, col = [], sandy = [];
  // Open land is dry grass; ridges are grey rock, pale at the top; sand dunes out east.
  const cGrass = new THREE.Color(0x8a9455), cDry = new THREE.Color(0xa99a6a), cSand = new THREE.Color(0xe2c58a), cRock = new THREE.Color(0x8f8a83), cPeak = new THREE.Color(0xc9c4bb), cDune = new THREE.Color(0xe8cc90), tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + WORLD_W / 2, z = p.getZ(i) + WORLD_H / 2;
    p.setY(i, terrainAt(clamp(x, 0, WORLD_W), clamp(z, 0, WORLD_H)) - 0.05);
    if (GG) {
      const g = GGR.at(clamp(x, 0, WORLD_W - 1), clamp(z, 0, WORLD_H - 1)), y = p.getY(i);
      tmp.copy(cGrass).lerp(cDry, 0.5 + 0.5 * Math.sin(x * 0.013 + z * 0.021));
      if (g === "f") tmp.lerp(GG_FOREST, 0.7); else if (g === "d") tmp.copy(cSand); else if (g === "w") tmp.copy(GG_MUD);
      if (g === "m" || y > 14) tmp.lerp(GG_ROCK, clamp((y - 10) / 26, 0, 0.85)); if (y > 58) tmp.lerp(GG_PEAK, clamp((y - 58) / 20, 0, 0.5));
      col.push(tmp.r, tmp.g, tmp.b); sandy.push(g === "d" ? 1 : 0); continue;
    }
    // Colour by the nearest place's district; sand out past the East Gate.
    let best = null, bd = 1e9;
    for (const q of S.quadrants) { const d = Math.hypot(Math.max(0, q.x0 - x, x - q.x0 - q.w), Math.max(0, q.z0 - z, z - q.z0 - q.d)); if (d < bd) { bd = d; best = q; } }
    tmp.copy(cGrass).lerp(cDry, 0.5 + 0.5 * Math.sin(x * 0.013 + z * 0.021));
    if (best.district === "de" || x > 740) tmp.lerp(cSand, clamp((x - 700) / 120, 0, 1));
    const rg = ridgeAt(clamp(x, 0, WORLD_W), clamp(z, 0, WORLD_H));
    const desert = best.district === "de" || x > 740;
    if (rg > 0.3) { tmp.lerp(desert ? cDune : cRock, clamp(rg / 2.5, 0, 1)); if (!desert && rg > 4.5) tmp.lerp(cPeak, clamp((rg - 4.5) / 4, 0, 0.8)); }
    col.push(tmp.r, tmp.g, tmp.b);
    // This is a desert city: open land is sand. Only near the green districts does it turn to grass.
    const green = (best.district === "rc" || best.district === "uc") ? clamp(1 - bd / 40, 0, 1) : 0;
    sandy.push(desert ? 1 : 1 - green);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute("sandy", new THREE.Float32BufferAttribute(sandy, 1)); geo.computeVertexNormals();
  const dirt = groundTexture("land"); dirt.repeat.set(W / 8, H / 8);
  // Pushed back a touch in the depth test, so roads and paving laid on it always win, near or far.
  const landMat = new THREE.MeshStandardMaterial({ map: dirt, vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
  // Out east the land turns to real photographed sand, blended in where the desert begins.
  landMat.onBeforeCompile = sh => {
    sh.uniforms.sandMap = { value: SAND.map };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float sandy;\nvarying float vSandy;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvSandy = sandy;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D sandMap;\nvarying float vSandy;")
      .replace("#include <color_fragment>", "#include <color_fragment>\nif (vSandy > 0.001) { vec3 sandC = pow(mix(texture2D(sandMap, vMapUv * 12.0).rgb, texture2D(sandMap, vec2(vMapUv.y, -vMapUv.x) * 4.1).rgb, 0.35), vec3(2.2)) * vec3(1.0, 0.8, 0.66); diffuseColor.rgb = mix(diffuseColor.rgb, sandC, vSandy); }");
  };
  const land = new THREE.Mesh(geo, landMat);
  window.GILL_LAND = { geo };   // so digging can reshape it
  land.position.set(WORLD_W / 2, 0, WORLD_H / 2); land.receiveShadow = true; scene.add(land);
  // Each place has its own paving, flat at its height.
  for (const q of S.quadrants) {
    const kind = districtOf(q), st = kind === "de" ? photoTex("sand") : null, paving = st ? st.map : groundTexture(kind);
    const tileM = { lc: 8, mc: 8, uc: 5, rc: 9, de: 0.7 }[kind] || 6;   // the photo sand ripples, at their real size
    paving.repeat.set(q.w / tileM, q.d / tileM);
    const tint = (kind === "de" ? new THREE.Color(0xf0c8a8) : new THREE.Color(0xffffff)).multiplyScalar(kind === "uc" ? 0.78 : kind === "de" ? 0.9 : 0.95);
    const mat = kind === "de"
      ? new THREE.MeshStandardMaterial({ color: tint, map: paving, normalMap: st.normalMap, roughnessMap: st.roughnessMap, roughness: 1, emissive: 0x000000, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 1.5 })
      : new THREE.MeshStandardMaterial({ color: tint, map: paving, roughness: 0.85, emissive: 0x000000, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 1.5 });
    if (st) { st.normalMap.repeat.copy(paving.repeat); st.roughnessMap.repeat.copy(paving.repeat); }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(q.w, q.d), mat);
    m.rotation.x = -Math.PI / 2; m.position.set(q.x0 + q.w / 2, q.elev + 0.02, q.z0 + q.d / 2); m.receiveShadow = true;
    scene.add(m);
    pads[q.id] = { mat, base: tint.clone() };
  }
  // Roads, with a dashed centre line.
  const asphalt = groundTexture("asphalt"); asphalt.repeat.set(1, 1);
  // Roads are worn tar with concrete kerbs, the same as any Joburg street.
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x8a8a8e, map: asphalt, roughness: 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  window.GILL_GROUND = { roadMat };   // the weather wets it
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0xa8a39c, map: SAND.map, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });   // under the road (-4), so far off the road still wins
  const dash = (() => { const c = document.createElement("canvas"); c.width = 8; c.height = 64; const g = c.getContext("2d"); g.fillStyle = "#f2d27a"; g.fillRect(2, 0, 4, 34); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const dashMat = new THREE.MeshBasicMaterial({ map: dash, transparent: true, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9, depthWrite: false });
  for (const r of WD.roads) {
    // Laid right on the land, so feet stand on the road, not in it.
    ribbon(r.points, r.width + 1.2, 0.03, kerbMat);
    ribbon(r.points, r.width, 0.05, roadMat);
    const dm = ribbon(r.points, 0.25, 0.07, dashMat, 3); dm.receiveShadow = false;
    dm.geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = v * 0.25 / 6; });
  }
  // Boulders along the rocky ridges, so the borders read as mountains.
  const rockGeo = new THREE.DodecahedronGeometry(1, 0), rockMat = new THREE.MeshStandardMaterial({ color: GG ? 0x77706a : 0xc09a6c, roughness: 1, flatShading: true });   // sandstone
  const spots = [], rr = rng(31337);
  for (let z = 4; z < WORLD_H; z += 6) for (let x = 4; x < WORLD_W; x += 6) {
    const jx = x + (rr() - 0.5) * 5, jz = z + (rr() - 0.5) * 5, h = ridgeAt(jx, jz);
    if (GG) { if (x % 12 < 6 && z % 12 < 6 && GGR.at(jx, jz) === "m" && rr() < 0.25 && spots.length < 2500) spots.push([jx, jz, 4]); continue; }
    if (h > 3.5 && jx < 740 && rr() < 0.3) spots.push([jx, jz, h]);
  }
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, spots.length), M = new THREE.Matrix4(), Qr = new THREE.Quaternion(), E = new THREE.Euler(), Sv = new THREE.Vector3(), Pv = new THREE.Vector3();
  spots.forEach(([x, z, h], i) => {
    const k = 1.2 + rr() * 2.2 + h * 0.15;
    Sv.set(k * (0.8 + rr() * 0.6), k * (0.6 + rr() * 0.6), k * (0.8 + rr() * 0.6)); E.set(rr() * 3, rr() * 3, rr() * 3); Qr.setFromEuler(E);
    Pv.set(x, terrainAt(x, z) - k * 0.25, z); M.compose(Pv, Qr, Sv); rocks.setMatrixAt(i, M);
    CAM_ROCKS.push({ x, z, y: terrainAt(x, z) - k * 0.25, r: k * 1.05 });   // the camera keeps out of them
  });
  rocks.castShadow = true; rocks.receiveShadow = true; scene.add(rocks);
  // Lamps along every road, lit at night.
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1f, metalness: 0.6, roughness: 0.4 });
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 4.2, 8), bulbGeo = new THREE.SphereGeometry(0.24, 10, 8);
  for (const r of WD.roads) for (let k = 0; k + 1 < r.points.length; k++) {
    const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], L = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / L, nz = (bx - ax) / L;
    if (GG && !r.town) break;
    for (let s = 14, side = 1; s < L - 4; s += GG ? 28 : 30, side = -side) {   // a lamp every 28 m, sides taking turns
      const px = ax + (bx - ax) * s / L + nx * (r.width / 2 + 1.2) * side, pz = az + (bz - az) * s / L + nz * (r.width / 2 + 1.2) * side;
      if (onRiver(px, pz, 1) || ridgeAt(px, pz) > 0.3) continue;
      const y = terrainAt(px, pz);
      const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.set(px, y + 2.1, pz); pole.castShadow = true;
      const bulb = new THREE.Mesh(bulbGeo, lampBulbMat); bulb.position.set(px, y + 4.3, pz);
      scene.add(pole, bulb); lamps.push({ x: px, y: y + 4.3, z: pz });
    }
  }
}

/* ---------- buildings (static, with collision boxes) ----------
   Every solid thing is a box with a floor (`base`) and a `top`. They are kept in a
   grid of 8 m cells so a lookup only checks what is nearby. */
const BCELL = 8, bgrid = new Map();
let bstamp = 1;
const bkey = (i, j) => (i + 1000) * 4096 + (j + 1000);
function bindex(b) {
  if (b.base === undefined) b.base = terrainAt((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2);
  b._k = [];
  for (let i = Math.floor(b.minX / BCELL); i <= Math.floor(b.maxX / BCELL); i++)
    for (let j = Math.floor(b.minZ / BCELL); j <= Math.floor(b.maxZ / BCELL); j++) {
      const k = bkey(i, j); let c = bgrid.get(k); if (!c) bgrid.set(k, c = []); c.push(b); b._k.push(k);
    }
}
function bunindex(b) {
  for (const k of b._k || []) { const c = bgrid.get(k); if (!c) continue; const i = c.indexOf(b); if (i >= 0) c.splice(i, 1); }
  b._k = [];
}
class BlockList extends Array {
  static get [Symbol.species]() { return Array; }
  push(...bs) { for (const b of bs) bindex(b); return super.push(...bs); }
  splice(start, n, ...add) { const out = super.splice(start, n, ...add); for (const b of out) bunindex(b); for (const b of add) bindex(b); return out; }
}
const blockers = new BlockList();
// Everything whose box overlaps the rectangle.
function inBox(minX, minZ, maxX, maxZ) {
  const out = [], s = ++bstamp;
  for (let i = Math.floor(minX / BCELL); i <= Math.floor(maxX / BCELL); i++)
    for (let j = Math.floor(minZ / BCELL); j <= Math.floor(maxZ / BCELL); j++) {
      const c = bgrid.get(bkey(i, j)); if (!c) continue;
      for (const b of c) if (b._s !== s) { b._s = s; out.push(b); }
    }
  return out;
}
const nearBlocks = (x, z, r) => inBox(x - r, z - r, x + r, z + r);

// Square to the streets only, so a building's collision box is its real footprint.
// `maxFoot` caps how wide it can be. It sits on the land at its lowest corner.
const BUILDING_TINT = { lc: 0xc9a07a, mc: 0xa9a7a2, uc: 0xe2dccd, rc: 0x9fb08a, de: 0xe0c08a };
const tmpTint = new THREE.Color();
// Buildings out past the fog are hidden, so the whole city costs only what's near.
const FAR_CULL = [];
const PARKED = [];   // where the hover cars stand parked
const HOME_MODELS = new Set(["matchbox", "rdp", "spaza", "rdp2", "wendy"]);
// Move a spot to the nearest place where nothing of it lies on a road (rings out to 70 metres).
function clearOfRoads(b, r, maxD = 70, shrink = true, fits = () => true) {
  if (!onRoad(b.x, b.z, r)) return true;
  for (let d = 2; d <= maxD; d += 2) for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2, x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
    if (!onRoad(x, z, r) && !onRiver(x, z, r) && fits(x, z, r)) { b.x = x; b.z = z; return true; }
  }
  if (!shrink) return false;
  // No room that big here: shrink it to fit the block it's on.
  for (let s = 0.9; s > 0.45; s -= 0.1) if (!onRoad(b.x, b.z, r * s)) { b.foot *= s; b.h *= s; return true; }
  return false;
}
// Real heights for the buildings that have a set number of floors, so a two storey tavern
// never comes out the size of an office block when a street asks for something tall.
const NATURAL_H = { firestation: 8, safetystation: 6, library: 8, apartments: 16, shopstrip: 5, hospital: 12, watertower: 16, studio: 6, radiostation: 10, gym: 7, ghosthouse: 11, phoneshop: 3.2, shisanyama: 5, churchhall: 8.5, hostelblock: 7, mall: 12, rankbig: 5.5, ranksmall: 4, shebeen: 4.6, tuckshop: 3.5, barbershop: 3.4, wendy: 2.9, rdp2: 6.8, clinic: 5.2, school: 5.6, hall: 7, carwash: 5, office: 42, trainstation: 8.5, "lc-flats": 10.5, "lc-tavern": 7.5, "lc-hostel": 7.5, "lc-rows": 7, "mc-apt5": 17, "mc-deco": 21 };
// Windows read as glass: the dark panes in a building's texture catch the sky, brighter at a glance.
function glassSheen(mat) {
  if (!mat || mat.userData.sheen || !mat.isMeshStandardMaterial) return;
  mat.userData.sheen = true;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <map_fragment>", `#include <map_fragment>
        float gL = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), gMx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), gMn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float gW = (1.0 - smoothstep(0.1, 0.24, gL)) * (1.0 - smoothstep(0.3, 0.5, (gMx - gMn) / max(gMx, 0.001)));`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float gF = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0);
        totalEmissiveRadiance += vec3(0.32, 0.46, 0.62) * gW * (0.1 + 0.45 * gF);`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : "") + "|sheen"; };
  mat.needsUpdate = true;
}
async function placeBuilding(name, x, z, yaw, height, maxFoot = 13, force = false, freeYaw = false) {
  if (NATURAL_H[name]) height = Math.min(height, NATURAL_H[name] * (0.92 + ((x * 7 + z * 13) % 1 + 1) % 1 * 0.16));
  if (!force && (ridgeAt(x, z) > 0.3 || ridgeAt(x - 8, z - 8) > 0.6 || ridgeAt(x + 8, z + 8) > 0.6 || ridgeAt(x - 8, z + 8) > 0.6 || ridgeAt(x + 8, z - 8) > 0.6)) return;
  const src = await staticModel(name);
  if (!src) return;
  const m = src.clone(true);
  m.rotation.y = freeYaw ? yaw : Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
  const box = new THREE.Box3().setFromObject(m);
  const size = box.getSize(new THREE.Vector3());
  const k = Math.min(height / Math.max(0.001, size.y), maxFoot / Math.max(0.001, size.x, size.z));
  m.scale.setScalar(k);
  const box2 = new THREE.Box3().setFromObject(m);
  const c = box2.getCenter(new THREE.Vector3());
  const hx = (box2.max.x - box2.min.x) / 2, hz = (box2.max.z - box2.min.z) / 2;
  const base = (force ? terrainAt(x, z) : Math.min(terrainAt(x - hx, z - hz), terrainAt(x + hx, z - hz), terrainAt(x - hx, z + hz), terrainAt(x + hx, z + hz))) - (force ? 0.02 : 0.15);
  m.position.set(x - c.x, base - box2.min.y, z - c.z);
  const mats = [];
  // Every building takes on its district's colour, so a street reads as one place:
  // warm brick in the Lower City, grey concrete in the Middle, pale stone Upper, green Restored, sand out east.
  let near = S.quadrants[0], nd = Infinity;
  for (const q of S.quadrants) { const d = Math.hypot(Math.max(0, q.x0 - x, x - q.x0 - q.w), Math.max(0, q.z0 - z, z - q.z0 - q.d)); if (d < nd) { nd = d; near = q; } }
  const tint = new THREE.Color(BUILDING_TINT[districtOf(near)] || 0xffffff);
  const paint = PAINTABLE.has(name) ? housePaintFor(name, x, z) : null;
  m.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true;
      o.material = o.material.clone();
      if (PAINTABLE.has(name)) { o.userData.unpainted = o.material; if (paint) o.material = paintMaterial(o.material, paint); }
      // the building keeps the look it was made with (its texture, bumps, shine and roughness), with no
      // district tint or flattened finish laid over it
      if (!GG && o.material.color && !OWN_LOOK.has(name)) {
        const c = o.material.color, l = (c.r + c.g + c.b) / 3;
        c.lerp(tmpTint.copy(tint).multiplyScalar(Math.max(0.35, l * 1.6)), 0.45);
      }
      glassSheen(o.material);
      mats.push(o.material);
    }
  });
  scene.add(m); FAR_CULL.push(m);
  const b = new THREE.Box3().setFromObject(m);
  const blk = { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, top: b.max.y, base, mesh: m, mats, faded: false, building: name, cells: GG && !OPEN_BUILDINGS.has(name) ? null : buildingCells(m, base, b, !OPEN_BUILDINGS.has(name)), paintKey: PAINTABLE.has(name) ? paintKey(x, z) : null };
  blockers.push(blk);
  // (no added roller doors: a building shows its own doors, as it was made)
  return blk;
}
/* What a body bumps into, from the building's real shape: every bit of wall, pillar or
   stair at body height (knee to head) is marked on a fine grid, and the marks are joined
   into boxes. Open ground floors, archways and doorways stay open to walk through. */
// Buildings people walk under or through (a taxi rank, a forecourt canopy, a car wash): only their
// posts and walls stop you. Every other building is solid right across, windows and doorways in its
// model included: you go in only by a door the game puts there.
const OPEN_BUILDINGS = new Set(["rankbig", "ranksmall", "carwash", "filling", "taxirank", "canopy", "trainstation", "mall", "x-station", "bleacher"]);
// Buildings with a garage: its door width and how many (see addGarage).
function garageSpec(name) { return { firestation: { w: 4.2, n: 2 }, ghosthouse: { w: 4.6, n: 1 }, gym: { w: 3.6, n: 1 }, studio: { w: 3.2, n: 1 } }[name] || null; }
const GARAGE_DOORS = [];
function buildingCells(root, base, box, solid = false) {
  const C = 0.6, lo = base + 0.35, hi = base + 1.9;
  const nx = Math.max(1, Math.ceil((box.max.x - box.min.x) / C)), nz = Math.max(1, Math.ceil((box.max.z - box.min.z) / C));
  const grid = new Uint8Array(nx * nz);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), P = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
      A.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld);
      B.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld);
      Cc.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
      if (Math.max(A.y, B.y, Cc.y) < lo || Math.min(A.y, B.y, Cc.y) > hi) continue;
      const L = Math.max(A.distanceTo(B), B.distanceTo(Cc), Cc.distanceTo(A));
      const steps = Math.min(80, Math.max(1, Math.ceil(L / (C * 0.5))));
      for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
        const u = i / steps, v = j / steps;
        P.copy(A).addScaledVector(B.clone().sub(A), u).addScaledVector(Cc.clone().sub(A), v);
        if (P.y < lo || P.y > hi) continue;
        const gx = Math.floor((P.x - box.min.x) / C), gz = Math.floor((P.z - box.min.z) / C);
        if (gx >= 0 && gz >= 0 && gx < nx && gz < nz) grid[gz * nx + gx] = 1;
      }
    }
  });
  if (solid) {
    // fill every cell that lies between walls both along its row and down its column
    const rs = new Int32Array(nz).fill(-1), re = new Int32Array(nz).fill(-1), cs = new Int32Array(nx).fill(-1), ce = new Int32Array(nx).fill(-1);
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) if (grid[z * nx + x]) { if (rs[z] < 0) rs[z] = x; re[z] = x; if (cs[x] < 0) cs[x] = z; ce[x] = z; }
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) if (!grid[z * nx + x] && rs[z] >= 0 && x > rs[z] && x < re[z] && cs[x] >= 0 && z > cs[x] && z < ce[x]) grid[z * nx + x] = 1;
  }
  let marked = 0; for (const g of grid) marked += g;
  // Hardly anything at body height (an odd model): treat the whole footprint as solid.
  if (marked < (nx + nz) * 0.6) return null;
  // Join marked cells into boxes: runs along each row, then stack matching runs.
  const boxes = [], open = new Map();
  for (let z = 0; z <= nz; z++) {
    const runs = [];
    if (z < nz) for (let x = 0; x < nx; x++) if (grid[z * nx + x]) { const x0 = x; while (x < nx && grid[z * nx + x]) x++; runs.push(x0 + ":" + x); }
    const next = new Map();
    for (const k of runs) { if (open.has(k)) next.set(k, open.get(k)); else next.set(k, z); }
    for (const [k, z0] of open) if (!next.has(k) || next.get(k) !== z0) {
      const [x0, x1] = k.split(":").map(Number);
      boxes.push({ minX: box.min.x + x0 * C, maxX: box.min.x + x1 * C, minZ: box.min.z + z0 * C, maxZ: box.min.z + z * C });
    }
    open.clear(); for (const [k, v] of next) open.set(k, v);
  }
  return boxes;
}
const inCells = (cells, x, z, r) => cells.some(c => x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r);
// A Meshy tree, standing on the ground, with a trunk you bump into.
async function placeTree(e) {
  const src = await staticModel(e.model); if (!src) return;
  const m = src.clone(true), box = new THREE.Box3().setFromObject(m), sz = box.getSize(new THREE.Vector3());
  m.scale.setScalar(e.h / Math.max(0.01, sz.y)); m.rotation.y = e.yaw;
  const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3()), base = terrainAt(e.x, e.z);
  m.position.set(e.x - c.x, base - b2.min.y, e.z - c.z);
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(m); FAR_CULL.push(m);
  blockers.push({ minX: e.x - 0.35, maxX: e.x + 0.35, minZ: e.z - 0.35, maxZ: e.z + 0.35, top: base + e.h, base, mats: [] });
}
async function buildCity(onProgress) {
  if (GG) return ggBuildCity(onProgress);
  const jobs = [];
  for (const q of S.quadrants) {
    const r = rng(q.id.charCodeAt(1) * 977 + q.id.charCodeAt(2) * 131);
    const set = DISTRICT_BUILDINGS[districtOf(q)] || BUILDINGS;
    const real = REAL[q.id];
    if (real) {
      // The real place: its landmark, buildings where the map has them, and houses or blocks
      // along its real streets, each facing the street. Koda's own building stays on his street.
      const STYLE_SET = { township: ["matchbox"], rdp: ["rdp"], tuscan: ["tuscan"], maboneng: set, cbd: DISTRICT_BUILDINGS.uc || set, suburb: set, hatfield: set, pretoria: DISTRICT_BUILDINGS.uc || set, mall: set };
      const pickR = () => { const ss = STYLE_SET[real.style] || set; return ss[Math.floor(r() * ss.length)]; };
      let kodaDone = q.id !== "q01";
      // A place with only a few buildings (Maboneng) fills its streets with brick and trim
      // blocks of 3 to 7 floors, each facing its street, the way the real neighbourhood looks.
      if (real.style === "maboneng" && !real.filled) {
        real.filled = true;
        const rr = rng(q.id.charCodeAt(1) * 977 + q.id.charCodeAt(2) * 131), cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2, add = [];
        const clear = (x, z, r) => x - r > q.x0 + 2 && x + r < q.x0 + q.w - 2 && z - r > q.z0 + 2 && z + r < q.z0 + q.d - 2 && Math.hypot(x - cx, z - cz) > 10 + r
          && !onRoad(x, z, r) && !onRiver(x, z, r + 2)
          && !((window.GILL_CLUES || {})[q.id] || []).concat((window.GILL_CLUES || {}).rooms || []).some(s => Math.hypot(s.x - x, s.z - z) < r + (s.w ? Math.max(s.w, s.d) / 2 + 1 : 3.5))
          && ![...real.buildings, ...add].some(c => Math.hypot(c.x - x, c.z - z) < r + Math.min(c.w || c.foot || 10, c.d || c.foot || 10) / 2 + 1.5);
        for (const rd of WD.roads.filter(rd => rd.place === q.id)) for (let k = 0; k + 1 < rd.points.length && add.length < 22; k++) {
          const [ax, az] = rd.points[k], [bx, bz] = rd.points[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 18) continue;
          const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
          for (let t = 7; t < L - 7 && add.length < 22; t += 12) for (const side of [-1, 1]) {
            const w = 11, d = 9, off = rd.width / 2 + 2 + d / 2, x = ax + ux * t + nx * off * side, z = az + uz * t + nz * off * side;
            if (!clear(x, z, d / 2)) continue;
            add.push({ x: +x.toFixed(1), z: +z.toFixed(1), yaw: Math.atan2(-nx * side, -nz * side), foot: w, w, d, model: "dt", fl: 3 + Math.floor(rr() * 5), fam: rr() < 0.7 ? "brick" : "trim" });
          }
        }
        real.buildings.push(...add);
      }
      // The rebuilt city's own buildings, spread through the places by type:
      // townships get a church, a filling station and a taxi rank on the square; the suburbs are
      // townhouses; Maboneng's new blocks mix flats and cafes with the brick ones.
      if (!real.rebuilt) {
        real.rebuilt = true;
        const S2 = { firestation: [16, 8], safetystation: [12, 6], library: [16, 8], apartments: [14, 16], shopstrip: [20, 5], hospital: [22, 12], watertower: [8, 16], studio: [12, 6], radiostation: [10, 10], gym: [14, 7], church: [12, 11], filling: [20, 6], flats: [13, 13], cafe: [10, 9], townhouse: [13, 8],
          shebeen: [11, 4.6], tuckshop: [6, 3.5], barbershop: [7, 3.4], wendy: [5, 2.9], rdp2: [9, 6.8], clinic: [15, 5.2], school: [20, 5.6], hall: [14, 7], carwash: [13, 5], office: [16, 42], shisanyama: [14, 5], phoneshop: [6, 3.2], churchhall: [13, 8.5], hostelblock: [22, 7], mall: [30, 12] };
        const set2 = (b, m) => { b.model = m; b.foot = S2[m][0]; b.w = b.d = S2[m][0]; b.h = S2[m][1]; };
        const homes = real.buildings.filter(b => !b.landmark && !b.room && ["matchbox", "rdp"].includes(b.model));
        if (["township", "rdp"].includes(real.style)) {
          if (homes[3]) set2(homes[3], "church");
          if (homes[9]) set2(homes[9], "filling");
          // The street's own life: a shebeen, a tuckshop, a barber in a container, the clinic,
          // the school, the hall and a car wash, and some of the houses built up a storey.
          const extra = { 17: "studio", 31: "gym", 39: "library", 41: "safetystation", 43: "shopstrip", 47: "firestation", 8: "shisanyama", 12: "phoneshop", 21: "churchhall", 25: "hostelblock", 29: "shisanyama", 5: "shebeen", 7: "tuckshop", 11: "barbershop", 15: "clinic", 19: "school", 23: "hall", 4: "carwash", 27: "carwash", 13: "wendy", 30: "tuckshop", 33: "shebeen", 36: "barbershop" };
          for (const i in extra) if (homes[i]) set2(homes[i], extra[i]);
          homes.forEach((h, i) => { if (i > 1 && i % 6 === 2 && h.model === "rdp") set2(h, "rdp2"); });
          real.extras = (real.extras || []).concat([{ model: "rankbig", x: q.x0 + q.w / 2 + 9, z: q.z0 + q.d / 2 - 9, yaw: 0, h: 5.5, foot: 22 }]);
        }
        if (real.style === "suburb") for (const b of real.buildings) if (b.model === "dt" && (b.fl || 3) <= 3) set2(b, "townhouse");
        // Every place gets its own civic life: a fire station, a safety station, a library, shops,
        // and in the bigger places a hospital, apartments, a radio station, a studio and a gym.
        { const dts = real.buildings.filter(b => b.model === "dt" || b.model === "townhouse"), pick = ["shopstrip", "library", "firestation", "safetystation", "apartments", "hospital", "studio", "radiostation", "gym", "watertower"];
          const many = ["cbd", "pretoria", "maboneng", "hatfield", "mall"].includes(real.style) ? 6 : 3;
          for (let i = 0; i < Math.min(many, dts.length); i++) set2(dts[Math.floor((i + 0.5) * dts.length / many)], pick[(i + (q.id ? q.id.charCodeAt(q.id.length - 1) : 0)) % pick.length]); }
        if (real.style === "maboneng") real.buildings.filter(b => b.model === "dt").forEach((b, i) => { if (i % 3 === 0) set2(b, "flats"); else if (i % 3 === 1) set2(b, "cafe"); });
        // The CBDs get glass office towers among their blocks.
        if (["cbd", "pretoria"].includes(real.style)) real.buildings.filter(b => b.model === "dt" && (b.fl || 3) >= 5).forEach((b, i) => { if (i % 3 === 0) set2(b, "office"); });
        // Every place has a taxi rank: the big covered one in the townships and the CBDs, a shade-net
        // rank everywhere else, each with taxis waiting.
        if (!["township", "rdp"].includes(real.style)) {
          const big = ["cbd", "pretoria", "mall"].includes(real.style);
          real.extras = (real.extras || []).concat([{ model: big ? "rankbig" : "ranksmall", x: q.x0 + q.w / 2 - 14, z: q.z0 + q.d / 2 + 12, yaw: 0, h: big ? 5.5 : 4, foot: big ? 22 : 12, rank: true }]);
        }
        if (real.style === "mall") { const d = real.buildings.find(b => b.model === "dt"); if (d) set2(d, "mall"); }
        if (real.style === "hatfield") real.buildings.filter(b => b.model === "dt").forEach((b, i) => { if (i % 4 === 1) set2(b, "cafe"); });
      }
      // Landmarks first: each moves off any street it would sit across, staying inside its own
      // place (built smaller if it must), and the ordinary houses where it lands make way for it.
      for (const b of real.buildings) if (b.landmark && !b.cleared) {
        b.cleared = true;
        const inPlace = (x, z, rr) => x - rr > q.x0 && x + rr < q.x0 + q.w && z - rr > q.z0 && z + rr < q.z0 + q.d;
        if (!clearOfRoads(b, b.foot / 2 + 1.5, 60, false, inPlace)) for (let s = 0.85; s > 0.4; s -= 0.15) { const o = { x: b.x, z: b.z }; if (clearOfRoads(o, (b.foot * s) / 2 + 1.5, 60, false, inPlace)) { b.x = o.x; b.z = o.z; b.foot *= s; b.h *= s; break; } }
        for (const c of real.buildings) if (c !== b && !c.landmark && Math.hypot(c.x - b.x, c.z - b.z) < b.foot / 2 + (c.foot || 10) / 2 * 0.8) c.skip = true;
      }
      for (const b of real.buildings) {
        const model = b.model || pickR();
        if (!kodaDone && b.model === "matchbox") { kodaDone = true; jobs.push(() => placeBuilding("kodas-building", b.x, b.z, b.yaw, 12, 16, true, true)); continue; }
        if (b.room) continue;   // the walk-in building here comes from clues.js
        // Each city building is remembered by its place and number, so the builder can move it.
        const id = "city:" + q.id + ":" + real.buildings.indexOf(b);
        if (b.skip) continue;
        // No building across a street: one that overlaps a road moves a few metres off it, or isn't built.
        if (!b.landmark && !clearOfRoads(b, Math.min(b.w || b.foot, b.d || b.foot) / 2 - 0.3, 10, false)) continue;
        if (model === "dt") { jobs.push(async () => { const d = await downtownBuilding(q.id, b.x, b.z, b.yaw, b.w, b.d, b.fl, b.fam, b.x * 7 + b.z); if (d) CITY.push({ id, b, dt: d }); }); continue; }
        jobs.push(async () => { const blk = await placeBuilding(model, b.x, b.z, b.yaw, model === "spaza" ? Math.min(b.h, 3.4) : b.h, model === "spaza" ? Math.min(b.foot, 7) : b.foot, !!b.landmark, true); if (blk) CITY.push({ id, b, blk }); });
      }
      for (const e of real.extras) {
        // Parked minibuses become the hover cars, parked and ready to drive (see game_cars.js).
        if (e.model === "taxi") { PARKED.push({ x: e.x, z: e.z, yaw: e.yaw, q: q.id }); continue; }
        if (/^rank/.test(e.model) && !e.placedTaxis) { e.placedTaxis = true; clearOfRoads(e, e.foot / 2, 30, false, (x, z, rr) => x - rr > q.x0 && x + rr < q.x0 + q.w && z - rr > q.z0 && z + rr < q.z0 + q.d);
          for (const s of [-1, 1]) PARKED.push({ x: e.x + s * (e.foot / 2 + 3), z: e.z + 4, yaw: 0, q: q.id }); }
        if (e.model === "taxirank") clearOfRoads(e, e.foot / 2, 30, false, (x, z, rr) => x - rr > q.x0 && x + rr < q.x0 + q.w && z - rr > q.z0 && z + rr < q.z0 + q.d);
        jobs.push(() => e.model === "jacaranda" ? placeTree(e) : placeBuilding(e.model, e.x, e.z, e.yaw, e.h, e.foot || 9, true, true));
      }
      continue;
    }
    const pick = () => set[Math.floor(r() * set.length)];
    // Life-size: a storey is about 3.2 m, so a three-storey block stands near 10 m and Koda
    // (1.62 m) reaches about halfway up its ground floor.
    const inset = 16;
    // Buildings around the edges of each place, facing in, with gaps for the roads.
    const edge = (len) => { const out = []; for (let s = 18; s < len - 16; s += 34 + r() * 6) out.push(s); return out; };
    const slots = [];
    for (const s of edge(q.w)) slots.push([q.x0 + s, q.z0 + inset, 0], [q.x0 + s, q.z0 + q.d - inset, Math.PI]);
    for (const s of edge(q.d)) slots.push([q.x0 + inset, q.z0 + s, Math.PI / 2], [q.x0 + q.w - inset, q.z0 + s, -Math.PI / 2]);
    // A few low buildings for cover further in.
    if (districtOf(q) !== "de") for (let i = 0; i < 3; i++) slots.push([q.x0 + 30 + r() * (q.w - 60), q.z0 + 30 + r() * (q.d - 60), Math.floor(r() * 4) * Math.PI / 2, true]);
    for (const [x, z, yaw, low] of slots) {
      if (onRoad(x, z, 12)) continue;
      // The middle of every place stays open: that's where the arena, the rooftop course and the stalls go.
      if (Math.hypot(x - (q.x0 + q.w / 2), z - (q.z0 + q.d / 2)) < 26) continue;
      if (q.id === "q01" && x === slots[0][0] && z === slots[0][1]) { jobs.push(() => placeBuilding("kodas-building", x, z, yaw, 24, 30)); continue; }
      jobs.push(() => placeBuilding(pick(), x, z, yaw, districtOf(q) === "de" ? 7 + r() * 4 : low ? 11 + r() * 4 : 20 + r() * 14, districtOf(q) === "de" ? 16 : low ? 18 : 32));
    }
  }
  // Houses and shops along the roads between places.
  const r = rng(4242);
  for (const road of WD.roads) {
    if (road.name === "N1") continue;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k], [bx, bz] = road.points[k + 1], L = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let s = 16; s < L - 12; s += 34) for (const side of [-1, 1]) {
        const x = ax + (bx - ax) * s / L + nx * (road.width / 2 + 16) * side, z = az + (bz - az) * s / L + nz * (road.width / 2 + 16) * side;
        if (inZone(x, z, 10) || onRiver(x, z, 14)) continue;
        const near = S.quadrants.reduce((a, q) => Math.hypot(q.x0 + q.w / 2 - x, q.z0 + q.d / 2 - z) < Math.hypot(a.x0 + a.w / 2 - x, a.z0 + a.d / 2 - z) ? q : a);
        const set = DISTRICT_BUILDINGS[districtOf(near)] || BUILDINGS;
        const yaw = Math.abs(nx) > Math.abs(nz) ? (side * nx > 0 ? -Math.PI / 2 : Math.PI / 2) : (side * nz > 0 ? Math.PI : 0);
        jobs.push(() => placeBuilding(set[Math.floor(r() * set.length)], x, z, yaw, 14 + r() * 8, 26));
      }
    }
  }
  let done = 0;
  const queue = jobs.slice();
  const worker = async () => { while (queue.length) { await queue.shift()(); done++; onProgress && onProgress(done / jobs.length); } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await downtownFinish();
}
/* Downtown buildings, put together from the Downtown City kit (Quaternius, CC0): wall, window and
   column pieces 2 m wide, floors 3 m tall, a cornice on top and a flat roof. Every piece of the
   same kind in a place is drawn in one go, so a whole block of them stays light. */
const DT = { kit: null, inst: new Map(), made: new Map() };
const CITY = [];   // the city's own buildings, so the builder can pick them up
const DT_FAM = {
  brick: { ground: "Metal_FirstFloor_Window", win: ["Brick_Window_Square_Single", "Brick_Window_CurvedDouble", "Brick_RedWhite_DoubleWindow"], plain: "Brick_Plain_3", corner: "Brick_CornerColumn_Center", cornice: "Cornice_Brick_Center" },
  metal: { ground: "Metal_FirstFloor_Window", win: ["Metal_FullWindow", "Metal_Window"], plain: "Metal_Plain_3", corner: "Metal_Column_Center", cornice: "Cornice_Metal_Center" },
  trim: { ground: "Trim_FirstFloor_Window.001", win: ["Trim_Window"], plain: "Trim_Plain_3", corner: "Trim_Column_Center", cornice: "Cornice_Trim_Center" }
};
function dtKit() {
  if (!DT.kit) DT.kit = loadGLB("models/world/dtkit.glb").then(g => {
    const parts = {};
    g.scene.updateMatrixWorld(true);
    for (const node of g.scene.children) {
      const list = [];   // each piece keeps its node's own transform (it carries the unpacking scale)
      node.traverse(o => { if (o.isMesh) list.push({ geo: o.geometry, mat: o.material, local: o.matrixWorld.clone() }); });
      parts[node.name] = list;
    }
    return parts;
  }).catch(() => null);
  return DT.kit;
}
const _dtM = new THREE.Matrix4(), _dtR = new THREE.Matrix4(), _dtT = new THREE.Matrix4();
async function downtownBuilding(zone, x, z, yaw, w, d, floors, fam, seed) {
  const kit = await dtKit(); if (!kit) return;
  const F = DT_FAM[fam] || DT_FAM.brick, rr = rng(Math.floor(Math.abs(seed) * 13) + 7);
  const nw = Math.max(2, Math.round(w / 2)), nd = Math.max(2, Math.round(d / 2)), W = nw * 2, D = nd * 2;
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const toW = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  let base = Infinity;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const [px, pz] = toW(a * W / 2, b * D / 2); base = Math.min(base, terrainAt(px, pz)); }
  base -= 0.1;
  const win = F.win[Math.floor(rr() * F.win.length)], used = [];
  const put = (name, lx, ly, lz, rot) => {
    const parts = kit[name] || kit[name.replace(".", "")]; if (!parts) return;
    const [px, pz] = toW(lx, lz);
    _dtT.makeTranslation(px, base + ly, pz); _dtR.makeRotationY(yaw + rot); _dtM.multiplyMatrices(_dtT, _dtR);
    parts.forEach((p, i) => {
      const key = zone + "|" + name + "|" + i;
      if (!DT.inst.has(key)) DT.inst.set(key, { zone, p, mats: [] });
      const e = DT.inst.get(key); e.mats.push(new THREE.Matrix4().multiplyMatrices(_dtM, p.local)); used.push([key, e.mats.length - 1]);
    });
  };
  // the four faces: front (+z) on the street, then the sides and the back
  const faces = [[0, D / 2, W, 0, "front"], [0, -D / 2, W, Math.PI, "back"], [W / 2, 0, D, Math.PI / 2, "side"], [-W / 2, 0, D, -Math.PI / 2, "side"]];
  for (const [fx, fz, len, rot, kind] of faces) {
    const n = Math.round(len / 2);
    for (let k = 0; k < n; k++) {
      const a = -len / 2 + 1 + k * 2, lx = rot === 0 || rot === Math.PI ? (rot === 0 ? a : -a) : fx, lz = rot === 0 || rot === Math.PI ? fz : (rot > 0 ? -a : a);
      for (let f = 0; f < floors; f++) {
        let m;
        if (f === 0) m = kind === "front" ? F.ground : F.plain;
        else m = kind === "back" ? F.plain : (kind === "side" && k % 2 ? F.plain : win);
        put(m, lx, f * 3, lz, rot);
      }
      put(F.cornice, lx, floors * 3, lz, rot);
    }
  }
  // corner columns, all the way up
  for (const [cx2, cz2, rot] of [[W / 2, D / 2, 0], [-W / 2, D / 2, -Math.PI / 2], [-W / 2, -D / 2, Math.PI], [W / 2, -D / 2, Math.PI / 2]])
    for (let f = 0; f < floors; f++) put(F.corner, cx2, f * 3, cz2, rot);
  // the flat roof, with an air conditioner or two
  for (let a = -W / 2 + 2; a < W / 2; a += 4) for (let b = -D / 2 + 2; b < D / 2; b += 4) put("Roof_4x4", a, floors * 3 + 0.4, b, 0);
  for (let i = 0; i < 2; i++) put("Prop_ACUnit", (rr() - 0.5) * (W - 4), floors * 3 + 0.4, (rr() - 0.5) * (D - 4), 0);
  // what Koda bumps into: the real footprint, in small boxes, so a turned building stays its own shape
  const cells = [];
  for (let a = -W / 2 + 0.75; a < W / 2; a += 1.5) for (let b = -D / 2 + 0.75; b < D / 2; b += 1.5) { const [px, pz] = toW(a, b); cells.push({ minX: px - 0.8, maxX: px + 0.8, minZ: pz - 0.8, maxZ: pz + 0.8 }); }
  const xs = cells.map(c => c.minX).concat(cells.map(c => c.maxX)), zs = cells.map(c => c.minZ).concat(cells.map(c => c.maxZ));
  const blk = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), top: base + floors * 3 + 1, base, mats: [], faded: false, building: "downtown", cells };
  blockers.push(blk);
  return { used, blk, base, h: floors * 3 + 1, w: W, d: D };
}
// Hide one downtown building (it's been picked up or moved): its pieces shrink to nothing.
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
function downtownHide(d) { for (const [key, i] of d.used) { const im = DT.made.get(key); if (im) { im.setMatrixAt(i, _zero); im.instanceMatrix.needsUpdate = true; } } }
async function downtownFinish(only) {
  const made = [];
  for (const [key, v] of DT.inst) {
    if (only && v.zone !== only) continue;
    const q = S.quadrants.find(qq => qq.id === v.zone), cx = q ? q.x0 + q.w / 2 : 0, cz = q ? q.z0 + q.d / 2 : 0;
    const im = new THREE.InstancedMesh(v.p.geo, v.p.mat, v.mats.length), off = new THREE.Matrix4().makeTranslation(-cx, 0, -cz);
    v.mats.forEach((m, i) => im.setMatrixAt(i, _dtM.multiplyMatrices(off, m)));
    im.position.set(cx, 0, cz); im.castShadow = !phone; im.receiveShadow = true; im.frustumCulled = false;
    scene.add(im); FAR_CULL.push(im); DT.made.set(key, im); made.push(im);
  }
  for (const [key, v] of [...DT.inst]) if (!only || v.zone === only) DT.inst.delete(key);
  return made;
}

/* ---------- street obstacles: things to jump over, hide behind and run around ----------
   Low ones (barriers, crates, benches) can be jumped. Guards can't jump, so going over
   one is a way to lose them. Tall ones (dumpsters, crate stacks) are cover for sneaking. */
function stripeTexture() {
  const c = document.createElement("canvas"); c.width = 128; c.height = 32;
  const g = c.getContext("2d");
  g.fillStyle = "#9a978f"; g.fillRect(0, 0, 128, 32);
  g.fillStyle = "#e0b02a"; for (let i = -2; i < 10; i++) { g.beginPath(); g.moveTo(i * 16, 32); g.lineTo(i * 16 + 8, 32); g.lineTo(i * 16 + 20, 18); g.lineTo(i * 16 + 12, 18); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function woodTexture() {
  const c = document.createElement("canvas"); c.width = 64; c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#7a5634"; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = "#4e3520"; g.lineWidth = 4; g.strokeRect(2, 2, 60, 60);
  g.beginPath(); g.moveTo(4, 4); g.lineTo(60, 60); g.moveTo(60, 4); g.lineTo(4, 60); g.stroke();
  g.fillStyle = "rgba(0,0,0,.12)"; for (let y = 10; y < 64; y += 12) g.fillRect(0, y, 64, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const PROPS = (() => {
  const concrete = new THREE.MeshStandardMaterial({ map: stripeTexture(), roughness: 0.9 });
  const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x2f5a45, roughness: 0.6, metalness: 0.4 });
  const bench = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 0.8 });
  const bin = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.55, metalness: 0.5 });
  return [
    { kind: "barrier", w: 2.6, d: 0.6, h: 0.85, mat: concrete, low: true, weight: 4 },
    { kind: "crate", w: 1.1, d: 1.1, h: 0.95, mat: wood, low: true, weight: 3 },
    { kind: "bench", w: 2.0, d: 0.7, h: 0.6, mat: bench, low: true, weight: 2 },
    { kind: "dumpster", w: 2.2, d: 1.3, h: 1.5, mat: metal, low: false, weight: 2 },
    { kind: "stack", w: 1.2, d: 1.2, h: 2.0, mat: wood, low: false, weight: 1 },
    { kind: "bin", w: 0.7, d: 0.7, h: 1.0, mat: bin, low: true, weight: 2 }
  ];
})();
const PROP = kind => PROPS.find(p => p.kind === kind);
// Things you can search: a part of the song can be hidden inside one.
const SEARCHABLE = { bin: "the bin", dumpster: "the dumpster", stack: "the stacked crates", crate: "the crate" };
const propGeo = new THREE.BoxGeometry(1, 1, 1);
function addProp(type, x, z, rot) {
  const w = rot ? type.d : type.w, d = rot ? type.w : type.d;
  if (blocked(x, z, Math.max(w, d) / 2 + 1.2) || onRoad(x, z, 0.5) || onRiver(x, z, 1) || ridgeAt(x, z) > 0.2) return null;
  const base = terrainAt(x, z);
  const m = new THREE.Mesh(propGeo, type.mat);
  m.scale.set(w, type.h, d); m.position.set(x, base + type.h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  scene.add(m);
  const b = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: base + type.h, base, low: type.low, walk: true, mesh: m, mats: [], faded: false, prop: type.kind };
  blockers.push(b);
  return b;
}
function buildProps() {
  const total = PROPS.reduce((a, p) => a + p.weight, 0);
  for (const q of S.quadrants) {
    const r = rng(q.id.charCodeAt(2) * 4241 + 99);
    const pick = () => { let n = r() * total; for (const p of PROPS) if ((n -= p.weight) < 0) return p; return PROPS[0]; };
    // Scattered through the place; the middle 12 metres stay open for arenas, races and puzzles.
    // Crates, barriers and bins go up against the buildings, the way a real street keeps them,
    // never left out in the open.
    const cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2, want = Math.round(q.w * q.d / 900);
    const byWall = (x, z) => nearBlocks(x, z, 1.8).some(b => b.building && x > b.minX - 1.8 && x < b.maxX + 1.8 && z > b.minZ - 1.8 && z < b.maxZ + 1.8);
    let placed = 0;
    for (let tries = 0; tries < want * 30 && placed < want; tries++) {
      const x = q.x0 + 10 + r() * (q.w - 20), z = q.z0 + 10 + r() * (q.d - 20);
      if (Math.hypot(x - cx, z - cz) < 12.5 || !byWall(x, z)) continue;
      if (addProp(pick(), x, z, r() < 0.5)) placed++;
    }
    // Bins by the buildings: somewhere to look for what's hidden.
    for (let i = 0, n = 0; i < 40 && n < 6; i++) {
      const side = Math.floor(r() * 4), t = 0.15 + r() * 0.7;
      const x = side < 2 ? q.x0 + t * q.w : (side === 2 ? q.x0 + 17 : q.x0 + q.w - 17);
      const z = side >= 2 ? q.z0 + t * q.d : (side === 0 ? q.z0 + 17 : q.z0 + q.d - 17);
      if (byWall(x, z) && addProp(PROP(r() < 0.7 ? "bin" : "dumpster"), x, z, false)) n++;
    }
  }
  // Crates and barriers along the roads between places.
  const r = rng(77);
  for (const road of WD.roads) for (let k = 0; k + 1 < road.points.length; k++) {
    const [ax, az] = road.points[k], [bx, bz] = road.points[k + 1], L = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / L, nz = (bx - ax) / L;
    for (let s = 30; s < L - 10; s += 90 + r() * 40) {
      const side = r() < 0.5 ? -1 : 1, off = road.width / 2 + 0.9;   // right up against the kerb
      const x = ax + (bx - ax) * s / L + nx * off * side, z = az + (bz - az) * s / L + nz * off * side;
      if (!inZone(x, z, 2)) addProp(PROPS[Math.floor(r() * PROPS.length)], x, z, Math.abs(nx) > Math.abs(nz));
    }
  }
}

/* ---------- the mud river, its bridges and floating crates ----------
   Guards can't cross the mud. Koda can: over a bridge, or jumping from crate to crate.
   Step in the mud and it washes him back. */
const muds = [], floats = [], roofs = [];
function mudTexture() {
  const c = document.createElement("canvas"); c.width = 128; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#4a3523"; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${90 + Math.random() * 40},${60 + Math.random() * 30},${35 + Math.random() * 20},.35)`; g.beginPath(); g.ellipse(Math.random() * 128, Math.random() * 128, 3 + Math.random() * 10, 1 + Math.random() * 3, 0, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const mudMap = mudTexture();
const floatMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.8 });
const deckMat = new THREE.MeshStandardMaterial({ color: 0x6b6259, roughness: 0.85 });
const causewayMat = new THREE.MeshStandardMaterial({ color: 0x7fb3aa, roughness: 0.18, metalness: 0.25, emissive: 0x0b2320, emissiveIntensity: 0.6 });
const kerbStoneMat = new THREE.MeshStandardMaterial({ color: 0xd8c49c, roughness: 0.9 });
// Boulders the camera must never sit inside (they are not walls for Koda, so they are not blockers).
const CAM_ROCKS = [];
/* A river of mud, not a strip of dark sand: wet and glossy, it shines back the sky at a low angle,
   and it moves. Two layers of the mud drift downstream at different speeds and wobble against
   each other, with lighter ripples running along the current. */
const RIVER_U = { uT: { value: 0 } };
function riverMudMaterial() {
  const m = new THREE.MeshStandardMaterial({ map: WETMUD.map, normalMap: WETMUD.normalMap, roughness: 0.42, metalness: 0, color: 0xb07a44, normalScale: new THREE.Vector2(1.1, 1.1), polygonOffset: true, polygonOffsetFactor: -3 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uT = RIVER_U.uT; sh.uniforms.uSky = { value: scene.background };
    sh.fragmentShader = "uniform float uT; uniform vec3 uSky;\n" + sh.fragmentShader
      .replace("#include <map_fragment>", `
        vec2 fUv = vMapUv;
        vec2 w = vec2(sin(fUv.y * 3.1 + uT * 0.9), cos(fUv.x * 2.3 + uT * 0.7)) * 0.035;
        vec4 mA = texture2D(map, fUv + vec2(0.0, -uT * 0.06) + w);
        vec4 mB = texture2D(map, fUv * 1.6 + vec2(0.37, -uT * 0.11) - w);
        vec4 sampledDiffuseColor = mix(mA, mB, 0.45);
        float rip = smoothstep(0.82, 1.0, sin((fUv.x * 2.2 + sin(fUv.y * 0.9 + uT * 0.4) * 0.6) * 6.2831 + fUv.y * 0.15));
        sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb * 0.82, vec3(0.62, 0.48, 0.33), rip * 0.35);
        diffuseColor *= sampledDiffuseColor;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        { float fr = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 4.0);
          totalEmissiveRadiance += mix(uSky, vec3(0.45, 0.32, 0.2), 0.5) * fr * 0.22; }`);
  };
  m.customProgramCacheKey = () => "gill-rivermud";
  return m;
}
function buildRivers() {
  for (const [x0, z0, x1, z1] of WD.river) {
    const w = x1 - x0, d = z1 - z0, along = d > w ? "z" : "x";
    // Wet river mud from a photo: its own bumps, with a wet shine on top.
    const mat = riverMudMaterial();
    const pts = along === "z" ? [[x0 + w / 2, z0], [x0 + w / 2, z1]] : [[x0, z0 + d / 2], [x1, z0 + d / 2]];
    ribbon(pts, (along === "z" ? w : d) + 7, 0.04, new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }), 4);
    const m = ribbon(pts, along === "z" ? w : d, 0.1, mat, 4);
    m.geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = v * (along === "z" ? w : d) / 1.6; else a[i] = v * (along === "z" ? w : d) / 1.6; });
    const rv = { minX: x0, maxX: x1, minZ: z0, maxZ: z1, top: 0, base: 0, mud: true, along, mat, mesh: m, mats: [] };
    muds.push(rv); blockers.push(rv);
    // A crossing of three crates every 60 metres, away from the bridges.
    const len = along === "z" ? d : w;
    for (let s = 30; s < len - 10; s += 60) {
      const sx = along === "z" ? x0 + w / 2 : x0 + s, sz = along === "z" ? z0 + s : z0 + d / 2;
      if (WD.bridges.some(([bx0, bz0, bx1, bz1]) => sx > bx0 - 20 && sx < bx1 + 20 && sz > bz0 - 20 && sz < bz1 + 20)) continue;
      for (let k = 0; k < 4; k++) {
        const across = (k - 1.5) * ((along === "z" ? w : d) / 4.2);
        const cx = along === "z" ? sx + across : sx, cz = along === "z" ? sz : sz + across;
        const fw = along === "z" ? 2.3 : 1.8, fd = along === "z" ? 1.8 : 2.3;
        const mesh = new THREE.Mesh(propGeo, floatMat);
        mesh.scale.set(fw, 0.35, fd); mesh.castShadow = true; mesh.receiveShadow = true;
        scene.add(mesh);
        const y = terrainAt(cx, cz);
        floats.push({ mesh, bx: cx, bz: cz, x: cx, z: cz, y, w: fw, d: fd, top: y + 0.3, along, phase: s * 0.7 + k * 2.1, amp: 1.2 + (k % 2) * 0.5, dx: 0, dz: 0 });
      }
    }
  }
  for (const [x0, z0, x1, z1] of WD.bridges) {
    // The road carries straight over the river as a causeway: it lies on the land the whole way,
    // so it meets the road at both ends with no step, and low stone kerbs keep you on it.
    const top = terrainAt((x0 + x1) / 2, (z0 + z1) / 2) + 0.07;
    blockers.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, top, base: top - 0.5, walk: true, bridge: true, ramp: { follow: true }, mats: [] });
    const along = (x1 - x0) > (z1 - z0) ? "x" : "z", len = along === "x" ? x1 - x0 : z1 - z0, n = Math.ceil(len / 2);
    for (const side of [0, 1]) {
      let topK = -1e9;
      for (let i = 0; i < n; i++) {
        const a = (along === "x" ? x0 : z0) + (i + 0.5) * len / n;
        const kx = along === "x" ? a : (side ? x1 - 0.25 : x0 + 0.25), kz = along === "x" ? (side ? z1 - 0.25 : z0 + 0.25) : a;
        const g = terrainAt(kx, kz), rail = new THREE.Mesh(propGeo, kerbStoneMat); topK = Math.max(topK, g);
        if (along === "x") rail.scale.set(len / n + 0.05, 0.45, 0.5); else rail.scale.set(0.5, 0.45, len / n + 0.05);
        rail.position.set(kx, g + 0.2, kz); rail.castShadow = true; rail.receiveShadow = true; scene.add(rail);
      }
      // Kerbs stop you: you can't walk off the side.
      const kx0 = along === "x" ? x0 : (side ? x1 - 0.5 : x0), kx1 = along === "x" ? x1 : (side ? x1 : x0 + 0.5);
      const kz0 = along === "x" ? (side ? z1 - 0.5 : z0) : z0, kz1 = along === "x" ? (side ? z1 : z0 + 0.5) : z1;
      blockers.push({ minX: kx0 - 0.1, maxX: kx1 + 0.1, minZ: kz0 - 0.1, maxZ: kz1 + 0.1, top: topK + 1.1, base: topK - 2, rail: true, mats: [] });
    }
  }
}
function updateFloats(t) {
  for (const f of floats) {
    const off = Math.sin(t * 0.6 + f.phase) * f.amp;
    const nx = f.along === "z" ? f.bx : f.bx + off, nz = f.along === "z" ? f.bz + off : f.bz;
    f.dx = nx - f.x; f.dz = nz - f.z; f.x = nx; f.z = nz;
    f.mesh.position.set(f.x, f.y + 0.14 + Math.sin(t * 2 + f.phase) * 0.04, f.z);
    f.mesh.rotation.y = Math.sin(t * 0.8 + f.phase) * 0.06;
  }
  RIVER_U.uT.value = t;
}
const inMud = (x, z) => muds.some(m => x > m.minX && x < m.maxX && z > m.minZ && z < m.maxZ);
function floatAt(x, z) { for (const f of floats) if (Math.abs(x - f.x) < f.w / 2 + 0.1 && Math.abs(z - f.z) < f.d / 2 + 0.1) return f; return null; }
// Height of whatever is under (x, z): the land, the top of a crate, roof or bridge, a
// floating crate, or MUD for open mud.
function groundAt(x, z) {
  let g = terrainAt(x, z);
  if (inMud(x, z)) { const f = floatAt(x, z); g = f ? f.top : MUD; }
  for (const b of nearBlocks(x, z, 0.1)) if (b.walk && x > b.minX - 0.05 && x < b.maxX + 0.05 && z > b.minZ - 0.05 && z < b.maxZ + 0.05) g = Math.max(g, b.ramp ? rampTop(b, x, z) : b.top);
  return g;
}
// The land and bridges only, for people who don't climb: guards and townsfolk.
function floorAt(x, z) {
  let g = terrainAt(x, z);
  for (const b of nearBlocks(x, z, 0.1)) if (b.bridge && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) g = Math.max(g, b.top);
  return g;
}
// Awnings: roofs on posts to hide under. Drones can't see you there and guards see less.
const awningMat = new THREE.MeshStandardMaterial({ color: 0x7a2f2f, roughness: 0.8, side: THREE.DoubleSide, transparent: true });
const postMat = new THREE.MeshStandardMaterial({ color: 0x222228, roughness: 0.6, metalness: 0.4 });
const postGeo = new THREE.CylinderGeometry(0.07, 0.07, 3, 6);
function addAwning(x, z, w = 4.5, d = 3.2, colour, force = false) {
  if (!force && (blocked(x, z, Math.max(w, d) / 2 + 0.6) || onRoad(x, z, 2))) return null;
  const g = new THREE.Group();
  const mat = awningMat.clone(); if (colour) mat.color.setHex(colour);
  const roof = new THREE.Mesh(propGeo, mat); roof.scale.set(w, 0.12, d); roof.position.y = 3; roof.castShadow = true;
  g.add(roof);
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = new THREE.Mesh(postGeo, postMat); p.position.set(px * (w / 2 - 0.15), 1.5, pz * (d / 2 - 0.15)); g.add(p); }
  g.position.set(x, terrainAt(x, z), z);
  scene.add(g);
  const a = { x, z, w, d, group: g, mat };
  roofs.push(a);
  return a;
}
const underRoof = (x, z) => roofs.some(a => Math.abs(x - a.x) < a.w / 2 && Math.abs(z - a.z) < a.d / 2);
function buildAwnings() {
  const colours = [0x7a2f2f, 0x2f4f7a, 0x2f6a4a, 0x7a5a2f];
  for (const q of S.quadrants) {
    const r = rng(q.id.charCodeAt(2) * 911 + 7), cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2;
    let n = 0; const want = Math.max(3, Math.round(q.w * q.d / 3500));
    for (let t = 0; t < 60 && n < want; t++) {
      const x = q.x0 + 9 + r() * (q.w - 18), z = q.z0 + 9 + r() * (q.d - 18);
      if (Math.hypot(x - cx, z - cz) < 13) continue;
      if (addAwning(x, z, 4 + r() * 2, 3 + r(), colours[Math.floor(r() * 4)])) n++;
    }
  }
}
function updateAwnings() {
  if (!koda) return;
  for (const a of roofs) {
    const under = Math.abs(koda.pos.x - a.x) < a.w / 2 + 1 && Math.abs(koda.pos.z - a.z) < a.d / 2 + 2.5;
    const want = under ? 0.3 : 1;
    if (a.mat.opacity !== want) { a.mat.opacity = want; a.mat.depthWrite = !under; }
  }
}

/* Fade any building standing between the camera and Koda, whichever way the camera looks. */
const fadedNow = new Set();
function updateOcclusion() {
  if (!koda) return;
  // Mostly the camera comes in front of buildings instead (see updateCamera). Only when it has been
  // held back behind a wall so he stays in view does that wall turn see-through.
  // The camera itself inside a wall or roof: that building turns see-through too, rather than
  // showing its hollow inside.
  const camIn = inBox(camera.position.x - 0.3, camera.position.z - 0.3, camera.position.x + 0.3, camera.position.z + 0.3).find(b => !b.mud && b.mats && b.mats.length && camera.position.y > b.base && camera.position.y < b.top + 0.3 && camera.position.x > b.minX - 0.3 && camera.position.x < b.maxX + 0.3 && camera.position.z > b.minZ - 0.3 && camera.position.z < b.maxZ + 0.3);
  if (camIn && !cam.forced) {
    for (const b of fadedNow) if (b !== camIn) { b.faded = false; for (const m of b.mats) { m.transparent = false; m.opacity = 1; m.depthWrite = true; m.needsUpdate = true; } }
    fadedNow.clear(); fadedNow.add(camIn);
    if (!camIn.faded) { camIn.faded = true; for (const m of camIn.mats) { m.transparent = true; m.opacity = 0.28; m.depthWrite = false; m.needsUpdate = true; } }
    return;
  }
  if (!cam.forced) { for (const b of fadedNow) { b.faded = false; for (const m of b.mats) { m.transparent = false; m.opacity = 1; m.depthWrite = true; m.needsUpdate = true; } }
    fadedNow.clear(); return; }
  const ax = camera.position.x, az = camera.position.z, bx = koda.pos.x, bz = koda.pos.z, ky = koda.pos.y;
  const hit = new Set(), dx = bx - ax, dz = bz - az;
  for (const b of inBox(Math.min(ax, bx) - 1, Math.min(az, bz) - 1, Math.max(ax, bx) + 1, Math.max(az, bz) + 1)) {
    if (b.mud || b.top - b.base < 2.5 || b.top < ky + 1.2) continue;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, d, mn, mx] of [[ax, dx, b.minX - 0.6, b.maxX + 0.6], [az, dz, b.minZ - 0.6, b.maxZ + 0.6]]) {
      if (Math.abs(d) < 1e-6) { if (p < mn || p > mx) { ok = false; break; } continue; }
      let ta = (mn - p) / d, tb = (mx - p) / d; if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) { ok = false; break; }
    }
    if (ok && t0 < 0.97) hit.add(b);
  }
  for (const b of new Set([...fadedNow, ...hit])) {
    const hides = hit.has(b);
    if (hides !== b.faded) {
      b.faded = hides;
      for (const m of b.mats) { m.transparent = hides; m.opacity = hides ? 0.28 : 1; m.depthWrite = !hides; m.needsUpdate = true; }
    }
  }
  fadedNow.clear(); for (const b of hit) fadedNow.add(b);
}

/* ---------- collision ---------- */
// Everything has a top. `y` is how high the body's feet are: anything whose top is at or
// below the feet (plus a small step) is stood on, not walked into. Guards stay on the ground.
// Mud stops guards; Koda can wade in (and gets washed back), so `isKoda` lets him through.
// How high a step he (or a car) rides straight up: kerbs, bridge ramps, the lip where a slope starts.
let STEP_UP = 0.5;
function blocked(x, z, r, y = null, isKoda = false) {
  if (y === null) y = terrainAt(x, z);
  // Hills and dunes are walls: checked across the body's width, not just at its middle.
  if (ridgeAt(x, z) > 0.9 || ridgeAt(x + r, z) > 0.9 || ridgeAt(x - r, z) > 0.9 || ridgeAt(x, z + r) > 0.9 || ridgeAt(x, z - r) > 0.9) return RIDGE;
  for (const b of nearBlocks(x, z, r + 0.1)) {
    // A building with an inside: he comes and goes by its door; inside, he can walk the room.
    if (b.interior && isKoda) {
      const atDoor = b.doorAt && Math.hypot(x - b.doorAt.x, z - b.doorAt.z) < 1.6;
      const inRoom = x > b.minX + r && x < b.maxX - r && z > b.minZ + r && z < b.maxZ - r;
      if (atDoor || (inRoom && typeof insideB !== "undefined" && insideB === b)) continue;
    }
    // a garage bay: open once its door is up
    if (b.bay && [b.bay, ...(b.bays || [])].some(y => y.open && x > y.minX + r * 0.5 && x < y.maxX - r * 0.5 && z > y.minZ + r * 0.5 && z < y.maxZ - r * 0.5)) continue;
    if (b.mud) { if (isKoda) continue; if (b.bridgeOver) continue; if (onBridge(x, z)) continue; }
    else if ((b.ramp ? rampTop(b, x, z) : b.top) <= y + STEP_UP) continue;
    if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) { if (!b.cells || inCells(b.cells, x, z, r)) return b; }
  }
  return null;
}
const onBridge = (x, z) => WD.bridges.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
// Too steep to walk up: more than about 40 degrees.
const tooSteep = (ax, az, bx, bz) => { const d = Math.hypot(bx - ax, bz - az); return d > 1e-4 && (terrainAt(bx, bz) - terrainAt(ax, az)) / d > 0.85; };
function moveWithCollision(pos, dx, dz, r, isKoda = false) {
  // Already up on a hill somehow: every step that leads down off it is allowed.
  // Already inside something (a pole, a wall's corner, a trunk: a bump at speed can end there): any step that takes
  // you further out of it is allowed, so you never stick fast.
  const cur = blocked(pos.x, pos.z, r, pos.y, isKoda), mid = b => [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
  const ok = (nx, nz) => {
    const b = blocked(nx, nz, r, pos.y, isKoda);
    if (b === RIDGE) return ridgeAt(nx, nz) < ridgeAt(pos.x, pos.z) - 1e-4;
    if (b && cur && b === cur && b.minX !== undefined) { const [cx, cz] = mid(b); return Math.hypot(nx - cx, nz - cz) > Math.hypot(pos.x - cx, pos.z - cz) + 1e-4; }
    return !b && (onRoad(nx, nz) || !tooSteep(pos.x, pos.z, nx, nz));   // a road is never too steep to go up
  };
  const x0 = pos.x, z0 = pos.z, want = Math.hypot(dx, dz);
  if (ok(pos.x + dx, pos.z)) pos.x += dx;
  if (ok(pos.x, pos.z + dz)) pos.z += dz;
  // Jammed on a slope, a ramp, a kerb or a bridge end: pushing on for a moment lifts over it,
  // still never through a wall or a building.
  if (want > 1e-4) {
    const moved = Math.hypot(pos.x - x0, pos.z - z0);
    pos.__stuck = moved < want * 0.25 ? (pos.__stuck || 0) + 1 : 0;
    if (pos.__stuck > 10) {
      const keep = STEP_UP; STEP_UP = Math.max(STEP_UP, 1.4);
      const nx = x0 + dx, nz = z0 + dz, b = blocked(nx, nz, r, pos.y, isKoda);
      if (!b || (b === RIDGE && (onRoad(nx, nz) || ridgeAt(nx, nz) < 1.6))) { pos.x = nx; pos.z = nz; }
      STEP_UP = keep;
    }
  }
  pos.x = clamp(pos.x, 1, WORLD_W - 1);
  pos.z = clamp(pos.z, 1, WORLD_H - 1);
}
// Eyes see over low obstacles; feet don't walk through them (`walking`).
// `minTop`: how tall something must be to hide what's behind it. A crouching Koda hides
// behind a crate; standing up, only something chest-high or taller hides him.
function sightClear(ax, az, bx, bz, walking = false, minTop = 1.6) {
  const dx = bx - ax, dz = bz - az;
  const eye = Math.max(terrainAt(ax, az), terrainAt(bx, bz));
  if (!walking) { const L = Math.hypot(dx, dz); for (let s = 1; s < L; s += 2) if (ridgeAt(ax + dx * s / L, az + dz * s / L) > 2.2) return false; }
  for (const b of inBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz))) {
    if (!walking && (b.mud || b.top - Math.max(b.base, eye - 0.5) < minTop)) continue;   // eyes see over low things and mud
    if (walking && b.mud && onBridge((ax + bx) / 2, (az + bz) / 2)) continue;
    for (const c of (walking && b.cells) ? b.cells : [b]) {
      let t0 = 0, t1 = 1;
      for (const [p, d, mn, mx] of [[ax, dx, c.minX, c.maxX], [az, dz, c.minZ, c.maxZ]]) {
        if (Math.abs(d) < 1e-6) { if (p < mn || p > mx) { t0 = 2; break; } continue; }
        let ta = (mn - p) / d, tb = (mx - p) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) break;
      }
      if (t0 <= t1 && t0 < 1) return false;
    }
  }
  return true;
}
// A free spot near (x, z), not inside a building.
function freeSpot(x, z, r = 1.2, rand = Math.random) {
  for (let i = 0; i < 60; i++) {
    const a = rand() * Math.PI * 2, d = i * 0.35;
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    // Out in the open: not tucked inside a building's walls, where nobody could reach.
    if (!blocked(px, pz, r) && !onRiver(px, pz, r) && !nearBlocks(px, pz, 0.1).some(b => b.cells && px > b.minX && px < b.maxX && pz > b.minZ && pz < b.maxZ)) return { x: px, z: pz };
  }
  return { x, z };
}


/* ---------- the map maker's world (GG) ----------
   When the game is built from public/gill/world/gauteng.js, every house, shop and service on the map
   maker's sheets is built where it was drawn, facing its street, in its own look. Only the ones near you
   stand at any time: as you travel, the town ahead is built and the one behind is taken down, so the
   whole of Gauteng fits on a phone. */
const GG_MODEL = { rdp: ["rdp", 4.2, 9], rdp2: ["rdp2", 4.6, 10], matchbox: ["matchbox", 5, 9], wendy: ["wendy", 2.9, 6], townhouse: ["townhouse", 7, 13], tuscan: ["tuscan", 8, 17],
  apartments: ["apartments", 16, 15], flats: ["flats", 14, 14], hostelblock: ["hostelblock", 10, 22], office: ["office", 40, 17], warehouse: ["warehouse", 9, 24], shopstrip: ["shopstrip", 5, 20],
  spaza: ["spaza", 3.4, 7], tuckshop: ["tuckshop", 3.5, 6], shebeen: ["shebeen", 4.6, 11], church: ["church", 11, 18], clinic: ["clinic", 5.2, 15], school: ["school", 5.6, 20], library: ["library", 8, 16],
  hospital: ["hospital", 12, 22], firestation: ["firestation", 8, 16], studio: ["studio", 6, 12], gym: ["gym", 7, 14], mall: ["mall", 12, 30], ghosthouse: ["ghosthouse", 12, 18],
  taxirank: ["taxirank", 6, 24], filling: ["filling", 6, 18], trainstation: ["trainstation", 9, 34] };
const GG_HOUSES = GG ? GG.towns.flatMap(t => t.houses.map(h => ({ ...h, town: t.id, made: null, busy: false }))) : [];
const GG_R = phone ? 240 : 480;   // how far away houses stand
// Each house's look: 0 as built, 1 to 5 one of the house colours, so no two neighbours match.
const GG_LOOK = new Map();
for (const h of GG_HOUSES) GG_LOOK.set(paintKey(h.x, h.z), h.look || 0);
// A house faces the street it stands on: the side of its plot nearest the road.
function ggFacing(h) {
  let best = null;
  for (const r of WD.roads) { if (r.town !== h.town) continue; for (let k = 0; k + 1 < r.points.length; k++) {
    const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
    const t = clamp(((h.x - ax) * vx + (h.z - az) * vz) / L, 0, 1), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(px - h.x, pz - h.z);
    if (!best || d < best.d) best = { d, px, pz }; } }
  if (!best || best.d > 60) return (h.rot || 0) * Math.PI / 2;
  return Math.atan2(best.px - h.x, best.pz - h.z);
}
async function ggMake(h) {
  if (h.made || h.busy) return; h.busy = true;
  const [model, ht, foot] = GG_MODEL[h.type] || ["matchbox", 5, 9];
  h.yaw = h.yaw ?? ggFacing(h);
  const blk = await placeBuilding(model, h.x, h.z, h.yaw, ht, Math.max(foot, Math.max(h.w, h.d)), true, false);
  h.busy = false;
  if (!blk) return;
  // traffic lights are thin poles at the kerb: nothing to bump into, so they never stop a car
  if (h.type === "trafficlight") { const i = blockers.indexOf(blk); if (i >= 0) blockers.splice(i, 1); }
  blk.ggId = h.id; blk.address = h.address; h.made = blk;
  if (!ggNear(h, GG_R + 140)) ggUnmake(h);   // walked off while it was loading
}
function ggUnmake(h) {
  const b = h.made; if (!b) return; h.made = null;
  if (b.mesh && b.mesh.parent) b.mesh.parent.remove(b.mesh);
  const i = blockers.indexOf(b); if (i >= 0) { blockers.splice(i, 1); if (typeof navMark === "function") navMark(b); }
  const f = FAR_CULL.indexOf(b.mesh); if (f >= 0) FAR_CULL.splice(f, 1);
  if (b.mesh) b.mesh.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) m.dispose && m.dispose(); });
}
const ggP = () => { try { if (koda && koda.pos && koda.pos.lengthSq()) return koda.pos; } catch (e) {} return GG.spawns.start; };
const ggNear = (h, r) => { const p = ggP(); return Math.hypot(h.x - p.x, h.z - p.z) < r; };
// Block paving and the lakes and rivers: drawn once, they are light.
const GG_PAVE_MAT = {};
function ggGroundExtras() {
  const PAVE = { cbd: "mc", market: "mc", flats: "mc", services: "mc", industrial: "lc", school: "mc" };   // townships, suburbs and the HQ grounds keep their earth and grass
  for (const t of GG.towns) for (const b of t.blocks) { const kind = PAVE[b.type]; if (!kind) continue;
    // one texture and material per kind of paving (phones only allow so many drawn textures), tiled by the plane's own UVs
    const mat = GG_PAVE_MAT[kind] || (GG_PAVE_MAT[kind] = new THREE.MeshStandardMaterial({ map: groundTexture(kind), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 1.5 }));
    const geo = new THREE.PlaneGeometry(b.w, b.d), uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * b.w / 8, uv.getY(i) * b.d / 8);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2; m.position.set(b.x + b.w / 2, terrainAt(b.x + b.w / 2, b.z + b.d / 2) + 0.02, b.z + b.d / 2); m.receiveShadow = true; scene.add(m); }
  // parks: trees across the grass, one for about every 500 square metres
  for (const t of GG.towns) for (const b of t.blocks.filter(b => b.type === "park")) { const n = Math.min(30, Math.round(b.w * b.d / 500));
    for (let i = 0; i < n; i++) { const r1 = Math.abs(Math.sin((b.x + i) * 12.9898 + b.z * 78.233) * 43758.5453) % 1, r2 = Math.abs(Math.sin(b.x * 3.1 + (b.z + i) * 17.7) * 9631.17) % 1;
      placeTree({ model: "jacaranda", x: b.x + 8 + r1 * (b.w - 16), z: b.z + 8 + r2 * (b.d - 16), h: 6 + r1 * 4, yaw: r2 * 6.28 }); } }
  // water: every wet cell's row joined into strips, one mesh for all of them
  const pos = [], idx = [], add = (x0, z0, x1, z1) => { const n = pos.length / 3; pos.push(x0, -0.55, z0, x1, -0.55, z0, x1, -0.55, z1, x0, -0.55, z1); idx.push(n, n + 2, n + 1, n, n + 3, n + 2); };
  const strips = (sh, skip) => { for (let j = 0; j < sh.r; j++) { let i0 = -1; for (let i = 0; i <= sh.c; i++) { const x = sh.x0 + i * sh.cell, z = sh.z0 + j * sh.cell, wet = i < sh.c && sh.g[j * sh.c + i] === "w" && !(skip && skip(x, z));
    if (wet && i0 < 0) i0 = i; if (!wet && i0 >= 0) { add(sh.x0 + i0 * sh.cell, z, x, z + sh.cell); i0 = -1; } } } };
  for (const t of GGR.towns) strips(t);
  strips(GGR.world, (x, z) => GGR.towns.some(t => x >= t.x0 && x < t.x0 + t.w && z >= t.z0 && z < t.z0 + t.h));
  if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const water = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x2f5f78, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.86 })); water.receiveShadow = true; scene.add(water); window.GILL_WATER = water; }
}
async function ggBuildCity(onProgress) {
  ggGroundExtras(); ggRails();
  const p = GG.spawns.start, near = GG_HOUSES.filter(h => Math.hypot(h.x - p.x, h.z - p.z) < GG_R).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  let done = 0; const q = near.slice();
  const worker = async () => { while (q.length) { await ggMake(q.shift()); done++; onProgress && onProgress(done / near.length); } };
  await Promise.all([worker(), worker(), worker(), worker()]);
}
let ggT = 0, ggQueue = 0;
function ggStreamTick(dt) {
  if (!GG || (ggT -= dt) > 0) return; ggT = 0.6;
  const p = koda.pos;
  // take down what's far behind, then build what's ahead, nearest first, a few at a time
  for (const h of GG_HOUSES) if (h.made && Math.hypot(h.x - p.x, h.z - p.z) > GG_R + 140) ggUnmake(h);
  if (ggQueue > 0) return;
  const want = GG_HOUSES.filter(h => !h.made && !h.busy && Math.hypot(h.x - p.x, h.z - p.z) < GG_R).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, phone ? 8 : 24);
  ggQueue = want.length; for (const h of want) ggMake(h).finally(() => { ggQueue--; });
}
// Where am I: the nearest house's street and town ("Plaatje Close, Monte Sole"), or the open road.
function ggWhere(x, z) {
  const t = GG.towns.find(t => x >= t.x && x < t.x + t.w && z >= t.z && z < t.z + t.h);
  let best = null, bd = 60; for (const h of GG_HOUSES) { if (t && h.town !== t.id) continue; const d = Math.hypot(h.x - x, h.z - z); if (d < bd) { bd = d; best = h; } }
  if (best) return { place: best.address.replace(/^\d+\s+/, ""), town: t ? t.name : "" };
  if (t) return { place: t.name, town: t.name };
  let road = null, rd = 40; for (const r of WD.roads) { if (r.town) continue; for (let k = 0; k + 1 < r.points.length; k++) { const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, tt = clamp(((x - ax) * vx + (z - az) * vz) / L, 0, 1), d = Math.hypot(ax + vx * tt - x, az + vz * tt - z); if (d < rd) { rd = d; road = r; } } }
  return { place: road ? road.name : "Open veld", town: "" };
}
// Safe: inside a market, a clinic's or school's grounds, or your own home. Enforcers and pranks stay out.
function ggSafe(x, z) {
  if (!GG) return false;
  if (GG.safe.some(s => x >= s.x && x <= s.x + s.w && z >= s.z && z <= s.z + s.d)) return true;
  const d = typeof life !== "undefined" && life.home && typeof homeDoor === "function" && homeDoor(); return !!(d && Math.hypot(d.x - x, d.z - z) < 16);
}
// Knocked out: you wake at the nearest clinic or hospital.
function ggClinic(x, z) {
  let best = null, bd = 1e9; for (const [k, list] of Object.entries(GG.spawns)) { if (!Array.isArray(list)) continue; for (const s of list) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } } }
  return best || GG.spawns.start;
}

// Speed: the road's limit (km/h on the map: 120 N roads, 80 town ring roads, 60 streets, 40 townships), slower
// again past a school. Returned as a car's cruising speed in metres a second, in the game's own scale.
function ggLimit(e, x, z) {
  let kmh = e && e.limit || 60;
  if (GG.speed.some(s => x >= s.x && x <= s.x + s.w && z >= s.z && z <= s.z + s.d)) kmh = Math.min(kmh, 40);
  return kmh / 5.4;   // 60 km/h streets: 11 m/s, as the city's traffic always drove; 120 on the N roads: 22
}
// How busy it is here, from the map maker's blocks: 1 a busy city centre, a little on the open road.
let ggBusyAt = { t: 0, people: 0.5, cars: 0.5 };
function ggBusy() {
  const now = performance.now(); if (now - ggBusyAt.t < 2000) return ggBusyAt;
  const p = koda.pos; let people = 0.12, cars = 0.25;
  // painted crowds where you stand set it outright: busy or quiet, as drawn in the map maker
  let pp = null, pc = null; for (const c of GG.crowd) if (c.paint && p.x >= c.x && p.x < c.x + c.w && p.z >= c.z && p.z < c.z + c.d) { if (c.people != null) pp = c.people; if (c.cars != null) pc = c.cars; }
  if (pp != null && pc != null) return (ggBusyAt = { t: now, people: pp, cars: pc });
  for (const c of GG.crowd) { if (c.paint) continue; const d = Math.max(0, c.x - p.x, p.x - c.x - c.w) + Math.max(0, c.z - p.z, p.z - c.z - c.d); if (d < 120) { const k = 1 - d / 120; people = Math.max(people, c.people * k); cars = Math.max(cars, c.cars * k); } }
  return (ggBusyAt = { t: now, people: pp ?? people, cars: pc ?? cars });
}
const ggPeople = () => 0.3 + 1.2 * ggBusy().people;
const ggCars = () => Math.max(2, Math.round(TRAFFIC_N * (0.25 + 0.6 * ggBusy().cars)));   // a few cars, spread out: queues of them cost more than they add
// Railways: the map maker's lines on the ground, ballast and two steel rails, with a station platform at each
// station; a hover train runs each line end to end and back, and only on its track.
const GG_TRAINS = [];
function ggOffset(pts, d) {
  return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - (b[1] - a[1]) / L * d, p[1] + (b[0] - a[0]) / L * d]; });
}
function ggRails() {
  const ballast = new THREE.MeshStandardMaterial({ color: 0x6d6259, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9bcc2, metalness: 0.8, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
  for (const r of GG.rails) { if (r.level !== "ground" || r.points.length < 2) continue;
    ribbon(r.points, 3.4, 0.04, ballast); for (const s of [-0.75, 0.75]) ribbon(ggOffset(r.points, s), 0.12, 0.12, steel);
    const segs = []; let len = 0; for (let k = 0; k + 1 < r.points.length; k++) { const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], L = Math.hypot(bx - ax, bz - az); segs.push({ ax, az, bx, bz, L, s0: len }); len += L; }
    if (len > 60) GG_TRAINS.push({ r, segs, len, s: Math.random() * len, dir: 1, cars: [], made: false, wait: 0 }); }
  for (const k of GG.marks.filter(k => k.type === "station")) placeBuilding("x-station", k.x, k.z, (k.rot || 0) * Math.PI / 2, 4.5, 30, true, true);
}
function ggTrackAt(t, s) { s = clamp(s, 0, t.len); const g = t.segs.find(g => s <= g.s0 + g.L) || t.segs[t.segs.length - 1], u = (s - g.s0) / (g.L || 1);
  return { x: g.ax + (g.bx - g.ax) * u, z: g.az + (g.bz - g.az) * u, yaw: Math.atan2(g.bx - g.ax, g.bz - g.az) }; }
async function ggTrainMake(t) {
  t.made = true; const src = await staticModel("x-train"); if (!src) return;
  for (let i = 0; i < 3; i++) { const m = src.clone(true), b = new THREE.Box3().setFromObject(m), sz = b.getSize(new THREE.Vector3()); m.scale.setScalar(18 / Math.max(sz.x, sz.z, 0.01)); if (sz.x > sz.z) m.rotation.y = Math.PI / 2;
    const g = new THREE.Group(); g.add(m); const b2 = new THREE.Box3().setFromObject(g); m.position.y -= b2.min.y; scene.add(g); t.cars.push(g); }
}
function ggTrainTick(dt) {
  if (!GG || !koda) return;
  for (const t of GG_TRAINS) {
    // runs at 20 m/s, waits 8 s at each end, then heads back
    if (t.wait > 0) t.wait -= dt; else { t.s += t.dir * 20 * dt; if (t.s > t.len - 30 || t.s < 30) { t.s = clamp(t.s, 30, t.len - 30); t.dir = -t.dir; t.wait = 8; } }
    const head = ggTrackAt(t, t.s), near = Math.hypot(head.x - koda.pos.x, head.z - koda.pos.z) < 700;
    if (near && !t.made) ggTrainMake(t);
    t.cars.forEach((g, i) => { g.visible = near; if (!near) return; const p = ggTrackAt(t, t.s - t.dir * i * 19); g.position.set(p.x, terrainAt(p.x, p.z) + 0.5, p.z); g.rotation.y = p.yaw; });
  }
}

// Traffic lights at every crossing of two town streets: a pole on two opposite corners. They stand and go with
// the houses around them, so they're added to the same list.
if (GG) (function ggJunctions() {
  const R = WD.roads.filter(r => r.town && r.cls !== "lane"), seen = [];
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { const A = R[i], B = R[j]; if (A.town !== B.town) continue;
    for (let a = 0; a + 1 < A.points.length; a++) for (let b = 0; b + 1 < B.points.length; b++) {
      const [ax, az] = A.points[a], [bx, bz] = A.points[a + 1], [cx, cz] = B.points[b], [dx, dz] = B.points[b + 1];
      const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(den) < 1e-6) continue;
      const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
      if (t < -0.01 || t > 1.01 || u < -0.01 || u > 1.01) continue;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (seen.some(p => Math.hypot(p[0] - x, p[1] - z) < 20)) continue; seen.push([x, z]);
      const off = Math.max(A.width, B.width) / 2 + 1.6, L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L;
      for (const sg of [-1, 1]) GG_HOUSES.push({ id: "tl" + seen.length + sg, type: "trafficlight", x: x + (ux + uz) * off * sg, z: z + (uz - ux) * off * sg, rot: 0, w: 1, d: 1, town: A.town, made: null, busy: false, yaw: Math.atan2(-ux * sg, -uz * sg), address: "" });
    } }
})();
GG_MODEL.trafficlight = ["trafficlight", 5.2, 1.6];
// Street lights that light the street: the lamps nearest you at night each carry a real light (a few at a time).
const GG_LAMPS = [];
function ggLampTick() {
  if (!GG || !koda) return;
  if (!GG_LAMPS.length) for (let i = 0; i < (phone ? 0 : 2); i++) { const l = new THREE.PointLight(0xffc98a, 0, 28, 1.2); scene.add(l); GG_LAMPS.push(l); }
  const night = 1 - DAY.light; if (night < 0.15) { for (const l of GG_LAMPS) l.intensity = 0; return; }
  const p = koda.pos, near = lamps.filter(l => Math.abs(l.x - p.x) < 60 && Math.abs(l.z - p.z) < 60).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  GG_LAMPS.forEach((l, i) => { const m = near[i]; if (!m) { l.intensity = 0; return; } l.position.set(m.x, m.y - 0.3, m.z); l.intensity = 70 * night; });
}
// The map, in the map maker's colours: the land, the water, and every block in its own colour.
let GG_MAPIMG = null;
function ggMapImage() {
  if (GG_MAPIMG) return GG_MAPIMG;
  const S = 4, c = document.createElement("canvas"); c.width = Math.ceil(WORLD_W / S); c.height = Math.ceil(WORLD_H / S);
  const g = c.getContext("2d"), img = g.createImageData(c.width, c.height), COL = { m: [90, 74, 107], h: [75, 90, 67], f: [47, 90, 58], v: [107, 106, 58], d: [138, 106, 62], w: [36, 71, 110] };
  for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) { const k = (j * c.width + i) * 4, col = COL[GGR.at(i * S, j * S)] || COL.v; img.data[k] = col[0]; img.data[k + 1] = col[1]; img.data[k + 2] = col[2]; img.data[k + 3] = 255; }
  g.putImageData(img, 0, 0);
  const BC = { township: "#7d5a3c", suburb: "#4f7a55", cbd: "#5d6578", flats: "#6e5a80", industrial: "#6b6457", market: "#8a4f63", school: "#5f7a8a", park: "#3e6e46", farm: "#7a7a3e", base: "#4a2a8a", services: "#4f7476", land: "#3d6b5e", farmland: "#8f8a3c" };
  for (const t of GG.towns) for (const b of t.blocks) { g.fillStyle = BC[b.type] || "#555"; g.fillRect(b.x / S, b.z / S, b.w / S, b.d / S); }
  return (GG_MAPIMG = c);
}
/* ---------- arm correction (ported from Feelz Run's char3d.js) ----------
   The moves were made on bodies with narrower shoulders, so arms sink into
   chests and hands fold across the middle. After each animation step the arms
   are turned out until elbows and hands sit beside the body, and running arms
   swing opposite the legs. Same numbers as Feelz Run. */
function keepRest(root, bone) {
  const list = root.userData.rest || (root.userData.rest = []);
  if (!list.some(r => r.bone === bone)) list.push({ bone, q: bone.quaternion.clone() });
}
function restoreRest(root) { for (const r of root.userData.rest || []) r.bone.quaternion.copy(r.q); }
const findBone = (root, re) => { let f = null; root.traverse(o => { if (!f && o.isBone && re.test(o.name)) f = o; }); if (f) keepRest(root, f); return f; };
const ARM_SWING = 0.3;
const _sw = { a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), pq: new THREE.Quaternion(), axis: new THREE.Vector3(), rq: new THREE.Quaternion() };
function armSwing(root, amount) {
  if (!root.userData.swing) root.userData.swing = ["Left", "Right"].map(sd => ({ arm: findBone(root, new RegExp(sd + "Arm$")), hip: findBone(root, new RegExp(sd + "UpLeg$")), knee: findBone(root, new RegExp(sd + "Leg$")) }));
  root.updateMatrixWorld(true);
  root.getWorldQuaternion(_sw.rq);
  _sw.axis.set(1, 0, 0).applyQuaternion(_sw.rq).normalize();
  for (const side of root.userData.swing) {
    if (!side.arm || !side.hip || !side.knee) continue;
    side.hip.getWorldPosition(_sw.a); side.knee.getWorldPosition(_sw.b);
    root.worldToLocal(_sw.a); root.worldToLocal(_sw.b);
    const len = Math.max(1e-4, _sw.a.distanceTo(_sw.b));
    const legFwd = Math.max(-1, Math.min(1, (_sw.b.z - _sw.a.z) / len / 0.6));
    side.arm.parent.getWorldQuaternion(_sw.pq);
    _sw.q.setFromAxisAngle(_sw.axis, legFwd * amount);
    side.arm.quaternion.premultiply(_sw.pq.clone().invert().multiply(_sw.q).multiply(_sw.pq));
    side.arm.updateMatrixWorld(true);
  }
}
const ARM_CLEAR = 1.05, ARM_CLEAR_MAX = 0.7, ARM_CLAVICLE = 0.3, HAND_CLEAR = 0.85, HAND_CLEAR_MAX = 0.9, BODY_DEPTH = 0.55;
const ARM_WIDE = 1.9, ARM_WIDE_MAX = 1.1, ARM_WIDE_LIFT = 0.45;
const _ac = {};
for (const k of ["c", "l", "r", "e", "s", "lat", "up", "fwd", "n", "t"]) _ac[k] = new THREE.Vector3();
_ac.q = new THREE.Quaternion(); _ac.pq = new THREE.Quaternion();
function armClear(root, wide) {
  if (!root.userData.clear) {
    const chest = findBone(root, /Spine2$/) || findBone(root, /Spine1$/), neck = findBone(root, /Neck$/);
    root.userData.clear = { chest, neck, sides: ["Left", "Right"].map(sd => ({ clav: findBone(root, new RegExp(sd + "Shoulder$")), arm: findBone(root, new RegExp(sd + "Arm$")), fore: findBone(root, new RegExp(sd + "ForeArm$")) })) };
  }
  const C = root.userData.clear;
  if (!C.chest || !C.neck || C.sides.some(sd => !sd.arm || !sd.fore)) return;
  root.updateMatrixWorld(true);
  const W = (b, v) => b.getWorldPosition(v);
  W(C.sides[0].arm, _ac.l); W(C.sides[1].arm, _ac.r);
  const sw = _ac.l.distanceTo(_ac.r) / 2;
  if (sw < 1e-5) return;
  _ac.c.addVectors(_ac.l, _ac.r).multiplyScalar(0.5);
  _ac.lat.subVectors(_ac.l, _ac.r).normalize();
  W(C.neck, _ac.up); W(C.chest, _ac.t); _ac.up.sub(_ac.t);
  _ac.up.addScaledVector(_ac.lat, -_ac.up.dot(_ac.lat)).normalize();
  _ac.fwd.crossVectors(_ac.lat, _ac.up).normalize();
  const outOf = (sd, k) => { W(sd.fore, _ac.e); return k * _ac.e.sub(_ac.c).dot(_ac.lat) / sw; };
  const turn = (bone, ang) => {
    bone.parent.getWorldQuaternion(_ac.pq);
    _ac.q.setFromAxisAngle(_ac.fwd, ang);
    bone.quaternion.premultiply(_ac.pq.clone().invert().multiply(_ac.q).multiply(_ac.pq));
    bone.updateMatrixWorld(true);
  };
  C.sides.forEach((sd, i) => {
    const k = i === 0 ? 1 : -1;
    W(sd.arm, _ac.s); W(sd.fore, _ac.e);
    _ac.n.subVectors(_ac.e, _ac.s);
    if (_ac.n.dot(_ac.up) > 0) return;
    const ex = outOf(sd, k);
    const want = wide ? ARM_WIDE : ARM_CLEAR;
    if (ex >= want) return;
    // Seen from above, an elbow in front of the chest still reads as folded in, so no exception for depth here.
    const upper = Math.max(0.2, Math.hypot(_ac.n.dot(_ac.lat), _ac.n.dot(_ac.up)) / sw);
    const ang = Math.min(wide ? ARM_WIDE_MAX : ARM_CLEAR_MAX, (want - ex) / upper);
    const share = sd.clav ? ARM_CLAVICLE : 0;
    if (sd.clav) turn(sd.clav, ang * share);
    turn(sd.arm, ang * (1 - share));
    if (outOf(sd, k) < ex) { if (sd.clav) turn(sd.clav, -2 * ang * share); turn(sd.arm, -2 * ang * (1 - share)); }
  });
  const handOf = sd => sd.hand || (sd.hand = (() => { let f = null; sd.fore.traverse(o => { if (!f && o !== sd.fore && o.isBone && /Hand$/.test(o.name)) f = o; }); return f; })());
  C.sides.forEach((sd, i) => {
    const k = i === 0 ? 1 : -1;
    const hand = handOf(sd);
    if (!hand) return;
    const handOut = () => { W(hand, _ac.e); return k * _ac.e.sub(_ac.c).dot(_ac.lat) / sw; };
    const hx = handOut();
    if (hx >= HAND_CLEAR) return;
    W(sd.fore, _ac.s); W(hand, _ac.e);
    const fore = Math.max(0.2, _ac.s.distanceTo(_ac.e) / sw);
    const ang = Math.min(HAND_CLEAR_MAX, (HAND_CLEAR - hx) / fore);
    _ac.n.subVectors(_ac.e, _ac.s).normalize();
    _ac.t.crossVectors(_ac.n, _ac.lat);
    if (_ac.t.lengthSq() < 1e-6) return;
    _ac.t.normalize();
    const spin = (bone, a) => { bone.parent.getWorldQuaternion(_ac.pq); _ac.q.setFromAxisAngle(_ac.t, a); bone.quaternion.premultiply(_ac.pq.clone().invert().multiply(_ac.q).multiply(_ac.pq)); bone.updateMatrixWorld(true); };
    spin(sd.fore, ang);
    if (handOut() < hx) spin(sd.fore, -2 * ang);
  });
  if (wide) for (const sd of C.sides) {
    const hand = handOf(sd);
    if (!hand) continue;
    const ahead = () => { W(hand, _ac.e); W(sd.arm, _ac.s); return _ac.e.sub(_ac.s).dot(_ac.fwd); };
    const before = ahead();
    const swing = a => { sd.arm.parent.getWorldQuaternion(_ac.pq); _ac.q.setFromAxisAngle(_ac.lat, a); sd.arm.quaternion.premultiply(_ac.pq.clone().invert().multiply(_ac.q).multiply(_ac.pq)); sd.arm.updateMatrixWorld(true); };
    swing(ARM_WIDE_LIFT);
    if (ahead() < before) swing(-2 * ARM_WIDE_LIFT);
  }
}

/* ---------- animated characters ---------- */
// Keep moves in place: the game moves the body, not the clip. Each clip's sideways and
// forward hip motion is centred on the resting spot, so changing moves never makes a body
// jump, but the sway inside a clip is kept: the hips carry the legs, so flattening the sway
// makes planted feet slide from side to side. Moves that travel (flips, vaults) have their
// travel taken out in a straight line from first frame to last, so they land where they began.
// Some skeletons stand with Y up, others were built with Z up. The axis the hips sit
// furthest along at rest is "up"; the bounce on that axis stays as it is.
function stripRootMotion(clip, rest) {
  const r = [rest.x, rest.y, rest.z];
  const up = r.map(Math.abs).indexOf(Math.max(...r.map(Math.abs)));
  const tall = Math.abs(r[up]) || 1;
  for (const t of clip.tracks) {
    if (!/hips\.position$/i.test(t.name)) continue;
    const v = t.values, n = v.length / 3;
    // Jumps and climbs where the game itself lifts the body: the clip's own rise is taken out
    // (crouches stay), so he doesn't go up twice.
    if (/^(bigjump|wallclimb)$/.test(clip.name)) for (let i = 0; i < n; i++) { const k = i * 3 + up; if (Math.abs(v[k]) > Math.abs(r[up])) v[k] = r[up]; }
    for (let a = 0; a < 3; a++) {
      if (a === up || n < 1) continue;
      const first = v[a], last = v[(n - 1) * 3 + a];
      if (Math.abs(last - first) > 0.25 * tall) {
        for (let i = 0; i < n; i++) v[i * 3 + a] += r[a] - (first + (last - first) * i / Math.max(1, n - 1));
      } else {
        let m = 0;
        for (let i = 0; i < n; i++) m += v[i * 3 + a];
        m /= n;
        for (let i = 0; i < n; i++) v[i * 3 + a] += r[a] - m;
      }
    }
  }
}
// How fast a walking or running clip carries the body, in metres a second at this body's size:
// the speed a planted foot slides back while it is on the ground. Playing the clip at
// (ground speed / this) keeps the feet locked to the ground instead of skating.
const STRIDE_CLIPS = /^(walk|run|sprint|crouch_walk|jog)$/;
function measureStride(actor, name) {
  const act = actor.clips[name], clip = act.getClip(), feet = [];
  actor.model.traverse(o => { if (o.isBone && /(Left|Right)Foot$/.test(o.name)) feet.push(o); });
  if (feet.length < 2 || clip.duration <= 0) return 0;
  act.reset(); act.play();
  const v = new THREE.Vector3(), rows = [], step = 1 / 60;
  for (let t = 0; t <= clip.duration + 1e-4; t += step) {
    actor.mixer.setTime(t);
    actor.root.updateMatrixWorld(true);
    rows.push(feet.map(f => { f.getWorldPosition(v); return [v.x, v.y, v.z]; }));
  }
  act.stop();
  actor.mixer.setTime(0);
  const sp = [];
  for (let k = 0; k < feet.length; k++) {
    let lo = Infinity, hi = -Infinity;
    for (const r of rows) { lo = Math.min(lo, r[k][1]); hi = Math.max(hi, r[k][1]); }
    const near = lo + Math.max(0.02, (hi - lo) * 0.15);
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1][k], b = rows[i][k];
      if (a[1] < near && b[1] < near) sp.push(Math.hypot(b[0] - a[0], b[2] - a[2]) / step);
    }
  }
  if (!sp.length) return 0;
  sp.sort((a, b) => a - b);
  return sp[Math.floor(sp.length * 0.9)];   // the steady part of the stance, not the lift-off and landing
}
class Actor {
  constructor(gltf, metres) {
    this.root = new THREE.Group();
    const model = gltf.scene;
    this.root.add(model);
    this.root.updateMatrixWorld(true);
    // Measured by the skeleton, the way Feelz Run does it.
    let lo = Infinity, hi = -Infinity, hips = null;
    const v = new THREE.Vector3();
    model.traverse(o => {
      if (o.isBone) { o.getWorldPosition(v); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); if (!hips && /hips$/i.test(o.name)) hips = o; }
    });
    if (!isFinite(lo)) { const box = new THREE.Box3().setFromObject(model); lo = box.min.y; hi = box.max.y; }
    const k = metres / Math.max(0.01, hi - lo);
    model.scale.multiplyScalar(k);
    // The lowest bone is the ankle or toe joint, not the sole: lift a touch so feet stand on the ground, not in it.
    model.position.y = -lo * k + metres * 0.045;
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    // How high the hips are standing: a rider's hips sit on the saddle.
    if (hips) { this.root.updateMatrixWorld(true); hips.getWorldPosition(v); this.hipsH = v.y; }
    this.mixer = new THREE.AnimationMixer(model);
    this.clips = {};
    const rest = hips ? hips.position.clone() : new THREE.Vector3(0, 1, 0);
    for (const c of gltf.animations) { stripRootMotion(c, rest); this.clips[c.name] = this.mixer.clipAction(c); }
    this.current = null;
    this.model = model;
    this.baseY = model.position.y;
    this.pos = this.root.position;
    this.yaw = 0;
    this.stride = {};
    for (const n in this.clips) if (STRIDE_CLIPS.test(n)) { const s = measureStride(this, n); if (s > 0.3) this.stride[n] = s; }
    this.last = this.pos.clone();
    this.vel = 0;
  }
  has(name) { return !!this.clips[name]; }
  play(name, { once = false, fade = 0.15, speed = 1, from = 0 } = {}) {
    // In the saddle the legs belong to the horse: walking and running moves become sitting.
    if (this.seated && /^(walk|run|sprint|crouch_walk|crouch_idle|swim|tread|turn180)$/.test(name)) name = this.has("idle") ? "idle" : "fight_idle";
    const a = this.clips[name];
    if (!a) return 0;
    if (this.current === a && !once) { a.timeScale = speed; return a.getClip().duration; }
    // Looping moves don't swap back and forth faster than this: that flicker reads as a glitch.
    if (!once && this.current && this.held < 0.22 && this.current.loop !== THREE.LoopOnce) return a.getClip().duration;
    this.held = 0;
    a.reset();
    if (from) a.time = from;
    a.timeScale = speed;
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.enabled = true;
    if (this.current && this.current !== a) a.crossFadeFrom(this.current, fade, false);
    a.play();
    this.current = a;
    return a.getClip().duration / speed;
  }
  face(yaw, t) { this.yaw = angleLerp(this.yaw, yaw, t); this.root.rotation.y = this.yaw; }
  faceTo(x, z, t = 1) { this.face(Math.atan2(x - this.pos.x, z - this.pos.z), t); }
  update(dt) {
    this.held = (this.held || 0) + dt;
    // The feet keep pace with the ground: a walk or run plays as fast as the body really moves.
    if (dt > 0) {
      const moved = Math.hypot(this.pos.x - this.last.x, this.pos.z - this.last.z) / dt;
      this.vel += (Math.min(moved, 20) - this.vel) * Math.min(1, dt * 10);
      this.last.copy(this.pos);
      const cur = this.current, nm = cur && cur.getClip().name, st = nm && this.stride[nm];
      if (st && cur.loop !== THREE.LoopOnce) cur.timeScale = clamp(this.vel / st, 0.55, 2.2);
    }
    restoreRest(this.model);
    this.mixer.update(dt);
    const name = this.current ? this.current.getClip().name : "";
    if (this.native) { if (this.armIn) armsIn(this.model, this.armIn); if (this.reach > 0.01 && !this.seated) armsReach(this.model, this.reach); }   // rigged and animated in Mixamo: only the arm width is tuned
    else if (!window.GILL_RAW) {
      if (/^(run|sprint)$/.test(name)) armSwing(this.model, ARM_SWING);
      if (!/^(punch|kick|takedown|hit|ko|alert|flykick|jump|spinkick)$/.test(name)) armClear(this.model, /^crouch/.test(name));
    }
    if (this.seated) {
      seatPose(this.model, MOUNT_POSE[this.seated.kind] || MOUNT_POSE.horse);
      // Riding: he rises and falls with the horse's stride, leans in when it gallops, and sways a little.
      const v = this.seated.v || 0, t = performance.now() / 1000, gal = v > 6;
      const bob = v > 0.3 ? Math.abs(Math.sin(t * (gal ? 8.5 : 5.5))) * Math.min(gal ? 0.11 : 0.06, 0.012 + v * 0.006) : Math.sin(t * 1.3) * 0.006;
      this.model.position.y = this.baseY + this.seated.lift + bob; this.model.position.z = -0.12;
      this.model.rotation.x = (this.model.rotation.x || 0) + ((gal ? 0.22 : v > 0.3 ? 0.08 : 0) + (v > 0.3 ? Math.sin(t * (gal ? 8.5 : 5.5)) * 0.03 : 0) - (this.model.rotation.x || 0)) * 0.2;
      this.model.rotation.z = v > 0.3 ? Math.sin(t * (gal ? 4.25 : 2.75)) * 0.03 : 0;
    } else if (this.model.rotation.x || this.model.rotation.z) { this.model.rotation.x = 0; this.model.rotation.z = 0; }
  }
}
// The moves were downloaded with wide arm space so the arms clear his jacket. That reads a little
// too wide on his frame, so each upper arm is brought in toward the body by this much (radians).
const KODA_ARM_IN = 0.2;
const _ai = { f: new THREE.Vector3(), q: new THREE.Quaternion(), pq: new THREE.Quaternion(), rq: new THREE.Quaternion() };
function armsIn(root, ang) {
  if (!root.userData.armsIn) root.userData.armsIn = ["Left", "Right"].map(sd => { let f = null; root.traverse(o => { if (!f && o.isBone && new RegExp("mixamorig:?" + sd + "Arm$").test(o.name)) f = o; }); return f; });
  root.updateMatrixWorld(true);
  root.getWorldQuaternion(_ai.rq);
  _ai.f.set(0, 0, 1).applyQuaternion(_ai.rq).normalize();   // the way he faces
  root.userData.armsIn.forEach((bone, i) => {
    if (!bone) return;
    bone.parent.getWorldQuaternion(_ai.pq);
    _ai.q.setFromAxisAngle(_ai.f, (i === 0 ? -1 : 1) * ang);
    bone.quaternion.premultiply(_ai.pq.clone().invert().multiply(_ai.q).multiply(_ai.pq));
  });
}
// Hands out in front on the cart's handles while he walks it: upper arms swing forward,
// elbows bend a little. `amt` 0 to 1 eases in and out.
function armsReach(root, amt) {
  if (!root.userData.reach) root.userData.reach = ["Arm", "ForeArm"].map(part => ["Left", "Right"].map(sd => { let f = null; root.traverse(o => { if (!f && o.isBone && new RegExp("mixamorig:?" + sd + part + "$").test(o.name)) f = o; }); return f; }));
  root.updateMatrixWorld(true);
  root.getWorldQuaternion(_ai.rq);
  _ai.f.set(1, 0, 0).applyQuaternion(_ai.rq).normalize();   // across his body
  const [uppers, fores] = root.userData.reach;
  const turn = (bone, ang) => { if (!bone) return; bone.parent.getWorldQuaternion(_ai.pq); _ai.q.setFromAxisAngle(_ai.f, ang); bone.quaternion.premultiply(_ai.pq.clone().invert().multiply(_ai.q).multiply(_ai.pq)); bone.updateMatrixWorld(true); };
  for (const b of uppers) turn(b, -0.3 * amt);
  for (const b of fores) turn(b, -0.85 * amt);
}
// Characters re-rigged in Mixamo with moves made for their own bodies live with the game.
const NATIVE = { "koda.glb": "models/koda.glb?v=10", "guard.glb": "models/guard.glb" };   // ?v= changes with each new set of moves, so browsers fetch the new one
/* Everyone else moves with Koda's and the guard's moves, retargeted onto their own bodies.
   Their own moves were keyed against a different resting arm pose, which is what folded arms
   across chests and into sides (the same fault Koda had). Retargeting copies each bone's pose
   as it looks, not its raw numbers: for every frame, each bone is turned to point the way the
   source bone points, allowing for how the two bodies differ at rest. Done once per character
   kind, when it first loads. */
const MOVES_FROM = file => /^townsfolk\//.test(file) ? "koda.glb" : file === "zora.glb" ? "koda.glb" : ENEMIES[file.replace(/\.glb$/, "")] ? "guard.glb" : null;
const moveSource = {}, retargeted = {};
// Bone names from Mixamo and from the Quaternius (Unreal-style) skeleton, read as the same bones.
const UE_BONES = { pelvis: "Hips", spine_01: "Spine", spine_02: "Spine1", spine_03: "Spine2", neck_01: "Neck", Head: "Head",
  clavicle_l: "LeftShoulder", upperarm_l: "LeftArm", lowerarm_l: "LeftForeArm", hand_l: "LeftHand", thigh_l: "LeftUpLeg", calf_l: "LeftLeg", foot_l: "LeftFoot", ball_l: "LeftToeBase",
  clavicle_r: "RightShoulder", upperarm_r: "RightArm", lowerarm_r: "RightForeArm", hand_r: "RightHand", thigh_r: "RightUpLeg", calf_r: "RightLeg", foot_r: "RightFoot", ball_r: "RightToeBase" };
const boneKey = n => UE_BONES[n] || n.replace(/^mixamorig\d*:?/, "");
function retargetClips(src, dst, keepOwn, all) {
  const S = src.scene, D = dst.scene;
  // A source that has a T-pose move is measured in it, so its rest matches the Mixamo T-pose.
  const tp = src.animations.find(c => c.name === "tpose");
  if (tp) { const m0 = new THREE.AnimationMixer(S); m0.clipAction(tp).play(); m0.setTime(0); }
  S.updateMatrixWorld(true); D.updateMatrixWorld(true);
  const sb = {}, db = [];
  S.traverse(o => { if (o.isBone) sb[boneKey(o.name)] = o; });
  D.traverse(o => { if (o.isBone) db.push(o); });   // parents before children
  const qInv = new THREE.Quaternion(), tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion(), tv = new THREE.Vector3();
  const rootQ = (root) => root.getWorldQuaternion(new THREE.Quaternion()).invert();
  const sRoot = rootQ(S), dRoot = rootQ(D);
  const rel = (bone, rootInv) => rootInv.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  // At rest: how each target bone sits relative to its source twin.
  const corr = {}, dRestRel = new Map(), dParentRest = new Map(), sRestRel = new Map();
  for (const b of db) {
    dRestRel.set(b, rel(b, dRoot));
    if (!b.parent.isBone) dParentRest.set(b, rel(b.parent, dRoot));
    const s0 = sb[boneKey(b.name)]; if (s0) { sRestRel.set(b.name, rel(s0, sRoot)); corr[b.name] = rel(s0, sRoot).invert().multiply(dRestRel.get(b)); }
  }
  const sHips = sb.Hips, dHips = db.find(b => boneKey(b.name) === "Hips");
  const hipH = (bone, root) => { bone.getWorldPosition(tv); root.worldToLocal(tv); return tv.clone(); };
  const sHip0 = sHips && hipH(sHips, S), dHip0 = dHips && hipH(dHips, D);
  const k = sHip0 && dHip0 ? dHip0.y / Math.max(1e-4, sHip0.y) : 1;
  // From a skeleton built differently (Quaternius' rig), limbs follow by direction: each bone turns
  // to point where its twin points, keeping its own twist, so elbows and knees bend the right way.
  const swing = new Map(), SWING = new Set(["Spine", "Spine1", "Spine2", "Neck", "LeftShoulder", "LeftArm", "LeftForeArm", "RightShoulder", "RightArm", "RightForeArm", "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"]);
  const STILL = new Set(["LeftHand", "RightHand"]);
  let Qsd = null;
  if (tp) {
    const at = (root, bones, key) => { const o = bones(key); if (!o) return null; o.getWorldPosition(tv); root.worldToLocal(tv); return tv.clone(); };
    const sAt = key => at(S, k2 => sb[k2], key), dAt = key => at(D, k2 => db.find(o => boneKey(o.name) === k2), key);
    const basis = (L, Rr, H, N) => { const x = Rr.clone().sub(L).normalize(), up = N.clone().sub(H); up.sub(x.clone().multiplyScalar(up.dot(x))).normalize(); const z = new THREE.Vector3().crossVectors(x, up); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z)); };
    const sB = basis(sAt("LeftUpLeg"), sAt("RightUpLeg"), sAt("Hips"), sAt("Neck")), dB = basis(dAt("LeftUpLeg"), dAt("RightUpLeg"), dAt("Hips"), dAt("Neck"));
    Qsd = dB.clone().multiply(sB.clone().invert());
    for (const bn of db) {
      const key = boneKey(bn.name), s0 = sb[key]; if (!s0 || !SWING.has(key)) continue;
      const c = bn.children.find(o => o.isBone && sb[boneKey(o.name)]); if (!c) continue;
      const sc = sb[boneKey(c.name)];
      const sDir = s0.worldToLocal(sc.getWorldPosition(new THREE.Vector3())).normalize();
      swing.set(bn, { s0, sDir, dDir: c.position.clone().normalize(), rest: bn.quaternion.clone() });
    }
  }
  const tvA = new THREE.Vector3(), tvB = new THREE.Vector3(), tqS = new THREE.Quaternion();
  const mixer = new THREE.AnimationMixer(S), out = [];
  // Only the moves this character uses: the ones it came with, plus standing, walking and running.
  const need = new Set(dst.animations.map(c => c.name).concat(["idle", "walk", "run"]));
  for (const clip of src.animations) {
    if (clip.name === "tpose" || (!all && !need.has(clip.name)) || (keepOwn && keepOwn.has(clip.name))) continue;
    const act = mixer.clipAction(clip); mixer.stopAllAction(); act.reset(); act.play();
    const n = Math.max(2, Math.round(clip.duration * 20) + 1), times = new Float32Array(n);
    const qv = new Map(db.filter(b => corr[b.name]).map(b => [b, new Float32Array(n * 4)])), pv = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const t = Math.min(clip.duration, i / 20); times[i] = t;
      mixer.setTime(t); S.updateMatrixWorld(true);
      const want = new Map();
      for (const b of db) {
        const s0 = sb[boneKey(b.name)];
        const parentW = b.parent.isBone ? want.get(b.parent) : dParentRest.get(b);
        let w = s0 && corr[b.name] ? rel(s0, sRoot).multiply(corr[b.name]) : null;
        const sw = swing.get(b);
        if (sw && parentW) {
          const cand = parentW.clone().multiply(sw.rest);
          tvA.copy(sw.dDir).applyQuaternion(cand);
          tvB.copy(sw.sDir).applyQuaternion(rel(sw.s0, sRoot)).applyQuaternion(Qsd).normalize();
          w = tqS.setFromUnitVectors(tvA, tvB).clone().multiply(cand);
        } else if (Qsd && STILL.has(boneKey(b.name)) && parentW) w = parentW.clone().multiply(b.quaternion);
        else if (Qsd && w) {   // hips and head: the source's turn since rest, seen from the target's side
          const sRest = sRestRel.get(b.name);
          if (sRest) w = Qsd.clone().multiply(rel(s0, sRoot)).multiply(sRest.clone().invert()).multiply(Qsd.clone().invert()).multiply(dRestRel.get(b));
        }
        const self = w || (parentW ? parentW.clone().multiply(b.quaternion) : dRestRel.get(b));
        want.set(b, self);
        if (w && qv.has(b)) { tq.copy(parentW).invert().multiply(w); tq.toArray(qv.get(b), i * 4); }
      }
      if (sHips && dHips) {
        const p = hipH(sHips, S).sub(sHip0).multiplyScalar(k); if (Qsd) p.applyQuaternion(Qsd); p.add(dHip0);   // in the target's root space
        tv.copy(p); D.localToWorld(tv); dHips.parent.worldToLocal(tv); tv.toArray(pv, i * 3);
      }
    }
    const tracks = [];
    for (const [b, v] of qv) tracks.push(new THREE.QuaternionKeyframeTrack(b.name + ".quaternion", times, v));
    if (sHips && dHips) tracks.push(new THREE.VectorKeyframeTrack(dHips.name + ".position", times, pv));
    out.push(new THREE.AnimationClip(clip.name, clip.duration, tracks));
  }
  mixer.stopAllAction();
  // Moves only the character had (a dance, a cheer) stay its own.
  return out.concat(dst.animations.filter(c => !out.some(o => o.name === c.name)));
}
const ualMoves = {};
async function makeActor(file, metres) {
  const own = NATIVE[file], from = !own && MOVES_FROM(file);
  const g = await loadGLB(own || MODELS + file);
  if (from) {
    try {
      if (!moveSource[from]) moveSource[from] = loadGLB(NATIVE[from]);
      const src = await moveSource[from];
      if (!retargeted[file]) retargeted[file] = retargetClips(src, g, null);
      g.animations = retargeted[file].map(c => c.clone());
    } catch (e) { console.warn("retarget", file, e); }
  }
  // Everyone moves the same way: standing, walking, running, sneaking, swimming, pushing, falling
  // and getting hit come from one set (Quaternius' Universal Animation Library). Fighting moves and
  // Koda's own jump stay as they are.
  // Koda keeps his own Mixamo moves: his upright stance and walk are part of who he is.
  if (file !== "koda.glb") try {
    if (!moveSource.ual) moveSource.ual = loadGLB("models/ual.glb");
    const ual = await moveSource.ual;
    if (!ualMoves[file]) ualMoves[file] = retargetClips(ual, g, null, true).filter(c => ual.animations.some(u => u.name === c.name));
    g.animations = ualMoves[file].map(c => c.clone()).concat(g.animations.filter(c => !ualMoves[file].some(u => u.name === c.name)));
  } catch (e) { console.warn("ual", file, e); }
  const a = new Actor(g, metres);
  a.native = !!own || !!from;
  return a;
}
const forward = a => new THREE.Vector2(Math.sin(a.yaw), Math.cos(a.yaw));

/* ---------- input ---------- */
const keys = new Set();
const input = { x: 0, z: 0, mag: 0, sneak: false };
addEventListener("keydown", e => {
  if (e.repeat) return;
  keys.add(e.code);
  if (state === "card" && (e.code === "Space" || e.code === "Enter" || e.code === "KeyJ")) return cardContinue();
  if (state === "cine" && (e.code === "Space" || e.code === "Enter" || e.code === "Escape")) return cineSkip();
  if (state === "paused" && (e.code === "Escape" || e.code === "KeyP")) return resume();
  if (e.code === "KeyV" && (state === "play" || state === "build")) return cycleView();
  if (e.code === "KeyB" && state === "play" && mission && mission.def.free) return startBuild();
  if (state !== "play") return;
  if (e.code === "KeyC" || e.code === "ControlLeft") toggleSneak();
  if (e.code === "KeyJ" || e.code === "KeyK") attack();
  if (e.code === "Space") jump();
  if (e.code === "KeyE") action();
  if (e.code === "Escape" || e.code === "KeyP") pause();
});
addEventListener("keyup", e => keys.delete(e.code));
// A key let go while the game didn't have focus (alt-tab, a popup, the taskbar) never sends its
// keyup, so the game would think it's still held and Koda would keep walking. Forget them all.
addEventListener("blur", () => keys.clear());
document.addEventListener("visibilitychange", () => { if (document.hidden) keys.clear(); });
// Alt is the walk key: stop the browser using it to jump to its menu.
addEventListener("keydown", e => { if (e.key === "Alt" && state === "play") e.preventDefault(); });
addEventListener("keyup", e => { if (e.key === "Alt" && state === "play") e.preventDefault(); });
Object.defineProperty(input, "actionHeld", { get: () => keys.has("KeyE") || pad.action || input.touchAction });
function keyVector() {
  let x = 0, z = 0;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) x -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) x += 1;
  if (keys.has("KeyW") || keys.has("ArrowUp")) z -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) z += 1;
  const m = Math.hypot(x, z);
  // Shift sprints, Alt walks.
  return m ? { x: x / m, z: z / m, mag: keys.has("ShiftLeft") || keys.has("ShiftRight") ? 1 : keys.has("AltLeft") || keys.has("AltRight") ? 0.45 : 0.8 } : { x: 0, z: 0, mag: 0 };
}
const stick = { id: null, x: 0, z: 0, mag: 0 };
(function touchSetup() {
  const el = $("stick"), knob = $("knob");
  const R = 52;
  const setFrom = e => {
    const r = el.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    dx *= k; dy *= k;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const m = Math.min(1, d / R);
    stick.x = d ? dx / (d * k) : 0; stick.z = d ? dy / (d * k) : 0; stick.mag = m < 0.15 ? 0 : m;
  };
  el.addEventListener("pointerdown", e => { stick.id = e.pointerId; el.setPointerCapture(e.pointerId); setFrom(e); });
  el.addEventListener("pointermove", e => { if (e.pointerId === stick.id) setFrom(e); });
  const end = e => { if (e.pointerId !== stick.id) return; stick.id = null; stick.mag = 0; knob.style.transform = ""; };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  const tap = (id, fn) => $(id).addEventListener("pointerdown", e => { e.preventDefault(); if (state === "play") fn(); });
  tap("btnAttack", attack); tap("btnAction", action); tap("btnSneak", toggleSneak); tap("btnJump", jump);
  const hold = (id, key) => { const b = $(id); b.addEventListener("pointerdown", e => { e.preventDefault(); input[key] = true; }); for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, () => { input[key] = false; }); };
  hold("btnAction", "touchAction"); hold("btnBoost", "boostHeld"); hold("btnJump", "jumpHeld");
})();
/* Menus with a controller: the d-pad or left stick moves a highlight between the buttons on
   screen, A presses the highlighted one. With nothing highlighted yet, A presses the main
   button (Play, Start, Next, Resume). */
const MENU_OF = { title: "title", card: "card", score: "score", paused: "pause" };
const shown = id => $(id) && !$(id).classList.contains("hidden");
// The overlay on top decides where the controller goes: the bag, the style panel, the room and
// worlds panels, then the screen for the current state.
const menuId = () => shown("pack") ? "pack" : shown("style") ? "style" : shown("coop") ? "coop" : shown("worlds") ? "worlds" : MENU_OF[state];
// B on a controller: closes whatever overlay is open.
function padBack(menu) {
  if (menu === "pack") { closePack(); return true; }
  if (menu === "style") { $("styleDone").click(); return true; }
  if (menu === "coop") { $("coop").classList.add("hidden"); return true; }
  if (menu === "worlds") { $("worlds").classList.add("hidden"); return true; }
  return false;
}
const padNav = { dir: "", t: 0, el: null, last: 0 };
function menuButtons(id) {
  return [...$(id).querySelectorAll("button, a.exit-link, input[type=range]")].filter(b => !b.disabled && b.offsetParent !== null && !b.closest(".hidden"));
}
function padFocus(b) {
  if (padNav.el) padNav.el.classList.remove("padfocus");
  padNav.el = b;
  if (!b) return;
  b.classList.add("padfocus");
  b.focus({ preventScroll: true });
  b.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function padMenu(id, x, z, mag, pressA) {
  const list = menuButtons(id);
  if (padNav.el && !list.includes(padNav.el)) padFocus(null);
  const now = performance.now();
  const dir = mag > 0.5 ? (Math.abs(x) > Math.abs(z) ? (x > 0 ? "r" : "l") : (z > 0 ? "d" : "u")) : "";
  // A fresh push moves at once; holding it repeats after a short wait.
  if (dir && (dir === "l" || dir === "r") && padNav.el && padNav.el.type === "range" && (dir !== padNav.dir || now - padNav.t > 90)) {
    const r = padNav.el, st = (+r.max - +r.min) / 20;
    r.value = String(Math.min(+r.max, Math.max(+r.min, +r.value + (dir === "r" ? st : -st))));
    r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true }));
    padNav.t = now; padNav.dir = dir; return;
  }
  if (dir && (dir !== padNav.dir || now - padNav.t > (padNav.rep ? 140 : 380))) {
    padNav.rep = dir === padNav.dir; padNav.t = now;
    if (!padNav.el) padFocus(list.find(b => b.classList.contains("primary")) || list[0]);
    else {
      const r0 = padNav.el.getBoundingClientRect(), cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
      const want = { r: [1, 0], l: [-1, 0], d: [0, 1], u: [0, -1] }[dir];
      let best = null, score = Infinity;
      for (const b of list) {
        if (b === padNav.el) continue;
        const r = b.getBoundingClientRect(), dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
        const along = dx * want[0] + dy * want[1];
        if (along <= 4) continue;
        const across = Math.abs(dx * want[1] - dy * want[0]);
        const sc = along + across * 2.5;
        if (sc < score) { score = sc; best = b; }
      }
      if (best) padFocus(best);
    }
  }
  if (!dir) padNav.dir = "", padNav.rep = false; else padNav.dir = dir;
  if (pressA) {
    const b = padNav.el || { title: $("playBtn"), card: $("cardBtn"), score: $("nextBtn"), pause: $("resumeBtn"), coop: $("coopMake"), worlds: $("worldNew") }[id];
    if (b && !b.disabled) b.click();
  }
}
/* Game controllers: left stick or d-pad moves, A jumps, X hits, Y is the action,
   B sneaks, RT sprints, Start pauses. A carries on from a card. */
/* Read every connected controller and merge them. Some PCs list another device first
   (a Stream Dock, a wheel, a virtual pad from Steam or DS4Windows), and that one never moves,
   so taking just the first would leave the real Xbox pad unheard. */
function getPad() {
  let list = [];
  try { list = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(q => q && q.connected); } catch (e) {}
  if (!list.length) return null;
  if (list.length === 1) return list[0];
  const nb = Math.max(...list.map(q => q.buttons.length)), na = Math.max(...list.map(q => q.axes.length));
  const buttons = [], axes = [];
  for (let i = 0; i < nb; i++) { let v = 0, p = false; for (const q of list) { const bt = q.buttons[i]; if (bt) { v = Math.max(v, bt.value || 0); p = p || bt.pressed; } } buttons.push({ value: v, pressed: p }); }
  for (let i = 0; i < na; i++) { let v = 0; for (const q of list) { const a = q.axes[i] || 0; if (Math.abs(a) > Math.abs(v) && Math.abs(a) < 1.01) v = a; } axes.push(v); }
  const best = list.find(q => /xbox|xinput|045e/i.test(q.id)) || list.find(q => q.mapping === "standard") || list[0];
  return { id: best.id, mapping: best.mapping, connected: true, buttons, axes };
}
addEventListener("gamepadconnected", e => { try { const ph = $("padHint"); if (ph) { ph.textContent = "Controller ready. D-pad or stick to move round, A to pick."; ph.classList.add("on"); } toast("Controller ready: " + (/xbox|xinput|045e/i.test(e.gamepad.id) ? "Xbox controller" : e.gamepad.id.replace(/\(.*$/, "").slice(0, 40)), 3); } catch (er) {} });
const pad = { x: 0, z: 0, mag: 0, prev: [] };
function pollPad() {
  const g = getPad();
  pad.x = 0; pad.z = 0; pad.mag = 0; pad.rx = 0; pad.ry = 0;
  if (!g) return;
  const btn = i => !!(g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.5));
  let x = g.axes[0] || 0, z = g.axes[1] || 0;
  const press = i => btn(i) && !pad.prev[i];
  const menu = menuId();
  // In a menu the d-pad always moves round the buttons, whatever mode the game is in.
  if (menu) {
    let mx = x, mz = z;
    if (btn(14)) mx = -1; if (btn(15)) mx = 1; if (btn(12)) mz = -1; if (btn(13)) mz = 1;
    padMenu(menu, mx, mz, Math.hypot(mx, mz), press(0));
    if (press(1) && padBack(menu)) { pad.prev = g.buttons.map((b, i) => btn(i)); return; }
    if (["pack", "style", "coop", "worlds"].includes(menu)) { pad.prev = g.buttons.map((b, i) => btn(i)); return; }
  }
  // In build mode the d-pad picks pieces, so only the stick walks.
  if (state !== "build" && !(mission && mission.def.free)) { if (btn(14)) x = -1; if (btn(15)) x = 1; if (btn(12)) z = -1; if (btn(13)) z = 1; }
  const m = Math.hypot(x, z);
  // A dead zone big enough for a worn stick: letting go always means stop.
  if (m > 0.28) { pad.x = x / m; pad.z = z / m; pad.mag = state !== "build" && (btn(7) || btn(10)) ? 1 : Math.min(0.9, (m - 0.28) / 0.72 + 0.15); }
  if (streetPad(press)) { /* a stall or the pumps */ } else if (state === "cine") { if (press(0) || press(1) || press(9)) cineSkip(); }
  else if (state === "title") { if (press(9) && !$("playBtn").disabled) $("playBtn").click(); }
  else if (state === "card") { if (press(9) || press(2)) cardContinue(); }
  else if (state === "paused") { if (press(9) || press(1)) resume(); }
  else if (state === "build") {
    // A puts it down, B takes away (or drops what you're carrying), X picks up to move,
    // Y turns it. RT and LT flip through the pages, the d-pad moves round the pieces.
    // Left stick click undoes, right stick click gives a building an inside. Start is Done.
    if (press(0)) buildPlace();
    if (press(1)) { if (B.carry) buildPick(null, B.i); else if (B.near) buildRemove(B.near); }
    if (press(2)) buildPickUp(B.near);
    if (press(3)) buildTurn();
    if (press(7) || press(6)) { const cs = catList(), ci = cs.indexOf(B.cat); buildPick(cs[(ci + (press(7) ? 1 : -1) + cs.length) % cs.length], 0); }
    const n = catPieces().length, cols = buildCols();
    if (press(15)) buildPick(null, (B.i + 1) % n);
    if (press(14)) buildPick(null, (B.i - 1 + n) % n);
    if (press(13)) buildPick(null, Math.min(n - 1, B.i + cols));
    if (press(12)) buildPick(null, Math.max(0, B.i - cols));
    if (press(10)) buildUndo();
    if (press(11)) buildToggleInterior();
    if (press(9)) stopBuild();
  }
  else if (state === "play") {
    if (press(0)) jump();
    if (press(2)) attack();
    if (press(3)) action();
    if (press(1)) toggleSneak();
    if (press(9)) pause();
  }
  if ((state === "play" || state === "build") && press(8)) cycleView();
  pad.rx = g.axes[2] || 0; pad.ry = g.axes[3] || 0;
  pad.rt = g.buttons[7] ? g.buttons[7].value || (g.buttons[7].pressed ? 1 : 0) : 0; pad.lt = g.buttons[6] ? g.buttons[6].value || (g.buttons[6].pressed ? 1 : 0) : 0; pad.sx = g.axes[0] || 0; pad.sy = g.axes[1] || 0; pad.live = performance.now();
  pad.action = btn(3); pad.jumpHeld = state === "play" && btn(0); pad.boost = state === "play" && btn(6) && !(typeof carDriving === "function" && carDriving());
  // LB and RB, held: zoom the camera out and in.
  pad.zoom = (btn(4) ? 1 : 0) - (btn(5) ? 1 : 0);
  pad.prev = g.buttons.map((b, i) => btn(i));
}
function readInput() {
  const k = keyVector();
  const s = stick.mag ? stick : pad.mag ? pad : k;
  // Up on the stick is always away from the camera, whichever way it faces.
  const a = cam.heading - Math.PI, c = Math.cos(a), sn = Math.sin(a);
  input.x = s.x * c + s.z * sn; input.z = -s.x * sn + s.z * c; input.mag = s.mag;
}
/* ---------- camera views ----------
   V (or the VIEW button, or the controller's View button) switches between:
     Distance  the 3/4 view from above and behind, zooming in for fights
     Close     low behind Koda's shoulder, turning with him; drag or use the right stick to look round
     Top       straight down from high above, to see the whole neighbourhood   */
const VIEWS = ["Distance", "Close", "Top", "Shoulder", "First person"];
const isFollow = () => cam.view === 1 || cam.view === 3 || cam.view === 4;   // Close, Shoulder and First person ride with him
// Which views make sense where: indoors the camera can't be above the roof or far off, so Top and
// Distance are out until he steps outside again.
const viewsHere = () => (typeof insideB !== "undefined" && insideB) ? [3, 1, 4] : [0, 1, 2, 3, 4];
function cycleView() { const ok = viewsHere(), i = ok.indexOf(cam.view); setView(ok[(i + 1) % ok.length]); }
const cam = { view: 0, heading: Math.PI, look: 0, pitch: 0, yawV: 0, pitchV: 0, zoom: 1, zoomV: 0 };
// The right stick, gently: a dead zone, then a curve so small pushes turn slowly, and the turn
// eases in and out instead of snapping.
const stickCurve = v => { const a = Math.abs(v); return a < 0.22 ? 0 : Math.sign(v) * ((a - 0.22) / 0.78) ** 2.4; };
let arenaView = null;   // the view to go back to when an arena gate opens
function setView(i, forArena = false) {
  if (!forArena) arenaView = null;
  cam.view = ((i % VIEWS.length) + VIEWS.length) % VIEWS.length;
  if (!isFollow()) cam.heading = Math.PI;
  else if (koda) cam.heading = koda.yaw;
  if (!forArena) try { save.view = cam.view; writeSave(); } catch (e) { /* no save yet */ }
  const b = $("btnView"); if (b) b.textContent = VIEWS[cam.view];
  if (state === "play" || state === "build") popText(VIEWS[cam.view].toUpperCase() + " VIEW");
  if (koda) updateCamera(0, true);
}
addEventListener("wheel", e => {
  if (!((state === "play" || state === "build") && e.target === renderer.domElement)) return;
  // Building, Shift and the wheel turn the piece a little at a time.
  if (state === "build" && e.shiftKey) { B.rot = ((B.rot + (e.deltaY > 0 ? 1 : -1) * Math.PI / 12) + Math.PI * 2) % (Math.PI * 2); return; }
  cam.zoom = clamp(cam.zoom * (e.deltaY > 0 ? 1.1 : 1 / 1.1), 0.45, 2.2);
}, { passive: true });
// Close view: drag anywhere on the game (not on a button) to look round.
(() => {
  let drag = null;
  // The drag sets where the camera is headed; the camera eases there, as smooth as the right stick.
  addEventListener("pointerdown", e => { if (isFollow() && e.target === renderer.domElement && e.pointerId !== stick.id) drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
  addEventListener("pointermove", e => { if (drag && e.pointerId === drag.id) { cam.pendYaw = (cam.pendYaw || 0) - (e.clientX - drag.x) * 0.0032; cam.pendPitch = (cam.pendPitch || 0) + (e.clientY - drag.y) * 0.0022; cam.look = 4; drag.x = e.clientX; drag.y = e.clientY; } });
  addEventListener("pointerup", e => { if (drag && e.pointerId === drag.id) drag = null; });
})();
function toggleSneak() { if (state === "play" && dodge()) return; input.sneak = !input.sneak; $("btnSneak").classList.toggle("on", input.sneak); }

/* ---------- save ---------- */
function loadSave() {
  const empty = { unlocked: 0, best: {}, tips: {}, finished: false };
  try { return Object.assign(empty, JSON.parse(localStorage.getItem("gill.save2") || "{}")); }
  catch (e) { return empty; }
}
let save = loadSave();
function writeSave() { try { localStorage.setItem("gill.save2", JSON.stringify(save)); } catch (e) { /* private mode */ } }

/* ---------- HUD ---------- */
let toastT = 0, tipT = 0;
/* Messages come in on the right, one square bubble each, like texts on a phone, and leave on
   their own: the task when it changes, tips the first time they matter, and quick notes. The
   top of the screen stays clear for the city. */
function pushMsg(kind, text, secs) {
  const box = $("msgs"); if (!box || !text) return;
  // long enough to read: about two and a half words a second, and a task stays up for at least ten
  secs = Math.max(secs || 4, String(text).split(/\s+/).length / 2.5 + 2, kind === "task" ? 10 : 0);
  const last = box.lastElementChild;
  if (last && last.dataset.text === text) { clearTimeout(last._t); last._t = setTimeout(() => dropMsg(last), secs * 1000); return; }
  const el = document.createElement("div");
  el.className = "msg msg-" + kind; el.dataset.text = text;
  el.innerHTML = `<b>${{ task: "TASK", tip: "TIP", note: "KODA" }[kind] || ""}</b><span></span>`;
  el.querySelector("span").textContent = text;
  box.appendChild(el);
  while (box.children.length > (phone ? 2 : 3)) box.firstElementChild.remove();
  requestAnimationFrame(() => el.classList.add("in"));
  el._t = setTimeout(() => dropMsg(el), secs * 1000);
}
function dropMsg(el) { el.classList.remove("in"); el.classList.add("out"); setTimeout(() => el.remove(), 400); }
function toast(text, secs = 3) { $("toast").textContent = text; pushMsg("note", text, Math.max(3, secs + 1)); }
const tipQueue = [];
function tip(key) {
  if (save.tips[key] || !S.tips[key]) return;
  save.tips[key] = true; writeSave();
  tipQueue.push(S.tips[key]);
  if (tipT <= 0) nextTip();
}
function nextTip() {
  const t = $("tip");
  if (!tipQueue.length) { t.classList.remove("show"); tipT = 0; return; }
  t.textContent = tipQueue.shift(); pushMsg("tip", t.textContent, 7); tipT = 6;
}
function setObjective(text) {
  const el = $("objective");
  if (el.textContent === text) return;
  el.textContent = text;
  pushMsg("task", text, 8);
}
function drawHearts() { $("hearts").textContent = "♥".repeat(Math.max(0, health)) + "♡".repeat(Math.max(0, 5 - health)); }
function drawMixer() {
  const el = $("mixer");
  if (!mission) { el.innerHTML = ""; return; }
  el.innerHTML = mission.quads.map((qd, i) => {
    const c = "#" + PART_COLOURS[i].toString(16).padStart(6, "0");
    return `<div class="ch${qd.done ? " on" : ""}" style="--c:${c}"><span class="bar"><i></i></span><b>${qd.partName}</b></div>`;
  }).join("");
}
/* ---------- music: the song, built up part by part ---------- */
const music = { ac: null, master: null, buffer: null, stems: null, sources: [], parts: [], hint: null, muted: false, key: null, loading: null };
function audioCtx() {
  if (!music.ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    music.ac = new AC();
    music.master = music.ac.createGain(); music.master.gain.value = music.muted ? 0 : musicGain();   // the level you set in the menu, from the first note
    music.master.connect(music.ac.destination);
  }
  if (music.ac.state === "suspended") music.ac.resume().catch(() => {});
  return music.ac;
}
async function songUrl(trackId) {
  try {
    const res = await fetch("/.netlify/functions/stream-url", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackId })
    });
    const data = await res.json().catch(() => ({}));
    const t = data && data.tracks && data.tracks[trackId];
    if (res.ok && t && t.url) return t.url;
  } catch (e) { /* fall through */ }
  // Testing away from feelzmachine.com: any song from Feelz Run will do.
  if (/localhost|127\.0\.0\.1/.test(location.hostname)) return "../run/assets/audio/m01-against-the-storm.mp3";
  throw new Error("no song");
}
async function decode(url) {
  const ac = audioCtx();
  const buf = await (await fetch(url)).arrayBuffer();
  return await new Promise((res, rej) => ac.decodeAudioData(buf, res, rej));
}
function stopMusic() {
  music.started = false; music.radioToken = null;
  for (const s of music.sources) { try { s.stop(); } catch (e) { /* stopped */ } try { s.disconnect(); } catch (e) { /* gone */ } }
  music.sources = []; music.parts = []; music.hint = null;
}
// Four placeholder parts cut from the full song by sound, until real stems exist.
const BANDS = [
  [["lowpass", 180]],
  [["highpass", 180], ["lowpass", 900]],
  [["highpass", 900], ["lowpass", 4200]],
  [["highpass", 4200]]
];
async function loadMissionMusic(m) {
  const key = m.def.trackId;
  if (music.key === key && (music.buffer || music.stems)) return;
  music.key = key; music.buffer = null; music.stems = null;
  try {
    if (m.def.stems && m.def.stems.length) music.stems = await Promise.all(m.def.stems.map(s => decode(s.src)));
    else music.buffer = await decode(await songUrl(key));
  } catch (e) { console.warn("[gill] music not available", e && e.message); }
}
function startMusic(m) {
  const ac = audioCtx();
  stopMusic();
  if (!ac || (!music.buffer && !music.stems)) return;
  const t0 = ac.currentTime + 0.1;
  music.t0 = t0; music.started = true;
  const n = m.quads.length;
  for (let i = 0; i < n; i++) {
    const src = ac.createBufferSource();
    src.buffer = music.stems ? music.stems[i] : music.buffer;
    src.loop = true;
    let node = src;
    if (!music.stems) for (const [type, f] of BANDS[i % BANDS.length]) {
      const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = 0.7;
      node.connect(fl); node = fl;
    }
    const g = ac.createGain(); g.gain.value = m.quads[i].done ? 1 : 0;
    node.connect(g); g.connect(music.master);
    src.start(t0);
    music.sources.push(src); music.parts.push(g);
  }
  // Before any part is in, the song is heard faintly, as if through a wall.
  const hs = ac.createBufferSource(); hs.buffer = music.stems ? music.stems[0] : music.buffer; hs.loop = true;
  const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 320;
  const hg = ac.createGain(); hg.gain.value = 0.22;
  hs.connect(lp); lp.connect(hg); hg.connect(music.master); hs.start(t0);
  music.sources.push(hs); music.hint = hg;
  setHint();
}
function songLength() {
  if (music.stems) return Math.max(...music.stems.map(b => b.duration));
  return music.buffer ? music.buffer.duration : 0;
}
function setHint() {
  if (!music.hint || !mission) return;
  const doneCount = mission.quads.filter(q => q.done).length;
  music.hint.gain.setTargetAtTime(0.22 * (1 - doneCount / mission.quads.length), music.ac.currentTime, 0.4);
}
function partIn(i) {
  const g = music.parts[i];
  if (g) { g.gain.cancelScheduledValues(music.ac.currentTime); g.gain.setTargetAtTime(1, music.ac.currentTime + 0.05, 0.25); }
  setHint();
  sfxUnlock();
}
// Volume: music and sounds each have their own level (pause menu), kept with the save.
function musicLevel() { return save.vol && save.vol.music != null ? save.vol.music : 0.9; }
// ears hear loudness in steps, not straight lines: the slider's half way is about a quarter of the power
const musicGain = () => musicLevel() * musicLevel();
function setMuted(m) { music.muted = m; if (music.master) music.master.gain.value = m ? 0 : musicGain(); }
function sfxOut() {
  const ac = music.ac;
  if (!music.sfx) { music.sfx = ac.createGain(); music.sfx.connect(ac.destination); }
  music.sfx.gain.value = save.vol && save.vol.sfx != null ? save.vol.sfx : 1;
  return music.sfx;
}
// A short rising chime for a part coming in.
function sfxUnlock() {
  const ac = music.ac; if (!ac) return;
  [523, 784, 1047].forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "triangle"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, ac.currentTime + i * 0.07);
    g.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + i * 0.07 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + i * 0.07 + 0.5);
    o.connect(g); g.connect(sfxOut()); o.start(ac.currentTime + i * 0.07); o.stop(ac.currentTime + i * 0.07 + 0.55);
  });
}
function sfxHit(strong) {
  const ac = music.ac; if (!ac) return;
  const len = 0.12, b = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const s = ac.createBufferSource(); s.buffer = b;
  const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = strong ? 900 : 1600;
  const g = ac.createGain(); g.gain.value = strong ? 0.5 : 0.32;
  s.connect(f); f.connect(g); g.connect(sfxOut()); s.start();
}

// Free roam radio: the album plays song after song, with a low city hum under it.
async function roamRadio() {
  const ac = audioCtx(); if (!ac) return;
  stopMusic();
  const token = music.radioToken = {};
  const live = () => music.radioToken === token && mission && mission.def.free;
  // City hum: soft filtered noise, like distant traffic and wind.
  const len = 4, nb = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate), nd = nb.getChannelData(0);
  let last = 0; for (let i = 0; i < nd.length; i++) { last = last * 0.985 + (Math.random() * 2 - 1) * 0.015; nd[i] = last * 6; }
  const hum = ac.createBufferSource(); hum.buffer = nb; hum.loop = true;
  const hf = ac.createBiquadFilter(); hf.type = "lowpass"; hf.frequency.value = 500;
  const hg = ac.createGain(); hg.gain.value = 0.18;
  hum.connect(hf); hf.connect(hg); hg.connect(music.master); hum.start();
  music.sources.push(hum);
  // A playlist from Feelz Machine (chosen on the Walkman or the phone), or the album.
  const list = (typeof RADIO !== "undefined" && RADIO.queue && RADIO.queue.length) ? RADIO.queue : S.missions.filter(d => d.trackId);
  music.radio = music.radio || Math.floor(Math.random() * list.length);
  for (let tries = 0; tries < list.length * 50 && live(); tries++) {
    const d = list[music.radio++ % list.length];
    let buf; try { buf = await decode(await songUrl(d.trackId)); } catch (e) { await new Promise(r => setTimeout(r, 1500)); continue; }
    if (!live()) return;
    const src = ac.createBufferSource(); src.buffer = buf;
    const g = ac.createGain(); g.gain.value = 0.85; src.connect(g); g.connect(music.master);
    music.buffer = buf; music.t0 = ac.currentTime + 0.05; music.started = true;
    src.start(music.t0); music.sources.push(src);
    if (typeof RADIO !== "undefined") { RADIO.now = d; RADIO.len = buf.duration; RADIO.draw && RADIO.draw();
      // no artwork on hand for this one yet: ask Feelz Machine for the song's own cover
      if (!d.cover && d.trackId && ONLINE) ONLINE.from("tracks").select("cover_artwork_url").eq("id", d.trackId).maybeSingle().then(({ data }) => { if (data && data.cover_artwork_url) { d.cover = data.cover_artwork_url; RADIO.draw && RADIO.draw(); if (typeof miniDraw === "function") miniDraw(); } }).catch(() => null); }
    toast("Now playing: " + d.song, 2.5);
    await new Promise(r => { src.onended = r; });
    music.sources = music.sources.filter(s => s !== src);
  }
}

/* ---------- cards: mission intros, placeholder cutscenes ---------- */
let cardDone = null;
function showCard({ kicker, title, lines, goal, button }) {
  return new Promise(resolve => {
    state = "card";
    $("cardKicker").textContent = kicker || "";
    $("cardTitle").textContent = title || "";
    $("cardLines").innerHTML = (lines || []).map(l => {
      const sp = S.speakers[l.who] || S.speakers[""];
      return `<p>${l.who ? `<b style="color:${sp.colour}">${l.who}</b> ` : ""}${l.say}</p>`;
    }).join("");
    $("cardLines").classList.toggle("hidden", !(lines && lines.length));
    $("cardPlaceholder").classList.toggle("hidden", !(lines && lines.length));
    $("cardGoal").textContent = goal || "";
    $("cardGoal").classList.toggle("hidden", !goal);
    $("cardBtn").textContent = button || "Start";
    $("card").classList.remove("hidden");
    $("touch").classList.add("hidden");
    if (music.ac && music.sources.length) music.ac.suspend();
    cardDone = resolve;
  });
}
function cardContinue() {
  if (state !== "card") return;
  $("card").classList.add("hidden");
  if (phone) $("touch").classList.remove("hidden");
  state = "play";
  lastT = performance.now();
  if (music.ac) music.ac.resume();
  const d = cardDone; cardDone = null; d && d();
}
$("card").addEventListener("click", cardContinue);   // a tap anywhere on the card carries on

/* ---------- game-time events (follow the game clock, pause with it) ---------- */
const timers = [];
function later(secs, fn) { timers.push({ t: secs, fn }); }
function runTimers(dt) {
  for (let i = timers.length - 1; i >= 0; i--) if ((timers[i].t -= dt) <= 0) { const f = timers[i].fn; timers.splice(i, 1); f(); }
}

/* ---------- game state ---------- */
let state = "title";            // title | card | play | paused | score | build
let koda = null, zora = null, mission = null, currentQuad = null, race = null, escape = null;
const enemies = [], npcs = [];
let health = 5, invuln = 0, attackLock = 0, comboStep = 0, lunge = null, air = null;

/* ---------- the beat ----------
   Each song's tempo and sections. Until the real numbers are in story.js (bpm,
   offset, sections), they are worked out from the song itself when it loads. */
const beat = { bpm: 0, spb: 0.5, offset: 0, sections: [], last: -1, guessed: true };
function analyseBeat(buf) {
  const sr = buf.sampleRate, hop = 512, a = buf.getChannelData(0), b2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
  const n = Math.floor(a.length / hop), env = new Float32Array(n), lin = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0; const o = i * hop;
    for (let j = 0; j < hop; j += 2) { const v = a[o + j] + (b2 ? b2[o + j] : 0); e += v * v; }
    lin[i] = e; env[i] = Math.log(1e-6 + e);
  }
  const on = new Float32Array(n);
  for (let i = 1; i < n; i++) on[i] = Math.max(0, env[i] - env[i - 1]);
  const fps = sr / hop;
  const at = (i) => { const k = Math.floor(i), f = i - k; return k + 1 < n ? on[k] * (1 - f) + on[k + 1] * f : 0; };
  // Tempo: the lag where the onsets line up best with themselves, 75 to 165 BPM.
  let best = -1, bpm = 110;
  for (let t = 75; t <= 165; t += 0.5) {
    const lag = fps * 60 / t; let s = 0;
    for (let i = 0; i + lag * 2 < n; i += 2) s += on[i] * (at(i + lag) + 0.5 * at(i + lag * 2));
    if (s > best) { best = s; bpm = t; }
  }
  const lag = fps * 60 / bpm;
  // Where the beats fall: the phase that lands on the most onsets.
  let bo = 0, bs = -1;
  for (let o = 0; o < lag; o += 0.5) { let s = 0; for (let i = o; i < n; i += lag) s += at(i); if (s > bs) { bs = s; bo = o; } }
  const offset = bo / fps, spb = 60 / bpm;
  // Sections: where the loudness of a bar jumps, at least 8 bars apart.
  const bars = []; const barLen = spb * 4;
  for (let t = offset; t < a.length / sr; t += barLen) {
    const i0 = Math.floor(t * fps), i1 = Math.min(n, Math.floor((t + barLen) * fps)); let e = 0;
    for (let i = i0; i < i1; i++) e += lin[i];
    bars.push({ t, e: Math.log(1e-6 + e / Math.max(1, i1 - i0)) });
  }
  const sections = [];
  let lastB = 0;
  for (let k = 2; k < bars.length - 1; k++) {
    const prev = (bars[k - 1].e + bars[k - 2].e) / 2, next = (bars[k].e + bars[k + 1].e) / 2;
    if ((Math.abs(next - prev) > 0.45 && k - lastB >= 8) || k - lastB >= 16) { sections.push(+bars[k].t.toFixed(2)); lastB = k; }
  }
  return { bpm, offset: +offset.toFixed(3), sections };
}
function setupBeat(m) {
  const d = m.def;
  const buf = music.stems ? music.stems[0] : music.buffer;
  let g = { bpm: 110, offset: 0, sections: [] };
  if (buf && !(d.bpm && d.sections)) { try { g = analyseBeat(buf); } catch (e) { /* keep the default */ } }
  beat.bpm = d.bpm || g.bpm; beat.spb = 60 / beat.bpm;
  beat.offset = d.offset != null ? d.offset : g.offset;
  beat.sections = d.sections || g.sections;
  beat.guessed = !(d.bpm && d.sections);
  beat.last = -1;
  console.info(`[gill] ${d.song}: ${beat.bpm} BPM, first beat ${beat.offset}s, sections ${beat.sections.join(", ")}${beat.guessed ? " (guessed from the audio)" : ""}`);
}
// How far into the song we are. The song loops for as long as the mission takes, so this
// wraps back to 0 at the end; songClock() keeps counting up.
function songClock() {
  // Test recordings step the game slower than real time: follow the game clock there.
  if (window.GILL_HOLD && mission) return mission.t;
  return music.ac && music.started ? Math.max(0, music.ac.currentTime - music.t0) : (mission ? mission.t : 0);
}
function songTime() {
  const t = songClock(), L = mission && mission.limit;
  return L ? t % L : t;
}
function nearBeat(win = 0.11) {
  if (!beat.bpm) return false;
  const p = (songTime() - beat.offset) / beat.spb;
  return Math.abs(p - Math.round(p)) * beat.spb < win;
}
function nextSection(after) {
  for (const s of beat.sections) if (s > after) return s;
  return Math.max(after + 16 * beat.spb, (mission && mission.limit) || after + 30);
}
// Called every frame: fires once per beat.
function updateBeat() {
  if (!beat.bpm || !music.started) return;
  const n = Math.floor((songTime() - beat.offset) / beat.spb);
  if (n <= beat.last) return;
  beat.last = n;
  const el = $("beat"); el.classList.remove("hit"); void el.offsetWidth; el.classList.add("hit");
  el.classList.toggle("bar", n % 4 === 0);
  onBeat(n);
}
// What the music drives.
let shiftLeft = 0;
function onBeat(n) {
  for (const d of drones) d.pulse = 1;
  // Every 8 bars the guards change shift: for 2 bars they stop and look away.
  if (n > 0 && n % 32 === 0 && mission && !mission.def.calm) {
    let near = false;
    for (const e of enemies) if (e.state === "patrol" || e.state === "suspicious") { e.shiftT = beat.spb * 8; e.state = "patrol"; e.meter = 0; if (dist2(koda.pos, e.a.pos) < 30) near = true; }
    if (near && !enemies.some(e => e.state === "alert")) { toast("Shift change. Move now!", beat.spb * 6); tip("shift"); }
  }
  // Pads and puzzles play their notes on the beat.
  for (const qd of (mission ? mission.quads : [])) if (qd.onBeat) qd.onBeat(n);
}

/* ---------- small sounds ---------- */
const NOTE = (semi) => 261.63 * Math.pow(2, semi / 12);
function playNote(semi, len = 0.35, type = "triangle", vol = 0.16, detune = 0, when = 0) {
  const ac = music.ac; if (!ac) return;
  const t = ac.currentTime + when;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = NOTE(semi); o.detune.value = detune;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); g.connect(sfxOut()); o.start(t); o.stop(t + len + 0.05);
}
function sfxBuzz() { playNote(-17, 0.3, "sawtooth", 0.08); playNote(-16, 0.3, "sawtooth", 0.08); }
function popText(text, cls = "") {
  const el = $("pop"); el.textContent = text; el.className = "pop show " + cls;
  clearTimeout(popText.t); popText.t = setTimeout(() => el.classList.remove("show"), 700);
}

/* ---------- missions ---------- */
const orbGeo = new THREE.IcosahedronGeometry(0.45, 1);
function makeOrb(colour) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 2, metalness: 0.2, roughness: 0.3 });
  const gem = new THREE.Mesh(orbGeo, mat); gem.position.y = 1.2; gem.castShadow = true;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 9, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 4.5;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 32), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
  g.add(gem, beam, ring);
  g.userData = { gem, beam, ring };
  scene.add(g);
  return g;
}
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
function ringAt(x, z, r, y = null) {
  if (y === null) y = terrainAt(x, z);
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.35, r, 48), ringMat);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.05;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 6, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffc85a, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 3;
  g.add(m, beam); g.position.set(x, y, z);
  scene.add(g);
  return g;
}
// Things a quadrant adds for a mission, removed when the mission ends.
function own(qd, obj) { (qd.things || (qd.things = [])).push(obj); if (!obj.parent) scene.add(obj); return obj; }
function addBlock(qd, b) {
  blockers.push(b); (qd.blocks || (qd.blocks = [])).push(b);
  if (b.mesh && !b.mesh.parent) scene.add(b.mesh);
  navMark(b);
  return b;
}
function removeBlock(qd, b) {
  const i = blockers.indexOf(b); if (i >= 0) blockers.splice(i, 1);
  if (qd.blocks) { const k = qd.blocks.indexOf(b); if (k >= 0) qd.blocks.splice(k, 1); }
  if (b.mesh) scene.remove(b.mesh);
  navMark(b);
}
const boxBlock = (x, z, w, d, h, mat, walk = true) => {
  const base = terrainAt(x, z);
  const mesh = new THREE.Mesh(propGeo, mat); mesh.scale.set(w, h, d); mesh.position.set(x, base + h / 2, z); mesh.castShadow = true; mesh.receiveShadow = true;
  return { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: base + h, base, walk, mesh, mats: [] };
};

function clearMission() {
  timers.length = 0;
  sleepPlacedEnforcers();
  if (koda) koda.pushing = null;
  if (arenaView !== null) { const v = arenaView; arenaView = null; cam.view = v; cam.heading = (v === 1 || v === 3) && koda ? koda.yaw : Math.PI; const b = $("btnView"); if (b) b.textContent = VIEWS[cam.view]; }
  if (koda && koda.riding && koda.riding.owner !== "town") dismount();
  for (const e of enemies) scene.remove(e.a.root);
  enemies.length = 0;
  for (const h of horses.filter(h => h.owner === "enemy")) removeHorse(h);
  for (const n of npcs) scene.remove(n.a.root);
  npcs.length = 0;
  for (const d of drones) { scene.remove(d.group); scene.remove(d.light); }
  drones.length = 0;
  if (mission) for (const qd of mission.quads) {
    if (qd.orb) scene.remove(qd.orb);
    for (const t of qd.things || []) { scene.remove(t); if (t.userData && t.userData.roof) roofs.splice(roofs.indexOf(t.userData.roof), 1); }
    for (const b of (qd.blocks || []).slice()) removeBlock(qd, b);
  }
  if (zora) { scene.remove(zora.root); zora = null; }
  if (escape && escape.mesh) scene.remove(escape.mesh);
  race = null; escape = null; carrying = null; $("race").textContent = "";
  for (const id in pads) { pads[id].mat.emissive.setHex(0x000000); }
  applyTheme(null, 0, true);
}
function focusOf(m, k) { return (m.def.focus && m.def.focus[k]) || m.quads[k].q.focus; }
async function startMission(i, { showIntro = true } = {}) {
  clearMission();
  const def = S.missions[i];
  const names = def.stems && def.stems.length ? def.stems.map(s => s.name) : S.defaultParts;
  mission = {
    index: i, def, t: 0,
    quads: def.quadrants.map((id, k) => ({ q: Q(id), k, partName: names[k % names.length], done: false, seen: false, spawned: false, orb: null })),
    stats: { kos: 0, takedowns: 0, seenCount: 0, hurt: 0, onBeat: 0 }, order: [], finished: false
  };
  mission.quads.forEach((qd, k) => { qd.focus = focusOf(mission, k); pads[qd.q.id].mat.emissive.setHex(PART_COLOURS[k]).multiplyScalar(0.08); });
  health = 5; drawHearts(); drawMixer();
  $("hud").classList.remove("hidden");
  if (phone) $("touch").classList.remove("hidden");
  $("btnBoost").classList.toggle("hidden", !(save.superspeed && !def.noBoost));
  lunge = null; air = null; attackLock = 0; invuln = 0; comboStep = 0; race = null; currentQuad = null; boost.meter = 1; koda.sinking = null;
  // a mission starts on foot: out of any car or off any horse first
  if (typeof carDriving === "function" && carDriving()) leaveCar();
  if (koda.riding) dismount();
  const q0 = mission.quads[0].q, c = zoneCenter(q0);
  const spot = freeSpot(c.x, c.y + q0.d / 2 - 6);
  koda.pos.set(spot.x, Math.max(groundAt(spot.x, spot.z), terrainAt(spot.x, spot.z)), spot.z); koda.face(Math.PI, 1); koda.play("idle");
  lastSafe.copy(koda.pos);
  updateCamera(0, true);
  applyTheme(def.theme, 0, true);
  // Each song starts at its own time of day.
  DAY.hour = def.hour ?? [17, 21, 10, 14, 19, 22, 9, 23, 16, 13, 1, 20][mission.index % 12];
  updateDayNight(0);
  const loading = loadMissionMusic(mission);
  // The jetpack, earned: shown once, flying past Fifty Tower at night.
  if (jetUnlocked() && !save.jetCine) { save.jetCine = true; writeSave(); await playCine("jetpack"); }
  if (showIntro) {
    const ck = CINE_FOR[def.cutscene] || CINE_FOR[def.song];
    if (ck) await playCine(ck);
    const cs = def.cutscene && S.cutscenes[def.cutscene];
    await showCard({ kicker: `MISSION ${i + 1} OF ${S.missions.length}`, title: def.song, lines: cs,
      goal: def.goal + " Each lit place on the map holds one part of the song. Unlock them in any order to build your own mix. Take your time: the song plays until it's complete.", button: "Start the mission" });
  }
  await loading;
  if (mission && mission.index === i) {
    startMusic(mission);
    setupBeat(mission);
    mission.t = 0;
    mission.limit = songLength() || 210;
  }
  tip("start");
  if (def.theme && S.tips["theme_" + def.theme]) tip("theme_" + def.theme);
  refreshObjective();
}

/* ---------- guards for a quadrant ---------- */
function spawnGuards(qd, count, { radius = [8, 16], kinds, hidden = false, alert = false, near = null } = {}) {
  const m = mission, c = zoneCenter(qd.q), r = qd.r;
  // ?enemies=guard (testing): only these kinds of enemy.
  const only = (new URLSearchParams(location.search).get("enemies") || "").split(",").filter(k => ENEMIES[k]);
  const names = only.length ? only : kinds || Object.keys(ENEMIES).filter(n => n !== "gilded");
  const made = [];
  for (let i = 0; i < count; i++) {
    const kind = names[Math.floor(r() * names.length)];
    const ang = (i / count) * Math.PI * 2 + r(), rad = radius[0] + r() * (radius[1] - radius[0]);
    const cx = near ? near.x : c.x, cz = near ? near.z : c.y;
    const route = [];
    for (let k = 0; k < 4; k++) {
      const a2 = ang + k * Math.PI / 2;
      const s = freeSpot(cx + Math.cos(a2) * rad, cz + Math.sin(a2) * rad, 0.6, r);
      route.push(new THREE.Vector3(s.x, floorAt(s.x, s.z), s.z));
    }
    // Out in the open, one of the patrol rides a horse.
    if (i === 0 && count >= 3 && !hidden && !alert && !near && kind !== "gilded" && ["explore", "rubble", "help", "pads", "race", "sneak"].includes(qd.focus) && r() < 0.6) {
      made.push(makeRider(kind, route[0].x, route[0].z, route, { qd, speed: 2.1 }).then(e => { if (mission !== m) { scene.remove(e.a.root); removeHorse(e.horse); enemies.splice(enemies.indexOf(e), 1); return null; } refreshObjective(); return e; }).catch(() => null));
      continue;
    }
    made.push(makeActor(kind + ".glb", ENEMIES[kind]).then(a => {
      if (mission !== m) return null;
      a.pos.copy(route[0]); scene.add(a.root); a.play("walk");
      const e = { a, qd, route, leg: 1, state: "patrol", meter: 0, hp: kind === "gilded" ? 12 : 8, hidden,
        cool: 0.5, hitT: 0, lastSeen: new THREE.Vector3(), searchT: 0, speed: 2 + r() * 0.5, kind, shiftT: 0 };
      enemies.push(e);
      if (alert) { e.lastSeen.copy(koda.pos); alertEnemy(e); e.searchT = 99; }
      refreshObjective();
      return e;
    }).catch(() => null));
  }
  return Promise.all(made);
}
async function spawnPerson(qd, who, x, z, line) {
  const m = mission;
  const a = await makeActor("townsfolk/" + who + ".glb", 1.65).catch(() => null);
  if (!a || mission !== m) return null;
  a.pos.set(x, floorAt(x, z), z); a.faceTo(koda.pos.x, koda.pos.z); scene.add(a.root); a.play("idle");
  const n = { a, line, qd };
  npcs.push(n);
  return n;
}
// A place in the quadrant, described the way a neighbour would.
const ROOM_NAMES = { matchbox: "little matchbox house", rdp: "RDP house", spaza: "spaza shop", warehouse: "old brick warehouse", tuscan: "Tuscan villa" };
function describeSpot(qd, x, z) {
  const c = zoneCenter(qd.q), dx = x - c.x, dz = z - c.y;
  const side = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? "east" : "west") : (dz > 0 ? "south" : "north");
  for (const b of nearBlocks(x, z, 0.5)) if (b.interior && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return `inside the ${ROOM_NAMES[b.building] || "building with the front door"} on the ${side} side`;
  for (const b of nearBlocks(x, z, 0.5)) if (b.holds && SEARCHABLE[b.prop] && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return `in ${SEARCHABLE[b.prop]} on the ${side} side`;
  if (underRoof(x, z)) return `under an awning on the ${side} side`;
  let best = null, bd = 7;
  for (const b of blockers) {
    if (!b.prop) continue;
    const d = Math.hypot((b.minX + b.maxX) / 2 - x, (b.minZ + b.maxZ) / 2 - z);
    if (d < bd) { bd = d; best = b; }
  }
  const names = { barrier: "the striped barrier", crate: "the crates", bench: "the bench", dumpster: "the green dumpster", stack: "the stacked crates", bin: "the bin" };
  return best ? `near ${names[best.prop]} on the ${side} side` : `out in the open on the ${side} side`;
}
// Somewhere to hide a part: usually inside a bin, dumpster or crate stack you have to
// search; now and then it's just lying somewhere, a lucky find.
function stashSpot(qd) {
  const q = qd.q, c = zoneCenter(q);
  // Hand-placed clue spots in this place come first.
  const o = zoneOrigin(q), spots = CLUE_MADE.filter(m => !m.gone && m.rec.x > o.x && m.rec.x < o.x + q.w && m.rec.z > o.y && m.rec.z < o.y + q.d);
  if (spots.length) {
    const m = spots[Math.floor(qd.r() * spots.length)], x = m.rec.x, z = m.rec.z;
    // Inside a building he can walk into: the part waits right there, indoors.
    if (nearBlocks(x, z, 0.5).some(b => b.interior && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)) return { x, z };
    return freeSpot(x, z, 1.2, qd.r);
  }
  if (qd.r() < 0.85) {
    const boxes = inBox(q.x0 + 4, q.z0 + 4, q.x0 + q.w - 4, q.z0 + q.d - 4).filter(b => SEARCHABLE[b.prop] && !b.holds && Math.hypot((b.minX + b.maxX) / 2 - c.x, (b.minZ + b.maxZ) / 2 - c.y) > 12);
    if (boxes.length) {
      const b = boxes[Math.floor(qd.r() * boxes.length)];
      b.holds = qd;
      return { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, in: b };
    }
  }
  return hiddenSpot(qd);
}
// Put a part in its spot: inside a container (hidden until searched) or on the ground.
function stashPart(qd, s) {
  qd.orb = makeOrb(PART_COLOURS[qd.k]);
  qd.orb.position.set(s.x, s.in ? s.in.top : terrainAt(s.x, s.z), s.z);
  if (s.in) { qd.stash = s.in; qd.orb.visible = false; }
}
function searchNear() {
  // Search the bin, dumpster or crates Koda is standing at.
  let best = null, bd = 1.9;
  for (const b of nearBlocks(koda.pos.x, koda.pos.z, 2)) {
    if (!SEARCHABLE[b.prop]) continue;
    const d = Math.hypot(Math.max(0, b.minX - koda.pos.x, koda.pos.x - b.maxX), Math.max(0, b.minZ - koda.pos.z, koda.pos.z - b.maxZ));
    if (d < bd) { bd = d; best = b; }
  }
  if (!best) return false;
  koda.faceTo((best.minX + best.maxX) / 2, (best.minZ + best.maxZ) / 2);
  attackLock = Math.max(attackLock, koda.play(koda.has("pound") ? "pound" : "idle", { once: true, speed: 2.2 }) * 0.45 || 0.4);
  const qd = best.holds;
  if (qd && qd.stash === best && !qd.done) {
    later(0.4, () => {
      qd.stash = null; best.holds = null;
      const s = freeSpot((best.minX + best.maxX) / 2 + forward(koda).x * -1.2, (best.minZ + best.maxZ) / 2 + forward(koda).y * -1.2, 0.5);
      qd.orb.position.set(s.x, terrainAt(s.x, s.z), s.z); qd.orb.visible = true; qd.hidden = false;
      popText(`FOUND ${qd.partName.toUpperCase()}`, "good"); sfxUnlock(); refreshObjective();
    });
  } else later(0.4, () => popText(`NOTHING IN ${SEARCHABLE[best.prop].replace("the ", "").toUpperCase()}`));
  return true;
}
function hiddenSpot(qd) {
  const o = zoneOrigin(qd.q), c = zoneCenter(qd.q);
  for (let t = 0; t < 40; t++) {
    const s = freeSpot(o.x + 9 + qd.r() * (qd.q.w - 18), o.y + 9 + qd.r() * (qd.q.d - 18), 1.2, qd.r);
    if (Math.hypot(s.x - c.x, s.z - c.y) > 10) return s;
  }
  return freeSpot(c.x + 12, c.y);
}
function entrySpot(qd) {
  // Just inside the quadrant on the side Koda is coming from.
  const c = zoneCenter(qd.q), dx = koda.pos.x - c.x, dz = koda.pos.z - c.y, d = Math.hypot(dx, dz) || 1;
  const k = Math.min(qd.q.w, qd.q.d) / 2 - 10;
  return freeSpot(c.x + dx / d * k, c.y + dz / d * k, 1, qd.r);
}

/* ---------- drones with searchlights ---------- */
const drones = [];
let droneModel = null;
function loadDrone() { return droneModel || (droneModel = loadGLB(MODELS + "drone-watcher.glb").then(g => g.scene).catch(() => null)); }
const lightGeo = new THREE.CircleGeometry(2.6, 32);
async function spawnDrone(qd, idx) {
  const m = mission, o = zoneOrigin(qd.q), r = qd.r;
  const src = await loadDrone();
  if (mission !== m) return;
  const group = new THREE.Group();
  if (src) {
    const body = src.clone(true);
    const box = new THREE.Box3().setFromObject(body), size = box.getSize(new THREE.Vector3());
    body.scale.setScalar(1.4 / Math.max(size.x, size.y, size.z));
    group.add(body);
  } else group.add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), postMat));
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 5.2, 24, 1, true), beamMat); cone.position.y = -2.6;
  group.add(cone);
  const lmat = new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.35, depthWrite: false });
  const light = new THREE.Mesh(lightGeo, lmat); light.rotation.x = -Math.PI / 2;
  scene.add(group); scene.add(light);
  const route = [];
  const inset = 8 + idx * 5;
  const zw = qd.q.w, zd = qd.q.d;
  for (const [px, pz] of [[inset, inset], [zw - inset, inset], [zw - inset, zd - inset], [inset, zd - inset]]) route.push(new THREE.Vector2(o.x + px, o.y + pz));
  if (idx % 2) route.reverse();
  const start = route[Math.floor(r() * 4)];
  drones.push({ qd, group, light, lmat, beamMat, cone, route, leg: 0, x: start.x, z: start.y, meter: 0, spotted: 0, pulse: 0, speed: 3 + idx * 0.4 });
}
function updateDrones(dt, now) {
  for (const d of drones) {
    const tgt = d.route[d.leg];
    const dx = tgt.x - d.x, dz = tgt.y - d.z, dd = Math.hypot(dx, dz);
    if (performance.now() < calmUntil || state === "build" || (mission && mission.def.free)) d.meter = 0;
    if (d.spotted > 0) d.spotted -= dt;
    else if (dd < 0.5) d.leg = (d.leg + 1) % d.route.length;
    else { d.x += dx / dd * d.speed * dt; d.z += dz / dd * d.speed * dt; }
    // Drones fly over the rooftops, never through them: they climb ahead of anything tall.
    let roof = terrainAt(d.x, d.z) + 5.2;
    for (const b of nearBlocks(d.x, d.z, 4)) if (!b.mud && b !== RIDGE) roof = Math.max(roof, b.top + 3);
    d.alt = d.alt === undefined ? roof : d.alt + (roof - d.alt) * Math.min(1, dt * (roof > d.alt ? 4 : 1.2));
    d.group.position.set(d.x, d.alt + Math.sin(now / 500 + d.leg) * 0.15, d.z);
    d.group.rotation.y += dt * 0.8;
    d.pulse = Math.max(0, d.pulse - dt * 4);
    const s = 1 + d.pulse * 0.12;
    d.light.position.set(d.x, terrainAt(d.x, d.z) + 0.06, d.z); d.light.scale.set(s, s, 1);
    if (d.qd.done) { d.lmat.opacity = 0.12; d.lmat.color.setHex(0x9fd3ff); continue; }
    // Caught in the light, out in the open: the meter fills.
    const inLight = Math.hypot(koda.pos.x - d.x, koda.pos.z - d.z) < 2.6 * s && !underRoof(koda.pos.x, koda.pos.z) && kUp() < 2.6;
    d.meter = clamp(d.meter + (inLight ? dt * 2.4 : -dt), 0, 1);
    const red = d.spotted > 0 || d.meter > 0.5;
    d.lmat.color.setHex(red ? 0xff5a46 : 0xfff1a8); d.beamMat.color.setHex(red ? 0xff5a46 : 0xfff1a8);
    d.lmat.opacity = 0.3 + d.meter * 0.4;
    if (d.meter >= 1 && d.spotted <= 0) {
      d.spotted = 2; d.meter = 0;
      popText("SPOTTED", "bad");
      // The drone calls the nearest guards to where it saw him.
      const near = enemies.filter(e => e.state !== "ko" && dist2(e.a.pos, koda.pos) < 20).sort((a, b) => dist2(a.a.pos, koda.pos) - dist2(b.a.pos, koda.pos)).slice(0, 2);
      for (const e of near) { e.lastSeen.copy(koda.pos); alertEnemy(e); e.searchT = 6; }
      if (!near.length) seenIn(d.qd);
    }
  }
}
function seenIn(qd) {
  if (!qd || qd.done) return;
  if (!qd.seen) mission.stats.seenCount++;
  qd.seen = true;
  // Seen while sneaking: the part moves somewhere else.
  if (qd.focus === "sneak" && qd.orb && !qd.moved) {
    qd.moved = true;
    if (qd.stash) { qd.stash.holds = null; qd.stash = null; }
    scene.remove(qd.orb);
    stashPart(qd, stashSpot(qd));
    toast(`They saw you. ${qd.partName} has moved.`, 3);
  }
}

/* ---------- each kind of quadrant ---------- */
const arenaMat = new THREE.MeshStandardMaterial({ color: 0x3a2430, roughness: 0.6, metalness: 0.5, emissive: 0x401010, emissiveIntensity: 0.4 });
// Rooftops: weathered concrete with a dark ledge, so each one reads as a building top.
const roofTopMat = (() => {
  const c = document.createElement("canvas"); c.width = 64; c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#6d675f"; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(Math.random() * 64, Math.random() * 64, 3, 3); }
  g.strokeStyle = "#2b2824"; g.lineWidth = 6; g.strokeRect(3, 3, 58, 58);
  g.strokeStyle = "rgba(242,181,68,.55)"; g.lineWidth = 2; g.strokeRect(8, 8, 48, 48);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
})();
const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x77706a, roughness: 1 });
const cartMat = new THREE.MeshStandardMaterial({ color: 0x3d5a6b, roughness: 0.6, metalness: 0.4 });
const skipMat = new THREE.MeshStandardMaterial({ color: 0xd9a21a, roughness: 0.7, metalness: 0.3 });
const tyreMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
// A builder's barrow: a tray on a wheel with two handles. It shows what's in it.
function makeCart(x, z) {
  const group = new THREE.Group();
  const tray = new THREE.Mesh(propGeo, cartMat); tray.scale.set(0.9, 0.45, 1.2); tray.position.set(0, 0.6, 0.1); tray.castShadow = true; group.add(tray);
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.14, 16), tyreMat); wheel.rotation.z = Math.PI / 2; wheel.position.set(0, 0.28, 0.75); wheel.castShadow = true; group.add(wheel);
  for (const sx of [-0.35, 0.35]) {
    const h = new THREE.Mesh(propGeo, postMat); h.scale.set(0.06, 0.06, 1.1); h.position.set(sx, 0.92, -0.72); h.rotation.x = -0.45; group.add(h);
    const leg = new THREE.Mesh(propGeo, postMat); leg.scale.set(0.06, 0.45, 0.06); leg.position.set(sx, 0.22, -0.3); group.add(leg);
  }
  const load = new THREE.Group(); group.add(load);
  for (let k = 0; k < 6; k++) { const m = new THREE.Mesh(propGeo, rubbleMat); const sz = 0.25 + Math.random() * 0.2; m.scale.set(sz, sz, sz); m.position.set((Math.random() - 0.5) * 0.55, 0.85 + (k >> 1) * 0.08, (Math.random() - 0.5) * 0.8 + 0.1); m.rotation.set(Math.random(), Math.random() * 3, Math.random()); m.castShadow = true; load.add(m); }
  scene.add(group);
  // The wooden hand cart from the F.I.L.L. kit replaces the plain shapes once it's loaded.
  staticModel("handcart").then(src => {
    if (!src) return;
    const m = src.clone(true), box = new THREE.Box3().setFromObject(m), sz = box.getSize(new THREE.Vector3());
    m.scale.setScalar(2.2 / Math.max(sz.x, sz.z)); m.rotation.y = sz.x > sz.z ? Math.PI / 2 : 0;
    const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3()); m.position.set(-c.x, -b2.min.y, -c.z + 0.1);
    m.traverse(o => { if (o.isMesh) o.castShadow = true; });
    for (const o of group.children.slice()) if (o !== load) o.visible = false;
    group.add(m); load.position.y = 0.05;
  });
  const cart = { group, x, z, yaw: 0, loads: 0,
    place() { group.position.set(cart.x, terrainAt(cart.x, cart.z), cart.z); group.rotation.y = cart.yaw; },
    roll(d) { wheel.rotation.x += d / 0.28; },
    refresh() { load.children.forEach((m, i) => { m.visible = i < cart.loads * 2; }); } };
  cart.place(); cart.refresh();
  return cart;
}
// A yellow skip to tip the rubble into. It fills up as you dump.
function makeSkip(x, z) {
  const group = new THREE.Group();
  const add = (w, h, d, px, py, pz) => { const m = new THREE.Mesh(propGeo, skipMat); m.scale.set(w, h, d); m.position.set(px, py, pz); m.castShadow = true; m.receiveShadow = true; group.add(m); };
  add(3.2, 0.15, 2.0, 0, 0.1, 0); add(3.2, 1.4, 0.12, 0, 0.8, 0.95); add(3.2, 1.4, 0.12, 0, 0.8, -0.95); add(0.12, 1.4, 2.0, 1.55, 0.8, 0); add(0.12, 1.4, 2.0, -1.55, 0.8, 0);
  const heap = new THREE.Mesh(propGeo, rubbleMat); heap.scale.set(2.9, 0.01, 1.7); heap.position.y = 0.2; group.add(heap);
  group.position.set(x, terrainAt(x, z), z); scene.add(group);
  return { group, x, z, fill(n) { const h = Math.min(1.2, n * 0.14); heap.scale.y = Math.max(0.01, h); heap.position.y = 0.2 + h / 2; } };
}
const padColours = [0xff5a46, 0x5ad1ff, 0xf2b544, 0x7fe39a, 0xd58cff, 0xffffff, 0xff9ad5];
let carrying = null;

const FOCUS = {
  /* Find the part from a townsperson's clue. It doesn't glow until you're close, and
     its part of the song gets louder as you get near it. */
  explore: {
    spawn(qd) {
      const s = stashSpot(qd);
      stashPart(qd, s); qd.hidden = true;
      qd.clue = describeSpot(qd, s.x, s.z);
      // A trail: the other clue spots here hold notes, each pointing to the next, the last to the part.
      const o = zoneOrigin(qd.q), q = qd.q;
      const others = CLUE_MADE.filter(m => !m.gone && m.rec.x > o.x && m.rec.x < o.x + q.w && m.rec.z > o.y && m.rec.z < o.y + q.d && Math.hypot(m.rec.x - s.x, m.rec.z - s.z) > 12)
        .map(m => ({ x: m.rec.x, z: m.rec.z })).sort(() => qd.r() - 0.5).slice(0, 2);
      qd.trail = others.map(p => { const f = freeSpot(p.x, p.z, 1.2, qd.r); return { x: f.x, z: f.z, where: describeSpot(qd, f.x, f.z) }; });
      qd.step = 0; qd.things = qd.things || [];
      for (const t of qd.trail) {
        const note = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.6), new THREE.MeshBasicMaterial({ color: 0xfff3c8, side: THREE.DoubleSide }));
        note.position.set(t.x, terrainAt(t.x, t.z) + 0.9, t.z); note.visible = false; scene.add(note); qd.things.push(note); t.mesh = note;
      }
      const first = qd.trail.length ? qd.trail[0].where : qd.clue;
      if (qd.trail.length) qd.clue = first;
      const e = entrySpot(qd);
      spawnPerson(qd, TOWNSFOLK[Math.floor(qd.r() * TOWNSFOLK.length)], e.x, e.z,
        qd.trail.length ? `Someone left a note ${first}. Find it and it'll tell you where to look next.` : `I saw something glowing ${qd.clue}. Listen. You'll hear it before you see it.`).then(n => { if (n) { n.clue = true; qd.giver = n; } });
      if (!mission.def.calm) spawnGuards(qd, 2);
    },
    talk(qd, n) { qd.talked = true; setObjective(`Search ${qd.clue}. Follow the music.`); },
    target(qd) {
      if (!qd.talked && qd.giver) return { x: qd.giver.a.pos.x, z: qd.giver.a.pos.z, label: "TALK TO HIM" };
      if (qd.orb && dist2(koda.pos, qd.orb.position) < 7) return { x: qd.orb.position.x, z: qd.orb.position.z, label: qd.stash ? "SEARCH " + SEARCHABLE[qd.stash.prop].replace("the ", "").toUpperCase() : "GRAB " + qd.partName.toUpperCase() };
      // Following the trail of notes.
      const t = qd.talked && qd.trail && qd.trail[qd.step];
      if (t) {
        const d = Math.hypot(koda.pos.x - t.x, koda.pos.z - t.z);
        t.mesh.visible = d < 6; t.mesh.rotation.y += 0.03;
        if (d < 1.8) {
          scene.remove(t.mesh); qd.step++; sfxUnlock();
          const next = qd.trail[qd.step];
          qd.clue = next ? next.where : describeSpot(qd, qd.orb.position.x, qd.orb.position.z);
          toast(next ? `A note: "Not here. Look ${qd.clue}."` : `A note: "You're close. It's ${qd.clue}. Listen for it."`, 4);
          setObjective(`Search ${qd.clue}.` + (next ? "" : " Follow the music."));
          return null;
        }
        return { x: t.x + qd.fx * 0.6, z: t.z + qd.fz * 0.6, label: "FIND THE NOTE", rough: true };
      }
      if (qd.talked) return { x: qd.orb.position.x + qd.fx, z: qd.orb.position.z + qd.fz, label: "SEARCH AROUND HERE", rough: true };
      return null;
    },
    objective(qd) { return qd.talked ? `Search ${qd.clue}. Follow the music.` : `Ask around in ${qd.q.name}. Someone saw ${qd.partName}.`; }
  },

  /* Reach the part unseen: drones with searchlights, guards, tall cover and awnings. */
  sneak: {
    spawn(qd) {
      const s = stashSpot(qd);
      stashPart(qd, s);
      const o = zoneOrigin(qd.q);
      for (let i = 0; i < 4; i++) {
        const x = o.x + 10 + qd.r() * (qd.q.w - 20), z = o.y + 10 + qd.r() * (qd.q.d - 20);
        if (!blocked(x, z, 2.2)) addBlock(qd, Object.assign(boxBlock(x, z, 1.3, 1.3, 2.1, PROPS[4].mat), { prop: "stack" }));
      }
      for (let i = 0; i < 2; i++) { const a = addAwning(o.x + 12 + qd.r() * (qd.q.w - 24), o.y + 12 + qd.r() * (qd.q.d - 24)); if (a) { a.group.userData.roof = a; own(qd, a.group); } }
      const drones = mission.def.noDrones ? 0 : 2 + (mission.index >= 5 ? 1 : 0);
      for (let i = 0; i < drones; i++) spawnDrone(qd, i);
      spawnGuards(qd, 2 + Math.floor(mission.index / 5));
    },
    target(qd) { return qd.orb ? { x: qd.orb.position.x, z: qd.orb.position.z, label: qd.stash && dist2(koda.pos, qd.orb.position) < 7 ? "SEARCH " + SEARCHABLE[qd.stash.prop].replace("the ", "").toUpperCase() : "SNEAK TO " + qd.partName.toUpperCase() } : null; },
    objective(qd) { return `Sneak to ${qd.partName}. Stay out of the searchlights. Hide under the awnings.`; }
  },

  /* An arena. Walk in, the gate shuts, waves of guards come. The part drops after the last. */
  fight: {
    spawn(qd) {
      const c = zoneCenter(qd.q);
      qd.arena = { x: c.x, z: c.y, r: 10, wave: 0, waves: 2 + (mission.index >= 5 ? 1 : 0), open: true, started: false };
      const ring = new THREE.Mesh(new THREE.RingGeometry(9.6, 10, 64), new THREE.MeshBasicMaterial({ color: 0xff5a46, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(c.x, terrainAt(c.x, c.y) + 0.05, c.y); own(qd, ring);
    },
    update(qd, dt) {
      const A = qd.arena; if (!A || qd.done) return;
      const d = Math.hypot(koda.pos.x - A.x, koda.pos.z - A.z);
      if (!A.started && d < 8) {
        A.started = true; A.open = false; A.walls = [];
        for (let i = 0; i < 20; i++) {
          const a = i / 20 * Math.PI * 2, x = A.x + Math.cos(a) * A.r, z = A.z + Math.sin(a) * A.r;
          A.walls.push(addBlock(qd, boxBlock(x, z, 3.3, 3.3, 2.4, arenaMat, false)));
        }
        toast("The gate is shut. Fight!", 2.5); tip("fight");
        // The camera swings round behind Koda for the fight, close in, inside the ring.
        if (cam.view !== 1) { const was = cam.view; setView(1, true); arenaView = was; }
        this.wave(qd);
      }
      // Nobody fights from inside the wall: a guard pushed, knocked or spawned out past the ring
      // is put back inside it, where Koda can reach him.
      if (A.started && !A.open) for (const e of enemies) {
        if (e.qd !== qd || e.state === "ko") continue;
        const dx = e.a.pos.x - A.x, dz = e.a.pos.z - A.z, dd = Math.hypot(dx, dz), lim = A.r - 1.4;
        if (dd > lim) { const k = (lim - 0.3) / (dd || 1); e.a.pos.x = A.x + dx * k; e.a.pos.z = A.z + dz * k; e.a.pos.y = floorAt(e.a.pos.x, e.a.pos.z); }
        for (const p of e.route || []) { const px = p.x - A.x, pz = p.z - A.z, pd = Math.hypot(px, pz); if (pd > lim) { p.x = A.x + px * (lim - 1) / pd; p.z = A.z + pz * (lim - 1) / pd; } }
      }
      if (A.started && !A.open && A.spawning === false && enemies.filter(e => e.qd === qd && e.state !== "ko").length === 0) {
        if (A.wave < A.waves) { A.spawning = true; later(1.4, () => this.wave(qd)); toast(`Wave ${A.wave + 1} of ${A.waves}`, 1.6); }
        else {
          A.open = true;
          for (const w of A.walls) removeBlock(qd, w);
          qd.orb = makeOrb(PART_COLOURS[qd.k]); qd.orb.position.set(A.x, terrainAt(A.x, A.z), A.z);
          toast(`The gate opens. Grab ${qd.partName}!`, 3);
          if (arenaView !== null) setView(arenaView, true);
          arenaView = null;
          refreshObjective();
        }
      }
    },
    wave(qd) {
      const A = qd.arena; A.spawning = true; A.wave++;
      const n = 2 + A.wave - 1 + Math.floor(mission.index / 5);
      const kinds = A.wave === A.waves && mission.index >= 2 ? ["gilded", "handler"] : null;
      spawnGuards(qd, n, { radius: [3, 6], near: { x: A.x, z: A.z }, alert: true, kinds }).then(() => { A.spawning = false; refreshObjective(); });
    },
    reset(qd) {
      const A = qd.arena; if (!A || A.open) return;
      for (const e of enemies.filter(e => e.qd === qd)) { scene.remove(e.a.root); enemies.splice(enemies.indexOf(e), 1); }
      for (const w of A.walls) removeBlock(qd, w);
      Object.assign(A, { wave: 0, open: true, started: false, spawning: undefined });
    },
    target(qd) {
      const A = qd.arena;
      if (qd.orb) return { x: qd.orb.position.x, z: qd.orb.position.z, label: "GRAB " + qd.partName.toUpperCase() };
      if (!A.started) return { x: A.x, z: A.z, label: "ENTER THE ARENA" };
      const e = enemies.find(x => x.qd === qd && x.state !== "ko");
      return e ? { x: e.a.pos.x, z: e.a.pos.z, label: `BEAT HIM (WAVE ${A.wave}/${A.waves})` } : null;
    },
    objective(qd) {
      const A = qd.arena;
      if (!A.started) return `Walk into the arena in ${qd.q.name}. Hit on the beat for double damage.`;
      if (!A.open) return `Survive the waves (${A.wave}/${A.waves}). Hit on the beat for double damage.`;
      return `Grab ${qd.partName}.`;
    }
  },

  /* A rooftop course. Reach each checkpoint before the song moves into its next section. */
  race: {
    spawn(qd) {
      const c = zoneCenter(qd.q);
      const dir = koda.pos.z > c.y ? 1 : -1;   // start on the side Koda comes from
      const course = [[0, 14, 0.9, 2.6], [0, 10, 1.8, 3], [1.5, 6, 1.8, 3], [1.5, 2, 2.4, 3], [-1, -3.5, 2.4, 3], [-1, -7.5, 1.8, 3], [0.5, -11.5, 1.8, 3], [0.5, -15.5, 0.9, 2.6]];
      // The course is built from real things: shipping containers to run along and leap between,
      // crates for the low steps.
      qd.course = course.map(([x, z, h, s], i) => {
        const b = addBlock(qd, boxBlock(c.x + x, c.y + z * dir, s, s, h, h < 1 ? PROPS[1].mat : roofTopMat));
        if (h >= 1) staticModel("container").then(src => {
          if (!src || !b.mesh || !b.mesh.parent) return;
          const m = src.clone(true), box = new THREE.Box3().setFromObject(m), sz = box.getSize(new THREE.Vector3());
          m.scale.set(s / sz.x, h / sz.y, s / sz.z); if (i % 2) m.rotation.y = Math.PI / 2;
          const b2 = new THREE.Box3().setFromObject(m), cc = b2.getCenter(new THREE.Vector3());
          m.position.set(b.mesh.position.x - cc.x, b.base - b2.min.y, b.mesh.position.z - cc.z);
          m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          b.mesh.visible = false; own(qd, m);
        });
        return { x: c.x + x, z: c.y + z * dir, top: b.top };
      });
      qd.start = freeSpot(c.x, c.y + 18.5 * dir, 1);
      qd.ring = ringAt(qd.start.x, qd.start.z, 1.8); own(qd, qd.ring);
      qd.cps = [2, 4, 6].map(i => { const p = qd.course[i]; const r = ringAt(p.x, p.z, 1.3, p.top); r.visible = false; own(qd, r); return { ...p, ring: r }; });
      qd.cp = 0;
    },
    update(qd, dt) {
      if (qd.done) return;
      if (!race && qd.ring.visible && dist2(koda.pos, qd.ring.position) < 1.9) {
        qd.ring.visible = false; qd.cp = 0;
        race = { qd, deadline: songClock() + (nextSection(songTime() + 10) - songTime()) };
        qd.cps[0].ring.visible = true;
        toast("Go! Reach the first rooftop ring before the song changes.", 2.5); tip("race");
        refreshObjective();
      }
      if (!race || race.qd !== qd) return;
      const left = race.deadline - songClock();
      $("race").textContent = Math.max(0, left).toFixed(1);
      const cp = qd.cps[qd.cp];
      if (cp && Math.hypot(koda.pos.x - cp.x, koda.pos.z - cp.z) < 1.5 && Math.abs(koda.pos.y - cp.top) < 0.6) {
        cp.ring.visible = false; qd.cp++; sfxUnlock();
        race.deadline = songClock() + (nextSection(songTime() + 7) - songTime());
        if (qd.cp < qd.cps.length) { qd.cps[qd.cp].ring.visible = true; popText("CHECKPOINT"); }
        else {
          const last = qd.course[qd.course.length - 1];
          qd.orb = makeOrb(PART_COLOURS[qd.k]); qd.orb.position.set(last.x, last.top, last.z);
          popText("LAST ONE");
        }
        refreshObjective();
      }
      if (left <= 0) {
        race = null; $("race").textContent = "";
        for (const c of qd.cps) c.ring.visible = false;
        if (qd.orb) { scene.remove(qd.orb); qd.orb = null; }
        qd.ring.visible = true;
        toast("The song moved on. Back to the start ring.", 3);
        refreshObjective();
      }
    },
    target(qd) {
      if (qd.orb) return { x: qd.orb.position.x, z: qd.orb.position.z, label: "GRAB " + qd.partName.toUpperCase() };
      if (race && race.qd === qd) { const cp = qd.cps[qd.cp]; return cp ? { x: cp.x, z: cp.z, label: "CHECKPOINT" } : null; }
      return { x: qd.ring.position.x, z: qd.ring.position.z, label: "START THE RACE" };
    },
    objective(qd) {
      if (race && race.qd === qd) return `Over the rooftops: reach each ring before the song moves on (${qd.cp}/${qd.cps.length}).`;
      return `Step into the gold ring to race over the rooftops of ${qd.q.name}.`;
    }
  },

  /* Put It On Me: rubble from the Veil coming down. Wheel the cart to a pile, load it up
     (hold ACTION by the pile), push it to the skip and tip it out (ACTION by the skip).
     Tap ACTION by the cart's handle to take hold of it or let go. People help you load. */
  rubble: {
    spawn(qd) {
      const c = zoneCenter(qd.q);
      qd.piles = [];
      for (let i = 0; i < 3; i++) {
        const a = qd.r() * Math.PI * 2, rad = 6 + qd.r() * 8;
        const x = c.x + Math.cos(a) * rad, z = c.y + Math.sin(a) * rad;
        if (blocked(x, z, 2.2)) continue;
        const group = new THREE.Group();
        for (let k = 0; k < 7; k++) {
          const m = new THREE.Mesh(propGeo, rubbleMat);
          const sz = 0.6 + qd.r() * 1.1; m.scale.set(sz, sz * 0.7, sz);
          m.position.set((qd.r() - 0.5) * 2, sz * 0.3, (qd.r() - 0.5) * 2); m.rotation.set(qd.r(), qd.r() * 3, qd.r());
          m.castShadow = true; group.add(m);
        }
        // A street light or traffic light the Veil brought down, lying across the pile.
        staticModel(i % 2 ? "trafficfall" : "lampfall").then(src => {
          if (!src) return;
          const m = src.clone(true), bx = new THREE.Box3().setFromObject(m), sz = bx.getSize(new THREE.Vector3());
          m.scale.setScalar(4.5 / Math.max(sz.x, sz.y, sz.z)); m.rotation.set(0, qd.r() * 6, 0);
          const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3()); m.position.set(-c.x, -b2.min.y - 0.2, -c.z);
          m.traverse(o => { if (o.isMesh) o.castShadow = true; }); group.add(m);
        });
        group.position.set(x, terrainAt(x, z), z);
        const b = addBlock(qd, { minX: x - 1.4, maxX: x + 1.4, minZ: z - 1.4, maxZ: z + 1.4, top: 1.3, walk: true, mesh: group, mats: [] });
        qd.piles.push({ x, z, b, loads: 3, total: 3, dig: 0 });
      }
      // The cart, by the first pile, and the skip a walk away across the square.
      const p0 = qd.piles[0] || { x: c.x, z: c.y };
      const cs = freeSpot(p0.x + 3.5, p0.z, 1.2, qd.r);
      qd.cart = makeCart(cs.x, cs.z); own(qd, qd.cart.group);
      const ang = Math.atan2(p0.z - c.y, p0.x - c.x) + Math.PI;
      const ss = freeSpot(c.x + Math.cos(ang) * 16, c.y + Math.sin(ang) * 16, 2, qd.r);
      qd.skip = makeSkip(ss.x, ss.z); own(qd, qd.skip.group);
      qd.skip.b = addBlock(qd, { minX: ss.x - 1.6, maxX: ss.x + 1.6, minZ: ss.z - 1.1, maxZ: ss.z + 1.1, top: 1.5, mats: [] });
      const helper = freeSpot(c.x + 3, c.y + 3, 1, qd.r);
      spawnPerson(qd, TOWNSFOLK[Math.floor(qd.r() * TOWNSFOLK.length)], helper.x, helper.z, "We've been digging since the Veil came down. Bring the cart over and I'll load with you.").then(n => { if (n) qd.helper = n; });
      if (!mission.def.calm) spawnGuards(qd, 1);
    },
    // ACTION taps: take or let go of the cart, tip it into the skip.
    tap(qd) {
      const cart = qd.cart; if (!cart || qd.done) return false;
      if (qd.skip && cart.loads > 0 && Math.hypot(cart.x - qd.skip.x, cart.z - qd.skip.z) < 4.2 && Math.hypot(koda.pos.x - qd.skip.x, koda.pos.z - qd.skip.z) < 5) {
        qd.dumped += cart.loads; cart.loads = 0; cart.refresh(); qd.skip.fill(qd.dumped); sfxHit(true); popText("DUMPED");
        this.checkDone(qd); refreshObjective(); return true;
      }
      if (koda.pushing === cart) { koda.pushing = null; popText("LET GO"); refreshObjective(); return true; }
      // Standing at the cart (nearer it than any pile), ACTION takes hold of it; at a pile it's for loading.
      const dc = Math.hypot(koda.pos.x - cart.x, koda.pos.z - cart.z);
      const dp = Math.min(99, ...qd.piles.filter(p => p.loads > 0).map(p => Math.hypot(koda.pos.x - p.x, koda.pos.z - p.z)));
      if (dc < 2.2 && (dc < dp - 0.3 || cart.loads >= 3)) { koda.pushing = cart; popText("PUSH"); refreshObjective(); return true; }
      return false;
    },
    checkDone(qd) {
      const left = qd.piles.reduce((a, p) => a + p.loads, 0);
      if (left === 0 && qd.cart.loads === 0 && !qd.orb) {
        const p = qd.piles[qd.piles.length - 1];
        qd.orb = makeOrb(PART_COLOURS[qd.k]); qd.orb.position.set(p.x, terrainAt(p.x, p.z), p.z);
        koda.pushing = null;
        toast(`The way is clear. ${qd.partName} was under there!`, 3);
      }
    },
    update(qd, dt) {
      if (qd.done || !qd.piles) return;
      qd.dumped = qd.dumped || 0;
      const cart = qd.cart;
      // Pushing: the cart rolls just ahead of him and goes where he goes.
      if (cart && koda.pushing === cart && Math.hypot(koda.pos.x - cart.x, koda.pos.z - cart.z) > 3) koda.pushing = null;   // too far away: he's let go
      if (cart && koda.pushing === cart) {
        const f = forward(koda), tx = koda.pos.x + f.x * 1.05, tz = koda.pos.z + f.y * 1.05;
        const before = { x: cart.x, z: cart.z };
        const pos = { x: cart.x, y: terrainAt(cart.x, cart.z), z: cart.z };
        moveWithCollision(pos, tx - cart.x, tz - cart.z, 0.7);
        cart.x = pos.x; cart.z = pos.z;
        // Stuck against something: he can't walk through it either.
        const sx = tx - cart.x, sz = tz - cart.z, sd = Math.hypot(sx, sz);
        if (sd > 0.6) { const k = Math.min(sd, 0.5) / sd * 0.6; moveWithCollision(koda.pos, -sx * k, -sz * k, 0.45, true); }
        cart.yaw = koda.yaw; cart.place();
        if (Math.hypot(cart.x - before.x, cart.z - before.z) > 0.001) cart.roll(Math.hypot(cart.x - before.x, cart.z - before.z));
      }
      const p = qd.piles.find(p => p.loads > 0 && Math.hypot(koda.pos.x - p.x, koda.pos.z - p.z) < 2.8);
      qd.near = p;
      if (p && input.actionHeld && !air && !koda.pushing) {
        const cartNear = cart && Math.hypot(cart.x - p.x, cart.z - p.z) < 4.5;
        if (!cartNear) { if (!qd.warned) { popText("BRING THE CART"); qd.warned = 1.5; } }
        else if (cart.loads >= 3) { if (!qd.warned) { popText("CART FULL: TIP IT IN THE SKIP"); qd.warned = 1.5; } }
        else {
          const helped = qd.helper && dist2(qd.helper.a.pos, koda.pos) < 8;
          if (helped) { qd.helper.a.play(qd.helper.a.has("cheer") ? "cheer" : "idle"); qd.helper.a.faceTo(p.x, p.z); }
          koda.faceTo(p.x, p.z); koda.play(koda.has("pound") ? "pound" : "punch");
          p.dig += dt / (helped ? 1.2 : 1.8);
          if (p.dig >= 1) {
            p.dig = 0; p.loads--; cart.loads++; cart.refresh(); sfxHit(false); popText("+1 LOAD");
            p.b.mesh.scale.setScalar(0.35 + 0.65 * p.loads / p.total);
            if (p.loads <= 0) { removeBlock(qd, p.b); popText("PILE CLEARED"); }
            refreshObjective();
          }
        }
      }
      if (qd.warned) qd.warned = Math.max(0, qd.warned - dt) || 0;
    },
    target(qd) {
      if (qd.orb) return { x: qd.orb.position.x, z: qd.orb.position.z, label: "GRAB " + qd.partName.toUpperCase() };
      const cart = qd.cart; if (!cart) return null;
      const p = (qd.piles || []).find(p => p.loads > 0);
      if (cart.loads >= 3 || (!p && cart.loads > 0)) return koda.pushing === cart ? { x: qd.skip.x, z: qd.skip.z, label: "PUSH TO THE SKIP, ACTION TO TIP" } : { x: cart.x, z: cart.z, label: "ACTION: TAKE THE CART" };
      if (!p) return null;
      if (Math.hypot(cart.x - p.x, cart.z - p.z) >= 4.5) return koda.pushing === cart ? { x: p.x, z: p.z, label: "PUSH THE CART TO THE PILE" } : { x: cart.x, z: cart.z, label: "ACTION: TAKE THE CART" };
      if (koda.pushing === cart) return { x: p.x, z: p.z, label: "ACTION: LET GO, THEN HOLD ACTION TO LOAD" };
      return { x: p.x, z: p.z, label: qd.near === p && input.actionHeld ? `LOADING ${Math.round(p.dig * 100)}%` : `HOLD ACTION TO LOAD (CART ${cart.loads}/3)` };
    },
    objective(qd) {
      const left = (qd.piles || []).reduce((a, p) => a + p.loads, 0);
      return left || (qd.cart && qd.cart.loads) ? `Clear the rubble in ${qd.q.name}: wheel the cart to a pile, load it, push it to the skip and tip it out (${left} loads left).` : `Grab ${qd.partName}.`;
    }
  },

  /* To My Angels: people ask for help. Fetch what they need; they give you the part. */
  help: {
    spawn(qd) {
      const e = entrySpot(qd);
      const who = mission.quads.indexOf(qd) === 0 ? "koda_brother" : TOWNSFOLK[Math.floor(qd.r() * TOWNSFOLK.length)];
      const ask = who === "koda_brother"
        ? "Koda. I heard about Zora. I hid some of her things by the old crates for you. Bring the box here, I'll keep it safe."
        : "Our parcel came down with the Veil. Bring it back to me and I'll tell you what I know.";
      spawnPerson(qd, who, e.x, e.z, ask).then(n => { if (n) { n.help = true; qd.giver = n; if (who === "koda_brother") n.name = "Brother"; } });
      const s = hiddenSpot(qd);
      const box = new THREE.Group();
      const m = new THREE.Mesh(propGeo, PROPS[1].mat); m.scale.set(0.6, 0.45, 0.6); m.position.y = 0.23; m.castShadow = true; box.add(m);
      box.position.set(s.x, terrainAt(s.x, s.z), s.z); box.visible = false; own(qd, box);
      qd.parcel = box; qd.parcelSpot = describeSpot(qd, s.x, s.z);
    },
    talk(qd, n) {
      if (!qd.asked) { qd.asked = true; qd.parcel.visible = true; qd.parcelRing = own(qd, ringAt(qd.parcel.position.x, qd.parcel.position.z, 1)); setObjective(`Fetch the box ${qd.parcelSpot}.`); return; }
      if (carrying === qd.parcel) {
        carrying = null; scene.remove(qd.parcel); koda.root.remove(qd.parcel);
        qd.orb = makeOrb(PART_COLOURS[qd.k]); const s = freeSpot(n.a.pos.x + 1.5, n.a.pos.z, 0.6); qd.orb.position.set(s.x, terrainAt(s.x, s.z), s.z);
        n.a.play(n.a.has("cheer") ? "cheer" : "idle");
        toast(`"Thank you. Here. They dropped this when they took her."`, 3.5);
      }
    },
    update(qd) {
      if (qd.asked && carrying !== qd.parcel && !qd.orb && !qd.done && qd.parcel.parent === scene && dist2(koda.pos, qd.parcel.position) < 1.3) {
        carrying = qd.parcel; scene.remove(qd.parcelRing);
        koda.root.add(qd.parcel); qd.parcel.position.set(0, 1.65, -0.2);
        toast("Got it. Take it back.", 2);
        refreshObjective();
      }
    },
    target(qd) {
      if (qd.orb) return { x: qd.orb.position.x, z: qd.orb.position.z, label: "TAKE " + qd.partName.toUpperCase() };
      if (!qd.giver) return null;
      if (!qd.asked) return { x: qd.giver.a.pos.x, z: qd.giver.a.pos.z, label: "TALK" };
      if (carrying === qd.parcel) return { x: qd.giver.a.pos.x, z: qd.giver.a.pos.z, label: "BRING IT BACK" };
      return { x: qd.parcel.position.x, z: qd.parcel.position.z, label: "THE BOX" };
    },
    objective(qd) { return !qd.asked ? `Someone in ${qd.q.name} needs a hand.` : carrying === qd.parcel ? "Take the box back." : `Fetch the box ${qd.parcelSpot}.`; }
  },

  /* Not at All: the patrols can't be seen. A neighbour shows you their routes, briefly. */
  blind: {
    spawn(qd) {
      const s = hiddenSpot(qd);
      qd.orb = makeOrb(PART_COLOURS[qd.k]); qd.orb.position.set(s.x, terrainAt(s.x, s.z), s.z);
      const e = entrySpot(qd);
      spawnPerson(qd, TOWNSFOLK[Math.floor(qd.r() * TOWNSFOLK.length)], e.x, e.z, "You can't see them, but they're here. Look quick, I'll show you where they walk.").then(n => { if (n) { n.reveal = true; qd.giver = n; } });
      spawnGuards(qd, 3 + Math.floor(mission.index / 6), { hidden: true });
    },
    talk(qd) {
      qd.revealT = 6; qd.talked = true;
      for (const e of enemies.filter(e => e.qd === qd)) {
        const pts = e.route.concat([e.route[0]]).map(p => new THREE.Vector3(p.x, p.y + 0.08, p.z));
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.6, gapSize: 0.4, transparent: true, opacity: 0.9 }));
        line.computeLineDistances(); own(qd, line); (qd.chalk || (qd.chalk = [])).push(line);
      }
      toast("Remember their routes. They vanish in a moment.", 3);
    },
    update(qd, dt) {
      if (qd.revealT > 0 && (qd.revealT -= dt) <= 0) for (const l of qd.chalk || []) l.visible = false;
    },
    target(qd) {
      if (!qd.talked && qd.giver) return { x: qd.giver.a.pos.x, z: qd.giver.a.pos.z, label: "ASK THE NEIGHBOUR" };
      return qd.orb ? { x: qd.orb.position.x, z: qd.orb.position.z, label: qd.partName.toUpperCase() } : null;
    },
    objective(qd) { return qd.talked ? `Get to ${qd.partName} without walking into the patrols.` : `The patrols here can't be seen. Find the neighbour who knows their routes.`; }
  },

  /* Can't Copy You: four Zoras, one real. She hums her tune in tune; the copies don't. */
  copies: {
    spawn(qd) {
      const c = zoneCenter(qd.q), m = mission;
      qd.motif = m.def.motif || [0, 4, 7, 9, 7];
      qd.real = Math.floor(qd.r() * 4);
      qd.zoras = [];
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2 + 0.4, s = freeSpot(c.x + Math.cos(a) * 5, c.y + Math.sin(a) * 5, 0.8);
        makeActor("zora.glb", 1.58).then(z => {
          if (mission !== m) return;
          z.pos.set(s.x, 0, s.z); z.face(a, 1); scene.add(z.root); z.play("idle");
          own(qd, z.root); qd.zoras.push({ z, i, gone: false });
        }).catch(() => {});
      }
    },
    hum(qd, zi) {
      const real = zi === qd.real;
      qd.motif.forEach((n, k) => playNote(n + 12, 0.32, "sine", 0.18, real ? 0 : (k % 2 ? 60 : -45), k * beat.spb * 0.5));
    },
    update(qd, dt) {
      for (const zz of qd.zoras || []) if (!zz.gone) zz.z.update(dt);
      if (qd.done) return;
      const c = zoneCenter(qd.q);
      if (!qd.heard && Math.hypot(koda.pos.x - c.x, koda.pos.z - c.y) < 13) {
        qd.heard = true;
        qd.motif.forEach((n, k) => playNote(n + 12, 0.32, "sine", 0.2, 0, 0.3 + k * beat.spb * 0.5));
        toast("Her tune. Only the real Zora hums it in tune.", 3.5); tip("copies");
      }
    },
    talkZora(qd, zz) {
      if (qd.listened !== zz) { qd.listened = zz; this.hum(qd, zz.i); popText("LISTEN"); return; }
      if (zz.i === qd.real) {
        for (const o of qd.zoras) if (o !== zz) { o.gone = true; o.z.root.visible = false; }
        qd.orb = makeOrb(PART_COLOURS[qd.k]); qd.orb.position.set(zz.z.pos.x + 1.2, terrainAt(zz.z.pos.x + 1.2, zz.z.pos.z), zz.z.pos.z);
        zz.z.root.visible = false; zz.gone = true;
        toast(`It was her, for a moment. She left ${qd.partName} behind.`, 3.5);
      } else {
        zz.gone = true; zz.z.root.visible = false; sfxBuzz(); popText("A COPY", "bad");
        spawnGuards(qd, 1, { radius: [3, 5], alert: true, near: { x: zz.z.pos.x, z: zz.z.pos.z } });
      }
      qd.listened = null;
      refreshObjective();
    },
    target(qd) {
      if (qd.orb) return { x: qd.orb.position.x, z: qd.orb.position.z, label: "GRAB " + qd.partName.toUpperCase() };
      const left = (qd.zoras || []).filter(z => !z.gone);
      const near = left.sort((a, b) => dist2(a.z.pos, koda.pos) - dist2(b.z.pos, koda.pos))[0];
      if (!near) { const c = zoneCenter(qd.q); return { x: c.x, z: c.y, label: "ZORA?" }; }
      return { x: near.z.pos.x, z: near.z.pos.z, label: qd.listened === near ? "TAKE HER HAND (ACTION)" : "LISTEN (ACTION)" };
    },
    objective(qd) { return `Four Zoras. Press ACTION by one to hear her hum, again to take her hand. Only one hums in tune.`; }
  },

  /* Music puzzles: watch the pads light up with the melody, then step on them in order. */
  pads: {
    spawn(qd) { buildPads(qd, 4, "pads"); },
    update(qd, dt) { updatePads(qd, dt); },
    target(qd) { return padTarget(qd); },
    objective(qd) { return padObjective(qd); }
  },
  piano: {
    spawn(qd) { buildPads(qd, 7, "piano"); },
    update(qd, dt) { updatePads(qd, dt); },
    target(qd) { return padTarget(qd); },
    objective(qd) { return padObjective(qd); }
  },

  /* Thinking of You: chase the thing that took her through the dark water. */
  chase: {
    async spawn(qd) {
      const m = mission, c = zoneCenter(qd.q), src = await loadDrone();
      if (mission !== m) return;
      const g = new THREE.Group();
      if (src) {
        const b = src.clone(true); const box = new THREE.Box3().setFromObject(b), sz = box.getSize(new THREE.Vector3());
        b.scale.setScalar(2.2 / Math.max(sz.x, sz.y, sz.z));
        b.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.color && o.material.color.multiplyScalar(0.25); o.material.emissive && o.material.emissive.setHex(0x0a3a4a); } });
        g.add(b);
      }
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: 0x7fffe0 })); eye.position.set(0, 0.2, 0.9); g.add(eye);
      const s = hiddenSpot(qd);
      g.position.set(s.x, terrainAt(s.x, s.z) + 1.3, s.z);
      own(qd, g); qd.thing = g; qd.thingV = new THREE.Vector2();
    },
    update(qd, dt, now) {
      const g = qd.thing; if (!g || qd.done || qd.orb) return;
      const o = zoneOrigin(qd.q);
      const dx = g.position.x - koda.pos.x, dz = g.position.z - koda.pos.z, d = Math.hypot(dx, dz) || 1;
      g.position.y = terrainAt(g.position.x, g.position.z) + 1.3 + Math.sin(now / 300) * 0.3;
      if (d < 2.4) {
        qd.orb = makeOrb(PART_COLOURS[qd.k]); qd.orb.position.set(g.position.x, terrainAt(g.position.x, g.position.z), g.position.z);
        g.visible = false; sfxHit(true);
        toast(`It let go of ${qd.partName} and slipped into the dark.`, 3);
        refreshObjective(); return;
      }
      // It flees when he's close, drifts when he's far, and turns along walls.
      const speed = d < 14 ? 5.4 : 1.5;
      let ax = dx / d, az = dz / d;
      for (let k = 0; k < 8; k++) {
        const ang = Math.atan2(az, ax) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
        const nx = g.position.x + Math.cos(ang) * 1.5, nz = g.position.z + Math.sin(ang) * 1.5;
        if (!blocked(nx, nz, 0.8) && nx > o.x + 3 && nx < o.x + qd.q.w - 3 && nz > o.y + 3 && nz < o.y + qd.q.d - 3) { ax = Math.cos(ang); az = Math.sin(ang); break; }
      }
      const nx = g.position.x + ax * speed * dt, nz = g.position.z + az * speed * dt;
      if (!blocked(nx, nz, 0.6)) { g.position.x = clamp(nx, o.x + 2, o.x + qd.q.w - 2); g.position.z = clamp(nz, o.y + 2, o.y + qd.q.d - 2); }
      g.rotation.y = Math.atan2(ax, az);
    },
    target(qd) {
      if (qd.orb) return { x: qd.orb.position.x, z: qd.orb.position.z, label: "GRAB " + qd.partName.toUpperCase() };
      return qd.thing ? { x: qd.thing.position.x, z: qd.thing.position.z, label: "CATCH IT" } : null;
    },
    objective(qd) { return `Something is moving in the dark water of ${qd.q.name}. Catch it. Sprint.`; }
  }
};

/* pads and piano */
function buildPads(qd, n, kind) {
  const c = zoneCenter(qd.q);
  qd.pads = [];
  const piano = kind === "piano";
  const scale = piano ? [0, 2, 4, 5, 7, 9, 11] : [0, 4, 7, 12];
  for (let i = 0; i < n; i++) {
    const x = piano ? c.x + (i - (n - 1) / 2) * 1.55 : c.x + (i % 2 ? 1.3 : -1.3);
    const z = piano ? c.y : c.y + (i < 2 ? -1.3 : 1.3);
    const col = piano ? 0xf4efe6 : padColours[i];
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.15, roughness: 0.5 });
    const m = new THREE.Mesh(propGeo, mat); m.scale.set(piano ? 1.4 : 2.4, 0.08, piano ? 3 : 2.4); m.position.set(x, terrainAt(x, z) + 0.04, z); m.receiveShadow = true;
    own(qd, m);
    qd.pads.push({ x, z, w: piano ? 1.4 : 2.4, d: piano ? 3 : 2.4, mat, note: scale[i], lit: 0 });
  }
  const len = piano ? 5 : 4 + Math.floor(mission.index / 6);
  qd.seq = Array.from({ length: len }, () => Math.floor(qd.r() * n));
  qd.step = 0; qd.playing = -1; qd.kind = kind; qd.onPad = -1;
  // The melody plays on the beat, one pad per beat.
  qd.onBeat = (bn) => {
    if (qd.done || qd.solved || qd.playing < 0) return;
    if (qd.playing < qd.seq.length) { const p = qd.pads[qd.seq[qd.playing]]; p.lit = 1; playNote(p.note, 0.4, piano ? "triangle" : "square", piano ? 0.2 : 0.07); qd.playing++; }
    else qd.playing = -1;
  };
}
function updatePads(qd, dt) {
  if (!qd.pads) return;
  for (const p of qd.pads) { p.lit = Math.max(0, p.lit - dt * 2.5); p.mat.emissiveIntensity = 0.15 + p.lit * 1.6; }
  if (qd.done || qd.solved) return;
  const c = zoneCenter(qd.q);
  const near = Math.hypot(koda.pos.x - c.x, koda.pos.z - c.y) < 10;
  if (near && !qd.started) { qd.started = true; qd.playing = 0; tip("pads"); toast("Watch and listen. Then step on the pads in the same order.", 3.5); }
  if (!qd.started || qd.playing >= 0) return;
  const on = qd.pads.findIndex(p => Math.abs(koda.pos.x - p.x) < p.w / 2 && Math.abs(koda.pos.z - p.z) < p.d / 2 && kUp() < 0.3);
  if (on === qd.onPad) return;
  qd.onPad = on;
  if (on < 0) return;
  const p = qd.pads[on]; p.lit = 1; playNote(p.note, 0.4, qd.kind === "piano" ? "triangle" : "square", qd.kind === "piano" ? 0.2 : 0.07);
  if (on === qd.seq[qd.step]) {
    qd.step++;
    if (qd.step >= qd.seq.length) {
      qd.solved = true; sfxUnlock();
      qd.orb = makeOrb(PART_COLOURS[qd.k]); { const oz = c.y + (qd.kind === "piano" ? 3 : 3.5); qd.orb.position.set(c.x, terrainAt(c.x, oz), oz); }
      const clue = (mission.def.puzzleClues || [])[mission.quads.filter(x => x.solved).length - 1] || "Scratched into the pads: \"The water remembers.\"";
      toast(clue, 5);
      refreshObjective();
    }
  } else {
    sfxBuzz(); popText("WRONG NOTE", "bad"); qd.step = 0; qd.onPad = -1;
    later(beat.spb * 2, () => { qd.playing = 0; });
  }
}
function padTarget(qd) {
  if (qd.orb) return { x: qd.orb.position.x, z: qd.orb.position.z, label: "GRAB " + qd.partName.toUpperCase() };
  const c = zoneCenter(qd.q);
  if (!qd.started) return { x: c.x, z: c.y, label: qd.kind === "piano" ? "THE PIANO" : "THE PADS" };
  if (qd.playing >= 0) return { x: c.x, z: c.y, label: "LISTEN" };
  return { x: c.x, z: c.y, label: `YOUR TURN ${qd.step}/${qd.seq.length}` };
}
function padObjective(qd) {
  if (qd.solved) return `Grab ${qd.partName}.`;
  return qd.kind === "piano" ? `Play the riff back on the giant piano in ${qd.q.name}.` : `Copy the melody on the pads in ${qd.q.name}.`;
}

/* What each quadrant asks for, set up the first time Koda comes near it. */
function spawnQuad(qd) {
  if (qd.spawned) return;
  qd.spawned = true;
  qd.r = rng(qd.q.id.charCodeAt(2) * 7919 + mission.index * 131 + 17);
  qd.fx = (qd.r() - 0.5) * 8; qd.fz = (qd.r() - 0.5) * 8;   // how rough a clue's area is
  const F = FOCUS[qd.focus] || FOCUS.explore;
  Promise.resolve(F.spawn(qd)).then(() => refreshObjective());
}
const quadEnemiesLeft = qd => enemies.filter(e => e.qd === qd && e.state !== "ko").length;

function unlockPart(qd) {
  if (qd.done) return;
  qd.done = true;
  if (qd.orb) { scene.remove(qd.orb); qd.orb = null; }
  mission.order.push(qd.partName);
  pads[qd.q.id].mat.emissive.setHex(0x000000);
  partIn(qd.k);
  drawMixer();
  const unseen = !qd.seen;
  toast(`${qd.partName} joins the mix${unseen ? ". Unseen!" : "."}`, 3);
  if (race && race.qd === qd) { race = null; $("race").textContent = ""; }
  refreshObjective();
  if (mission.quads.every(x => x.done)) songComplete();
}
async function songComplete() {
  const m = mission;
  if (m.def.final) {
    // The last song is whole: Zora is in the Old Tower.
    const c = zoneCenter(Q("q11"));
    try {
      zora = await makeActor("zora.glb", 1.58);
      const s = freeSpot(c.x, c.y);
      zora.pos.set(s.x, 0, s.z); scene.add(zora.root);
      zora.play(zora.has("stun") ? "stun" : "idle");
      zora.waiting = true;
    } catch (e) { return finishMission(); }
    toast(`The song is whole. Zora is at ${Q("q11").name}!`, 4);
    refreshObjective();
    return;
  }
  toast(`${m.def.song} is complete.`, 3);
  later(2.5, async () => {
    if (mission !== m) return;
    if (m.def.outro && S.cutscenes[m.def.outro]) await showCard({ kicker: "CUTSCENE", title: m.def.song, lines: S.cutscenes[m.def.outro], button: "See your score" });
    if (mission === m) finishMission();
  });
}

/* ---------- each frame: the quadrants ---------- */
let ggLabelT = 0;
function updateQuads(dt, now) {
  const q = zoneAt(koda.pos.x, koda.pos.z);
  if (GG && !q && (ggLabelT -= dt) < 0) { ggLabelT = 1; const w = ggWhere(koda.pos.x, koda.pos.z); $("zoneName").textContent = w.place.toUpperCase(); }
  if (q !== currentQuad) {
    currentQuad = q;
    const qd = q && mission.quads.find(x => x.q === q);
    $("zoneName").textContent = q ? q.name.toUpperCase() : GG ? ggWhere(koda.pos.x, koda.pos.z).place.toUpperCase() : "THE STREETS";
    $("zoneSong").textContent = qd ? (qd.done ? `${qd.partName} ✓` : `Holds: ${qd.partName}`) : mission.def.song;
    if (qd && !qd.done) tip(qd.focus);
    refreshObjective();
  }
  for (const qd of mission.quads) {
    if (!qd.done) { const q = qd.q, ex = Math.max(0, q.x0 - koda.pos.x, koda.pos.x - q.x0 - q.w), ez = Math.max(0, q.z0 - koda.pos.z, koda.pos.z - q.z0 - q.d); if (Math.hypot(ex, ez) < 35) spawnQuad(qd); }
    if (!qd.spawned) continue;
    const F = FOCUS[qd.focus];
    if (F && F.update) F.update(qd, dt, now);
    if (qd.orb) {
      const u = qd.orb.userData, d = dist2(koda.pos, qd.orb.position);
      // A hidden part shows itself only when you're close.
      if (qd.stash) qd.orb.visible = false;
      else if (qd.hidden) { const show = d < 6; u.gem.visible = show; u.beam.visible = false; u.ring.visible = show; }
      u.gem.rotation.y += dt * 1.6; u.gem.position.y = 1.2 + Math.sin(now / 380) * 0.15;
      if (!qd.done && !qd.stash && d < 1.5 && Math.abs(koda.pos.y - qd.orb.position.y) < 1.2) unlockPart(qd);
    }
  }
  // The part you're near plays a little louder before you have it: find it by ear.
  if (music.parts.length && music.ac) {
    for (const qd of mission.quads) {
      if (qd.done || !qd.orb || !music.parts[qd.k]) continue;
      const d = dist2(koda.pos, qd.orb.position);
      const want = qd.hidden || qd.focus === "explore" ? clamp(1 - d / 28, 0, 1) * 0.5 : 0;
      music.parts[qd.k].gain.setTargetAtTime(want, music.ac.currentTime, 0.3);
    }
  }
}

/* ---------- where to go next ---------- */
function currentTarget() {
  { const lt = lifeTarget(); if (lt) return lt; }
  if (escape) return { x: escape.exit.x, z: escape.exit.y, label: "EXIT" };
  if (zora && zora.waiting) return { x: zora.pos.x, z: zora.pos.z, label: "ZORA" };
  if (race) { const t = FOCUS.race.target(race.qd); if (t) return t; }
  const here = currentQuad && mission.quads.find(x => x.q === currentQuad && !x.done && x.spawned);
  if (here) { const F = FOCUS[here.focus]; const t = F && F.target(here); if (t) return t; }
  let best = null, bd = Infinity;
  for (const qd of mission.quads) {
    if (qd.done) continue;
    const c = zoneCenter(qd.q), d = Math.hypot(c.x - koda.pos.x, c.y - koda.pos.z);
    if (d < bd) { bd = d; best = { x: c.x, z: c.y, label: "GO TO " + qd.q.name.toUpperCase() }; }
  }
  return best;
}
// A spot you picked on the map: the route and the marker take you there (free roam), until you arrive.
let WAYPOINT = null;
const objectiveTarget = () => {
  if (WAYPOINT && koda && Math.hypot(WAYPOINT.x - koda.pos.x, WAYPOINT.z - koda.pos.z) < 8) { WAYPOINT = null; popText("YOU'RE THERE"); }
  return (WAYPOINT && mission && mission.def.free) ? WAYPOINT : currentTarget();
};
function refreshObjective() {
  if (!mission) return;
  if (mission.def.free) return setObjective("Free roam. Walk the city, light the prayer points, talk to people. Pause for the map.");
  const m = mission, left = m.quads.filter(q => !q.done);
  if (escape) return setObjective(`Get Zora out. Reach the gold light at ${Q("q12").name}!`);
  if (zora && zora.waiting) return setObjective(`Find Zora at ${Q("q11").name}.`);
  if (!left.length) return setObjective("The song is complete.");
  if (race) return setObjective(FOCUS.race.objective(race.qd));
  const here = currentQuad && m.quads.find(q => q.q === currentQuad && !q.done && q.spawned);
  if (here) return setObjective(FOCUS[here.focus].objective(here));
  setObjective(`Mission ${m.index + 1}: ${m.def.song}. Unlock the parts in the lit places (${m.quads.length - left.length}/${m.quads.length}).`);
}

/* ---------- mission looks: the wobble, the grey, the water ---------- */
const themeState = { roll: 0 };
let waterSurface = null;
const WATER_Y = 1.05;
// Swimming: in the water missions, and anywhere on the Gauteng map deep enough (shallow edges you wade through).
const swimming = () => !!(koda && koda.has("swim") && kUp() < 0.6 && ((mission && mission.def.theme === "water") || (GG && terrainAt(koda.pos.x, koda.pos.z) < -0.95 && onRiver(koda.pos.x, koda.pos.z))));
function applyTheme(theme, dt, reset) {
  const cv = renderer.domElement;
  if (reset) {
    cv.style.filter = ""; camera.rotation.z = 0; camera.fov = 42; camera.updateProjectionMatrix();
    scene.fog.color.setHex(0x15121c); scene.background.setHex(0x15121c); scene.fog.near = 28; scene.fog.far = 70;
    hemi.intensity = 0.7; sun.intensity = 2.6;
    $("tint").className = "tint";
    if (waterSurface) waterSurface.visible = false;
    if (!theme) return;
  }
  const t = mission ? mission.t : 0;
  if (theme === "wobble") {
    // Selina: he can't stop seeing her. The world sways and breathes.
    const k = 0.6 + 0.4 * Math.sin(t * 0.21);
    camera.fov = 42 + Math.sin(t * 0.9) * 3 * k; camera.updateProjectionMatrix();
    cv.style.filter = `hue-rotate(${Math.sin(t * 0.4) * 28}deg) saturate(${1.15 + Math.sin(t * 0.7) * 0.25})`;
    themeState.roll = Math.sin(t * 0.7) * 0.08 * k;
  } else if (theme === "grey") {
    // That Juice: no colour until the song comes back together.
    const done = mission ? mission.quads.filter(q => q.done).length : 0;
    cv.style.filter = `grayscale(${Math.max(0, 1 - done / mission.quads.length)})`;
  } else if (theme === "water") {
    $("tint").className = "tint water";
    // The streets are flooded: a dark surface he swims through.
    if (!waterSurface) {
      waterSurface = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W + 120, WORLD_H + 120),
        new THREE.MeshStandardMaterial({ color: 0x0b3a4a, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.62, depthWrite: false }));
      waterSurface.rotation.x = -Math.PI / 2; waterSurface.position.set(WORLD_W / 2, WATER_Y, WORLD_H / 2); waterSurface.renderOrder = 2;
      scene.add(waterSurface);
    }
    waterSurface.visible = true;
    if (koda) waterSurface.position.set(koda.pos.x, terrainAt(koda.pos.x, koda.pos.z) + WATER_Y, koda.pos.z);
    waterSurface.material.opacity = 0.62 + Math.sin(t * 1.3) * 0.04;
    // Thinking of You: dark water that gets darker as the song goes on.
    const p = mission ? mission.quads.filter(q => q.done).length / mission.quads.length : 0;
    scene.fog.color.setRGB(0.02, 0.12 - p * 0.08, 0.16 - p * 0.1); scene.background.copy(scene.fog.color);
    scene.fog.near = 6 - p * 3; scene.fog.far = 34 - p * 14;
    $("tint").style.opacity = (0.55 + p * 0.35).toFixed(2);
    hemi.intensity = 0.55 - p * 0.25; sun.intensity = 1.6 - p * 0.9;
    cv.style.filter = "hue-rotate(-12deg) saturate(1.2)";
  }
}
// Selina: Zora appears at the edge of sight and is gone when you get close.
let ghost = null;
async function updateGhost(dt) {
  if (!mission || mission.def.theme !== "wobble") return;
  if (!ghost) {
    ghost = { loading: true };
    try {
      const a = await makeActor("zora.glb", 1.58);
      a.root.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.35; o.castShadow = false; } });
      ghost = { a, t: 4 };
    } catch (e) { ghost = { t: 1e9 }; }
    return;
  }
  if (!ghost.a) return;
  ghost.t -= dt;
  const a = ghost.a;
  if (ghost.t <= 0) {
    const ang = Math.random() * Math.PI * 2, s = freeSpot(koda.pos.x + Math.cos(ang) * 16, koda.pos.z + Math.sin(ang) * 16);
    a.pos.set(s.x, 0, s.z); a.faceTo(koda.pos.x, koda.pos.z); a.play("idle");
    if (!a.root.parent) scene.add(a.root);
    a.root.visible = true; ghost.t = 14 + Math.random() * 10;
  }
  if (a.root.visible) { a.update(dt); if (dist2(a.pos, koda.pos) < 8) a.root.visible = false; }
}

/* ---------- superspeed (earned in Put It On Me) ---------- */
const boost = { meter: 1, on: false };
function updateBoost(dt) {
  const want = save.superspeed && !mission.def.noBoost && boost.meter > 0.02 && (keys.has("KeyQ") || pad.boost || input.boostHeld) && input.mag > 0.2;
  boost.on = !!want;
  boost.meter = clamp(boost.meter + (boost.on ? -dt / 3.2 : dt / 6), 0, 1);
  $("btnBoost").style.setProperty("--m", boost.meter.toFixed(2));
}


/* ---------- score ---------- */
function scoreFor(m) {
  const parts = m.quads.filter(q => q.done).length * 1000;
  const time = Math.max(0, Math.round((m.limit ? m.limit * 2 - m.t : 0) * 8));
  const stealth = m.quads.filter(q => q.done && !q.seen).length * 400;
  const takedowns = m.stats.takedowns * 200, kos = m.stats.kos * 100, hurt = -m.stats.hurt * 150, beats = (m.stats.onBeat || 0) * 50;
  const total = Math.max(0, parts + time + stealth + takedowns + kos + beats + hurt);
  const grade = total >= 7500 ? "S" : total >= 6000 ? "A" : total >= 4500 ? "B" : "C";
  return { rows: [["Parts unlocked", parts], ["Quick work", time], ["Unseen quadrants", stealth], ["Takedowns", takedowns], ["Guards put down", kos], ["Hits on the beat", beats], ["Hits taken", hurt]], total, grade };
}
function failMission() {
  const m = mission;
  if (!m || m.finished) return;
  m.finished = true;
  state = "score";
  stopMusic();
  const got = m.quads.filter(q => q.done).length;
  $("scoreKicker").textContent = "THE SONG ENDED";
  $("scoreTitle").textContent = `Mission ${m.index + 1}: ${m.def.song}`;
  $("scoreGrade").textContent = `${got}/${m.quads.length}`;
  $("scoreRows").innerHTML = `<p class="fail">${m.def.final && got === m.quads.length ? "Get Zora out before the song ends." : "Unlock every part before the song ends."} Finish this mission to open the next one.</p>`;
  $("scoreMix").textContent = got ? "Your mix so far: " + m.order.join(" → ") : "";
  m.failed = true;
  $("nextBtn").textContent = "Back to the title";
  $("nextBtn").className = "ghost";
  $("replayBtn").textContent = "Try again";
  $("replayBtn").className = "primary";
  $("replayBtn").parentNode.prepend($("replayBtn"));
  $("score").classList.remove("hidden");
  $("hud").classList.add("hidden");
  $("touch").classList.add("hidden");
}
function finishMission() {
  const m = mission;
  if (!m || m.finished) return;
  m.finished = true;
  state = "score";
  const sc = scoreFor(m);
  const prev = save.best[m.index];
  const isBest = !prev || sc.total > prev.total;
  if (isBest) save.best[m.index] = { total: sc.total, grade: sc.grade, order: m.order };
  save.unlocked = Math.max(save.unlocked, Math.min(S.missions.length - 1, m.index + 1));
  if (m.def.final) save.finished = true;
  const earned = m.def.grants === "superspeed" && !save.superspeed;
  if (m.def.grants === "superspeed") save.superspeed = true;
  writeSave();
  stopMusic();
  $("scoreKicker").textContent = "MISSION COMPLETE";
  $("nextBtn").className = "primary";
  $("replayBtn").textContent = "Play it again";
  $("replayBtn").className = "ghost";
  $("replayBtn").parentNode.append($("replayBtn"));
  $("scoreTitle").textContent = `Mission ${m.index + 1}: ${m.def.song}`;
  $("scoreGrade").textContent = sc.grade;
  $("scoreRows").innerHTML = sc.rows.map(([k, v]) => `<div><span>${k}</span><b>${v >= 0 ? "" : "-"}${Math.abs(v)}</b></div>`).join("") +
    `<div class="total"><span>Total${isBest ? " · new best" : ""}</span><b>${sc.total}</b></div>`;
  $("scoreMix").textContent = "Your mix: " + m.order.join(" → ") + (earned ? "  ·  SUPERSPEED UNLOCKED: hold BOOST (Q, LB) to run like the wind." : "");
  const last = m.index >= S.missions.length - 1;
  $("nextBtn").textContent = last ? "Back to the title" : `Next: ${S.missions[m.index + 1].song}`;
  $("score").classList.remove("hidden");
  $("hud").classList.add("hidden");
  $("touch").classList.add("hidden");
}
$("nextBtn").addEventListener("click", () => {
  $("score").classList.add("hidden");
  const m = mission;
  if (!m || m.failed || m.index >= S.missions.length - 1) return toTitle();
  state = "play";
  startMission(m.index + 1);
});
$("replayBtn").addEventListener("click", () => {
  $("score").classList.add("hidden");
  state = "play";
  startMission(mission.index, { showIntro: false });
});

/* ---------- the final escape ---------- */
// Everyone who doesn't climb walks on the land (and bridges), up and down the hills.
function settleCrowd() {
  for (const e of enemies) e.a.pos.y = floorAt(e.a.pos.x, e.a.pos.z);
  for (const n of npcs) n.a.pos.y = floorAt(n.a.pos.x, n.a.pos.z);
  if (zora && zora.pos) zora.pos.y = floorAt(zora.pos.x, zora.pos.z);
  if (mission) for (const qd of mission.quads) if (qd.zoras) for (const z of qd.zoras) if (z.z && z.z.pos) z.z.pos.y = floorAt(z.z.pos.x, z.z.pos.z);
}
function updateZora(dt) {
  if (!zora) return;
  zora.update(dt);
  if (zora.waiting) {
    if (dist2(koda.pos, zora.pos) < 2.2) {
      zora.waiting = false;
      showCard({ kicker: "CUTSCENE", title: "Zora", lines: S.cutscenes.found, button: "Run" }).then(() => {
        const ex = new THREE.Vector2(Q("q12").x0 + Q("q12").w - 4, zoneCenter(Q("q12")).y);
        escape = { exit: ex, mesh: ringAt(ex.x, ex.y, 3) };
        for (const e of enemies) if (e.state !== "ko") alertEnemy(e);
        refreshObjective();
      });
    }
    return;
  }
  const dx = koda.pos.x - zora.pos.x, dz = koda.pos.z - zora.pos.z, d = Math.hypot(dx, dz);
  if (d > 1.8) {
    const sp = Math.min(d - 1.8, 7 * dt);
    moveWithCollision(zora.pos, dx / d * sp, dz / d * sp, 0.4);
    zora.play(d > 4 ? "sprint" : "run");
    zora.face(Math.atan2(dx, dz), 0.25);
  } else zora.play("idle");
  if (escape) {
    if (Math.hypot(koda.pos.x - escape.exit.x, koda.pos.z - escape.exit.y) < 3.2) {
      scene.remove(escape.mesh); escape = null; $("race").textContent = ""; mission.homeFree = true;
      playCine("ending").then(() => showCard({ kicker: "CUTSCENE", title: "Home", lines: S.cutscenes.ending, button: "See your score" })).then(finishMission);
    }
  }
}

/* ---------- Koda ---------- */
const CONTACT = 1.05;      // how close a hit lands: fists meet faces
const lastSafe = new THREE.Vector3();
const kUp = () => koda.pos.y - terrainAt(koda.pos.x, koda.pos.z);
function startSink() {
  if (koda.sinking) return;
  koda.sinking = { t: 0.7 }; air = null;
  koda.play(koda.has("fall") ? "fall" : "hurt", { once: true });
  sfxHit(false);
  tip("mud");
}
// A watchdog for stuck moves: on the ground, not climbing or sinking, a fall, swim or flail that
// keeps playing for more than a second means something left him in it. Put him back on his feet.
let stuckT = 0;
function unstick(dt) {
  const clip = koda.current ? koda.current.getClip().name : "";
  const odd = /^(fall|swim|tread|hurt)$/.test(clip) && !air && !koda.sinking && !koda.climb && !swimming();
  stuckT = odd ? stuckT + dt : 0;
  if (stuckT > 1.2) { stuckT = 0; koda.held = 1; koda.play(input.mag ? "run" : "idle", { fade: 0.2 }); }
  // In the air for ages with ground just below him: land.
  if (air && (air.t || 0) > 4) { const g = groundAt(koda.pos.x, koda.pos.z); if (g !== MUD && koda.pos.y - g < 1.2) { koda.pos.y = g; air = null; koda.play("idle", { fade: 0.2 }); } }
}
function updateKoda(dt) {
  readInput();
  invuln = Math.max(0, invuln - dt);
  if (koda.riding) { ride(dt); return; }
  unstick(dt);
  // In the mud: he goes under and comes back up on the bank he jumped from.
  if (koda.sinking) {
    koda.sinking.t -= dt; koda.pos.y -= dt * 1.4;
    if (koda.sinking.t <= 0) {
      koda.sinking = null; koda.pos.copy(lastSafe); koda.pos.y = groundAt(lastSafe.x, lastSafe.z);
      popText("WASHED BACK", "bad");
    }
    koda.update(dt);
    return;
  }
  const water = mission && mission.def.theme === "water" ? 0.8 : 1;
  // Climbing: up the face, then over the top onto it.
  if (koda.climb) {
    const c = koda.climb; c.t += dt;
    // He rises with his hands, not ahead of them: an even pull up, then over the top.
    const k = Math.min(1, c.t / c.dur), up = Math.min(1, k / 0.92), over = Math.max(0, (k - 0.62) / 0.38);
    koda.pos.y = c.y0 + (c.y1 - c.y0) * (up * up * (3 - 2 * up));
    koda.pos.x = c.x0 + (c.x1 - c.x0) * over; koda.pos.z = c.z0 + (c.z1 - c.z0) * over;
    if (k >= 1) { koda.pos.set(c.x1, c.y1, c.z1); koda.climb = null; attackLock = 0; koda.held = 1; koda.play("idle", { fade: 0.1 }); }
    koda.update(dt); return;
  }
  // In the air: a jump arc. You can steer while airborne, and land on anything you clear.
  if (air) {
    air.t = (air.t || 0) + dt;
    air.vy -= 22 * dt; jetAir(dt); koda.pos.y += air.vy * dt;
    let mx = 0, mz = 0;
    if (air.vault) { const f = forward(koda); mx = f.x; mz = f.y; }
    else if (air.back) { mx = air.back.x; mz = air.back.z; }
    else if (input.mag) { mx = input.x; mz = input.z; koda.face(Math.atan2(input.x, input.z), Math.min(1, dt * 8)); }
    if (mx || mz) {
      const bx = koda.pos.x, bz = koda.pos.z;
      moveWithCollision(koda.pos, mx * air.speed * dt, mz * air.speed * dt, 0.45, true);
      // Caught the edge of a roof just short: pull up onto it.
      const want = Math.hypot(mx, mz) * air.speed * dt, got = Math.hypot(koda.pos.x - bx, koda.pos.z - bz);
      if (got < want * 0.5) {
        const b = blocked(bx + mx * 0.6, bz + mz * 0.6, 0.45, koda.pos.y, true);
        if (b && b.walk && b.top > koda.pos.y && b.top - koda.pos.y < 0.8) {
          koda.pos.x = clamp(bx + mx * 0.9, b.minX + 0.3, b.maxX - 0.3); koda.pos.z = clamp(bz + mz * 0.9, b.minZ + 0.3, b.maxZ - 0.3);
          koda.pos.y = b.top; air = null; attackLock = 0.25;
          koda.held = 1; koda.play("idle", { fade: 0.12 });
          koda.update(dt); return;
        }
      }
    }
    const g = groundAt(koda.pos.x, koda.pos.z);
    if (air.vy <= 0 && koda.pos.y <= (g === MUD ? terrainAt(koda.pos.x, koda.pos.z) : g)) {
      if (g === MUD) { koda.pos.y = terrainAt(koda.pos.x, koda.pos.z); air = null; startSink(); koda.update(dt); return; }
      koda.pos.y = g;
      if (air.kick) landKick();
      const fromJump = koda.current && koda.current.getClip().name === "bigjump";
      air = null; attackLock = Math.max(attackLock, 0.08);
      // Land on his feet. Standing still, the jump plays out its landing (he sinks into it and
      // rises); moving, he runs straight on.
      if (fromJump && !input.mag) { koda.landT = 0.5; koda.current.timeScale = 1; }
      else { koda.held = 1; koda.play(input.mag ? "run" : "idle", { fade: 0.08 }); }
    }
    koda.update(dt);
    return;
  }
  // Standing on a floating crate: it carries him.
  if (inMud(koda.pos.x, koda.pos.z)) { const f = floatAt(koda.pos.x, koda.pos.z); if (f) { koda.pos.x += f.dx; koda.pos.z += f.dz; } }
  // A strike pulls him in to contact range with the guard he is hitting.
  if (lunge) {
    lunge.t -= dt;
    const k = Math.min(1, dt / Math.max(0.01, lunge.t + dt));
    const nx = koda.pos.x + (lunge.x - koda.pos.x) * k, nz = koda.pos.z + (lunge.z - koda.pos.z) * k;
    moveWithCollision(koda.pos, nx - koda.pos.x, nz - koda.pos.z, 0.45, true);
    if (lunge.t <= 0) lunge = null;
  }
  if (attackLock > 0) { attackLock -= dt; koda.update(dt); settle(); return; }
  if (koda.landT > 0) { koda.landT -= dt; if (!input.mag) { koda.update(dt); settle(); return; } koda.landT = 0; }
  // Free roam: standing still and holding ACTION by a tree, rocks or sand gathers it.
  if (mission && mission.def.free && input.actionHeld && !input.mag && !air && updateGather(dt, true)) { koda.update(dt); settle(); return; }
  const sneaking = input.sneak;
  const sprint = !sneaking && input.mag > 0.93;
  // A light push walks, further runs, all the way (or RT / Shift) sprints.
  const walking = !sneaking && !sprint && !boost.on && input.mag > 0 && input.mag < 0.55 && koda.has("walk");
  // Two paces: a walk and one quick run (no separate sprint).
  let speed = input.mag === 0 ? 0 : sneaking ? 2.6 : walking ? 1.7 : 6.8;
  if (boost.on && !sneaking) speed = 13;
  if (koda.pushing) speed = Math.min(speed, 2.4);
  speed *= water;
  if (typeof FLY !== "undefined" && FLY.on) { koda.update(dt); return; }   // flying: the aircraft carries him
  if (lifeDriving()) { driveCar(dt); koda.update(dt); settle(); return; }
  // Running and you pull the stick the other way: a proper turn on the spot.
  const want = Math.atan2(input.x, input.z);
  if (speed > 5 && koda.moving && koda.has("turn180") && Math.abs(angleLerp(0, want - koda.yaw, 1)) > 2.5) {
    koda.play("turn180", { once: true, speed: 1.5 }); koda.face(want, 1); attackLock = 0.22; koda.update(dt); return;
  }
  if (speed > 0) {
    moveWithCollision(koda.pos, input.x * speed * dt, input.z * speed * dt, 0.45, true);
    koda.face(want, Math.min(1, dt * 14));
    if (swimming()) koda.play("swim", { speed: sprint ? 1.35 : 1 });
    else koda.play(sneaking ? "crouch_walk" : boost.on ? "sprint" : walking || koda.pushing ? "walk" : "run", { speed: boost.on ? 1.4 : 1 });
  } else if (swimming()) koda.play(koda.has("tread") ? "tread" : "swim");
  // In cover he crouches with his back to the box (facing away from it, set below).
  else koda.play(sneaking ? "crouch_idle" : koda.has("fight_idle") && fightFoe() ? "fight_idle" : "idle");
  // In the water his body floats up to the surface, head above it.
  // on the Gauteng map the water lies at -0.55: he sits in it to the shoulders, head and arms out, whatever its depth under him
  const lift = swimming() ? (GG ? -0.55 - (speed > 0 ? 0.85 : 1.35) - koda.pos.y : speed > 0 ? WATER_Y - 0.8 : WATER_Y - 1.45) : 0;
  koda.model.position.y += (koda.baseY + lift - koda.model.position.y) * Math.min(1, dt * 6);
  koda.moving = speed > 0; koda.sprinting = sprint || boost.on; koda.sneaking = sneaking;
  koda.reach += ((koda.pushing ? 1 : 0) - (koda.reach || 0)) * Math.min(1, dt * 8);
  // Crouched beside a crate, wall or dumpster: he presses his back to it and is much harder to see.
  koda.inCover = null;
  if (sneaking && kUp() < 0.3) {
    for (const b of blockers) {
      if (b.mud || b.top < 0.75) continue;
      const cx = clamp(koda.pos.x, b.minX, b.maxX), cz = clamp(koda.pos.z, b.minZ, b.maxZ);
      const dd = Math.hypot(koda.pos.x - cx, koda.pos.z - cz);
      if (dd < 0.75) { koda.inCover = b; if (!speed && dd > 0.01) koda.face(Math.atan2(koda.pos.x - cx, koda.pos.z - cz), Math.min(1, dt * 8)); break; }
    }
  }
  $("cover").classList.toggle("show", !!koda.inCover);
  koda.update(dt);
  settle();
}
/* Driving: a car, not a person. The stick (or keys) push it forward and back and steer it round
   in an arc; it never spins on the spot, carries its speed, and settles into the line of the
   street when you let the steering go. */
const CAR = { v: 0, yaw: null };
function roadDirAt(x, z) {
  let best = null;
  for (const r of WD.roads) for (let k = 0; k + 1 < r.points.length; k++) {
    const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / L, 0, 1), d = Math.hypot(ax + vx * t - x, az + vz * t - z);
    if (d < r.width / 2 + 1 && (!best || d < best[1])) best = [Math.atan2(vx, vz), d];
  }
  return best ? best[0] : null;
}
function driveCar(dt) {
  if (CAR.yaw === null || !CAR.on) { CAR.yaw = koda.yaw; CAR.v = 0; CAR.on = true; }
  const fx = Math.sin(CAR.yaw), fz = Math.cos(CAR.yaw);
  // the stick in the car's own terms: how much ahead, how much to the side
  let ahead = input.x * fx + input.z * fz, right = input.x * fz - input.z * fx;
  // A controller drives like a racing game: RT goes, LT brakes and, held once stopped, reverses.
  // The stick only steers.
  if (pad.live && performance.now() - pad.live < 500 && !stick.mag) {
    const rt = pad.rt || 0, lt = pad.lt || 0;
    CAR.ltT = lt > 0.15 ? (CAR.ltT || 0) + dt : 0;
    ahead = rt > 0.08 ? Math.max(0.2, rt) : lt > 0.15 ? -Math.max(0.2, lt) : 0;
    if (lt > 0.15 && CAR.v <= 0.4 && CAR.ltT < 0.35) ahead = 0;   // a short hold stops; keep holding to back up
    right = Math.abs(pad.sx) > 0.18 ? -pad.sx : 0;   // positive "right" turns the car left (see the steering below), so the stick is flipped
  }
  // off the road it's hard going: slower, slower to pick up, and it bumps about
  const offRoad = !onRoad(koda.pos.x, koda.pos.z, 1.5) && !(typeof onBridge === "function" && onBridge(koda.pos.x, koda.pos.z));
  const top = (boost.on ? 22 : 16) * fuelPower() * (offRoad ? 0.55 : 1);
  if (offRoad && Math.abs(CAR.v) > 3 && GILL_CARS.driving) { GILL_CARS.driving.pitch += (Math.random() - 0.5) * 0.02 * Math.min(1, Math.abs(CAR.v) / 10); GILL_CARS.driving.roll += (Math.random() - 0.5) * 0.02 * Math.min(1, Math.abs(CAR.v) / 10); }
  if (offRoad && CAR.v > top) CAR.v = Math.max(top, CAR.v - 12 * dt);
  if (ahead > 0.15) CAR.v = Math.min(top * Math.min(1, ahead + 0.15), CAR.v + 9 * ahead * dt);
  else if (ahead < -0.15) CAR.v = CAR.v > 0.4 ? Math.max(0, CAR.v - 22 * dt) : Math.max(-5, CAR.v - 6 * -ahead * dt);
  else CAR.v *= Math.max(0, 1 - dt * 0.7);
  if (Math.abs(CAR.v) < 0.05 && Math.abs(ahead) < 0.15) CAR.v = 0;
  // steering: needs the car moving, tighter slow, gentler fast, the other way in reverse
  const steer = Math.abs(right) > 0.12 ? right : 0, sp = Math.abs(CAR.v);
  // a car turns as fast as its speed lets it: barely at a crawl, about 55 degrees a second at town speed, gentler fast,
  // so a push on the stick from standing never spins it round
  CAR.yaw += steer * (1.3 / (1 + sp / 16)) * Math.min(1, sp / 6) * Math.sign(CAR.v || 1) * dt;
  // Assisted turning: steer at a junction or bend and the car finds the road you're turning onto and swings
  // round onto it in a smooth curve, easing off the speed for the corner, then straightens up along it.
  if (steer && CAR.v > 2) {
    const ax = koda.pos.x + Math.sin(CAR.yaw) * 7, az = koda.pos.z + Math.cos(CAR.yaw) * 7;
    let best = null;
    for (const r of WD.roads) for (let k = 0; k + 1 < r.points.length; k++) {
      const [px, pz] = r.points[k], [qx, qz] = r.points[k + 1], vx = qx - px, vz = qz - pz, L = vx * vx + vz * vz || 1;
      if (Math.min(px, qx) > ax + 14 || Math.max(px, qx) < ax - 14 || Math.min(pz, qz) > az + 14 || Math.max(pz, qz) < az - 14) continue;
      const t = clamp(((ax - px) * vx + (az - pz) * vz) / L, 0, 1), dd = Math.hypot(px + vx * t - ax, pz + vz * t - az); if (dd > r.width / 2 + 5) continue;
      for (const yaw of [Math.atan2(vx, vz), Math.atan2(-vx, -vz)]) { const diff = Math.atan2(Math.sin(yaw - CAR.yaw), Math.cos(yaw - CAR.yaw));
        // the way the stick points (a positive steer turns left here), more than a nudge, less than a U-turn
        if (Math.sign(diff) === Math.sign(steer) && Math.abs(diff) > 0.3 && Math.abs(diff) < 2.1 && (!best || dd < best.dd)) best = { yaw, diff, dd }; } }
    if (best) {
      CAR.yaw += clamp(best.diff, -1, 1) * Math.min(1, dt * 2.6) * Math.abs(steer);
      const corner = 8 + 10 * (1 - Math.min(1, Math.abs(best.diff) / 1.57));   // a right-angle turn at about 30 km/h
      if (CAR.v > corner) CAR.v = Math.max(corner, CAR.v - 14 * dt);
    }
  }
  // no steering: ease into the line of the street (whichever way along it is nearer)
  if (!steer && sp > 3) { const rd = roadDirAt(koda.pos.x, koda.pos.z); if (rd !== null) { const a = Math.abs(angleLerp(0, rd - CAR.yaw, 1)) < Math.PI / 2 ? rd : rd + Math.PI; if (Math.abs(angleLerp(0, a - CAR.yaw, 1)) < 0.45) CAR.yaw = angleLerp(CAR.yaw, a, Math.min(1, dt * 1.6)); } }
  STEP_UP = 0.9;
  const bx = koda.pos.x, bz = koda.pos.z;
  CAR.stuckT = Math.abs(ahead) > 0.3 && Math.hypot(koda.pos.x - (CAR.lx ?? bx), koda.pos.z - (CAR.lz ?? bz)) < 0.01 ? (CAR.stuckT || 0) + dt : 0;
  CAR.lx = bx; CAR.lz = bz;
  moveWithCollision(koda.pos, Math.sin(CAR.yaw) * CAR.v * dt, Math.cos(CAR.yaw) * CAR.v * dt, 0.9, true);
  STEP_UP = 0.5;
  // other cars are solid: it stops against them instead of driving through
  const me = GILL_CARS.driving, ml = me ? me.kind.len : 4.3;
  for (const o of GILL_CARS.TRAFFIC.concat(GILL_CARS.PARKED_CARS)) {
    if (o === me || (o.g && !o.g.visible)) continue;
    const ox = o.g ? o.g.position.x : o.x, oz = o.g ? o.g.position.z : o.z;
    // a box the car's own size, lined up with it: you stop when the bodies meet, not a metre round them
    const ddx = ox - koda.pos.x, ddz = oz - koda.pos.z, al = ddx * Math.sin(CAR.yaw) + ddz * Math.cos(CAR.yaw), sd = ddx * Math.cos(CAR.yaw) - ddz * Math.sin(CAR.yaw);
    const oy = o.g ? o.g.rotation.y : (o.yaw || 0), turned = Math.abs(Math.sin(oy - CAR.yaw)), ow = clamp(o.kind.len * 0.42, 1.7, 2.5), ol = o.kind.len, mw = clamp(ml * 0.42, 1.7, 2.5);   // buses are long, not wide
    const oAlong = ol * (1 - turned) + ow * turned, oSide = ow * (1 - turned) + ol * turned;
    const hl = (ml + oAlong) / 2 * 0.92, hs = (mw + oSide) / 2 * 0.92;
    if (Math.abs(al) < hl && Math.abs(sd) < hs) {
      // how deep the two bodies overlap, now and where the car started this step: a move that pulls them apart always
      // goes ahead (reversing out, steering away), only one that pushes deeper in is stopped
      const depth = (px, pz) => { const ex = ox - px, ez = oz - pz, a2 = ex * Math.sin(CAR.yaw) + ez * Math.cos(CAR.yaw), s2 = ex * Math.cos(CAR.yaw) - ez * Math.sin(CAR.yaw); return Math.min(hl - Math.abs(a2), hs - Math.abs(s2)); };
      if (depth(koda.pos.x, koda.pos.z) < depth(bx, bz) - 1e-4) continue;
      koda.pos.x = bx; koda.pos.z = bz; CAR.v = -CAR.v * 0.15;
      // already locked together (a bump at an angle, or the other car rolled into you): ease apart along the shortest way out
      if (depth(bx, bz) > 0.05) { const ex = koda.pos.x - ox, ez = koda.pos.z - oz, el = Math.hypot(ex, ez) || 1; moveWithCollision(koda.pos, ex / el * 0.08, ez / el * 0.08, 0.9, true); }
      break;
    }
  }
  const moved = Math.hypot(koda.pos.x - bx, koda.pos.z - bz);
  if (sp > 1 && moved < sp * dt * 0.3) CAR.v *= 0.4;   // into a wall: it stops, it doesn't grind on
  koda.face(CAR.yaw, 1);
  koda.moving = CAR.v !== 0;
}
// People are solid. Koda steps round guards and townsfolk instead of walking through them,
// and Zora steps aside for him (she never blocks the way).
function keepApart() {
  if (attackLock > 0 || lunge) return;
  const p = koda.pos;
  const push = (o, min, share) => {
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
    if (d >= min || Math.abs(p.y - o.y) > 1.4) return;
    const nx = d > 1e-3 ? dx / d : Math.sin(koda.yaw + Math.PI / 2), nz = d > 1e-3 ? dz / d : Math.cos(koda.yaw + Math.PI / 2);
    const gap = min - d;
    if (share < 1) moveWithCollision(p, nx * gap * (1 - share), nz * gap * (1 - share), 0.45, true);
    if (share > 0) moveWithCollision(o, -nx * gap * share, -nz * gap * share, 0.4);
  };
  for (const e of enemies) if (e.state !== "ko" && e.a.root.parent) push(e.a.pos, 0.72, 0);
  for (const n of npcs) if (n.a && n.a.root.parent) push(n.a.pos, 0.75, 0);   // people in a mission stand their ground: you go round them
  for (const p of ambient) push(p.a.pos, 0.75, p.job === "sell" ? 0 : 0.5);
  for (const o of coop.others.values()) if (o.a) push(o.root.position, 0.8, 0);
  if (zora && zora.root.parent) push(zora.pos, 0.75, 1);
}
// After moving on the ground: step off an edge and fall, step into the mud and sink.
function settle() {
  keepApart();
  const g = groundAt(koda.pos.x, koda.pos.z);
  if (g === MUD) { if (koda.pos.y <= terrainAt(koda.pos.x, koda.pos.z) + 0.05) startSink(); else air = { vy: 0, speed: 3, kick: false, fall: true }; return; }
  if (koda.pos.y > g + 0.05) { air = { vy: 0, speed: koda.moving ? 4 : 0, kick: false, fall: true }; return; }
  koda.pos.y = g;
  // Remember solid ground a step back from any mud, to come back to after a dunk.
  const x = koda.pos.x, z = koda.pos.z;
  if (!inMud(x, z) && !inMud(x + 1.2, z) && !inMud(x - 1.2, z) && !inMud(x, z + 1.2) && !inMud(x, z - 1.2)) lastSafe.copy(koda.pos);
}
function jump() {
  if (!koda || attackLock > 0 || koda.sinking) return;
  if (koda.riding) { dismount(); return; }
  koda.pushing = null;
  // Just walked off an edge: a moment's grace to still jump.
  if (air && !(air.fall && air.t < 0.16)) return;
  readInput();
  const speed = (input.mag ? (boost.on ? 10 : input.mag > 0.93 ? 7.5 : 5) : 0) * (mission && mission.def.theme === "water" ? 0.85 : 1);
  air = { vy: 7.2, speed, kick: false };
  // Something low just ahead: vault it rather than a plain jump.
  const f = forward(koda);
  let low = null;
  for (let i = 4; i <= 16 && !low; i += 2) { const b = blocked(koda.pos.x + f.x * i * 0.1, koda.pos.z + f.y * i * 0.1, 0.3, koda.pos.y); if (b && b.low && b.top - koda.pos.y < 1.1 && Math.min(b.maxX - b.minX, b.maxZ - b.minZ) < 0.9) low = b; }   // thin things only: jump onto crates, vault over barriers
  // A wall, container or stack taller than a vault and no higher than he can reach: run up it.
  let tall = null;
  for (let i = 4; i <= 12 && !tall; i += 2) { const b = blocked(koda.pos.x + f.x * i * 0.1, koda.pos.z + f.y * i * 0.1, 0.3, koda.pos.y); if (b && b.walk && !b.ramp && b.top - koda.pos.y >= 1.1 && b.top - koda.pos.y <= 5.2) tall = b; }
  if (tall && koda.has("wallclimb") && !low) {
    air = null;
    const tx = clamp(koda.pos.x + f.x * 1.2, tall.minX + 0.35, tall.maxX - 0.35), tz = clamp(koda.pos.z + f.y * 1.2, tall.minZ + 0.35, tall.maxZ - 0.35);
    // The clip ends with a few walking steps once he's up: stop it as he stands, before them.
    const dur = Math.min(1.6, (koda.play("wallclimb", { once: true, speed: 1.4 }) || 1.6) * 0.72);
    koda.climb = { t: 0, dur, y0: koda.pos.y, y1: tall.top, x0: koda.pos.x, z0: koda.pos.z, x1: tx, z1: tz };
    attackLock = dur; tip("jump"); return;
  }
  if (low && koda.has("vault")) { air.speed = Math.max(speed, 5.5); air.vault = true; input.x = f.x; input.z = f.y; koda.play("vault", { once: true, speed: 1.6 }); }
  else if (speed >= 7.5 && koda.has("frontflip")) koda.play("frontflip", { once: true, speed: 1.35, from: 0.25 });
  else if (!input.mag && fightFoe() && koda.has("backflip")) { koda.play("backflip", { once: true, speed: 1.5, from: 0.35 }); const f = forward(koda); air.speed = 3; air.back = { x: -f.x, z: -f.y }; }
  // The jump is timed to the arc: its push-off starts now and its feet touch down when he lands
  // (in the clip he leaves the ground at 0.5 s and is back on it at 1.12 s).
  else if (koda.has("bigjump")) koda.play("bigjump", { once: true, from: 0.5, speed: 0.62 / (2 * air.vy / 22) });
  else koda.play("jump", { once: true, speed: 1.3 });
  tip("jump");
}
// The guard to strike: the nearest one in reach, favouring the one he faces.
function strikeTarget(reach) {
  let best = null, bs = Infinity;
  const f = forward(koda);
  for (const e of enemies) {
    if (e.state === "ko") continue;
    const dx = e.a.pos.x - koda.pos.x, dz = e.a.pos.z - koda.pos.z, d = Math.hypot(dx, dz);
    if (d > reach) continue;
    const facing = (dx * f.x + dz * f.y) / (d || 1);
    const s = d - facing * 1.2;
    if (s < bs) { bs = s; best = e; }
  }
  return best;
}
function attack() {
  if (!koda || attackLock > 0) return;
  if (pvpStrike()) return;   // a player with a bounty (or, if it's on you, whoever's after you)
  if (koda.riding) return;
  koda.pushing = null;
  if (air) {
    if (air.kick) return;
    air.kick = true; air.vy = Math.max(air.vy, 3);
    const alt = koda.has("crescent") && (comboStep++ % 2);
    koda.play(alt ? "crescent" : koda.has("flykick") ? "flykick" : "kick", alt ? { once: true, speed: 1.6, from: 0.7 } : { once: true, speed: 1.4 });
    const t = strikeTarget(4);
    if (t) { koda.faceTo(t.a.pos.x, t.a.pos.z); air.speed = 6; input.x = Math.sin(koda.yaw); input.z = Math.cos(koda.yaw); }
    return;
  }
  const t = strikeTarget(3.2);
  if (t) {
    // Turn to him and close in, so the blow lands where it is aimed.
    koda.faceTo(t.a.pos.x, t.a.pos.z);
    const dx = t.a.pos.x - koda.pos.x, dz = t.a.pos.z - koda.pos.z, d = Math.hypot(dx, dz) || 1;
    if (d > CONTACT) lunge = { x: t.a.pos.x - dx / d * CONTACT, z: t.a.pos.z - dz / d * CONTACT, t: 0.14 };
  }
  // The ninja string: cross, jab-to-elbow, elbow-uppercut, roundhouse. Land the finisher on
  // the beat and it becomes a hurricane kick that hits everyone around him. Sprinting in, the
  // first blow is a flying knee. Times are seconds into each move, where the fist or foot lands.
  const ninja = koda.has("roundhouse");
  const STRING = ninja
    ? [{ clip: "punch", from: 0.6, speed: 1.6, lock: 0.45, hits: [0.93], dmg: 1 },
       { clip: "combo", from: 0.5, speed: 1.7, lock: 0.75, hits: [0.87, 1.35], dmg: 1 },
       { clip: "elbowup", from: 0.3, speed: 1.6, lock: 0.7, hits: [0.6, 1.0], dmg: 1, body: true },
       { clip: "roundhouse", from: 0.6, speed: 1.6, lock: 0.7, hits: [1.27], dmg: 2, push: 2.6 }]   // the spinning kick: his foot comes round at 1.27 s
    : koda.native
      ? [{ clip: "punch", speed: 1.5, lock: 0.5, hits: [0.22], dmg: 1 }, { clip: "combo", speed: 1.6, lock: 0.8, hits: [0.24, 0.55], dmg: 1 }, { clip: "kick", speed: 1.4, lock: 0.7, hits: [0.42], dmg: 2, body: true }]
      : [{ clip: "punch", speed: 1.5, lock: 0.42, hits: [0.17], dmg: 1 }, { clip: "punch", speed: 1.5, lock: 0.42, hits: [0.17], dmg: 1 }, { clip: "kick", speed: 1.5, lock: 0.5, hits: [0.17], dmg: 2 }];
  // On the beat: double damage.
  const onBeatHit = nearBeat(0.12);
  if (onBeatHit) { popText("ON BEAT x2", "good"); mission.stats.onBeat++; }
  let mv = STRING[comboStep++ % STRING.length];
  if (ninja && koda.sprinting && comboStep === 1 && koda.has("knee")) mv = { clip: "knee", from: 0.4, speed: 1.5, lock: 0.9, hits: [0.97, 1.5], dmg: 1, dash: 3.2 };
  // On the beat, the spinning kick catches everyone around him, not just the one in front.
  if (ninja && mv.clip === "roundhouse" && onBeatHit) mv = Object.assign({}, mv, { radial: 2.4, push: 2.6 });
  koda.play(mv.clip, { once: true, speed: mv.speed, from: mv.from || 0 });
  attackLock = mv.lock;
  if (mv.dash) { const f = forward(koda); lunge = { x: koda.pos.x + f.x * mv.dash, z: koda.pos.z + f.y * mv.dash, t: 0.35 }; }
  for (const at of mv.hits) later((at - (mv.from || 0)) / mv.speed, () => {
    const f = forward(koda);
    for (const e of enemies) {
      if (e.state === "ko") continue;
      const dx = e.a.pos.x - koda.pos.x, dz = e.a.pos.z - koda.pos.z, d = Math.hypot(dx, dz);
      const inFront = (dx * f.x + dz * f.y) / (d || 1) > 0.3;
      if (Math.abs(kUp()) < 0.7 && (mv.radial ? d < mv.radial : d < 1.7 && inFront)) {
        hitEnemy(e, mv.dmg * (onBeatHit ? 2 : 1), dx / (d || 1), dz / (d || 1), mv.body);
        if (mv.push && e.state !== "ko") moveWithCollision(e.a.pos, dx / (d || 1) * mv.push * 0.5, dz / (d || 1) * mv.push * 0.5, 0.4);
      }
    }
  });
}
// Dodge: in a fight, the sneak button rolls him out of the way (forward if he's moving,
// a jump back if he isn't). He can't be hit while he rolls.
function dodge() {
  if (!koda || attackLock > 0 || air || koda.sinking) return false;
  if (!fightFoe() || !koda.has("roll")) return false;
  readInput();
  const moving = input.mag > 0.2, f = forward(koda);
  const dir = moving ? { x: input.x, z: input.z } : { x: -f.x, z: -f.y };
  if (moving) koda.face(Math.atan2(input.x, input.z), 1);
  const len = moving ? 4.2 : 2.8;
  lunge = { x: koda.pos.x + dir.x * len, z: koda.pos.z + dir.z * len, t: moving ? 0.45 : 0.4 };
  koda.play(moving ? "roll" : (koda.has("dodge") ? "dodge" : "roll"), { once: true, speed: moving ? 1.3 : 1.7, from: moving ? 0 : 0.45 });
  attackLock = moving ? 0.55 : 0.5; invuln = Math.max(invuln, 0.6);
  return true;
}
function landKick() {
  for (const e of enemies) {
    if (e.state === "ko") continue;
    const dx = e.a.pos.x - koda.pos.x, dz = e.a.pos.z - koda.pos.z, d = Math.hypot(dx, dz);
    if (d < 1.9) hitEnemy(e, nearBeat(0.15) ? 4 : 2, dx / (d || 1), dz / (d || 1));
  }
}
function action() {
  if (!koda || attackLock > 0 || air) return;
  if (koda.riding) { dismount(); return; }
  // In a car, or right by one: getting in and out (and the pumps) come before anything else nearby.
  // In a car, ACTION always gets you out, in a mission too (you can't go and talk to anyone from the driver's seat)
  if (typeof carDriving === "function" && carDriving()) { if (mission && mission.def.free && lifeAction()) return; leaveCar(); return; }
  if (mission && mission.def.free && typeof carDriving === "function" && carNear() && lifeAction()) return;
  if (mission) for (const qd of mission.quads) if (qd.focus === "rubble" && FOCUS.rubble.tap(qd)) return;
  if (prayNear()) return;
  { const st = storeNear(); if (st) { openShop(st); return; } }
  { const h = !koda.pushing && nearHorse(); if (h) { mount(h); return; } }
  if (!npcs.some(n => dist2(koda.pos, n.a.pos) < 2.6) && talkToAmbient()) return;
  if (npcs.some(n => dist2(koda.pos, n.a.pos) < 2.6) || (mission && mission.quads.some(q => q.focus === "copies" && q.zoras && q.zoras.some(z => !z.gone && dist2(z.z.pos, koda.pos) < 2.4)))) return talkOrListen();
  if (searchNear()) return;
  if (lifeAction()) return;   // what he's holding: hoe, seeds, rod, shovel, brush; chests, beds, doors
  // A takedown: from behind, unseen.
  for (const e of enemies) {
    if (e.state === "ko" || e.state === "alert") continue;
    const dx = koda.pos.x - e.a.pos.x, dz = koda.pos.z - e.a.pos.z, d = Math.hypot(dx, dz);
    const ef = forward(e.a);
    if (d < 2 && (dx * ef.x + dz * ef.y) / (d || 1) < -0.2) {
      koda.faceTo(e.a.pos.x, e.a.pos.z);
      lunge = { x: e.a.pos.x - ef.x * 0.7, z: e.a.pos.z - ef.y * 0.7, t: 0.15 };
      attackLock = Math.min(1.3, koda.play("takedown", { once: true, speed: 1.25 }) || 1);
      mission.stats.takedowns++;
      later(0.42, () => { knockOut(e); sfxHit(true); });
      return;
    }
  }
  talkOrListen();
}
function talkOrListen() {
  for (const n of npcs) {
    if (dist2(koda.pos, n.a.pos) < 2.6) {
      n.a.faceTo(koda.pos.x, koda.pos.z);
      const qd = n.qd;
      if (qd && !qd.done) {
        if (n.clue) FOCUS.explore.talk(qd, n);
        if (n.reveal) FOCUS.blind.talk(qd, n);
        if (n.help) { const before = qd.asked; FOCUS.help.talk(qd, n); if (before && !qd.orb) return toast("\"Still need that box.\"", 2.5); if (qd.orb) return refreshObjective(); }
        refreshObjective();
      }
      return toast((n.name ? n.name + ": " : "") + "\"" + n.line + "\"", 5);
    }
  }
  // Can't Copy You: listen to a Zora, then take her hand.
  if (mission) for (const qd of mission.quads) {
    if (qd.focus !== "copies" || qd.done || qd.orb || !qd.zoras) continue;
    const zz = qd.zoras.filter(z => !z.gone).find(z => dist2(z.z.pos, koda.pos) < 2.4);
    if (zz) { koda.faceTo(zz.z.pos.x, zz.z.pos.z); return FOCUS.copies.talkZora(qd, zz); }
  }
}
// A red flash on the edge of the screen the blow came from.
function sideFlash(fromX, fromZ) {
  dV.set(fromX, 1, fromZ).project(camera);
  const el = $("hitside");
  const ang = Math.atan2(-dV.y, dV.x);
  el.style.background = `radial-gradient(ellipse 60% 60% at ${50 + Math.cos(ang) * 55}% ${50 + Math.sin(ang) * 55}%, rgba(255,40,30,.7), rgba(255,40,30,0) 70%)`;
  el.classList.remove("on"); void el.offsetWidth; el.classList.add("on");
}
function hurtKoda(n, fromX, fromZ) {
  if (invuln > 0 || state !== "play" || air) return;
  if (creative() && mission && mission.def.free) return;
  if (koda.riding) dismount(true);   // knocked out of the saddle
  health -= n; invuln = 1.0; drawHearts();
  mission.stats.hurt += n;
  sfxHit(true);
  const dx = koda.pos.x - fromX, dz = koda.pos.z - fromZ, d = Math.hypot(dx, dz) || 1;
  moveWithCollision(koda.pos, dx / d * 0.45, dz / d * 0.45, 0.45, true);
  koda.faceTo(fromX, fromZ);
  impact(koda.pos.x + (fromX - koda.pos.x) / d * 0.3, 1.4, koda.pos.z + (fromZ - koda.pos.z) / d * 0.3, dx / d, dz / d, true, 0xff6a50);
  sideFlash(fromX, fromZ);
  koda.play("hurt", { once: true, speed: koda.native ? 1.6 : 1 }); attackLock = 0.3;
  if (health <= 0) respawn();
}
function respawn() {
  const qd = mission.quads.find(q => !q.done) || mission.quads[0] || { q: S.quadrants[0] };
  const c = zoneCenter(qd.q), cl = GG && ggClinic(koda.pos.x, koda.pos.z);
  const s = cl ? freeSpot(cl.x, cl.z) : freeSpot(c.x, c.y + qd.q.d / 2 - 6);   // knocked out: you wake at the nearest clinic
  if (cl) toast("You woke up at the " + cl.name + ".", 3);
  koda.pos.set(s.x, groundAt(s.x, s.z), s.z); lastSafe.copy(koda.pos); air = null; koda.sinking = null;
  health = 5; drawHearts();
  for (const q of mission.quads) if (q.focus === "fight" && q.arena) FOCUS.fight.reset(q);
  for (const e of enemies) if (e.state !== "ko") { e.state = "patrol"; e.meter = 0; }
  if (race) { const rq = race.qd; race = null; $("race").textContent = ""; for (const c of rq.cps) c.ring.visible = false; if (rq.orb) { scene.remove(rq.orb); rq.orb = null; } rq.ring.visible = true; }
  toast("Back on your feet. Go quieter this time.", 3);
}

/* ---------- enemies ---------- */
function alertEnemy(e) {
  if (e.state === "ko" || e.state === "alert") return;
  if ((state === "build" || (mission && mission.def.free) || (GG && ggSafe(koda.pos.x, koda.pos.z))) && !e.provoked) return;   // free roam and building: they leave you be
  e.state = "alert"; e.meter = 1; e.cool = 0.5;
  // He stops for his "there you are" moment, then gives chase. He never slides while posing.
  e.holdT = e.a.has("alert") ? Math.min(0.7, e.a.play("alert", { once: true, speed: 1.3 })) : 0;
  seenIn(e.qd);
  tip("seen");
}
function hitEnemy(e, dmg, nx, nz, body = false) {
  e.provoked = true;   // start a fight and he finishes it, even in free roam
  if (e.horse) riderOff(e);   // knocked out of the saddle
  e.hp -= dmg;
  e.flash = 0.12;
  impact(e.a.pos.x - nx * 0.3, body ? 1.05 : 1.55, e.a.pos.z - nz * 0.3, nx, nz, dmg > 1);
  sfxHit(dmg > 1);
  // Knocked back a step, and turned to face his attacker.
  moveWithCollision(e.a.pos, nx * 0.5, nz * 0.5, 0.45);
  e.a.faceTo(koda.pos.x, koda.pos.z);
  if (e.hp <= 0) return knockOut(e);
  // Head shots snap the head back; kicks and body blows fold him at the middle.
  e.a.play(body && e.a.has("hit_body") ? "hit_body" : "hit", { once: true, speed: e.a.native ? 1.6 : 1 }); e.hitT = 0.4; e.holdT = 0; e.cool = Math.max(e.cool, 0.6);
  if (e.state !== "alert") alertEnemy(e);
}
function knockOut(e) {
  if (e.state === "ko") return;
  if (e.bar) e.bar.visible = false;
  if (e.horse) riderOff(e);
  e.state = "ko"; e.a.play("ko", { once: true });
  // He falls flat: slide him clear of crates, rubble and walls so the body lies on open ground.
  const f = forward(e.a), lie = freeSpot(e.a.pos.x + f.x * 0.9, e.a.pos.z + f.y * 0.9, 1.3);
  e.koTo = { x: lie.x - f.x * 0.9, z: lie.z - f.y * 0.9 };
  if (attacker === e) attacker = null;
  mission.stats.kos++;
  refreshObjective();
}

let anySeen = false, anySus = false, swingGap = 0;   // guards take turns to swing
let attacker = null;                                 // the one guard allowed to come at Koda
function pickAttacker() {
  if (attacker && (attacker.state !== "alert" || !enemies.includes(attacker) || dist2(attacker.a.pos, koda.pos) > 10)) attacker = null;
  if (attacker) return;
  let best = null, bd = 10;
  for (const e of enemies) { if (e.state !== "alert") continue; const d = dist2(e.a.pos, koda.pos); if (d < bd) { bd = d; best = e; } }
  attacker = best;
}
let calmUntil = 0;   // after building, the guards leave you be for a few seconds
function calmGuards(ms) { calmUntil = performance.now() + ms; for (const e of enemies) if (e.state === "alert" || e.state === "suspicious") { e.state = "patrol"; e.meter = 0; } if (typeof attacker !== "undefined") attacker = null; }
function updateEnemies(dt) {
  const calm = performance.now() < calmUntil;
  anySeen = false; anySus = false; swingGap = Math.max(0, swingGap - dt);
  pickAttacker();
  const peace = state === "build" || !!(mission && mission.def.free) || (GG && ggSafe(koda.pos.x, koda.pos.z));
  for (const e of enemies) {
    const a = e.a;
    const d = dist2(koda.pos, a.pos);
    if (peace && !e.provoked && (e.state === "alert" || e.state === "suspicious")) { e.state = "patrol"; e.meter = 0; }
    // Not at All: these patrols can't be seen until they find you, or a neighbour shows you.
    const shown = !e.hidden || e.state === "alert" || e.state === "ko" || (e.qd && e.qd.revealT > 0);
    a.root.visible = d < 60 && shown;
    if (d > 55) continue;
    a.update(dt);
    if (e.state === "ko") {
      if (e.koTo) { const k = Math.min(1, dt * 6); a.pos.x += (e.koTo.x - a.pos.x) * k; a.pos.z += (e.koTo.z - a.pos.z) * k; a.pos.y = floorAt(a.pos.x, a.pos.z); if (Math.hypot(e.koTo.x - a.pos.x, e.koTo.z - a.pos.z) < 0.02) e.koTo = null; }
      continue;
    }
    e.cool = Math.max(0, e.cool - dt); e.hitT = Math.max(0, e.hitT - dt);
    if (e.hitT > 0) continue;
    if (d < 14 && e.state === "patrol" && shown) tip("guard");

    // Shift change (on the beat, every 8 bars): he stands and looks away.
    if (e.shiftT > 0 && e.state !== "alert") {
      e.shiftT -= dt;
      a.play(a.has("fight_idle") ? "fight_idle" : "walk");
      const back = e.route[(e.leg + 2) % e.route.length];
      a.face(Math.atan2(back.x - a.pos.x, back.z - a.pos.z) + Math.PI, Math.min(1, dt * 3));
      continue;
    }

    const f = forward(a), dx = koda.pos.x - a.pos.x, dz = koda.pos.z - a.pos.z;
    // Under a roof or sneaking: much harder to spot. Up on a rooftop: guards look along the street, not up.
    const covered = underRoof(koda.pos.x, koda.pos.z);
    const range = (koda.sneaking ? 4 : 7.5) * (covered ? 0.5 : 1) * (kUp() > 1.5 ? 0.6 : 1) * (koda.inCover ? 0.6 : 1) * (litBy(koda.pos.x, koda.pos.z) ? 1 : 0.65) * (e.horse ? 1.4 : 1);
    const inCone = d < range && (dx * f.x + dz * f.y) / (d || 1) > 0.55;
    const heard = (koda.sprinting || air) && d < 4;
    // Crouched, anything waist-high hides him; standing, it has to be chest-high.
    // Once he's after you he looks all round, further: break his line of sight (round a corner,
    // behind a wall, over the river) and stay out of it for a few seconds to lose him, like GTA.
    const chasing = e.state === "alert" && d < 18;
    const sees = !calm && !(peace && !e.provoked) && (inCone || heard || d < 1.3 || chasing) && sightClear(a.pos.x, a.pos.z, koda.pos.x, koda.pos.z, false, koda.sneaking ? 0.75 : 1.35);
    e.sees = sees;

    if (e.state !== "alert") {
      if (sees) {
        e.meter += dt * (koda.sneaking ? 0.5 : 1.1) * (1.3 - d / range);
        e.lastSeen.copy(koda.pos);
        if (e.state === "patrol") { e.state = "suspicious"; a.play(a.has("alert") ? "alert" : "walk"); }
        a.face(Math.atan2(dx, dz), Math.min(1, dt * 4));
        if (e.meter >= 1) alertEnemy(e);
      } else {
        e.meter = Math.max(0, e.meter - dt * 0.35);
        if (e.state === "suspicious" && e.meter <= 0) e.state = "patrol";
      }
      if (e.state === "patrol" || (e.state === "suspicious" && !sees)) {
        const tgt = e.state === "patrol" ? e.route[e.leg] : e.lastSeen;
        if (steer(e, tgt.x, tgt.z, e.speed, dt)) a.play("walk");
        else if (e.state === "patrol") { e.leg = (e.leg + 1) % e.route.length; e.wp = null; }
      }
      if (e.meter > 0.15) anySus = true;
      continue;
    }

    // Alerted: chase, square up, and swing only when face to face.
    anySeen = true;
    if (sees) { e.lastSeen.copy(koda.pos); e.searchT = Math.max(e.searchT, 4); } else e.searchT -= dt;
    if (e.searchT <= 0) { e.state = "suspicious"; e.meter = 0.6; a.play("walk"); if (attacker === e) attacker = null; continue; }
    // Mid-swing or mid-shout: plant the feet and keep facing him.
    if ((e.holdT = Math.max(0, (e.holdT || 0) - dt)) > 0) { a.face(Math.atan2(dx, dz), Math.min(1, dt * 10)); continue; }
    // A rider gallops up, then jumps down to fight on foot.
    if (e.horse && d < 3.4 && !koda.riding) { riderOff(e); e.holdT = Math.min(0.7, a.play("alert", { once: true, speed: 1.3 }) || 0.4); continue; }
    // One at a time: only the main attacker comes in. The rest wait their turn in a ring
    // around Koda, shuffling sideways, until it's theirs.
    if (attacker !== e && d < 8 && !e.horse) {
      const ringR = 3.4, ang = Math.atan2(a.pos.x - koda.pos.x, a.pos.z - koda.pos.z) + dt * 0.35 * (e.orbit || (e.orbit = Math.random() < 0.5 ? -1 : 1));
      const tx = koda.pos.x + Math.sin(ang) * ringR, tz = koda.pos.z + Math.cos(ang) * ringR;
      const mx = tx - a.pos.x, mz = tz - a.pos.z, md = Math.hypot(mx, mz);
      if (md > 0.15) moveWithCollision(a.pos, mx / md * Math.min(md, 3 * dt), mz / md * Math.min(md, 3 * dt), 0.45);
      a.face(Math.atan2(dx, dz), Math.min(1, dt * 8));
      a.play(md > 0.6 ? "walk" : a.has("fight_idle") ? "fight_idle" : "walk");
      continue;
    }
    // In reach from 1.6 m, out of reach past 2.1 m: no flicking between chasing and squaring up.
    e.inReach = e.inReach ? d < 2.1 : d < 1.6;
    if (!e.inReach) {
      if (steer(e, e.lastSeen.x, e.lastSeen.z, e.horse ? 9.5 : 5.2, dt, e.horse ? 3 : 8)) a.play("run");
      else { a.play(a.has("fight_idle") ? "fight_idle" : "walk"); a.face(Math.atan2(dx, dz), Math.min(1, dt * 8)); }
      continue;
    }
    // In range: always face him, hold contact distance.
    a.face(Math.atan2(dx, dz), Math.min(1, dt * 12));
    e.closing = e.closing ? d > CONTACT + 0.05 : d > CONTACT + 0.3;
    const closing = e.closing;
    if (closing) moveWithCollision(a.pos, dx / d * 2.5 * dt, dz / d * 2.5 * dt, 0.45);
    if (e.cool <= 0 && swingGap > 0) e.cool = 0.25;
    if (e.cool > 0) { a.play(closing ? "walk" : a.has("fight_idle") ? "fight_idle" : "walk"); continue; }
    // Guards mix it up: a jab, a combo or a kick.
    const roll = Math.random(), gm = a.native ? (roll < 0.5 ? "punch" : roll < 0.8 ? "combo" : "kick") : "punch";
    e.holdT = Math.min(gm === "combo" ? 1.1 : 0.8, a.play(gm, { once: true, speed: a.native ? 1.4 : 1.1 }) || 0.6); e.cool = gm === "combo" ? 1.7 : 1.35;
    swingGap = mission.index < 3 ? 1.1 : mission.index < 8 ? 0.8 : 0.55;
    later(0.36, () => {
      if (e.state !== "alert") return;
      const ddx = koda.pos.x - a.pos.x, ddz = koda.pos.z - a.pos.z, dd = Math.hypot(ddx, ddz);
      const ef = forward(a);
      if (dd < 1.6 && kUp() < 0.6 && (ddx * ef.x + ddz * ef.y) / (dd || 1) > 0.5) hurtKoda(1, a.pos.x, a.pos.z);
    });
  }
  // Guards don't stand inside each other.
  for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
    const p = enemies[i].a.pos, q = enemies[j].a.pos;
    if (enemies[i].state === "ko" || enemies[j].state === "ko") continue;
    const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
    if (d > 0 && d < 0.9) { const push = (0.9 - d) / 2; p.x -= dx / d * push; p.z -= dz / d * push; q.x += dx / d * push; q.z += dz / d * push; }
  }
  // Koda and the guards are solid to each other.
  if (!air && kUp() < 0.5) for (const e of enemies) {
    if (e.state === "ko") continue;
    const p = e.a.pos, dx = koda.pos.x - p.x, dz = koda.pos.z - p.z, d = Math.hypot(dx, dz);
    if (d > 0.001 && d < 0.85) {
      const push = 0.85 - d;
      moveWithCollision(koda.pos, dx / d * push * 0.6, dz / d * push * 0.6, 0.45, true);
      moveWithCollision(p, -dx / d * push * 0.4, -dz / d * push * 0.4, 0.45);
    }
  }
  drawEdge();
  drawDanger();
  const al = $("alert");
  al.className = "alert" + (anySeen ? " seen" : anySus ? " sus" : "");
  al.textContent = anySeen ? "SEEN" : anySus ? "?" : "";
}

// The screen edge glows on the side a threat is: yellow when someone is getting
// suspicious, red when they've seen you, deeper the closer they are.
const edgeEls = {};
function drawEdge() {
  const side = { top: [0, 0], right: [0, 0], bottom: [0, 0], left: [0, 0] };   // [yellow, red]
  const add = (x, z, level, red) => {
    const dx = x - koda.pos.x, dz = z - koda.pos.z, d = Math.hypot(dx, dz) || 1;
    const w = { right: dx / d, left: -dx / d, bottom: dz / d, top: -dz / d };
    for (const k in w) { const v = Math.max(0, w[k]) ** 0.7 * level; if (v > side[k][red ? 1 : 0]) side[k][red ? 1 : 0] = v; }
  };
  for (const e of enemies) {
    if (e.state === "ko") continue;
    const d = dist2(e.a.pos, koda.pos);
    if (e.state === "alert") add(e.a.pos.x, e.a.pos.z, clamp(1.15 - d / 16, 0.3, 1), true);
    else if (e.meter > 0.05) add(e.a.pos.x, e.a.pos.z, clamp(e.meter, 0.2, 0.9), false);
  }
  for (const dr of drones) if (dr.meter > 0.05 || dr.spotted > 0) add(dr.x, dr.z, dr.spotted > 0 ? 0.9 : clamp(dr.meter, 0.2, 0.9), dr.spotted > 0);
  for (const k in side) {
    const el = edgeEls[k] || (edgeEls[k] = $("edge-" + k));
    const [y, r] = side[k], red = r >= y * 0.8 && r > 0.02;
    const a = Math.max(y, r);
    el.style.opacity = a.toFixed(2);
    if (el.dataset.red !== String(red)) { el.dataset.red = String(red); el.classList.toggle("red", red); }
  }
}
// Edges of the screen glow yellow when a guard is getting suspicious and red when one
// is onto you, and an arc on the edge points to where each one is coming from.
const dangerCv = $("danger"), dangerCx = dangerCv.getContext("2d");
const dV = new THREE.Vector3();
function drawDanger() {
  const W = innerWidth, H = innerHeight;
  if (dangerCv.width !== W || dangerCv.height !== H) { dangerCv.width = W; dangerCv.height = H; }
  dangerCx.clearRect(0, 0, W, H);
  let level = 0, red = false;
  for (const e of enemies) {
    if (e.state === "ko") continue;
    const d = dist2(e.a.pos, koda.pos);
    const alerted = e.state === "alert";
    if (!alerted && e.meter < 0.08) continue;
    if (d > 26) continue;
    const near = clamp(1 - d / 26, 0, 1);
    const k = alerted ? 0.45 + near * 0.55 : Math.min(1, e.meter) * (0.4 + near * 0.6);
    level = Math.max(level, k); if (alerted) red = true;
    // Where he is, as seen on screen, pushed out to the edge.
    dV.set(e.a.pos.x, 1, e.a.pos.z).project(camera);
    let sx = dV.x, sy = -dV.y; if (dV.z > 1) { sx = -sx; sy = -sy; }
    const ang = Math.atan2(sy * H, sx * W);
    const onScreen = dV.z < 1 && Math.abs(dV.x) < 0.9 && Math.abs(dV.y) < 0.85;
    const rx = W / 2 - 14, ry = H / 2 - 14;
    dangerCx.beginPath();
    dangerCx.ellipse(W / 2, H / 2, rx, ry, 0, ang - 0.28, ang + 0.28);
    dangerCx.lineWidth = 7 + near * 9;
    dangerCx.lineCap = "round";
    dangerCx.strokeStyle = alerted ? `rgba(255,70,50,${(0.35 + k * 0.65).toFixed(2)})` : `rgba(242,181,68,${(0.3 + k * 0.6).toFixed(2)})`;
    dangerCx.shadowColor = alerted ? "rgba(255,40,30,.9)" : "rgba(242,181,68,.9)"; dangerCx.shadowBlur = 18;
    if (!onScreen || d > 4) dangerCx.stroke();
  }
  const edge = $("edge");
  edge.style.opacity = level.toFixed(2);
  edge.classList.toggle("red", red);
}
const queueRingGeo = new THREE.RingGeometry(0.55, 0.72, 32);
const queueRingMat = new THREE.MeshBasicMaterial({ color: 0xff3b2e, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
function tintActor(a, r, g, b, k) {
  if (!a.mats) { a.mats = []; a.model.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); a.mats.push(o.material); } }); }
  for (const m of a.mats) { if (m.emissive) { m.emissive.setRGB(r, g, b); m.emissiveIntensity = k; } }
}
function updateFightMarks(now) {
  for (const e of enemies) {
    const a = e.a;
    const waiting = e.state === "alert" && attacker && attacker !== e && dist2(a.pos, koda.pos) < 8;
    if (waiting) {
      if (!e.ring) { e.ring = new THREE.Mesh(queueRingGeo, queueRingMat); e.ring.rotation.x = -Math.PI / 2; scene.add(e.ring); }
      e.ring.visible = a.root.visible; e.ring.position.set(a.pos.x, a.pos.y + 0.06, a.pos.z);
    } else if (e.ring) e.ring.visible = false;
    // The one coming at you burns red; a hit flashes white for a moment.
    if (e.flash > 0) { e.flash -= 1 / 60; tintActor(a, 1, 1, 1, 1.2 * Math.max(0, e.flash) / 0.12); e.tinted = true; }
    else if (attacker === e && e.state === "alert") { tintActor(a, 1, 0.08, 0.05, 0.55 + 0.25 * Math.sin(now / 120)); e.tinted = true; }
    else if (e.tinted) { tintActor(a, 0, 0, 0, 0); e.tinted = false; }
  }
}

/* ---------- impacts: sparks on the side that was hit, a shake, a split-second freeze ---------- */
const sparkGeo = new THREE.PlaneGeometry(0.09, 0.09);
const sparks = [];
let hitStop = 0, shake = 0;
function impact(x, y, z, dirX, dirZ, strong, colour = 0xfff1b0) {
  const mat = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const n = strong ? 16 : 10;
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(sparkGeo, mat.clone());
    m.position.set(x, y, z);
    // They fly out of the struck side, away from the blow.
    const spread = (Math.random() - 0.5) * 1.6, up = Math.random() * 3 + 1;
    const vx = dirX * (3 + Math.random() * 4) + -dirZ * spread * 3, vz = dirZ * (3 + Math.random() * 4) + dirX * spread * 3;
    sparks.push({ m, vx, vy: up, vz, t: 0.28 + Math.random() * 0.15 });
    scene.add(m);
  }
  // A ring of air where the blow landed.
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.12, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.position.set(x, y, z); ring.lookAt(x + dirX, y, z + dirZ);
  sparks.push({ m: ring, ring: true, t: 0.22 });
  scene.add(ring);
  hitStop = strong ? 0.07 : 0.045; shake = strong ? 0.22 : 0.12;
}
function updateSparks(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s2 = sparks[i]; s2.t -= dt;
    if (s2.ring) { s2.m.scale.multiplyScalar(1 + dt * 14); s2.m.material.opacity = Math.max(0, s2.t / 0.22); }
    else { s2.vy -= 9 * dt; s2.m.position.x += s2.vx * dt; s2.m.position.y += s2.vy * dt; s2.m.position.z += s2.vz * dt; s2.m.material.opacity = Math.max(0, s2.t / 0.3); s2.m.lookAt(camera.position); }
    if (s2.t <= 0) { scene.remove(s2.m); sparks.splice(i, 1); }
  }
}
function updateNpcs(dt) {
  for (const n of npcs) {
    const d = dist2(koda.pos, n.a.pos);
    n.a.root.visible = d < 60;
    if (d < 45) n.a.update(dt);
  }
}

/* ---------- where to go next ---------- */
// The way to go: a dashed gold line along the ground that pulses with the song.
// On each beat it brightens and a glow runs along it, then it fades back.
const pathLine = (() => {
  const geo = new THREE.BufferGeometry();
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uPhase: { value: 0 }, uLen: { value: 1 }, uColor: { value: new THREE.Color(0xffd27a) } },
    vertexShader: "attribute float along; varying float vA; void main() { vA = along; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform float uPhase; uniform float uLen; uniform vec3 uColor; varying float vA;
      void main() {
        float head = uPhase * 16.0;
        float wave = exp(-pow(vA - head, 2.0) / 4.0);
        float beatA = pow(1.0 - uPhase, 2.0);
        float fade = (1.0 - smoothstep(uLen - 6.0, uLen, vA)) * smoothstep(0.6, 2.0, vA);
        float dash = step(0.4, fract(vA / 1.2));
        float a = (0.08 + 0.5 * beatA + 0.55 * wave) * fade * dash;
        gl_FragColor = vec4(uColor * (1.0 + wave * 0.6), a);
      }`
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.visible = false;
  scene.add(mesh);
  return { mesh, geo, mat };
})();
function buildPathLine(points) {
  // Resample every half metre, up to 32 metres out.
  const pts = [], along = [];
  let total = 0;
  for (let i = 0; i < points.length - 1 && total < 32; i++) {
    const a = points[i], b = points[i + 1], seg = Math.hypot(b.x - a.x, b.z - a.z);
    for (let d = 0; d < seg && total < 60; d += 0.5, total += 0.5) { const t = d / seg; pts.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]); along.push(total); }
  }
  const last = points[points.length - 1]; pts.push([last.x, last.z]); along.push(total);
  const pos = new Float32Array(pts.length * 6), al = new Float32Array(pts.length * 2), idx = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
    let dx = q[0] - o[0], dz = q[1] - o[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const w = 0.07;   // a fine line, not a road marking
    const py = groundAt(p[0], p[1]); const ly = (py === MUD ? terrainAt(p[0], p[1]) : py) + 0.07;
    pos.set([p[0] - dz * w, ly, p[1] + dx * w, p[0] + dz * w, ly, p[1] - dx * w], i * 6);
    al[i * 2] = al[i * 2 + 1] = along[i];
    if (i < pts.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  pathLine.geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  pathLine.geo.setAttribute("along", new THREE.BufferAttribute(al, 1));
  pathLine.geo.setIndex(idx);
  pathLine.mat.uniforms.uLen.value = Math.max(2, total);
}
/* ---------- finding a way round buildings (for the guide arrow) ---------- */
const NAV = { cell: 1, ox: -ROAD + 1, oz: -ROAD + 1, w: 0, h: 0, grid: null };
function buildNav() {
  NAV.w = Math.ceil((WORLD_W + 2 * ROAD - 2) / NAV.cell); NAV.h = Math.ceil((WORLD_H + 2 * ROAD - 2) / NAV.cell);
  NAV.grid = new Uint8Array(NAV.w * NAV.h);
  for (let j = 0; j < NAV.h; j++) for (let i = 0; i < NAV.w; i++)
    NAV.grid[j * NAV.w + i] = blocked(NAV.ox + (i + 0.5) * NAV.cell, NAV.oz + (j + 0.5) * NAV.cell, 0.8) ? 1 : 0;
}
function navMark(b) {
  if (!NAV.grid) return;
  const i0 = Math.max(0, Math.floor((b.minX - 1.5 - NAV.ox) / NAV.cell)), i1 = Math.min(NAV.w - 1, Math.ceil((b.maxX + 1.5 - NAV.ox) / NAV.cell));
  const j0 = Math.max(0, Math.floor((b.minZ - 1.5 - NAV.oz) / NAV.cell)), j1 = Math.min(NAV.h - 1, Math.ceil((b.maxZ + 1.5 - NAV.oz) / NAV.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++)
    NAV.grid[j * NAV.w + i] = blocked(NAV.ox + (i + 0.5) * NAV.cell, NAV.oz + (j + 0.5) * NAV.cell, 0.8) ? 1 : 0;
}
const navCell = (x, z) => [clamp(Math.floor((x - NAV.ox) / NAV.cell), 0, NAV.w - 1), clamp(Math.floor((z - NAV.oz) / NAV.cell), 0, NAV.h - 1)];
function nearestOpen(i, j) {
  if (!NAV.grid[j * NAV.w + i]) return [i, j];
  for (let r = 1; r < 12; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const a = i + di, b = j + dj;
    if (a >= 0 && b >= 0 && a < NAV.w && b < NAV.h && !NAV.grid[b * NAV.w + a]) return [a, b];
  }
  return [i, j];
}
// A line a body can walk along: clear at both shoulders, not just the middle.
function wideClear(ax, az, bx, bz, r = 0.6) {
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz) || 1, px = -dz / d * r, pz = dx / d * r;
  return sightClear(ax, az, bx, bz, true) && sightClear(ax + px, az + pz, bx + px, bz + pz, true) && sightClear(ax - px, az - pz, bx - px, bz - pz, true);
}
// The next point to head for on the way from (x, z) to (tx, tz).
function pathNext(x, z, tx, tz, full = false) {
  if (!NAV.grid || wideClear(x, z, tx, tz)) return full ? [{ x: tx, z: tz }] : { x: tx, z: tz };
  const [si, sj] = nearestOpen(...navCell(x, z)), [ti, tj] = nearestOpen(...navCell(tx, tz));
  const W = NAV.w, N = W * NAV.h, start = sj * W + si, goal = tj * W + ti;
  const came = new Int32Array(N).fill(-1), g = new Float32Array(N).fill(Infinity);
  const heap = [[0, start]]; g[start] = 0; came[start] = start;
  const push = (f, n) => { heap.push([f, n]); let c = heap.length - 1; while (c > 0) { const pr = (c - 1) >> 1; if (heap[pr][0] <= heap[c][0]) break; [heap[pr], heap[c]] = [heap[c], heap[pr]]; c = pr; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  let found = false, guard = 0;
  while (heap.length && guard++ < 60000) {
    const [, n] = pop();
    if (n === goal) { found = true; break; }
    const ni = n % W, nj = (n / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const a = ni + di, b = nj + dj;
      if (a < 0 || b < 0 || a >= W || b >= NAV.h) continue;
      const m = b * W + a;
      if (NAV.grid[m] || (di && dj && (NAV.grid[nj * W + a] || NAV.grid[b * W + ni]))) continue;
      const ng = g[n] + (di && dj ? 1.414 : 1);
      if (ng < g[m]) { g[m] = ng; came[m] = n; push(ng + Math.hypot(ti - a, tj - b), m); }
    }
  }
  if (!found) return full ? [{ x: tx, z: tz }] : { x: tx, z: tz };
  // Walk back from the goal; return the furthest point still in plain sight.
  const path = [];
  for (let n = goal; n !== start; n = came[n]) path.push(n);
  path.reverse();
  if (full) {
    // The whole way, with straight runs merged.
    const out = []; let from = { x, z };
    const at = n => ({ x: NAV.ox + ((n % W) + 0.5) * NAV.cell, z: NAV.oz + (((n / W) | 0) + 0.5) * NAV.cell });
    let i = 0;
    while (i < path.length) {
      let j = i;
      while (j + 1 < path.length && wideClear(from.x, from.z, at(path[j + 1]).x, at(path[j + 1]).z, 0.4)) j++;
      from = at(path[j]); out.push(from); i = j + 1;
      if (out.length > 40) break;
    }
    out.push({ x: tx, z: tz });
    return out;
  }
  let pick = path[0];
  for (const n of path) {
    const px = NAV.ox + ((n % W) + 0.5) * NAV.cell, pz = NAV.oz + (((n / W) | 0) + 0.5) * NAV.cell;
    if (wideClear(x, z, px, pz)) pick = n; else break;
  }
  return { x: NAV.ox + ((pick % W) + 0.5) * NAV.cell, z: NAV.oz + (((pick / W) | 0) + 0.5) * NAV.cell };
}
let guideStep = null, guideT = 0;
// Walk a guard toward (tx, tz) the long way round anything in between. Returns false once there.
function steer(e, tx, tz, speed, dt, turn = 5) {
  const a = e.a;
  if (Math.hypot(tx - a.pos.x, tz - a.pos.z) < 0.6) return false;
  if ((e.wpT = (e.wpT || 0) - dt) <= 0 || !e.wp || Math.hypot(e.wp.x - a.pos.x, e.wp.z - a.pos.z) < 0.5) {
    e.wp = pathNext(a.pos.x, a.pos.z, tx, tz); e.wpT = 0.5;
  }
  const wx = e.wp.x - a.pos.x, wz = e.wp.z - a.pos.z, wd = Math.hypot(wx, wz) || 1;
  moveWithCollision(a.pos, wx / wd * speed * dt, wz / wd * speed * dt, 0.45);
  a.face(Math.atan2(wx, wz), Math.min(1, dt * turn));
  return true;
}
let guidePath = null;
/* ---------- the way there, by road ----------
   Places are walled in by ridges, so the way from one to the next is by road. The roads
   and places make a small network: every road point is a stop, and each place is a stop
   joined to the roads that come into it. The guide follows that network for the long way,
   and steps round things nearby on its own. */
const RN = { nodes: [], edges: [] };
function buildRoadNet() {
  const add = (x, z, zone = null) => { RN.nodes.push({ x, z, zone }); RN.edges.push([]); return RN.nodes.length - 1; };
  const link = (a, b) => { const d = Math.hypot(RN.nodes[a].x - RN.nodes[b].x, RN.nodes[a].z - RN.nodes[b].z); RN.edges[a].push([b, d]); RN.edges[b].push([a, d]); };
  const zoneNode = {};
  for (const q of S.quadrants) zoneNode[q.id] = add(q.x0 + q.w / 2, q.z0 + q.d / 2, q);
  const roadNodes = [];
  for (const r of WD.roads) {
    let prev = null;
    for (let k = 0; k + 1 < r.points.length; k++) {
      const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 12));
      for (let i = k ? 1 : 0; i <= n; i++) {
        const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n, id = add(x, z);
        roadNodes.push(id); if (prev !== null) link(prev, id); prev = id;
      }
    }
  }
  // Crossings and joins between roads, and road ends that reach into a place.
  // (found through a grid of 10 m cells, so a whole province of roads joins up in a moment)
  const cell = new Map(), key = (x, z) => Math.floor(x / 10) + "," + Math.floor(z / 10);
  for (const id of roadNodes) { const n = RN.nodes[id], k = key(n.x, n.z); (cell.get(k) || cell.set(k, []).get(k)).push(id); }
  for (const id of roadNodes) { const a = RN.nodes[id], cx = Math.floor(a.x / 10), cz = Math.floor(a.z / 10);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of cell.get((cx + dx) + "," + (cz + dz)) || []) {
      if (j <= id) continue; const b = RN.nodes[j];
      if (Math.hypot(a.x - b.x, a.z - b.z) < 9 && !RN.edges[id].some(e => e[0] === j)) link(id, j);
    } }
  for (const id of roadNodes) {
    const n = RN.nodes[id];
    for (const q of S.quadrants) {
      const d = Math.hypot(Math.max(0, q.x0 - n.x, n.x - q.x0 - q.w), Math.max(0, q.z0 - n.z, n.z - q.z0 - q.d));
      if (d < 7) link(id, zoneNode[q.id]);
    }
  }
}
// The stop to start from: the place he's in, or the nearest road point he can walk to.
function nearestStop(x, z) {
  const q = zoneAt(x, z); if (q) return RN.nodes.findIndex(n => n.zone === q);
  let best = 0, bd = 1e9;
  RN.nodes.forEach((n, i) => { if (n.zone) return; const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = i; } });
  return best;
}
function roadRoute(x, z, tx, tz) {
  const a = nearestStop(x, z), b = nearestStop(tx, tz);
  if (a === b) return [];
  const N = RN.nodes.length, dist = new Float64Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  dist[a] = 0;
  // shortest way by road, nearest stops first (a heap, so thousands of road points stay quick)
  const heap = [[0, a]], push = it => { heap.push(it); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [ud, u] = pop(); if (done[u]) continue; done[u] = 1; if (u === b) break;
    for (const [v, w] of RN.edges[u]) if (ud + w < dist[v]) { dist[v] = ud + w; came[v] = u; push([dist[v], v]); }
  }
  if (came[b] < 0) return [];
  const out = [];
  for (let n = b; n !== a; n = came[n]) out.push(RN.nodes[n]);
  out.reverse();
  // Skip the middle of the place he's in and the place he's going to: go straight for the road.
  const keep = out.filter(n => !n.zone);
  return keep.map(n => ({ x: n.x, z: n.z }));
}
function guideRoute(x, z, tx, tz) {
  const here = zoneAt(x, z), there = zoneAt(tx, tz);
  if ((here && here === there) || (Math.hypot(tx - x, tz - z) < 40 && wideClear(x, z, tx, tz))) return pathNext(x, z, tx, tz, true);
  const way = roadRoute(x, z, tx, tz);
  if (!way.length) return pathNext(x, z, tx, tz, true);
  // Drop road points already behind him, then find a way round anything to the next one.
  while (way.length > 1 && Math.hypot(way[0].x - x, way[0].z - z) < 10) way.shift();
  const lead = pathNext(x, z, way[0].x, way[0].z, true);
  return lead.concat(way.slice(1), [{ x: tx, z: tz }]);
}
function updateGuide(now, dt) {
  // Walk up to an unlit prayer point: a hint to pray.
  const sh = shrines.find(x => Math.hypot(koda.pos.x - x.x, koda.pos.z - x.z) < 3 && !(save.shrines && save.shrines[x.q.id]));
  if (sh && sh !== updateGuide.hinted) { updateGuide.hinted = sh; popText("ACTION: PRAY"); }
  for (const x of shrines) x.flame.rotation.y += dt * 1.2;
  updateSway(now);
  updateAmbient(dt);
  updateHorses(dt);
  updateCritters(performance.now());
  updateDust(dt);
  updateFlyers(dt);
  const goal = objectiveTarget();
  const d = goal ? Math.hypot(goal.x - koda.pos.x, goal.z - koda.pos.z) : 0;
  // The route shows on the radar, GTA style; nothing is drawn on the ground.
  pathLine.mesh.visible = false;
  if (!goal || d <= 3) { guidePath = null; return; }
  if ((guideT -= dt) <= 0 || !guidePath) {
    guidePath = guideRoute(koda.pos.x, koda.pos.z, goal.x, goal.z);
    guideT = 0.35;
  }
  return;
  // Pulse with the song: phase 0 on the beat.
  const spb = beat.bpm ? beat.spb : 0.55;
  const ph = beat.bpm && music.started ? (((songTime() - beat.offset) / spb) % 1 + 1) % 1 : (now / 1000 / spb) % 1;
  pathLine.mat.uniforms.uPhase.value = ph;
}

/* ---------- the marker over what to do next ---------- */
const markerV = new THREE.Vector3(), markerK = new THREE.Vector3(), markerFwd = new THREE.Vector3(), markerRight = new THREE.Vector3();
function updateMarker() {
  const el = $("marker"), t = objectiveTarget();
  if (!t || state !== "play") { el.classList.add("hidden"); return; }
  const d = Math.hypot(t.x - koda.pos.x, t.z - koda.pos.z);
  // Pinned to the ground it marks: places sit at different heights, so a fixed height would
  // make the pin slide about as the camera turns.
  markerV.set(t.x, floorAt(t.x, t.z) + 2.2, t.z).project(camera);
  const W = innerWidth, H = innerHeight, m = 46;
  let x = (markerV.x + 1) / 2 * W, y = (1 - markerV.y) / 2 * H;
  const behind = markerV.z > 1;
  const off = behind || x < m || x > W - m || y < 90 || y > H - m;
  const half = Math.max(m, ($("markerText").offsetWidth || 120) / 2 + 10);
  if (off) {
    // Off screen: pin it to the edge in the direction of the goal as seen from above, measured
    // from Koda on screen. Projecting a point behind the camera flips it to the wrong side,
    // so the direction comes from the camera's own left-right and forward along the ground.
    camera.getWorldDirection(markerFwd); markerFwd.y = 0; if (markerFwd.lengthSq() < 1e-6) markerFwd.set(0, 0, -1); markerFwd.normalize();
    markerRight.set(-markerFwd.z, 0, markerFwd.x);
    const gx = t.x - koda.pos.x, gz = t.z - koda.pos.z;
    const sx = gx * markerRight.x + gz * markerRight.z, sy = -(gx * markerFwd.x + gz * markerFwd.z);
    markerK.set(koda.pos.x, koda.pos.y + 1, koda.pos.z).project(camera);
    const kx = (markerK.x + 1) / 2 * W, ky = (1 - markerK.y) / 2 * H, L = Math.hypot(sx, sy) || 1;
    const ux = sx / L, uy = sy / L, top = 150, bottom = H - m;
    // Walk out from Koda along that direction until the edge of the safe area.
    const tx = ux > 0 ? (W - half - kx) / ux : ux < 0 ? (half - kx) / ux : 1e9, ty = uy > 0 ? (bottom - ky) / uy : uy < 0 ? (top - ky) / uy : 1e9;
    const k = Math.max(0, Math.min(tx, ty));
    x = kx + ux * k; y = ky + uy * k;
  }
  x = clamp(x, half, W - half); y = clamp(y, off ? 150 : 90, H - m);   // clear of the HUD and tips when pinned to the edge
  el.classList.remove("hidden");
  el.classList.toggle("edge", off);
  el.style.transform = `translate(${x}px, ${y}px)`;
  $("markerText").textContent = (t.label || "") + (d > 6 && !t.rough ? ` · ${Math.round(d)}m` : "");
  if (off) {
    const ang = Math.atan2(y - (1 - markerK.y) / 2 * H, x - (markerK.x + 1) / 2 * W);   // points away from Koda, toward the goal
    $("markerArrow").style.transform = `rotate(${ang}rad)`;
  }
}

/* ---------- minimap ---------- */
const mm = $("minimap").getContext("2d");
function drawMinimap() {
  const W = 160, H = 120, k = Math.min(W / (WORLD_W + 8), H / (WORLD_H + 8)), ox = (W - WORLD_W * k) / 2, oz = (H - WORLD_H * k) / 2;
  mm.clearRect(0, 0, W, H);
  for (const q of S.quadrants) {
    const o = zoneOrigin(q);
    const qd = mission && mission.quads.find(x => x.q === q);
    const col = qd ? "#" + PART_COLOURS[qd.k].toString(16).padStart(6, "0") : null;
    mm.fillStyle = qd ? (qd.done ? "rgba(255,255,255,.18)" : col + "88") : "rgba(255,255,255,.06)";
    mm.fillRect(ox + o.x * k, oz + o.y * k, q.w * k, q.d * k);
    if (q === currentQuad) { mm.strokeStyle = "#fff"; mm.lineWidth = 1.5; mm.strokeRect(ox + o.x * k + 1, oz + o.y * k + 1, q.w * k - 2, q.d * k - 2); }
    if (qd && qd.done) { mm.fillStyle = "#7fe39a"; mm.font = "bold 12px sans-serif"; mm.textAlign = "center"; mm.fillText("✓", ox + (o.x + q.w / 2) * k, oz + (o.y + q.d / 2) * k + 4); }
  }
  mm.fillStyle = "rgba(140,96,56,.9)";
  for (const m of muds) mm.fillRect(ox + m.minX * k, oz + m.minZ * k, (m.maxX - m.minX) * k, (m.maxZ - m.minZ) * k);
  if (zora && zora.waiting) { mm.fillStyle = "#d58cff"; mm.beginPath(); mm.arc(ox + zora.pos.x * k, oz + zora.pos.z * k, 3.5, 0, 7); mm.fill(); }
  if (escape) { mm.fillStyle = "#ffd27a"; mm.beginPath(); mm.arc(ox + escape.exit.x * k, oz + escape.exit.y * k, 3.5, 0, 7); mm.fill(); }
  for (const e of enemies) if (e.state === "alert") { mm.fillStyle = "#ff5a46"; mm.fillRect(ox + e.a.pos.x * k - 1, oz + e.a.pos.z * k - 1, 2.5, 2.5); }
  mm.fillStyle = "#fff"; mm.beginPath(); mm.arc(ox + koda.pos.x * k, oz + koda.pos.z * k, 3, 0, 7); mm.fill();
}

/* ---------- the round radar (left): turns with the camera, so up is the way the screen looks ---------- */
const radarCv = $("radar"), rc = radarCv.getContext("2d");
let radarYaw = 0;
const hexCol = n => "#" + n.toString(16).padStart(6, "0");
function drawRadar(dt) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), css = radarCv.clientWidth || 140;
  if (radarCv.width !== Math.round(css * dpr)) { radarCv.width = radarCv.height = Math.round(css * dpr); }
  const S2 = radarCv.width, R0 = S2 / 2, range = 42, k = (R0 - 4) / range;
  radarYaw = angleLerp(radarYaw, cam.heading, Math.min(1, dt * 6));
  rc.setTransform(1, 0, 0, 1, 0, 0);
  rc.clearRect(0, 0, S2, S2);
  rc.save();
  rc.beginPath(); rc.arc(R0, R0, R0 - 2, 0, 7); rc.clip();
  rc.fillStyle = "rgba(10,10,14,.78)"; rc.fillRect(0, 0, S2, S2);
  // World to radar: centred on Koda, turned so his heading points up.
  rc.translate(R0, R0); rc.rotate(Math.PI + radarYaw); rc.scale(k, k); rc.translate(-koda.pos.x, -koda.pos.z);
  rc.fillStyle = "rgba(255,255,255,.05)";
  if (GG) { rc.globalAlpha = 0.85; rc.drawImage(ggMapImage(), 0, 0, WORLD_W, WORLD_H); rc.globalAlpha = 1; }
  for (const q of S.quadrants) {
    const o = zoneOrigin(q), qd = mission && mission.quads.find(x => x.q === q);
    rc.fillStyle = qd ? (qd.done ? "rgba(255,255,255,.10)" : hexCol(PART_COLOURS[qd.k]) + "44") : "rgba(255,255,255,.05)";
    rc.fillRect(o.x, o.y, q.w, q.d);
  }
  rc.lineCap = "round"; rc.lineJoin = "round";
  const roadLine = r => { rc.beginPath(); r.points.forEach(([x, z], i) => i ? rc.lineTo(x, z) : rc.moveTo(x, z)); };
  for (const r of WD.roads) { rc.strokeStyle = "rgba(0,0,0,.7)"; rc.lineWidth = r.width + 2.5 / k; roadLine(r); rc.stroke(); }
  for (const r of WD.roads) { rc.strokeStyle = "rgba(225,222,214,.55)"; rc.lineWidth = r.width; roadLine(r); rc.stroke(); }
  rc.fillStyle = "rgba(140,96,56,.95)";
  for (const m of muds) rc.fillRect(m.minX, m.minZ, m.maxX - m.minX, m.maxZ - m.minZ);
  for (const b of nearBlocks(koda.pos.x, koda.pos.z, range + 10)) {
    if (b.mud) continue;
    rc.fillStyle = b.top - b.base >= 3 ? "rgba(190,190,200,.55)" : "rgba(190,190,200,.22)";
    rc.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
  }
  rc.fillStyle = "rgba(255,210,122,.25)";
  for (const a of roofs) rc.fillRect(a.x - a.w / 2, a.z - a.d / 2, a.w, a.d);
  // Parts you can see, people to talk to, guards.
  const dot = (x, z, r, col) => { rc.fillStyle = col; rc.beginPath(); rc.arc(x, z, r / k, 0, 7); rc.fill(); };
  if (mission) for (const qd of mission.quads) if (qd.orb && !qd.hidden && !qd.done) dot(qd.orb.position.x, qd.orb.position.z, 4, hexCol(PART_COLOURS[qd.k]));
  for (const n of npcs) dot(n.a.pos.x, n.a.pos.z, 3, "#9fd3ff");
  // Stray dogs you could make friends with.
  if (typeof LIFE !== "undefined") for (const an of LIFE.animals) if (an.stray) dot(an.root.position.x, an.root.position.z, 2.6, "#ffb347");
  for (const e of enemies) {
    if (e.state === "ko") continue;
    if (e.hidden && e.state !== "alert" && !(e.qd && e.qd.revealT > 0)) continue;
    dot(e.a.pos.x, e.a.pos.z, 3.2, e.state === "alert" ? "#ff5a46" : e.meter > 0.1 ? "#f2b544" : "rgba(255,120,100,.6)");
  }
  for (const d of drones) dot(d.x, d.z, 3, d.spotted > 0 ? "#ff5a46" : "#fff1a8");
  for (const sh of shrines) dot(sh.x, sh.z, 3.5, save.shrines && save.shrines[sh.q.id] ? "#ffd27a" : "#8a8578");
  for (const o of ownedMarks()) dot(o.x, o.z, o.r || 4, o.col);   // your house, your horse, your pet
  for (const [, o] of coop.others) if (o.root) dot(o.root.position.x, o.root.position.z, 5, '#ffffff');   // friends in the room
  if (typeof mapPlaces === "function") for (const o of mapPlaces()) if (o.radar) dot(o.x, o.z, 3, o.col);   // fuel and clinics close by
  // The way to go, along the roads, like a GTA route.
  if (guidePath && guidePath.length) {
    const line = [{ x: koda.pos.x, z: koda.pos.z }, ...guidePath];
    for (const [col, w] of [["rgba(20,4,30,.9)", 7], ["#c86bff", 4]]) {
      rc.strokeStyle = col; rc.lineWidth = w * dpr / k; rc.beginPath();
      line.forEach((p, i) => i ? rc.lineTo(p.x, p.z) : rc.moveTo(p.x, p.z)); rc.stroke();
    }
  }
  rc.restore();
  // The objective: on the radar if it's in range, pinned to the rim if not.
  const t = objectiveTarget();
  if (t) {
    let dx = t.x - koda.pos.x, dz = t.z - koda.pos.z;
    const c = Math.cos(Math.PI + radarYaw), s2 = Math.sin(Math.PI + radarYaw);
    let px = (dx * c - dz * s2) * k, pz = (dx * s2 + dz * c) * k;
    const len = Math.hypot(px, pz), lim = R0 - 9;
    if (len > lim) { px *= lim / len; pz *= lim / len; }
    rc.save(); rc.translate(R0 + px, R0 + pz); rc.rotate(Math.PI / 4);
    rc.fillStyle = "#ffd27a"; rc.strokeStyle = "#1b1203"; rc.lineWidth = 2 * dpr;
    rc.fillRect(-5 * dpr, -5 * dpr, 10 * dpr, 10 * dpr); rc.strokeRect(-5 * dpr, -5 * dpr, 10 * dpr, 10 * dpr);
    rc.restore();
  }
  // North, on the rim.
  const nA = Math.atan2(-Math.cos(Math.PI + radarYaw), Math.sin(Math.PI + radarYaw));
  rc.fillStyle = "#fff"; rc.font = `900 ${10 * dpr}px Inter, sans-serif`; rc.textAlign = "center"; rc.textBaseline = "middle";
  rc.fillText("N", R0 + Math.cos(nA) * (R0 - 10 * dpr), R0 + Math.sin(nA) * (R0 - 10 * dpr));
  // Koda: an arrow in the middle, pointing the way he faces.
  {
    const A = Math.PI + radarYaw, fx = Math.sin(koda.yaw), fz = Math.cos(koda.yaw);
    const sx = fx * Math.cos(A) - fz * Math.sin(A), sy = fx * Math.sin(A) + fz * Math.cos(A);
    rc.save(); rc.translate(R0, R0); rc.rotate(Math.atan2(sx, -sy));
    rc.fillStyle = "#fff"; rc.strokeStyle = "#000"; rc.lineWidth = 1.5 * dpr; rc.beginPath();
    rc.moveTo(0, -8 * dpr); rc.lineTo(6 * dpr, 6 * dpr); rc.lineTo(0, 2.5 * dpr); rc.lineTo(-6 * dpr, 6 * dpr); rc.closePath(); rc.stroke(); rc.fill();
    rc.restore();
  }
  rc.strokeStyle = "rgba(255,255,255,.3)"; rc.lineWidth = 1 * dpr; rc.beginPath(); rc.arc(R0, R0, R0 - 1, 0, 7); rc.stroke();
}

/* ---------- the big map (pause) ---------- */
/* The pause map fills the screen. It opens on Koda; drag to look round, pinch, scroll or
   use + and - to zoom, the target button to come back to Koda. Roads are drawn bright
   with a dark edge so the way through is always clear, and the route to the next goal
   runs along them in purple. */
const MAPV = { zoom: 2.2, cx: 0, cz: 0, hills: null };
function mapHills() {
  if (MAPV.hills) return MAPV.hills;
  const step = 3, w = Math.ceil((WORLD_W + 2 * ROAD) / step), h = Math.ceil((WORLD_H + 2 * ROAD) / step);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"), img = g.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = -ROAD + i * step, z = -ROAD + j * step, r = ridgeAt(x, z), o = (j * w + i) * 4;
    if (r < 0.6) { img.data[o + 3] = 0; continue; }
    const t = Math.min(1, r / 7);
    img.data[o] = 58 + 52 * t; img.data[o + 1] = 58 + 48 * t; img.data[o + 2] = 56 + 40 * t; img.data[o + 3] = 110 + 145 * t;
  }
  g.putImageData(img, 0, 0);
  return (MAPV.hills = c);
}
function mapCentreOnKoda() { if (koda) { MAPV.cx = koda.pos.x; MAPV.cz = koda.pos.z; } }
function drawBigMap() {
  const cv = $("bigmap"), dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = cv.clientWidth || innerWidth, cssH = cv.clientHeight || innerHeight;
  cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
  const g = cv.getContext("2d");
  const fit = Math.min(cv.width / (WORLD_W + 2 * ROAD), cv.height / (WORLD_H + 2 * ROAD)) * 0.94;
  MAPV.zoom = clamp(MAPV.zoom, 1, 10);
  const k = fit * MAPV.zoom;
  // Keep the city on screen however far it's dragged.
  const halfW = cv.width / 2 / k, halfH = cv.height / 2 / k;
  const span = (lo, hi, half) => hi - lo <= half * 2 ? [(lo + hi) / 2, (lo + hi) / 2] : [lo + half, hi - half];
  const [ax, bx] = span(-ROAD, WORLD_W + ROAD, halfW), [az, bz] = span(-ROAD, WORLD_H + ROAD, halfH);
  MAPV.cx = clamp(MAPV.cx, ax, bx); MAPV.cz = clamp(MAPV.cz, az, bz);
  const X = x => cv.width / 2 + (x - MAPV.cx) * k, Z = z => cv.height / 2 + (z - MAPV.cz) * k;
  MAPV.toWorld = (px, pz) => ({ x: MAPV.cx + (px * dpr - cv.width / 2) / k, z: MAPV.cz + (pz * dpr - cv.height / 2) / k });
  MAPV.k = k / dpr;
  g.fillStyle = "#0c0b10"; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = "#2a2c30"; g.fillRect(X(-ROAD), Z(-ROAD), (WORLD_W + 2 * ROAD) * k, (WORLD_H + 2 * ROAD) * k);
  // Hills and the dunes: the borders you can't cross.
  g.imageSmoothingEnabled = true;
  if (GG) g.drawImage(ggMapImage(), X(0), Z(0), WORLD_W * k, WORLD_H * k);
  else g.drawImage(mapHills(), X(-ROAD), Z(-ROAD), (WORLD_W + 2 * ROAD) * k, (WORLD_H + 2 * ROAD) * k);
  for (const q of S.quadrants) { if (GG && !(mission && mission.quads.some(x => x.q === q))) continue;
    const o = zoneOrigin(q), qd = mission && mission.quads.find(x => x.q === q);
    g.fillStyle = qd ? (qd.done ? "#2f4334" : hexCol(PART_COLOURS[qd.k]) + "38") : "#34363c";
    g.fillRect(X(o.x), Z(o.y), q.w * k, q.d * k);
    if (qd) { g.strokeStyle = qd.done ? "#7fe39a" : hexCol(PART_COLOURS[qd.k]); g.lineWidth = 2 * dpr; g.strokeRect(X(o.x), Z(o.y), q.w * k, q.d * k); }
  }
  g.fillStyle = "#7a5a3c"; for (const m of muds) g.fillRect(X(m.minX), Z(m.minZ), (m.maxX - m.minX) * k, (m.maxZ - m.minZ) * k);
  g.fillStyle = "#b08850"; for (const f of floats) g.fillRect(X(f.x - f.w / 2), Z(f.z - f.d / 2), f.w * k, f.d * k);
  // Roads: a dark edge, then the bright road on top, so every street reads at a glance.
  g.lineCap = "round"; g.lineJoin = "round";
  const roadPath = r => { g.beginPath(); r.points.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))); };
  for (const r of WD.roads) { g.strokeStyle = "#08080a"; g.lineWidth = Math.max(4 * dpr, r.width * k) + 3 * dpr; roadPath(r); g.stroke(); }
  for (const r of WD.roads) { g.strokeStyle = /bridge/i.test(r.name) ? "#cdb68a" : "#e8e3d6"; g.lineWidth = Math.max(4 * dpr, r.width * k); roadPath(r); g.stroke(); }
  for (const b of blockers) {
    if (b.mud || (b.top - b.base) < 2.5) continue;
    g.fillStyle = b.building ? "#5d5b68" : "#4a4952";
    g.fillRect(X(b.minX), Z(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
  }
  // The way to the next goal, along the roads.
  const t = objectiveTarget();
  if (t && koda) {
    let pts = null;
    try { pts = guideRoute(koda.pos.x, koda.pos.z, t.x, t.z); } catch (e) { pts = null; }
    if (pts && pts.length) {
      const line = [{ x: koda.pos.x, z: koda.pos.z }, ...pts];
      for (const [col, w] of [["#1a0626", 8], ["#c86bff", 4.5]]) {
        g.strokeStyle = col; g.lineWidth = w * dpr; g.beginPath();
        line.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))); g.stroke();
      }
    }
  }
  // Names and what each lit place holds.
  g.textAlign = "center"; g.textBaseline = "middle";
  const fs = clamp(k * 6, 11 * dpr, 18 * dpr), fs2 = fs * 0.82;
  for (const q of S.quadrants) {
    const c = zoneCenter(q), qd = mission && mission.quads.find(x => x.q === q);
    g.font = `900 ${fs}px Inter, sans-serif`; g.lineWidth = 4 * dpr; g.strokeStyle = "rgba(0,0,0,.85)";
    g.fillStyle = qd ? "#fff" : "rgba(255,255,255,.7)";
    g.strokeText(q.name.toUpperCase(), X(c.x), Z(c.y) - (qd ? fs * 0.8 : 0)); g.fillText(q.name.toUpperCase(), X(c.x), Z(c.y) - (qd ? fs * 0.8 : 0));
    if (qd) {
      const kind = { explore: "clue", sneak: "sneak", fight: "arena", race: "rooftops", rubble: "rubble", help: "help", blind: "hidden patrols", copies: "find her", pads: "pads", piano: "piano", chase: "chase" }[qd.focus] || qd.focus;
      g.font = `800 ${fs2}px Inter, sans-serif`; g.fillStyle = qd.done ? "#7fe39a" : hexCol(PART_COLOURS[qd.k]);
      const l1 = qd.done ? `${qd.partName} \u2713` : qd.partName;
      g.strokeText(l1, X(c.x), Z(c.y) + fs * 0.8); g.fillText(l1, X(c.x), Z(c.y) + fs * 0.8);
      if (!qd.done) { g.strokeText(kind, X(c.x), Z(c.y) + fs * 0.8 + fs2 * 1.2); g.fillText(kind, X(c.x), Z(c.y) + fs * 0.8 + fs2 * 1.2); }
    }
  }
  const pin = (x, z, col, label, glyph) => {
    g.fillStyle = col; g.strokeStyle = "#000"; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(X(x), Z(z), (glyph ? 9 : 7) * dpr, 0, 7); g.fill(); g.stroke();
    if (glyph) { g.save(); g.font = `${11 * dpr}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.fillText(glyph, X(x), Z(z) + 0.5 * dpr); g.restore(); }
    if (label) { g.font = `800 ${12 * dpr}px Inter, sans-serif`; g.lineWidth = 4 * dpr; g.strokeText(label, X(x), Z(z) - 15 * dpr); g.fillText(label, X(x), Z(z) - 15 * dpr); }
  };
  for (const sh of shrines) { const lit = save.shrines && save.shrines[sh.q.id]; g.fillStyle = lit ? "#ffd27a" : "#55524a"; g.strokeStyle = "#000"; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(X(sh.x), Z(sh.z), 6 * dpr, 0, 7); g.fill(); g.stroke(); }
  if (zora && zora.waiting) pin(zora.pos.x, zora.pos.z, "#d58cff", "ZORA");
  // the places you look for: filling stations, clinics, train stations, taxi ranks, bus stops (named when zoomed in)
  if (typeof mapPlaces === "function") { const named = (MAPV.k || 0) > 0.4; for (const o of mapPlaces()) if (!o.small || named) pin(o.x, o.z, o.col, named ? o.label : null, o.glyph); }
  for (const o of ownedMarks()) pin(o.x, o.z, o.col, o.label);
  // friends in the room with you, by name, in their own colour
  for (const [id, o] of coop.others) if (o.root) pin(o.root.position.x, o.root.position.z, '#' + new THREE.Color(o.c || coop.colourOf?.(id) || 0x8a5bdc).getHexString(), (coopWho(id) || {}).name || 'FRIEND');
  if (escape) pin(escape.exit.x, escape.exit.y, "#ffd27a", "EXIT");
  if (t) { g.save(); g.translate(X(t.x), Z(t.z)); g.rotate(Math.PI / 4); g.fillStyle = "#ffd27a"; g.strokeStyle = "#000"; g.lineWidth = 2 * dpr; g.fillRect(-8 * dpr, -8 * dpr, 16 * dpr, 16 * dpr); g.strokeRect(-8 * dpr, -8 * dpr, 16 * dpr, 16 * dpr); g.restore(); }
  // Koda, pointing the way he faces.
  if (koda) {
    g.save(); g.translate(X(koda.pos.x), Z(koda.pos.z)); g.rotate(-koda.yaw + Math.PI);
    g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 2.5 * dpr; g.beginPath();
    g.moveTo(0, -12 * dpr); g.lineTo(8 * dpr, 8 * dpr); g.lineTo(0, 4 * dpr); g.lineTo(-8 * dpr, 8 * dpr); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }
  $("mapSong").textContent = mission && mission.def.free ? "Free roam" : mission ? `Mission ${mission.index + 1}: ${mission.def.song}  \u00b7  ${mission.quads.filter(q => q.done).length}/${mission.quads.length} parts` : "";
}
(function mapControls() {
  const cv = $("bigmap"), pts = new Map();
  let pinch = 0;
  const redraw = () => { if (state === "paused") drawBigMap(); };
  const zoomAt = (f, px, pz) => {
    const before = MAPV.toWorld ? MAPV.toWorld(px, pz) : null;
    MAPV.zoom = clamp(MAPV.zoom * f, 1, 10);
    drawBigMap();
    if (before) { const after = MAPV.toWorld(px, pz); MAPV.cx += before.x - after.x; MAPV.cz += before.z - after.z; }
    redraw();
  };
  cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() }); });
  cv.addEventListener("pointermove", e => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (pts.size === 1) { MAPV.cx -= (e.clientX - p.x) / (MAPV.k || 1); MAPV.cz -= (e.clientY - p.y) / (MAPV.k || 1); }
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) { zoomAt(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2); }
      pinch = d; return;
    }
    redraw();
  });
  const up = e => {
    const p = pts.get(e.pointerId);
    // A tap (not a drag) sets a route to that spot; a tap on the route's end clears it.
    if (p && pts.size === 1 && !pinch && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 8 && performance.now() - p.t0 < 500 && MAPV.toWorld && mission && mission.def.free) {
      const w = MAPV.toWorld(e.clientX - cv.getBoundingClientRect().left, e.clientY - cv.getBoundingClientRect().top);
      if (WAYPOINT && Math.hypot(w.x - WAYPOINT.x, w.z - WAYPOINT.z) * (MAPV.k || 1) < 22) { WAYPOINT = null; popText("ROUTE CLEARED"); }
      else { WAYPOINT = { x: clamp(w.x, 2, WORLD_W - 2), z: clamp(w.z, 2, WORLD_H - 2), label: "ROUTE" }; popText("ROUTE SET"); }
      drawBigMap();
    }
    pts.delete(e.pointerId); if (pts.size < 2) pinch = 0;
  };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX, e.clientY); }, { passive: false });
  $("mapIn").addEventListener("click", () => zoomAt(1.4, innerWidth / 2, innerHeight / 2));
  $("mapOut").addEventListener("click", () => zoomAt(1 / 1.4, innerWidth / 2, innerHeight / 2));
  $("mapMe").addEventListener("click", () => { mapCentreOnKoda(); redraw(); });
  // The menu folds away so the whole map is free; on a phone it folds itself the moment you touch the map.
  const pauseBar = $("pause").querySelector(".pause-bar");
  const setBar = closed => { pauseBar.classList.toggle("closed", closed); $("pauseToggle").innerHTML = closed ? "Menu &#9660;" : "Hide menu &#9650;"; };
  $("pauseToggle").addEventListener("click", () => setBar(!pauseBar.classList.contains("closed")));
  // the big map on its own, menu folded away: tap the radar (or the d-pad down on a controller) to open it
  window.openMapView = () => { if (state === "play") pause(); else if (state !== "paused") return; setBar(true); mapCentreOnKoda(); drawBigMap(); };
  const rd = $("radar"); if (rd) { rd.style.pointerEvents = "auto"; rd.style.cursor = "pointer"; rd.addEventListener("pointerdown", e => { e.stopPropagation(); e.preventDefault(); openMapView(); }); }
  $("bigmap").addEventListener("pointerdown", () => { if (phone && !pauseBar.classList.contains("closed")) setBar(true); });
  addEventListener("resize", redraw);
})();

/* ---------- camera ---------- */
const camTarget = new THREE.Vector3();
let camZoom = 1;
const camOff = new THREE.Vector3();
// The guard Koda is fighting, if any: the nearest alerted one close by.
function fightFoe() {
  let best = null, bd = 6;
  for (const e of enemies) {
    if (e.state !== "alert") continue;
    const d = dist2(koda.pos, e.a.pos);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
/* ---------- day and night ----------
   The city has its own clock: a full day passes every 16 minutes of play. The sun
   swings across the sky, the street lamps come on at dusk, and at night guards see
   less unless you're under a lamp. Each mission starts at its own hour. */
const DAY = { hour: 18, speed: 24 / (16 * 60), light: 1, dir: new THREE.Vector3(14, 30, 8) };
const C_NIGHT = new THREE.Color(0x0b0d18), C_DUSK = new THREE.Color(0x3f2a45), C_DAY = new THREE.Color(0x7d93ad);
const S_NIGHT = new THREE.Color(0x8fa6ff), S_DUSK = new THREE.Color(0xff9a5a), S_DAY = new THREE.Color(0xfff0d8);
const tmpC = new THREE.Color();
function updateDayNight(dt) {
  DAY.hour = (DAY.hour + dt * DAY.speed + 24) % 24;
  const h = DAY.hour, up = Math.sin((h - 6) / 12 * Math.PI);   // 1 at noon, 0 at 6:00 and 18:00, below 0 at night
  const day = clamp(up * 1.8 + 0.25, 0, 1), dusk = clamp(1 - Math.abs(up) * 3, 0, 1);
  DAY.light = day;
  // Sun by day, moon by night: always some light to play by.
  const az = (h / 24) * Math.PI * 2;
  DAY.dir.set(Math.cos(az) * 22, 14 + Math.max(0, up) * 22, Math.sin(az) * 12 + 8);
  if (up > 0) tmpC.copy(S_DUSK).lerp(S_DAY, clamp(up * 2.5, 0, 1)); else tmpC.copy(S_DUSK).lerp(S_NIGHT, clamp(-up * 4, 0, 1));
  sun.color.copy(tmpC); sun.intensity = 0.55 + 2.3 * day;
  hemi.intensity = 0.32 + 0.5 * day;
  if (up > 0) tmpC.copy(C_DUSK).lerp(C_DAY, clamp(up * 2.2, 0, 1)); else tmpC.copy(C_DUSK).lerp(C_NIGHT, clamp(-up * 4, 0, 1));
  scene.fog.color.copy(tmpC); scene.background.copy(tmpC);
  scene.fog.near = 30 + 10 * day; scene.fog.far = 75 + 35 * day;
  lampBulbMat.emissiveIntensity = 0.15 + 2.6 * (1 - day);
  renderer.toneMappingExposure = 0.42 + 0.63 * day;
  lampBulbMat.emissiveIntensity *= 1.6 - 0.6 * day;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60 / 10) * 10;
  const el = $("dayClock"); if (el) { el.textContent = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`; el.dataset.night = day < 0.35 ? "1" : ""; }
}
// Near a lit lamp at night you're as easy to see as by day.
const litBy = (x, z) => DAY.light > 0.6 || lamps.some(l => Math.abs(l.x - x) < 7 && Math.abs(l.z - z) < 7);
let kodaRing = null;
/* The camera, built like a third person game's: you choose a view and it keeps it.
   It sits on an arm from a point just above his shoulders, at the angle and distance you set
   (right stick or drag to turn and tilt, LB/RB or the wheel to zoom). Nothing else turns it,
   tilts it or zooms it: not fights, not running, not walls. When something solid comes between
   him and the camera, the arm only gets shorter along the same line, so the view never swings
   up over his head or down at the ground; it slides back out once the way is clear.
   In a car it follows behind the car, as driving cameras do. */
const ARM = new THREE.Vector3(), PIVOT = new THREE.Vector3(), CAM_RIGHT = new THREE.Vector3();
function armFree(P, D, len) {
  // How far the arm can reach from P along unit direction D before it meets something solid.
  let free = len;
  const ex = P.x + D.x * len, ez = P.z + D.z * len;
  for (const bk of inBox(Math.min(P.x, ex) - 1, Math.min(P.z, ez) - 1, Math.max(P.x, ex) + 1, Math.max(P.z, ez) + 1)) {
    const h = bk.top - bk.base, big = h >= 3 && Math.min(bk.maxX - bk.minX, bk.maxZ - bk.minZ) >= 1.5;
    if (bk.mud || bk.rail || bk.pool || !((bk.building || bk.interior) ? h >= 2.5 : big)) continue;
    const inside = P.x > bk.minX && P.x < bk.maxX && P.z > bk.minZ && P.z < bk.maxZ && P.y > bk.base && P.y < bk.top;
    if (inside && bk !== insideB) continue;   // a porch or yard box he's standing in, not a room
    const e = inside ? -0.3 : 0.3;
    let t0 = -Infinity, t1 = Infinity, ok = true;
    for (const [pp, d, mn, mx] of [[P.x, D.x, bk.minX - e, bk.maxX + e], [P.y, D.y, bk.base - 1, bk.top + (inside ? -0.3 : 0.3)], [P.z, D.z, bk.minZ - e, bk.maxZ + e]]) {
      if (Math.abs(d) < 1e-6) { if (pp < mn || pp > mx) { ok = false; break; } continue; }
      let ta = (mn - pp) / d, tb = (mx - pp) / d; if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) { ok = false; break; }
    }
    if (!ok || t1 < 0) continue;
    const hit = inside ? t1 : t0;
    if (hit >= 0 && hit < free) free = hit;
  }
  if (typeof CAM_ROCKS !== "undefined") for (const r of CAM_ROCKS) {
    if (Math.abs(r.x - P.x) > len + r.r || Math.abs(r.z - P.z) > len + r.r) continue;
    const ox = P.x - r.x, oy = P.y - r.y, oz = P.z - r.z, b = ox * D.x + oy * D.y + oz * D.z, c = ox * ox + oy * oy + oz * oz - r.r * r.r;
    const disc = b * b - c; if (disc < 0) continue;
    const t = -b - Math.sqrt(disc); if (t > 0 && t < free) free = t;
  }
  // The land: walk the arm out and stop before it goes under a hill.
  for (let s = 0.5; s <= len + 0.01; s += 0.5) {
    const x = P.x + D.x * s, y = P.y + D.y * s, z = P.z + D.z * s;
    if (y < terrainAt(x, z) + 0.35) { free = Math.min(free, s - 0.5); break; }
  }
  return Math.max(0.35, free - 0.3);
}
// First person: from his eyes (or the driver's seat), looking where the camera points.
function firstPerson(dt, snap) {
  const drv = typeof carDriving === "function" && carDriving() && GILL_CARS.driving;
  const h = cam.heading, p = clamp(cam.pitch, -0.6, 0.8);
  if (drv) { cam.heading = angleLerp(cam.heading, koda.yaw, Math.min(1, dt * 3)); }
  const fx = Math.sin(h), fz = Math.cos(h);
  if (drv && drv.cab) {
    // from the driver's own eyes in the measured cabin: the dash, the wheel and the bonnet ahead, the pillars either side
    // the eye rides with the car's heading and height only, not its lean and bob, so the view stays steady
    const D = drv.cab.D, cp = cockpitEye(D); drv.g.updateMatrixWorld(true);
    _fpM.copy(drv.g.matrixWorld).multiply(_fpB.compose(drv.body.position, _fpQ.identity(), drv.body.scale));
    const eye = new THREE.Vector3(...cp.eye).applyMatrix4(_fpM);
    const look = new THREE.Vector3(cp.eye[0] + Math.sin(h - drv.yaw) * 10, cp.look[1] - Math.tan(p) * 10, cp.eye[2] + Math.cos(h - drv.yaw) * 10).applyMatrix4(_fpM);
    camera.position.copy(eye); camera.lookAt(look);
  } else {
  const eyeY = drv ? drv.g.position.y + (drv.kind.eye || 1.0) : koda.pos.y + 1.6;
  const fwd = drv ? (drv.kind.seat || 0.2) : 0.22, side = drv && !drv.kind.ride ? 0.38 : 0;   // right-hand drive, as at home
  camera.position.set(koda.pos.x + fx * fwd - fz * side, eyeY, koda.pos.z + fz * fwd + fx * side);
  camera.lookAt(camera.position.x + fx * 10, eyeY - Math.tan(p) * 10, camera.position.z + fz * 10);
  }
  { const nr = drv && drv.cab ? 0.03 : 0.08, fov = drv && drv.cab ? 75 : 62; if (camera.near !== nr || camera.fov !== fov) { camera.near = nr; camera.fov = fov; camera.updateProjectionMatrix(); } }
  if (koda.root.visible && !drv) { koda.root.visible = false; cam.hidK = true; }
  cam.arm = 0.3; cam.pull = 0; cam.forced = false;
  if (typeof kodaRing !== "undefined" && kodaRing) kodaRing.visible = false;
  sun.position.set(koda.pos.x + DAY.dir.x * 3, koda.pos.y + DAY.dir.y * 3, koda.pos.z + DAY.dir.z * 3);
  sun.target.position.set(koda.pos.x, terrainAt(koda.pos.x, koda.pos.z), koda.pos.z);
}
const _fpM = new THREE.Matrix4(), _fpB = new THREE.Matrix4(), _fpQ = new THREE.Quaternion();
function updateCamera(dt, snap) {
  if (window.GILL_NOCAM) return;
  if (cam.arm === undefined || cam.pull === undefined) { cam.pull = 0; snap = true; }
  const driving = typeof lifeDriving === "function" && lifeDriving();
  {
    // Slow and steady: a full push turns about 50 degrees a second, and it eases in and out.
    const sens = save.camSpeed || 1;   // set in the pause menu: Camera speed
    const wantYaw = -stickCurve(pad.rx || 0) * 0.85 * sens, wantPitch = stickCurve(pad.ry || 0) * 0.4 * sens;
    cam.yawV += (wantYaw - cam.yawV) * Math.min(1, dt * 3.5);
    cam.pitchV += (wantPitch - cam.pitchV) * Math.min(1, dt * 3.5);
    // Zoom: LB and RB on a controller, - and = on the keyboard, the mouse wheel.
    const zin = (pad.zoom || 0) + (keys.has("Minus") ? 1 : 0) - (keys.has("Equal") ? 1 : 0);
    cam.zoomV += (zin * 0.9 - cam.zoomV) * Math.min(1, dt * 8);
    if (Math.abs(cam.zoomV) > 0.005) cam.zoom = clamp(cam.zoom * Math.exp(cam.zoomV * dt), 0.45, 2.2);
    if (isFollow()) {
      const ek = Math.min(1, dt * 6);
      if (cam.pendYaw) { const s = cam.pendYaw * ek; cam.heading += s; cam.pendYaw -= s; if (Math.abs(cam.pendYaw) < 1e-4) cam.pendYaw = 0; }
      if (cam.pendPitch) { const s = cam.pendPitch * ek; cam.pitch = clamp(cam.pitch + s, -0.3, 0.9); cam.pendPitch -= s; if (Math.abs(cam.pendPitch) < 1e-4) cam.pendPitch = 0; }
      if (Math.abs(cam.yawV) > 0.01) cam.heading += cam.yawV * dt;
      if (Math.abs(cam.pitchV) > 0.01) cam.pitch = clamp(cam.pitch + cam.pitchV * dt, -0.3, 0.9);
    }
  }
  // Driving: the camera settles in behind the car, as a driving camera should.
  if (driving && isFollow() && !(Math.abs(cam.yawV) > 0.01 || cam.pendYaw)) cam.heading = angleLerp(cam.heading, koda.yaw, Math.min(1, dt * 2.2));
  // The point the arm hangs from. Up and down follows him gently, so a jump or a kerb doesn't jolt it.
  if (cam.view === 4 && !window.GILL_NOCAM) return firstPerson(dt, snap);
  const sh = cam.view === 3, top = cam.view === 2;
  const pyWant = koda.pos.y + (sh ? 1.55 : 1.45);
  cam.py = snap || cam.py === undefined ? pyWant : cam.py + (pyWant - cam.py) * Math.min(1, dt * 7);
  PIVOT.set(koda.pos.x, cam.py, koda.pos.z);
  let heading, pitch, len;
  if (top) { heading = Math.PI; pitch = 1.56; len = 52 * cam.zoom; }
  else if (isFollow()) {
    heading = cam.heading;
    pitch = clamp((sh ? 0.1 : 0.2) + cam.pitch + (state === "build" ? 0.42 : 0), -0.3, 1.3);
    len = (sh ? 1.9 : 4.8) * cam.zoom * (driving ? 1.8 : 1) * (state === "build" ? 1.35 : 1);
  } else {
    // Distance: the three-quarter view from above and behind, at one fixed angle.
    heading = Math.PI; pitch = Math.atan2(CAM_OFFSET.y, CAM_OFFSET.z); len = CAM_OFFSET.length() * cam.zoom * (driving ? 1.3 : 1);
  }
  // Driving (any view but first person): the camera always sits behind the whole car, never inside it.
  { const dc = typeof GILL_CARS !== "undefined" && GILL_CARS.driving; if (dc && !top) len = Math.max(len, dc.kind.len * 0.75 + 3.2); }
  // Getting in or out of a car, or switching view: the arm eases to its new length, no jump.
  cam.lenS = snap || cam.lenS === undefined ? len : cam.lenS + (len - cam.lenS) * Math.min(1, dt * 3);
  len = cam.lenS;
  const setArm = p => { ARM.set(-Math.sin(heading) * Math.cos(p), Math.sin(p), -Math.cos(heading) * Math.cos(p)); if (top) ARM.set(0, 1, 0.008).normalize(); };
  // Shoulder view: the arm hangs from just over his right shoulder.
  if (sh) { CAM_RIGHT.set(-Math.cos(heading), 0, Math.sin(heading)); PIVOT.addScaledVector(CAM_RIGHT, 0.55); }
  // A wall or a container right behind him: rather than squeezing in until he's out of the
  // picture, the camera rises and looks down over it, so he always stays in view.
  let lift = 0;
  if (!top && isFollow() && !sh) {
    setArm(pitch); const f0 = armFree(PIVOT, ARM, len);
    if (f0 < len * 0.6) for (const l of [0.35, 0.7, 1.0]) { const p2 = Math.min(1.35, pitch + l); setArm(p2); if (armFree(PIVOT, ARM, len) > Math.max(f0 + 0.6, len * 0.6)) { lift = p2 - pitch; break; } }
  }
  cam.liftS = snap || cam.liftS === undefined ? lift : cam.liftS + (lift - cam.liftS) * Math.min(1, dt * 3);
  setArm(pitch + cam.liftS);
  // Still boxed in (his back to a wall): the camera swings round, the shortest way, to where it has
  // room, unless the player is turning it themselves.
  if (!top && isFollow() && !snap && Math.abs(cam.yawV) < 0.01 && !cam.pendYaw && armFree(PIVOT, ARM, len) < Math.min(len * 0.5, 1.8)) {
    let best = 0, bestF = armFree(PIVOT, ARM, len);
    for (const o of [0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI]) {
      const h = heading + o, p2 = pitch + cam.liftS;
      ARM.set(-Math.sin(h) * Math.cos(p2), Math.sin(p2), -Math.cos(h) * Math.cos(p2));
      const f = armFree(PIVOT, ARM, len); if (f > bestF + 0.8) { best = o; bestF = f; if (f > len * 0.8) break; }
    }
    if (best) { const step = best * Math.min(1, dt * 2.2); cam.heading += step; heading += step; }
    setArm(pitch + cam.liftS);
  }
  const free = top ? len : armFree(PIVOT, ARM, len);
  // Shorter quickly when something comes in the way (never through it); back out smoothly once it's gone.
  if (snap) cam.arm = free;
  else if (free < cam.arm) cam.arm = Math.min(free + 0.25, cam.arm + (free - cam.arm) * Math.min(1, dt * 14));
  else cam.arm += (free - cam.arm) * Math.min(1, dt * 2.2);
  cam.pull = cam.arm / Math.max(0.01, len);
  // Never so close that he leaves the picture: when a wall is right behind him the camera holds
  // its distance and the wall between turns see-through instead (updateOcclusion).
  const minArm = top || !isFollow() ? 0 : sh ? 1.3 : Math.min(2.4, len);
  cam.forced = cam.arm < minArm - 0.05;
  camera.position.copy(PIVOT).addScaledVector(ARM, Math.max(cam.arm, minArm));
  { const nr = cam.arm < 2.5 ? 0.1 : 0.5; if (camera.near !== nr) { camera.near = nr; camera.updateProjectionMatrix(); } }
  const fov = top ? 17 : sh ? 50 : 45; if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  // Always looking at the same spot on him, so the picture holds still while he moves.
  camera.lookAt(PIVOT.x - (top ? 0 : 0), PIVOT.y - (isFollow() ? 0 : 0.6), PIVOT.z);
  // So close he'd fill the screen: let the camera see through him.
  { const hide = cam.arm < 0.45 && !top;
    if (hide && koda.root.visible) { koda.root.visible = false; cam.hidK = true; }
    else if (!hide && cam.hidK) { koda.root.visible = true; cam.hidK = false; } }
  if (top) { scene.fog.near = Math.max(scene.fog.near, 52 * cam.zoom + 15); scene.fog.far = Math.max(scene.fog.far, 52 * cam.zoom + 90); }
  if (themeState.roll) camera.rotation.z += themeState.roll;
  if (shake > 0) { shake = Math.max(0, shake - dt); camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake * 0.6; }
  // From the top he gets a ring on the ground, so he's easy to find on any surface.
  if (!kodaRing) { kodaRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 40), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })); kodaRing.rotation.x = -Math.PI / 2; kodaRing.renderOrder = 2; scene.add(kodaRing); }
  kodaRing.visible = top && state !== "title";
  if (kodaRing.visible) { kodaRing.position.set(koda.pos.x, koda.pos.y + 0.12, koda.pos.z); kodaRing.material.depthTest = false; kodaRing.renderOrder = 20; }   // drawn over the road too
  sun.position.set(koda.pos.x + DAY.dir.x * 3, koda.pos.y + DAY.dir.y * 3, koda.pos.z + DAY.dir.z * 3);
  sun.target.position.set(koda.pos.x, terrainAt(koda.pos.x, koda.pos.z), koda.pos.z);
}

/* ---------- debug readout (?debug=1) ---------- */
const debugOn = /[?&]debug=1/.test(location.search);
const dbgEl = debugOn ? Object.assign(document.body.appendChild(document.createElement("div")), { style: "position:fixed;left:8px;bottom:8px;z-index:50;font:600 12px monospace;color:#7fe39a;background:rgba(20,15,36,.86);padding:6px 8px;border-radius:6px;pointer-events:none" }) : null;
const dbg = { t: 0, n: 0, worst: 0 };
function drawDebug(real) {
  dbg.t += real; dbg.n++; dbg.worst = Math.max(dbg.worst, real);
  if (dbg.t >= 1) {
    dbgEl.textContent = `${dbg.n} fps · worst ${Math.round(dbg.worst * 1000)} ms · ${innerWidth}x${innerHeight} @${renderer.getPixelRatio().toFixed(2)} · ${renderer.info.render.calls} draws`;
    dbg.t = 0; dbg.n = 0; dbg.worst = 0;
  }
}

/* ---------- the loop ---------- */
let lastT = performance.now(), mmT = 0;
let phoneFrameT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  // Phones draw 30 frames a second, not 60: the game plays the same and the phone stays cooler.
  if (phone) { if (now - phoneFrameT < 31) return; phoneFrameT = now; }
  const real = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  pollPad();
  if (debugOn) drawDebug(real);
  if (state === "play" && koda && mission && !window.GILL_HOLD) {
    if (real > 0.05) { tick(real / 2, now); tick(real / 2, now); } else tick(real, now);
  } else if (state === "build" && koda) {
    updateBuild(real);
  } else if (koda && shown("style")) {
    koda.update(real);   // standing for the style panel, not frozen mid-step
  } else if (koda && (state === "card" || state === "score")) {
    koda.update(real); if (zora) zora.update(real);
  }
  if (state === "play" || state === "build") updateCoop(real);
  if ((frame.n = (frame.n || 0) + 1) % 30 === 0) { showHudBuild(); showRoomButtons(); }
  if (state === "build") { updateSway(now); updateAmbient(real); updateFlyers(real); updateHorses(real); }
  if ((state === "play" || state === "build") && koda) updatePeople(real);
  if (state === "play") updateFoeBars();
  // A bad number anywhere (a divide by zero) would leave Koda or the camera nowhere, and the screen
  // shows only sky. Catch it and put them back where they last stood.
  if (koda && (!isFinite(koda.pos.x) || !isFinite(koda.pos.y) || !isFinite(koda.pos.z))) { koda.pos.copy(lastSafe); air = null; if (koda.pos.y !== koda.pos.y) koda.pos.y = groundAt(koda.pos.x, koda.pos.z); updateCamera(0, true); }
  if (koda && (!isFinite(camera.position.x) || !isFinite(camera.position.y) || !isFinite(camera.position.z))) { cam.pull = undefined; cam.py = undefined; updateCamera(0, true); }
  skyTick(real); carsTick(real); adsTick(); jetTick(real); streetTick(real);
  if (state === "cine") cineTick(real);
  if (typeof styleOffset === "function") styleOffset();
  if (!window.GILL_NORENDER) renderer.render(scene, camera);
  if (FILM) filmTick();
}
// Time left on the song. Red for the last 20 seconds.
function drawClock() {
  const el = $("timer");
  // How long you've been at it. There's no time limit: the song loops until it's complete.
  const t = Math.floor(mission.t);
  el.textContent = Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
  el.classList.remove("low");
}
// Indoors, the building he is in turns see-through so he and the camera can see the room.
let insideB = null;
function updateInside() {
  let now = null;
  if (koda) for (const b of nearBlocks(koda.pos.x, koda.pos.z, 0.5)) if (b.interior && koda.pos.x > b.minX && koda.pos.x < b.maxX && koda.pos.z > b.minZ && koda.pos.z < b.maxZ) { now = b; break; }
  if (now === insideB) return;
  const see = (b, on) => { if (b) for (const m of b.mats || []) { m.transparent = on; m.opacity = on ? 0.15 : 1; m.depthWrite = !on; m.needsUpdate = true; } };
  see(insideB, false); see(now, true); insideB = now;
  // Indoors the camera comes down behind him (Close view); outside again, back to the view he had.
  // Indoors the camera swings straight round behind him in the Shoulder view, so the room is in front
  // of you at once; outside again, back to the view he had.
  if (now) { if (updateInside.was == null) updateInside.was = cam.view; if (cam.view !== 1 && cam.view !== 4) cam.view = 3; cam.heading = koda.yaw; cam.pendYaw = 0; cam.pitch = 0; const b = $("btnView"); if (b) b.textContent = VIEWS[cam.view]; }
  else if (!now && updateInside.was != null) { cam.view = updateInside.was; updateInside.was = null; if (!isFollow()) cam.heading = Math.PI; const b = $("btnView"); if (b) b.textContent = VIEWS[cam.view]; }
  if (now) popText("INSIDE");
  if (typeof warpFx === "function" && koda) warpFx(koda.pos.x, koda.pos.y, koda.pos.z);
}
function tick(dt, now) {
  lifeTick(dt);
  updateInside();
  for (const m of CLUE_MADE) if (m.clueMesh) m.clueMesh.visible = B.on;
  if (!(tick.cullT > now - 250)) {
    tick.cullT = now;
    const cx = camera.position.x, cz = camera.position.z, r = (scene.fog ? scene.fog.far : 110) + (phone ? 15 : 40);
    for (const m of FAR_CULL) m.visible = (m.position.x - cx) ** 2 + (m.position.z - cz) ** 2 < r * r;
  }
  if (hitStop > 0) { hitStop -= dt; updateSparks(dt); updateCamera(dt); return; }
  mission.t += dt;
  runTimers(dt);
  updateBeat();
  updateDayNight(dt);
  if (mission.def.theme) applyTheme(mission.def.theme, dt);
  updateFloats(mission.t);
  updateBoost(dt);
  updateKoda(dt);
  updateDrones(dt, now);
  updateGhost(dt);
  updateAwnings();
  updateEnemies(dt);
  updateFightMarks(now);
  updateSparks(dt);
  updateNpcs(dt);
  updateQuads(dt, now);
  updateZora(dt);
  settleCrowd();
  updateOcclusion();
  updateGuide(now, dt);
  updateMarker();
  if ((mmT -= dt) <= 0) { drawMinimap(); mmT = 0.1; }
  drawRadar(dt);
  if (toastT > 0 && (toastT -= dt) <= 0) $("toast").classList.remove("show");
  if (tipT > 0 && (tipT -= dt) <= 0) nextTip();
  drawClock();
  updateCamera(dt);
}

/* ---------- screens ---------- */
function pause() { if (state !== "play") return; state = "paused"; $("marker").classList.add("hidden"); $("pause").classList.remove("hidden"); if (music.ac) music.ac.suspend(); mapCentreOnKoda(); renderTravel(); drawBigMap(); }
function resume() { $("pause").classList.add("hidden"); state = "play"; lastT = performance.now(); if (music.ac) music.ac.resume(); }
$("pauseBtn").addEventListener("click", pause);
$("resumeBtn").addEventListener("click", resume);
$("muteBtn").addEventListener("click", () => { setMuted(!music.muted); $("muteBtn").textContent = "Music: " + (music.muted ? "off" : "on"); });
$("quitBtn").addEventListener("click", () => { $("pause").classList.add("hidden"); toTitle(); });

/* Title backdrop: Koda's moves, one after another, each slowly zooming in and fading through. */
const SHOW = ["flying_kick", "takedown", "spin_kick", "power_slide", "ground_pound", "wall_kick", "heavy_smash", "air_dash", "storm_shield", "triple_jump", "long_boost", "record_magnet"];
const show = { i: 0, timer: 0 };
function titleShowStep() {
  const box = $("titleShow");
  if (!box || $("title").classList.contains("hidden")) { show.timer = 0; return; }
  const img = new Image();
  img.alt = ""; img.decoding = "async";
  img.src = "../run/assets/cards/" + SHOW[show.i++ % SHOW.length] + ".webp";
  box.appendChild(img);
  while (box.children.length > 2) box.firstChild.remove();
  show.timer = setTimeout(titleShowStep, 8000);
}
function titleShowStart() { if (!show.timer) titleShowStep(); }
function showBuildBtn() {
  const b = $("buildBtn");
  if (canBuild || (typeof coop !== "undefined" && coop.ch) || (typeof myWorld !== "undefined" && myWorld)) { b.classList.remove("hidden"); b.disabled = false; b.textContent = coop && coop.ch ? "Build together" : myWorld ? "Build my world" : "Build the city"; return; }
  const why = /[?&]build=1/.test(location.search) && buildWhyNot;
  b.classList.toggle("hidden", !why); b.disabled = true; if (why) b.textContent = buildWhyNot;
}
function toTitle() {
  state = "title";
  if (myWorld) leaveWorld();
  stopMusic();
  $("hud").classList.add("hidden"); $("touch").classList.add("hidden"); $("score").classList.add("hidden");
  $("title").classList.remove("hidden");
  titleShowStart();
  showBuildBtn();
  const next = save.unlocked;
  $("playBtn").textContent = next > 0 ? `Continue: Mission ${next + 1}` : "Play";
  $("missionList").innerHTML = S.missions.map((m, i) => {
    const b = save.best[i];
    const open = i <= save.unlocked;
    return `<button class="mission${open ? "" : " locked"}" data-i="${i}" ${open ? "" : "disabled"}><span>${i + 1}</span><b>${m.song}</b><em>${b ? b.grade : open ? "" : "locked"}</em></button>`;
  }).join("");
  $("missionList").querySelectorAll("button.mission:not(.locked)").forEach(btn => btn.addEventListener("click", () => begin(+btn.dataset.i)));
}
// On phones the game takes the whole screen and turns sideways, so you see more of the city.
function goLandscape(force) {
  if (!phone) return;
  // Already sideways (the phone turned itself): leave the screen alone, so nothing turns twice.
  if (!force && window.matchMedia && matchMedia("(orientation: landscape)").matches) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  const lock = () => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape").catch(() => {}); } catch (e) { /* not supported */ } };
  if (req && !document.fullscreenElement) { try { const r = req.call(el); if (r && r.then) r.then(lock).catch(() => {}); else lock(); } catch (e) { /* not allowed */ } }
  else lock();
}
// Upright, "Play sideways" goes full screen and turns the game, even with the phone's
// auto-rotate switched off.
if ($("turnBtn")) {
  $("turnBtn").addEventListener("click", () => goLandscape(true));
  if (!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) $("turnBtn").style.display = "none";
}
// Held upright, the game pauses behind the "turn your phone" card.
if (phone && window.matchMedia) { const mq = matchMedia("(orientation: portrait)"); const onTurn = () => { const ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) return; /* the keyboard coming up isn't turning the phone */ if (mq.matches && !(window.GILL_TURN && window.GILL_TURN.on)) pause(); }; mq.addEventListener ? mq.addEventListener("change", onTurn) : mq.addListener(onTurn); }
// No pinch or double-tap zoom anywhere in the game.
for (const ev of ["gesturestart", "gesturechange", "dblclick"]) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener("touchmove", e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0;
document.addEventListener("touchend", e => { const t = performance.now(); if (t - lastTouchEnd < 320 && !e.target.closest(".screen")) e.preventDefault(); lastTouchEnd = t; }, { passive: false });
function begin(i) {
  audioCtx();               // sound has to start from a tap
  goLandscape();
  $("title").classList.add("hidden");
  $("hud").classList.remove("hidden");
  if (phone) $("touch").classList.remove("hidden");
  state = "play";
  startMission(i);
}
$("playBtn").addEventListener("click", () => begin(save.unlocked));
// Free roam: the whole city, no mission. Walk, explore, light prayer points, meet people, build with a room.
function startFreeRoam() {
  audioCtx(); goLandscape();
  $("title").classList.add("hidden"); $("hud").classList.remove("hidden");
  if (phone) $("touch").classList.remove("hidden");
  clearMission();
  mission = { index: -1, def: { song: "Free roam", quadrants: [], free: true }, t: 0, limit: 1e9, quads: [], stats: { kos: 0, takedowns: 0, seenCount: 0, hurt: 0, onBeat: 0 }, order: [], finished: false };
  health = 5; drawHearts(); drawMixer();
  lunge = null; air = null; attackLock = 0; invuln = 0; comboStep = 0; race = null; currentQuad = null; koda.sinking = null; koda.pushing = null;
  if (!koda.parent) scene.add(koda.root);
  const q0 = S.quadrants[0], c = zoneCenter(q0), spot = GG ? freeSpot(GG.spawns.start.x, GG.spawns.start.z) : freeSpot(c.x, c.y + q0.d / 2 - 6);   // new players start at Ghost House HQ
  koda.pos.set(spot.x, groundAt(spot.x, spot.z), spot.z); koda.face(Math.PI, 1); koda.play("idle");
  lastSafe.copy(koda.pos);
  applyTheme(null, 0, true);
  DAY.hour = 16; updateDayNight(0);
  state = "play";
  updateCamera(0, true);
  refreshObjective();
  loadInv(); drawInventory();
  wakePlacedEnforcers();
  spawnRoadRiders();
  showRoomButtons(); showHudBuild();
  toast("Free roam. The city is yours. Hold ACTION by trees, rocks and sand to gather.", 3.5);
  setTimeout(roamRadio, 3600);
  lifeStart();
}
$("roamBtn").addEventListener("click", startFreeRoam);
$("btnView").addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); cycleView(); });
// In free roam: a Build button when this player can build here (their world, a room, or an admin).
$("btnBuildHud").addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); if (state === "play" && mission && mission.def.free) startBuild(); });
// On a phone, building needs a controller: without one the build buttons stay out of the way,
// and they appear the moment a controller connects.
const padConnected = () => { try { return [...(navigator.getGamepads ? navigator.getGamepads() : [])].some(g => g && g.connected); } catch (e) { return false; } };
const buildOK = () => !phone || padConnected();
function showHudBuild() { $("btnBuildHud").classList.toggle("hidden", !(state === "play" && mission && mission.def.free) || !buildOK()); }
function showBuildChoices() {
  const ok = buildOK();
  document.body.classList.toggle("no-build", !ok);
  showHudBuild();
}
addEventListener("gamepadconnected", showBuildChoices); addEventListener("gamepaddisconnected", showBuildChoices);

/* ---------- the city's own pieces, and build mode ----------
   Pieces placed in build mode are kept on Feelz Machine (table gill_world_pieces) and
   built into everyone's city when the game loads. Only Feelz Machine admins can build.

   Build mode: walk around as Koda. A see-through copy of the chosen piece sits a few
   metres in front of him, on the ground. Turn it, drop it, or pick up the piece it's
   touching. Pieces snap to half-metre steps and quarter turns. */
const ONLINE = (() => {
  // Any real web address (feelzmachine.com, www., previews). Only a copy on this computer stays offline.
  const local = !/^https?:$/.test(location.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (local || !window.supabase || !window.supabase.createClient) return null;
  return window.supabase.createClient("https://bycdnwenbjusxpowojdb.supabase.co",
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ5Y2Rud2VuYmp1c3hwb3dvamRiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk1MjIzOTYsImV4cCI6MjA4NTA5ODM5Nn0.ixUISqTydgNOKJn9w_p7po15mG9kE25yL0HbHprRHj4",
    { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
})();
let canBuild = false;
let buildWhyNot = "";
async function checkBuilder() {
  if (/[?&]build=1/.test(location.search) && !ONLINE) return (canBuild = true);   // trying it out offline: nothing is saved
  if (!ONLINE) return false;
  try {
    const { data: s } = await ONLINE.auth.getSession();
    if (!s || !s.session) { buildWhyNot = `Sign in to Feelz Machine at ${location.host} in this browser, then reload.`; return false; }
    const { data } = await ONLINE.rpc("is_platform_admin");
    canBuild = data === true;
    if (!canBuild) buildWhyNot = "This Feelz Machine account isn't an admin, so it can't build.";
  } catch (e) { canBuild = false; buildWhyNot = "Couldn't reach Feelz Machine to check."; }
  return canBuild;
}

const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7a736b, roughness: 1, flatShading: true });
const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 });
const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f6a34, roughness: 0.9, flatShading: true });
const palmMat = new THREE.MeshStandardMaterial({ color: 0x5b8a3a, roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
const wallMat = new THREE.MeshStandardMaterial({ color: 0x8a8279, roughness: 0.95 });
const fenceMat = new THREE.MeshStandardMaterial({ color: 0x3b3a40, metalness: 0.5, roughness: 0.5 });
const stepMat = new THREE.MeshStandardMaterial({ color: 0x8d8a86, roughness: 0.9 });
const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1f, metalness: 0.6, roughness: 0.4 });

// Everything you can place. w, d, h in metres.
const ENFORCER_NAMES = { sentinel: "Sentinel", guard: "Guard", "street-warden": "Street warden", hunter: "Hunter", handler: "Handler", gilded: "Gilded" };
// Real-life sizes for the rebuilt city's buildings in the builder (metres: footprint and height).
const BUILD_SIZE = { firestation: { w: 16, h: 8 }, safetystation: { w: 12, h: 6 }, library: { w: 16, h: 8 }, apartments: { w: 14, h: 16 }, shopstrip: { w: 20, h: 5 }, hospital: { w: 22, h: 12 }, watertower: { w: 8, h: 16 }, studio: { w: 12, h: 6 }, radiostation: { w: 10, h: 10 }, gym: { w: 14, h: 7 }, phoneshop: { w: 6, h: 3.2 }, shisanyama: { w: 14, h: 5 }, churchhall: { w: 13, h: 8.5 }, hostelblock: { w: 22, h: 7 }, mall: { w: 30, h: 12 }, rankbig: { w: 22, h: 5.5 }, ranksmall: { w: 12, h: 4 }, shebeen: { w: 11, h: 4.6 }, tuckshop: { w: 6, h: 3.5 }, barbershop: { w: 7, h: 3.4 }, wendy: { w: 5, h: 2.9 }, rdp2: { w: 9, h: 6.8 }, clinic: { w: 15, h: 5.2 }, school: { w: 20, h: 5.6 }, hall: { w: 14, h: 7 }, carwash: { w: 13, h: 5 }, office: { w: 16, h: 42 }, trainstation: { w: 24, h: 8.5 }, matchbox: { w: 11, h: 5.5 }, rdp: { w: 10, h: 5 }, spaza: { w: 7, h: 3.4 }, flats: { w: 14, h: 13 }, townhouse: { w: 13, h: 8 }, cafe: { w: 11, h: 9 }, church: { w: 12, h: 11 }, taxirank: { w: 18, h: 4.5 }, filling: { w: 20, h: 6 }, warehouse: { w: 18, h: 14 }, tuscan: { w: 18, h: 12 }, "lc-flats": { w: 14, h: 10.5 }, "lc-tavern": { w: 10, h: 7.5 }, "lc-hostel": { w: 20, h: 7.5 }, "lc-rows": { w: 22, h: 7 }, "mc-apt5": { w: 13, h: 17 }, "mc-deco": { w: 15, h: 21 } };
// Townsfolk with a job, for the People pieces.
const ROLES = {
  vendor: { name: "Vendor", lines: ["Fresh vetkoek! Two for R5.", "Mangoes, sweet ones, come see.", "Airtime, sweets, cooldrink. What you need?"] },
  realtor: { name: "Estate agent", lines: ["Looking for a place? There's a lovely RDP on this street.", "Every player gets a starter house. Ask me where yours is.", "This block's going up in value, trust me."] },
  barber: { name: "Barber", lines: ["Chiskop or a fade? Sit down, sit down.", "Best cuts in the township, ask anyone."] },
  mechanic: { name: "Mechanic", lines: ["That hover-taxi's making a funny noise again.", "Bring me scrap metal, I'll make it worth your while."] },
  marshal: { name: "Taxi marshal", lines: ["Town, town, town! Full in two minutes.", "Queue here for the hover-taxi."] },
  musician: { name: "Street musician", lines: ["This one's for Zora.", "Drop a coin if it moves you."] },
  elder: { name: "Elder", lines: ["Before the Veil fell, this whole street sang.", "Good intentions last longest, my child."] },
  guard: { name: "Security guard", lines: ["Move along, nothing to see.", "I keep this block safe. Mostly."] }
};
const PIECES = [
  ...BUILDINGS.map(m => { const s = BUILD_SIZE[m] || { w: 20, h: 16 }; return { kind: "building", model: m, name: { firestation: "Fire station", safetystation: "Safety station", library: "Library", apartments: "Apartments", shopstrip: "Shopping strip", hospital: "Hospital", watertower: "Water tower", studio: "Music studio", radiostation: "Radio station", gym: "Boxing gym", phoneshop: "Phone shop", shisanyama: "Shisanyama", churchhall: "Church hall", hostelblock: "Hostel block", mall: "Mall entrance", rankbig: "Taxi rank", ranksmall: "Small taxi rank", shebeen: "Shebeen", tuckshop: "Tuckshop", barbershop: "Container barber", wendy: "Wendy house", rdp2: "Double storey RDP", clinic: "Clinic", school: "School", hall: "Community hall", carwash: "Car wash", office: "Office tower", trainstation: "Train station", tenement: "Tenement", hostel: "Hostel", "kodas-building": "Koda's building", matchbox: "Matchbox house", rdp: "RDP house", spaza: "Spaza shop", flats: "Block of flats", townhouse: "Townhouse", cafe: "Corner cafe", church: "Church", taxirank: "Taxi rank", filling: "Filling station", warehouse: "Brick warehouse", tuscan: "Tuscan villa", "lc-flats": "Face brick flats", "lc-tavern": "Corner tavern", "lc-hostel": "Hostel block", "lc-rows": "Row houses", "mc-apt5": "Apartment block", "mc-deco": "Art deco block" }[m] || m.toUpperCase(), cat: "Buildings", w: s.w, d: s.d || s.w, h: s.h }; }),
  { kind: "clue", name: "Clue spot", cat: "Story", w: 1, d: 1, h: 1.2 },
  { kind: "crate", name: "Crate", cat: "Cover", w: 1.1, d: 1.1, h: 0.95, prop: "crate" },
  { kind: "stack", name: "Crate stack", cat: "Cover", w: 1.2, d: 1.2, h: 2, prop: "stack" },
  { kind: "bin", name: "Bin", cat: "Cover", w: 0.7, d: 0.7, h: 1, prop: "bin" },
  { kind: "dumpster", name: "Dumpster", cat: "Cover", w: 2.2, d: 1.3, h: 1.5, prop: "dumpster" },
  { kind: "barrier", name: "Barrier", cat: "Cover", w: 2.6, d: 0.6, h: 0.85, prop: "barrier" },
  { kind: "bench", name: "Bench", cat: "Cover", w: 2, d: 0.7, h: 0.6, prop: "bench" },
  { kind: "wall", name: "Wall", cat: "Cover", w: 6, d: 0.5, h: 2.4 },
  { kind: "fence", name: "Fence", cat: "Cover", w: 6, d: 0.2, h: 1.8 },
  { kind: "stairs", name: "Stairs", cat: "Climb", w: 3, d: 6, h: 3 },
  { kind: "stairs", name: "Tall stairs", cat: "Climb", w: 3, d: 10, h: 6 },
  { kind: "platform", name: "Platform", cat: "Climb", w: 6, d: 6, h: 3 },
  { kind: "platform", name: "Ledge", cat: "Climb", w: 4, d: 2, h: 1.5 },
  { kind: "awning", name: "Awning", cat: "Climb", w: 4.5, d: 3.2, h: 3 },
  { kind: "rubble", name: "Rubble", cat: "Cover", w: 3, d: 3, h: 1.2 },
  { kind: "tree", name: "Tree", cat: "Nature", w: 1, d: 1, h: 7 },
  { kind: "palm", name: "Palm", cat: "Nature", w: 1, d: 1, h: 8 },
  { kind: "bush", name: "Bush", cat: "Nature", w: 2, d: 2, h: 1.3 },
  { kind: "rock", name: "Rock", cat: "Nature", w: 3, d: 2.5, h: 1.8 },
  { kind: "boulder", name: "Boulder", cat: "Nature", w: 6, d: 5, h: 4 },
  { kind: "lamp", name: "Street lamp", cat: "Nature", w: 0.4, d: 0.4, h: 4.4 },
  // Blocks: one metre cubes that stack, Minecraft style. Tiles: ground to lay down.
  { kind: "block", name: "Wood", cat: "Blocks", w: 1, d: 1, h: 1, mat: "wood", cost: { wood: 1 } },
  { kind: "block", name: "Stone", cat: "Blocks", w: 1, d: 1, h: 1, mat: "stone", cost: { stone: 1 } },
  { kind: "block", name: "Brick", cat: "Blocks", w: 1, d: 1, h: 1, mat: "brick", cost: { stone: 1, sand: 1 } },
  { kind: "block", name: "Sandstone", cat: "Blocks", w: 1, d: 1, h: 1, mat: "sandstone", cost: { sand: 2 } },
  { kind: "block", name: "Glass", cat: "Blocks", w: 1, d: 1, h: 1, mat: "glass", cost: { sand: 3 } },
  { kind: "block", name: "Leaves", cat: "Blocks", w: 1, d: 1, h: 1, mat: "leaves", cost: { wood: 1 } },
  { kind: "tile", name: "Grass", cat: "Ground", w: 2, d: 2, h: 0.12, mat: "grass", cost: { wood: 1 } },
  { kind: "tile", name: "Sand", cat: "Ground", w: 2, d: 2, h: 0.12, mat: "sand", cost: { sand: 1 } },
  { kind: "tile", name: "Paving", cat: "Ground", w: 2, d: 2, h: 0.12, mat: "stone", cost: { stone: 1 } },
  { kind: "tile", name: "Glass road", cat: "Ground", w: 2, d: 2, h: 0.12, mat: "glassroad", cost: { sand: 2 } },
  { kind: "tile", name: "Water", cat: "Ground", w: 2, d: 2, h: 0.12, mat: "water", cost: { stone: 1 } },
  // Roads: six-metre tiles that snap end to end. Turn the lined one to change its direction.
  { kind: "tile", name: "Road", cat: "Roads", w: 6, d: 6, h: 0.05, mat: "road", grid: 6, cost: { stone: 2 } },
  { kind: "tile", name: "Plain road", cat: "Roads", w: 6, d: 6, h: 0.05, mat: "tar", grid: 6, cost: { stone: 2 } },
  { kind: "tile", name: "Crossing", cat: "Roads", w: 6, d: 6, h: 0.05, mat: "zebra", grid: 6, cost: { stone: 2 } },
  { kind: "tile", name: "Pavement", cat: "Roads", w: 2, d: 2, h: 0.14, mat: "pavement", cost: { stone: 1 } },
  // The F.I.L.L. kit: real stonework, doors, windows and roofs that snap together.
  { kind: "kit", model: "k-corner", name: "Cut stone", cat: "Walls", w: 1, d: 1, h: 1, grid: 1, stack: true, cost: { stone: 2 } },
  { kind: "kit", model: "k-wall", name: "Stone wall", cat: "Walls", w: 2, d: 1, h: 1.2, grid: 1, stack: true, cost: { stone: 3 } },
  { kind: "kit", model: "k-pillar", name: "Pillar", cat: "Walls", w: 0.5, d: 0.5, h: 3, grid: 0.5, stack: true, cost: { stone: 2 } },
  { kind: "kit", model: "k-win-closed", name: "Blue door", cat: "Walls", w: 1.4, d: 0.5, h: 2.4, grid: 0.5, stack: true, pass: true, cost: { wood: 2, metal: 1 } },
  { kind: "kit", model: "k-win-half", name: "Wooden door", cat: "Walls", w: 1.2, d: 0.5, h: 2.3, grid: 0.5, stack: true, pass: true, cost: { wood: 2 } },
  { kind: "kit", model: "k-win-open", name: "Arched window", cat: "Walls", w: 1.6, d: 0.6, h: 2.2, grid: 0.5, stack: true, cost: { stone: 2, wood: 1 } },
  { kind: "kit", model: "k-roof-flat", name: "Tin roof", cat: "Walls", w: 3, d: 3, h: 0.3, grid: 1, stack: true, walk: true, cost: { metal: 2 } },
  { kind: "kit", model: "k-roof-gentle", name: "Lean-to roof", cat: "Walls", w: 3, d: 3, h: 2.2, grid: 1, stack: true, cost: { wood: 3 } },
  { kind: "kit", model: "k-roof-steep", name: "Sloped tin roof", cat: "Walls", w: 3, d: 3, h: 1.5, grid: 1, stack: true, cost: { metal: 3 } },
  { kind: "kit", model: "k-walkway", name: "Plank walkway", cat: "Climb", w: 4, d: 2, h: 0.4, grid: 1, stack: true, walk: true, cost: { wood: 2 } },
  { kind: "kit", model: "k-switchback", name: "Metal stairs", cat: "Climb", w: 6, d: 6, h: 6, grid: 1, walk: true, cost: { metal: 6 } },
  { kind: "kit", model: "k-lift", name: "Lift cage", cat: "Climb", w: 3, d: 3, h: 3, grid: 1, walk: true, cost: { metal: 4 } },
  { kind: "kit", model: "climbtower", name: "Climbing tower", cat: "Climb", w: 4, d: 4, h: 16, grid: 1, walk: true, cost: { metal: 10, stone: 6 } },
  { kind: "kit", model: "k-washpost", name: "Post", cat: "Market", w: 0.5, d: 0.5, h: 2.5, grid: 0.5, cost: { wood: 1 } },
  { kind: "kit", model: "stall", name: "Food stall", cat: "Market", w: 4.2, d: 3.2, h: 3.2, grid: 0.5, cost: { wood: 4 } },
  { kind: "kit", model: "booth", name: "Kiosk", cat: "Market", w: 2.4, d: 2, h: 3, grid: 0.5, cost: { metal: 3 } },
  { kind: "kit", model: "billboard", name: "Billboard", cat: "Market", w: 10, d: 1.2, h: 10, grid: 0.5, cost: { metal: 4, wood: 2 } },
  { kind: "kit", model: "handcart", name: "Hand cart", cat: "Market", w: 2.4, d: 1.4, h: 1.2, grid: 0.5, walk: true, low: true, cost: { wood: 2 } },
  { kind: "kit", model: "container", name: "Container", cat: "Industrial", w: 6, d: 2.5, h: 2.6, grid: 0.5, stack: true, walk: true, cost: { metal: 6 } },
  { kind: "kit", model: "generator", name: "Generator", cat: "Industrial", w: 2.4, d: 1.6, h: 1.8, grid: 0.5, walk: true, cost: { metal: 4 } },
  { kind: "kit", model: "conveyor", name: "Conveyor", cat: "Industrial", w: 4, d: 1.6, h: 1.1, grid: 0.5, walk: true, low: true, cost: { metal: 3 } },
  { kind: "kit", model: "valve", name: "Pipe valve", cat: "Industrial", w: 2, d: 1, h: 2, grid: 0.5, walk: true, cost: { metal: 2 } },
  { kind: "kit", model: "chimney", name: "Steam chimney", cat: "Industrial", w: 1, d: 1, h: 6, grid: 0.5, cost: { metal: 3 } },
  { kind: "kit", model: "vent", name: "Steam vent", cat: "Industrial", w: 2.2, d: 2.2, h: 1.5, grid: 0.5, walk: true, low: true, cost: { metal: 2 } },
  { kind: "kit", model: "turnstile", name: "Turnstile", cat: "Industrial", w: 3, d: 3, h: 1.6, grid: 0.5, cost: { metal: 2 } },
  { kind: "kit", model: "hedge", name: "Planted hedge", cat: "Nature", w: 3, d: 1.4, h: 1.5, grid: 0.5, walk: true, low: true, cost: { wood: 1, stone: 1 } },
  { kind: "kit", model: "fountain", name: "Fountain", cat: "Nature", w: 7, d: 7, h: 3.5, grid: 0.5, walk: true, cost: { stone: 8 } },
  { kind: "kit", model: "firepit", name: "Fire pit", cat: "Nature", w: 6, d: 6, h: 1.4, grid: 0.5, pass: true, cost: { stone: 3, wood: 2 } },
  { kind: "kit", model: "rocks", name: "Rock spire", cat: "Nature", w: 3, d: 2, h: 8, grid: 0.5, cost: { stone: 4 } },
  { kind: "kit", model: "obelisk", name: "Rune obelisk", cat: "Landmarks", w: 1.2, d: 1.2, h: 6, grid: 0.5, cost: { stone: 6 } },
  { kind: "kit", model: "checkpoint", name: "City gate", cat: "Landmarks", w: 10, d: 4, h: 7, grid: 0.5, gate: true, cost: { stone: 10, metal: 6 } },
  { kind: "kit", model: "veilheart", name: "Veil ring", cat: "Landmarks", w: 5, d: 0.8, h: 5, grid: 0.5, pass: true, cost: { glass: 6 } },
  { kind: "kit", model: "commtower", name: "Comm tower", cat: "Landmarks", w: 3, d: 3, h: 16, grid: 0.5, cost: { metal: 10 } },
  // Stores: what a place sells, for credits from Feelz Run. Walk up and press ACTION to shop.
  ...[["general", "General store"], ["wood", "Timber yard"], ["stone", "Quarry"], ["sand", "Sand pit"], ["metal", "Scrap yard"], ["glass", "Glassworks"]].map(([sells, name]) =>
    ({ kind: "store", model: sells === "general" ? "booth" : "stall", sells, name, cat: "Stores", w: sells === "general" ? 2.6 : 4.2, d: sells === "general" ? 2.2 : 3.2, h: 3.2, grid: 0.5 })),
  // Enforcers: stand one where it should patrol. In free roam and your worlds they come alive.
  ...Object.keys(ENEMIES).map(k => ({ kind: "enforcer", model: k, name: ENFORCER_NAMES[k] || k, cat: "Enforcers", w: 1, d: 1, h: 2 })),
  // On horseback: they patrol further and faster, and ride you down.
  ...Object.keys(ENEMIES).filter(k => k !== "gilded").map(k => ({ kind: "enforcer", model: "horse:" + k, name: "Mounted " + (ENFORCER_NAMES[k] || k).toLowerCase(), cat: "Enforcers", w: 1, d: 2.4, h: 2.6 })),
  // Street furniture, Veil wreckage and more, made in Meshy. These keep their own shape (scaled to height).
  { kind: "kit", model: "busstop", name: "Bus shelter", cat: "Street", w: 4, d: 2, h: 3, grid: 0.5, uniform: true, cost: { metal: 3, glass: 2 } },
  { kind: "kit", model: "phonebox", name: "Phone box", cat: "Street", w: 1.2, d: 1.2, h: 2.4, grid: 0.5, uniform: true, cost: { metal: 2, glass: 2 } },
  { kind: "kit", model: "pump", name: "Petrol pump", cat: "Street", w: 1, d: 0.8, h: 2, grid: 0.5, uniform: true, cost: { metal: 3 } },
  { kind: "kit", model: "washline", name: "Washing line", cat: "Street", w: 5, d: 1, h: 2.4, grid: 0.5, uniform: true, pass: true, cost: { wood: 1 } },
  { kind: "kit", model: "streetlight", name: "Street light", cat: "Street", w: 0.5, d: 1.2, h: 6, grid: 0.5, uniform: true, cost: { metal: 2 } },
  { kind: "kit", model: "parkbench", name: "Park bench", cat: "Street", w: 1.8, d: 0.7, h: 0.9, grid: 0.25, uniform: true, cost: { wood: 1, metal: 1 } },
  { kind: "kit", model: "signpost", name: "Street sign", cat: "Street", w: 0.6, d: 0.6, h: 3, grid: 0.25, uniform: true, cost: { metal: 1 } },
  { kind: "kit", model: "atm", name: "ATM", cat: "Street", w: 1, d: 1, h: 2.2, grid: 0.25, uniform: true, cost: { metal: 3 } },
  { kind: "kit", model: "substation", name: "Mini substation", cat: "Street", w: 2, d: 1.4, h: 1.9, grid: 0.5, uniform: true, cost: { metal: 3 } },
  { kind: "kit", model: "tap", name: "Water tap", cat: "Street", w: 1, d: 1, h: 1.2, grid: 0.25, uniform: true, walk: true, cost: { metal: 1, stone: 1 } },
  { kind: "kit", model: "aloe", name: "Aloe planter", cat: "Street", w: 1.2, d: 1.2, h: 1.8, grid: 0.25, uniform: true, cost: { stone: 1 } },
  { kind: "kit", model: "fence2", name: "Concrete fence", cat: "Street", w: 4, d: 0.3, h: 1.9, grid: 0.5, uniform: true, cost: { stone: 3 } },
  { kind: "kit", model: "hawker", name: "Hawker table", cat: "Market", w: 2, d: 1.2, h: 2.3, grid: 0.25, uniform: true, cost: { wood: 1 } },
  { kind: "kit", model: "mieliestand", name: "Mielie stand", cat: "Market", w: 1.6, d: 1, h: 1.1, grid: 0.25, uniform: true, walk: true, cost: { metal: 1 } },
  { kind: "kit", model: "goal", name: "Soccer goal", cat: "Sport", w: 7.3, d: 2, h: 2.4, grid: 0.5, uniform: true, cost: { metal: 3 } },
  { kind: "kit", model: "bleacher", name: "Grandstand", cat: "Sport", w: 6, d: 3.5, h: 2.6, grid: 0.5, uniform: true, cost: { metal: 4 } },
  { kind: "kit", model: "junglegym", name: "Jungle gym", cat: "Sport", w: 3.5, d: 2.5, h: 3, grid: 0.5, uniform: true, cost: { metal: 3, wood: 1 } },
  { kind: "kit", model: "couchset", name: "Lounge set", cat: "Home", w: 3, d: 2.4, h: 1, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "int-kitchen", name: "Kitchen", cat: "Home", w: 2.6, d: 0.7, h: 1, grid: 0.25, uniform: true, cost: { wood: 3, metal: 2 } },
  { kind: "kit", model: "int-bathroom", name: "Bathroom", cat: "Home", w: 2.6, d: 1, h: 2.1, grid: 0.25, uniform: true, cost: { stone: 2, metal: 2 } },
  { kind: "kit", model: "int-bookshelf", name: "Bookshelf", cat: "Home", w: 1.1, d: 0.4, h: 2, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "int-lamp", name: "Floor lamp", cat: "Home", w: 0.5, d: 0.5, h: 1.7, grid: 0.25, uniform: true, cost: { metal: 1 } },
  { kind: "kit", model: "int-plant", name: "House plant", cat: "Home", w: 0.8, d: 0.8, h: 1.3, grid: 0.25, uniform: true, cost: { wood: 1 } },
  { kind: "kit", model: "int-rug", name: "Patterned rug", cat: "Home", w: 2.4, d: 1.6, h: 0.03, grid: 0.25, uniform: true, walk: true, cost: { wood: 1 } },
  { kind: "kit", model: "int-shopcounter", name: "Shop counter", cat: "Market", w: 2, d: 0.8, h: 1.2, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "int-grocershelf", name: "Grocery shelf", cat: "Market", w: 2, d: 0.5, h: 2, grid: 0.25, uniform: true, cost: { wood: 2, metal: 1 } },
  { kind: "kit", model: "int-barcounter", name: "Bar counter", cat: "Market", w: 3, d: 1.2, h: 1.6, grid: 0.25, uniform: true, cost: { wood: 3 } },
  { kind: "kit", model: "int-pooltable", name: "Pool table", cat: "Home", w: 2.4, d: 1.4, h: 0.9, grid: 0.25, uniform: true, cost: { wood: 3 } },
  { kind: "kit", model: "int-arcade", name: "Arcade machine", cat: "Home", w: 0.8, d: 0.8, h: 1.8, grid: 0.25, uniform: true, cost: { metal: 2, glass: 1 } },
  { kind: "kit", model: "int-djbooth", name: "DJ booth", cat: "Home", w: 2, d: 1, h: 1.6, grid: 0.25, uniform: true, cost: { metal: 2, wood: 1 } },
  { kind: "kit", model: "int-studiodesk", name: "Studio desk", cat: "Home", w: 2, d: 1, h: 1.4, grid: 0.25, uniform: true, cost: { wood: 2, glass: 1 } },
  { kind: "kit", model: "mk-board", name: "Market board", cat: "Market", w: 3, d: 2, h: 3, grid: 0.5, uniform: true, cost: { wood: 4 } },
  { kind: "kit", model: "w-log", name: "Fallen log", cat: "Nature", w: 3, d: 0.9, h: 0.8, grid: 0.25, uniform: true, cost: { wood: 1 } },
  { kind: "kit", model: "w-boulders", name: "Boulders", cat: "Nature", w: 2.6, d: 2.2, h: 1.6, grid: 0.25, uniform: true, cost: { stone: 2 } },
  { kind: "kit", model: "w-berrybush", name: "Berry bush", cat: "Nature", w: 1.4, d: 1.4, h: 1.3, grid: 0.25, uniform: true, cost: { wood: 1 } },
  { kind: "kit", model: "w-beehive", name: "Beehive", cat: "Nature", w: 0.7, d: 0.6, h: 1.6, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "x-tunnel", name: "Road tunnel", cat: "Landmarks", w: 14, d: 8, h: 9, grid: 1, uniform: true, pass: true, cost: { stone: 12 } },
  { kind: "kit", model: "x-cave", name: "Cave mouth", cat: "Nature", w: 8, d: 6, h: 6, grid: 1, uniform: true, pass: true, cost: { stone: 8 } },
  { kind: "kit", model: "x-cliff", name: "Cliff block", cat: "Nature", w: 6, d: 6, h: 6, grid: 1, uniform: true, stack: true, walk: true, cost: { stone: 6 } },
  { kind: "kit", model: "x-hill", name: "Grassy hill", cat: "Nature", w: 10, d: 10, h: 3, grid: 1, uniform: true, walk: true, cost: { stone: 4 } },
  { kind: "kit", model: "x-stairs", name: "Stone stairs", cat: "Climb", w: 3, d: 5, h: 3, grid: 0.5, uniform: true, walk: true, cost: { stone: 4 } },
  { kind: "kit", model: "x-roadbridge", name: "Road bridge", cat: "Roads", w: 8, d: 20, h: 6, grid: 1, uniform: true, walk: true, cost: { stone: 12, metal: 4 } },
  { kind: "kit", model: "x-railbridge", name: "Rail bridge", cat: "Industrial", w: 5, d: 20, h: 6, grid: 1, uniform: true, walk: true, cost: { metal: 12 } },
  { kind: "kit", model: "x-station", name: "Station platform", cat: "Street", w: 14, d: 5, h: 4.5, grid: 0.5, uniform: true, cost: { stone: 6, metal: 4 } },
  { kind: "kit", model: "x-train", name: "Hover train", cat: "Industrial", w: 3.2, d: 18, h: 4, grid: 0.5, uniform: true, cost: { metal: 14, glass: 4 } },
  { kind: "kit", model: "ghosthouse", name: "Ghost House HQ", cat: "Landmarks", w: 18, d: 14, h: 11, grid: 1, uniform: true, cost: { stone: 14, metal: 8, glass: 6 } },
  { kind: "kit", model: "doublebed", name: "Double bed", cat: "Home", w: 2.8, d: 2.2, h: 1.2, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "kitchentable", name: "Kitchen table", cat: "Home", w: 1.8, d: 1.6, h: 1, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "desk", name: "Study desk", cat: "Home", w: 1.6, d: 1.2, h: 1.3, grid: 0.25, uniform: true, cost: { wood: 1, glass: 1 } },
  { kind: "kit", model: "fridge", name: "Fridge", cat: "Home", w: 0.7, d: 0.7, h: 1.8, grid: 0.25, uniform: true, cost: { metal: 2 } },
  { kind: "kit", model: "trafficlight", name: "Traffic light", cat: "Street", w: 0.8, d: 0.8, h: 4.2, grid: 0.5, uniform: true, cost: { metal: 2 } },
  { kind: "kit", model: "wheeliebin", name: "Wheelie bin", cat: "Street", w: 0.7, d: 0.8, h: 1.1, grid: 0.25, uniform: true, cost: { metal: 1 } },
  { kind: "kit", model: "trolley", name: "Shopping trolley", cat: "Street", w: 0.6, d: 1, h: 1, grid: 0.25, uniform: true, walk: true, cost: { metal: 1 } },
  { kind: "kit", model: "palisade", name: "Palisade fence", cat: "Street", w: 3, d: 0.3, h: 2.2, grid: 0.5, uniform: true, cost: { metal: 2 } },
  { kind: "kit", model: "canopy", name: "Fuel canopy", cat: "Street", w: 9, d: 7, h: 5.5, grid: 0.5, uniform: true, cost: { metal: 8 } },
  { kind: "kit", model: "braai", name: "Braai drum", cat: "Market", w: 1.1, d: 0.6, h: 1, grid: 0.25, uniform: true, walk: true, cost: { metal: 1 } },
  { kind: "kit", model: "fruitcart", name: "Fruit cart", cat: "Market", w: 2.4, d: 1.4, h: 2.4, grid: 0.5, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "bunkbed", name: "Bunk bed", cat: "Home", w: 1.1, d: 2, h: 1.8, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "wardrobe", name: "Wardrobe", cat: "Home", w: 1.2, d: 0.6, h: 2, grid: 0.25, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "tvunit", name: "TV unit", cat: "Home", w: 1.6, d: 0.5, h: 1.3, grid: 0.25, uniform: true, cost: { wood: 1, glass: 1 } },
  { kind: "kit", model: "planter", name: "Planter", cat: "Street", w: 1.4, d: 1.4, h: 1.6, grid: 0.5, uniform: true, cost: { stone: 1, wood: 1 } },
  { kind: "kit", model: "produce", name: "Produce table", cat: "Market", w: 2, d: 1.2, h: 1.4, grid: 0.5, uniform: true, cost: { wood: 2 } },
  { kind: "kit", model: "watertank", name: "Water tank", cat: "Industrial", w: 3, d: 3, h: 6, grid: 0.5, uniform: true, cost: { metal: 6 } },
  { kind: "kit", model: "barrels", name: "Oil drums", cat: "Industrial", w: 2.4, d: 2, h: 1.2, grid: 0.5, uniform: true, walk: true, cost: { metal: 2 } },
  { kind: "kit", model: "dish", name: "Satellite dish", cat: "Industrial", w: 2.5, d: 2.5, h: 4, grid: 0.5, uniform: true, cost: { metal: 4 } },
  { kind: "kit", model: "lampfall", name: "Fallen street light", cat: "Wreckage", w: 5, d: 1.6, h: 1.4, grid: 0.5, uniform: true, walk: true, cost: { metal: 1 } },
  { kind: "kit", model: "trafficfall", name: "Toppled traffic light", cat: "Wreckage", w: 4.5, d: 1.6, h: 1.4, grid: 0.5, uniform: true, walk: true, cost: { metal: 1 } },
  { kind: "kit", model: "carwreck", name: "Car wreck", cat: "Wreckage", w: 4, d: 2, h: 1.5, grid: 0.5, uniform: true, walk: true, cost: { metal: 2 } },
  { kind: "kit", model: "cat", name: "Cat (sitting)", cat: "Animals", w: 0.3, d: 0.45, h: 0.42, grid: 0.25, uniform: true, pass: true, critter: true },
  { kind: "kit", model: "cat2", name: "Cat (resting)", cat: "Animals", w: 0.3, d: 0.55, h: 0.25, grid: 0.25, uniform: true, pass: true, critter: true },
  // People: stand one where they work, facing the way you turn them. Walk up and press ACTION to talk.
  ...Object.entries(ROLES).map(([k, r]) => ({ kind: "person", model: k, name: r.name, cat: "People", w: 0.8, d: 0.8, h: 1.8 })),
  // Animals: a horse to ride, or a rail with horses tied to it.
  { kind: "horse", name: "Horse", cat: "Animals", w: 0.8, d: 2.4, h: 2.2 },
  { kind: "hitch", name: "Hitched horses", cat: "Animals", w: 4, d: 3.6, h: 2.2, cost: { wood: 3 } }
];
function roadTex(kind) {
  const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d");
  g.fillStyle = kind === "pavement" ? "#9a958c" : "#2b2b2e"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) { const v = Math.random() * 40 - 20; g.fillStyle = `rgba(${128 + v},${128 + v},${128 + v},.08)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  if (kind === "road") { g.fillStyle = "#e8c45a"; for (let y = 8; y < 256; y += 64) g.fillRect(124, y, 8, 34); }
  if (kind === "zebra") { g.fillStyle = "#ece8e0"; for (let x = 16; x < 256; x += 44) g.fillRect(x, 40, 24, 176); }
  if (kind === "pavement") { g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = 3; g.strokeRect(2, 2, 252, 252); g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const BLOCK_MATS = {
  road: new THREE.MeshStandardMaterial({ map: roadTex("road"), roughness: 0.9 }),
  tar: new THREE.MeshStandardMaterial({ map: roadTex("tar"), roughness: 0.9 }),
  zebra: new THREE.MeshStandardMaterial({ map: roadTex("zebra"), roughness: 0.9 }),
  pavement: new THREE.MeshStandardMaterial({ map: roadTex("pavement"), roughness: 0.95 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x9a6a3c, roughness: 0.85 }),
  stone: new THREE.MeshStandardMaterial({ color: 0x8d8a85, roughness: 0.95, flatShading: true }),
  brick: new THREE.MeshStandardMaterial({ color: 0xa4503a, roughness: 0.9 }),
  sandstone: new THREE.MeshStandardMaterial({ color: 0xd8c08e, roughness: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fd8e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.45 }),
  leaves: new THREE.MeshStandardMaterial({ color: 0x4f7d3a, roughness: 0.85, flatShading: true }),
  grass: new THREE.MeshStandardMaterial({ color: 0x6f9a4a, roughness: 0.95 }),
  sand: new THREE.MeshStandardMaterial({ color: 0xe0c48e, roughness: 1 }),
  glassroad: new THREE.MeshStandardMaterial({ color: 0x7fb3aa, roughness: 0.18, metalness: 0.25 }),
  water: new THREE.MeshStandardMaterial({ color: 0x3f8fb5, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.85 })
};
const pieceDef = rec => PIECES.find(p => p.kind === rec.kind && (rec.kind === "store" ? p.name === rec.label || p.sells === rec.sells : (rec.kind !== "building" && rec.kind !== "kit" && rec.kind !== "enforcer" && rec.kind !== "person") || p.model === rec.model) && (rec.kind !== "block" && rec.kind !== "tile" || p.name === rec.label)) || PIECES.find(p => p.kind === rec.kind);

// Stairs: a slope you walk up. Height at (x, z) on them.
function rampTop(b, x, z) {
  const r = b.ramp;
  if (r.follow) return terrainAt(x, z) + 0.07;   // a causeway: it lies on the land like the road
  const t = clamp(r.axis === "x" ? (x - b.minX) / (b.maxX - b.minX) : (z - b.minZ) / (b.maxZ - b.minZ), 0, 1);
  return b.base + r.h * (r.up > 0 ? t : 1 - t);
}

// Build one piece into the world. Returns what it made, so it can be taken away again.
async function makePiece(rec) {
  const def = pieceDef(rec) || {};
  const turn = Math.round((rec.rot || 0) / (Math.PI / 2)) & 3;
  const w = turn % 2 ? rec.d : rec.w, d = turn % 2 ? rec.w : rec.d, h = rec.h;
  const x = rec.x, z = rec.z, base = rec.y != null ? rec.y : terrainAt(x, z);
  const made = { rec, meshes: [], blocks: [], roofs: [], lamps: [] };
  const box = (mat, bw, bh, bd, ox = 0, oy = 0, oz = 0) => {
    const m = new THREE.Mesh(propGeo, mat); m.scale.set(bw, bh, bd); m.position.set(x + ox, base + oy + bh / 2, z + oz);
    m.castShadow = true; m.receiveShadow = true; scene.add(m); made.meshes.push(m); return m;
  };
  const block = extra => { const b = Object.assign({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: base + h, base, mats: [], faded: false, piece: made }, extra); blockers.push(b); navMark(b); made.blocks.push(b); return b; };
  if (rec.kind === "clue") {
    // A hidden song part's spot: a gold marker seen only while building.
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshBasicMaterial({ color: 0xf2b544 }));
    m.position.set(x, base + 1.1, z); m.visible = B.on; scene.add(m); made.meshes.push(m); made.clueMesh = m;
    CLUE_MADE.push(made);
    return made;
  }
  if (LIFE_USE.has(rec.kind)) { await lifeMakePiece(made, rec, x, z, base, w, d, h, box, block); return made; }
  if (rec.kind === "building" && /^dt:/.test(rec.model || "")) {
    const [, fam, fl] = rec.model.split(":"), key = "piece" + (++pieceDT);
    const d = await downtownBuilding(key, x, z, rec.rot || 0, rec.w, rec.d, +fl || 6, fam, x * 7 + z);
    if (d) { made.blocks.push(d.blk); d.blk.piece = made; made.meshes.push(...await downtownFinish(key)); }
    return made;
  }
  if (rec.kind === "building") {
    const before = blockers.length;
    await placeBuilding(rec.model, x, z, rec.rot || 0, h, Math.max(w, d), true, true);
    for (const b of blockers.slice(before)) { b.piece = made; made.blocks.push(b); made.meshes.push(b.mesh); navMark(b); if (rec.interior) b.interior = true; }
  } else if (rec.kind === "kit" || rec.kind === "store") {
    // A kit piece, fitted exactly to its size so pieces line up and stack.
    const mdl = rec.model || def.model;
    staticModel(mdl).then(src => {
      if (!src || made.gone) return;
      const m = src.clone(true), box0 = new THREE.Box3().setFromObject(m), sz = box0.getSize(new THREE.Vector3());
      if (def.uniform) m.scale.setScalar(rec.h / Math.max(0.01, sz.y));   // its own shape, at its real height
      else m.scale.set(rec.w / Math.max(0.01, sz.x), rec.h / Math.max(0.01, sz.y), rec.d / Math.max(0.01, sz.z));
      m.rotation.y = (def.uniform ? (rec.rot || 0) : turn * Math.PI / 2);
      const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3());
      m.position.set(x - c.x, base - b2.min.y, z - c.z);
      m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      if (rec.kind === "store") tintStall(m, ["general", "wood", "stone", "sand", "metal", "glass"].indexOf(def.sells) % STALL_TINTS.length);
      scene.add(m); made.meshes.push(m);
      if (mdl === "washline") addWashPoles(m);
      if (def.critter) critters.push({ m, base: m.scale.y, ph: Math.random() * 6, made });
      // Its real footprint, once its shape is known.
      if (def.uniform && made.blocks[0]) { const b = made.blocks[0], bb = new THREE.Box3().setFromObject(m); b.minX = bb.min.x; b.maxX = bb.max.x; b.minZ = bb.min.z; b.maxZ = bb.max.z; b.top = bb.max.y; navMark(b); }
    });
    if (rec.kind === "store") { made.store = def.sells; stores.push(made); }
    if (!def.pass) block({ walk: !!def.walk || !!def.stack, low: !!def.low || h <= 1.2, store: rec.kind === "store" ? def.sells : undefined });
  } else if (rec.kind === "enforcer") {
    // Shown standing at its post (or sat on its horse); in free roam a real one patrols from here.
    const mounted = /^horse:/.test(rec.model || ""), kind = mounted ? rec.model.slice(6) : rec.model;
    const hidden = state === "play" && mission && mission.def.free;
    if (mounted) { made.horse = makeHorse(x, z, rec.rot || 0, { coat: HORSE_COATS[Math.abs(Math.round(x * 3 + z)) % HORSE_COATS.length], cloth: ENFORCER_CLOTH, owner: "piece" }); made.horse.hidden = hidden; }
    makeActor(kind + ".glb", ENEMIES[kind] || 1.9).then(a => {
      if (!a || made.gone) return;
      a.pos.set(x, base, z); a.face(rec.rot || 0, 1); if (mounted) { seat(a, true); made.horse.rider = a; }
      a.play(a.has("fight_idle") ? "fight_idle" : "walk"); a.update(0.01); a.root.visible = !hidden; scene.add(a.root); made.meshes.push(a.root); made.actor = a;
    }).catch(() => null);
  } else if (rec.kind === "person") {
    // Someone at their post: a townsperson standing where you put them, facing the way you turned them.
    const look = TOWNSFOLK[Math.abs(Math.round(x * 7 + z * 13)) % TOWNSFOLK.length];
    makeActor("townsfolk/" + look + ".glb", 1.65).then(a => {
      if (!a || made.gone) return;
      a.pos.set(x, base, z); a.face(rec.rot || 0, 1); a.play("idle"); a.update(0.01); scene.add(a.root); made.meshes.push(a.root); made.actor = a;
      people.push({ a, made, role: rec.model, yaw: rec.rot || 0 });
    }).catch(() => null);
    block({ walk: false, low: false });
  } else if (rec.kind === "horse") {
    made.horse = makeHorse(x, z, rec.rot || 0, { coat: HORSE_COATS[Math.abs(Math.round(x * 3 + z)) % HORSE_COATS.length], cloth: HORSE_CLOTHS[Math.abs(Math.round(x + z * 5)) % HORSE_CLOTHS.length], owner: "piece" });
  } else if (rec.kind === "hitch") {
    const hb = addHitch(x, z, rec.rot || 0, 2);
    made.meshes.push(hb.g); hb.b.piece = made; made.blocks.push(hb.b); navMark(hb.b); made.hitch = hb.horses;
    for (const h of hb.horses) h.owner = "piece";
  } else if (rec.kind === "block" || rec.kind === "tile") {
    let bm = BLOCK_MATS[(def && def.mat) || "stone"] || BLOCK_MATS.stone;
    if (rec.kind === "block" && /^#/.test(rec.model || "")) { bm = bm.clone(); bm.color.set(rec.model); }   // painted
    if ((def.mat === "road" || def.mat === "zebra") && turn % 2) { if (!BLOCK_MATS[def.mat + "90"]) { const t = BLOCK_MATS[def.mat].map.clone(); t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; t.needsUpdate = true; BLOCK_MATS[def.mat + "90"] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }); } bm = BLOCK_MATS[def.mat + "90"]; }
    const m = box(bm, w, h, d);
    if (rec.kind === "tile") m.castShadow = false;
    block({ walk: true, low: rec.kind === "tile" || h <= 1 });
  } else if (def.prop) {
    const P = PROP(def.prop);
    box(P.mat, w, h, d);
    block({ walk: true, low: P.low, prop: def.prop });
  } else if (rec.kind === "wall") { box(wallMat, w, h, d); block({ walk: true }); }
  else if (rec.kind === "fence") { box(fenceMat, w, h, d); block({ walk: false }); }
  else if (rec.kind === "platform") { box(roofTopMat, w, h, d); block({ walk: true }); }
  else if (rec.kind === "rubble") { for (let i = 0; i < 6; i++) box(rubbleMat, w * (0.3 + (i % 3) * 0.15), h * (0.4 + (i % 2) * 0.5), d * (0.35 + (i % 2) * 0.2), (i % 3 - 1) * w * 0.25, 0, ((i >> 1) % 3 - 1) * d * 0.25); block({ walk: true, low: true }); }
  else if (rec.kind === "stairs") {
    // Steps rise along the piece's depth, toward where it faces.
    const along = turn % 2 ? "x" : "z", up = turn === 0 || turn === 1 ? 1 : -1, n = Math.max(4, Math.round(h / 0.3));
    for (let i = 0; i < n; i++) {
      const t0 = i / n, sh = h * (i + 1) / n;
      const off = ((t0 + 0.5 / n) - 0.5) * (along === "x" ? w : d) * up;
      if (along === "x") box(stepMat, w / n, sh, d, off, 0, 0); else box(stepMat, w, sh, d / n, 0, 0, off);
    }
    block({ walk: true, ramp: { axis: along, up, h } });
  } else if (rec.kind === "awning") {
    const a = addAwning(x, z, w, d, 0x7a5a2f, true);
    if (a) { made.roofs.push(a); made.meshes.push(a.group); }
  } else if (rec.kind === "tree" || rec.kind === "palm") {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, h * 0.6, 7), barkMat); trunk.position.set(x, base + h * 0.3, z); trunk.castShadow = true; scene.add(trunk); made.meshes.push(trunk);
    const top = rec.kind === "tree" ? new THREE.Mesh(new THREE.IcosahedronGeometry(h * 0.32, 1), leafMat) : new THREE.Mesh(new THREE.ConeGeometry(h * 0.35, h * 0.18, 7), palmMat);
    top.position.set(x, base + h * (rec.kind === "tree" ? 0.72 : 0.62), z); top.castShadow = true; scene.add(top); made.meshes.push(top);
    block({ minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.3, maxZ: z + 0.3, walk: false });
  } else if (rec.kind === "bush") {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), leafMat); m.scale.set(w / 2, h / 2, d / 2); m.position.set(x, base + h / 2, z); m.castShadow = true; scene.add(m); made.meshes.push(m);
    block({ walk: true, low: true });
  } else if (rec.kind === "rock" || rec.kind === "boulder") {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), stoneMat); m.scale.set(w / 2, h / 1.6, d / 2); m.position.set(x, base + h * 0.35, z); m.rotation.y = (x * 7 + z * 3) % 6; m.castShadow = true; m.receiveShadow = true; scene.add(m); made.meshes.push(m);
    block({ walk: true });
  } else if (rec.kind === "lamp") {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4.2, 8), lampPoleMat); pole.position.set(x, base + 2.1, z); pole.castShadow = true; scene.add(pole); made.meshes.push(pole);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), lampBulbMat); bulb.position.set(x, base + 4.3, z); scene.add(bulb); made.meshes.push(bulb);
    const l = { x, y: base + 4.3, z }; lamps.push(l); made.lamps.push(l);
    block({ minX: x - 0.15, maxX: x + 0.15, minZ: z - 0.15, maxZ: z + 0.15, walk: false });
  }
  if (rec.interior && made.meshes.length) {
    // A lit doorway on the wall it was set on (the side Koda stood at), on the building's real outline.
    // A real front door: a frame, and a wooden door on hinges that opens as Koda comes up to it
    // and shuts behind him.
    const door = new THREE.Group();
    { const fm = new THREE.MeshStandardMaterial({ color: 0x2a2433, roughness: 0.6 }), wd = new THREE.MeshStandardMaterial({ color: 0x6b4630, roughness: 0.55 });
      for (const sx of [-0.75, 0.75]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.5, 0.16), fm); p.position.set(sx, 0.05, 0); door.add(p); }
      const lin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.14, 0.16), fm); lin.position.set(0, 1.3, 0); door.add(lin);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), new THREE.MeshBasicMaterial({ color: 0x0b0814 })); back.position.z = -0.07; door.add(back);
      const hinge = new THREE.Group(); hinge.position.set(-0.69, 0, 0.02); door.add(hinge);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.36, 0.06), wd); leaf.position.set(0.69, 0, 0); hinge.add(leaf);
      for (const y of [0.55, -0.45]) { const pn = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.02), fm); pn.position.set(0.69, y, 0.04); hinge.add(pn); }
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd9b64a, metalness: 0.8, roughness: 0.3 })); knob.position.set(1.22, -0.05, 0.06); hinge.add(knob);
      hinge.visible = false; back.material.color.set(0x241245); }   // an open doorway: he warps in and out, no swinging door
    const bb = made.blocks[0] || { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
    const a = rec.door != null ? rec.door : (rec.rot || 0), fx = Math.sin(a), fz = Math.cos(a);
    // Walk out from the middle in that direction until the outline: the door sits there.
    const hx = (bb.maxX - bb.minX) / 2, hz = (bb.maxZ - bb.minZ) / 2, cx = (bb.minX + bb.maxX) / 2, cz = (bb.minZ + bb.maxZ) / 2;
    const t = Math.min(Math.abs(fx) > 1e-3 ? hx / Math.abs(fx) : 1e9, Math.abs(fz) > 1e-3 ? hz / Math.abs(fz) : 1e9);
    const onX = Math.abs(fx) * t >= hx - 1e-3;
    door.position.set(cx + fx * t + (onX ? Math.sign(fx) * 0.06 : 0), base + 1.2, cz + fz * t + (onX ? 0 : Math.sign(fz) * 0.06));
    door.rotation.y = onX ? Math.sign(fx) * Math.PI / 2 : (fz > 0 ? 0 : Math.PI);
    scene.add(door); made.meshes.push(door);
    for (const bk of made.blocks) bk.doorAt = { x: door.position.x, z: door.position.z };
    const bk0 = made.blocks[0]; await furnish(made, rec, x, z, base, bk0 ? Math.min(bk0.maxX - bk0.minX, bk0.maxZ - bk0.minZ) * 0.75 : Math.min(w, d) * 0.6);
  }
  return made;
}
// Front doors open when Koda is close and swing shut when he's gone.
const HOUSE_DOORS = [];
function houseDoorsTick(dt) {
  if (!koda) return;
  for (const d of HOUSE_DOORS) {
    if (!d.parent) continue;
    const near = Math.abs(d.position.x - koda.pos.x) < 2.4 && Math.abs(d.position.z - koda.pos.z) < 2.4;
    const h = d.userData.hinge, want = near ? -1.45 : 0;
    if (Math.abs(h.rotation.y - want) > 0.001) h.rotation.y += (want - h.rotation.y) * Math.min(1, dt * 6);
  }
}
function unmakePiece(made) {
  made.gone = true;
  if (made.city && made.city.dt) downtownHide(made.city.dt);
  for (const h of [made.horse, ...(made.hitch || [])]) if (h) { if (koda && koda.riding === h) dismount(); removeHorse(h); }
  for (let i = critters.length - 1; i >= 0; i--) if (critters[i].made === made) critters.splice(i, 1);
  if (made.store) { const i = stores.indexOf(made); if (i >= 0) stores.splice(i, 1); }
  for (const m of made.meshes) if (m && m.parent) m.parent.remove(m);
  for (const b of made.blocks) { const i = blockers.indexOf(b); if (i >= 0) blockers.splice(i, 1); navMark(b); }
  for (const a of made.roofs) { const i = roofs.indexOf(a); if (i >= 0) roofs.splice(i, 1); }
  for (const l of made.lamps) { const i = lamps.indexOf(l); if (i >= 0) lamps.splice(i, 1); }
}

let pieceDT = 0;
/* Rooms you can walk into are furnished (Quaternius' furniture, CC0), to suit the building:
   a home gets a lounge, a kitchen and a bed, a spaza shop its shelves and fridge, an office
   its desks, a warehouse a gallery bar, a villa its fireplace. */
let furnKit = null;
function furnitureKit() {
  if (!furnKit) furnKit = loadGLB("models/world/furniture.glb").then(g => { const o = {}; for (const n of g.scene.children) o[n.name] = n; return o; }).catch(() => null);
  return furnKit;
}
const FURNISH = {
  home: [["m:int-kitchen", -0.15, -0.38, 0, 0, 2.4], ["Kitchen_Fridge", -0.4, -0.38, 0], ["m:int-bookshelf", -0.38, 0.12, Math.PI / 2, 0, 1.9], ["m:int-plant", 0.38, 0.38, 0, 0, 1.2], ["Carpet_1", 0, 0.1, 0], ["Couch_Large1", 0, 0.32, Math.PI], ["Table_RoundSmall", 0, 0.05, 0], ["Light_Floor1", 0.32, 0.32, 0], ["Bed_Single", 0.3, -0.25, 0], ["NightStand_1", 0.38, -0.05, 0]],
  shop: [["Shelf_Large", -0.15, -0.36, 0], ["Shelf_1", 0.3, -0.36, 0], ["Kitchen_Fridge", -0.36, 0, Math.PI / 2], ["Table_RoundLarge", 0.1, 0.15, 0], ["Stool", 0.25, 0.3, 0], ["Trashcan_Green", 0.36, 0.3, 0]],
  office: [["Carpet_Round", 0, 0, 0], ["Table_RoundLarge", 0, 0, 0], ["Chair_1", -0.12, 0.1, Math.PI], ["Chair_2", 0.12, 0.1, Math.PI], ["Chair_1", 0, -0.12, 0], ["Light_Desk", 0, 0, 0, 1.13], ["Bookshelf", -0.3, -0.38, 0], ["Houseplant_5", 0.36, -0.36, 0], ["Drawer_1", 0.3, 0.36, Math.PI]],
  gallery: [["Couch_Large1", -0.25, 0.25, Math.PI], ["Couch_Small1", 0.25, 0.25, Math.PI], ["Table_RoundSmall", 0, 0.05, 0], ["Stool", -0.2, -0.3, 0], ["Stool", 0, -0.3, 0], ["Stool", 0.2, -0.3, 0], ["Kitchen_Cabinet1", -0.36, -0.38, 0], ["Houseplant_5", 0.38, -0.38, 0]],
  tavern: [["m:int-barcounter", 0, -0.34, 0, 0, 3], ["m:int-pooltable", 0, 0.12, 0, 0, 2.4], ["m:int-arcade", 0.38, 0.3, Math.PI, 0, 1.8], ["m:int-djbooth", -0.34, 0.3, Math.PI / 2, 0, 2], ["Stool", 0.25, -0.15, 0], ["m:int-plant", -0.38, -0.38, 0, 0, 1.3]],
  store: [["m:int-shopcounter", 0, 0.25, Math.PI, 0, 2], ["m:int-grocershelf", -0.25, -0.36, 0, 0, 2], ["m:int-grocershelf", 0.25, -0.36, 0, 0, 2], ["Kitchen_Fridge", -0.36, 0.05, Math.PI / 2], ["Trashcan_Green", 0.36, 0.3, 0]],
  studio: [["m:int-studiodesk", 0, -0.3, 0, 0, 2], ["m:int-djbooth", 0.3, 0.2, -Math.PI / 2, 0, 2], ["m:int-rug", 0, 0.05, 0, 0, 2.4], ["Couch_Large1", -0.25, 0.32, Math.PI], ["m:int-lamp", 0.38, -0.38, 0, 0, 1.7], ["m:int-plant", -0.38, -0.38, 0, 0, 1.3]],
  library: [["m:int-bookshelf", -0.3, -0.38, 0, 0, 2], ["m:int-bookshelf", 0, -0.38, 0, 0, 2], ["m:int-bookshelf", 0.3, -0.38, 0, 0, 2], ["Table_RoundLarge", 0, 0.1, 0], ["Chair_1", -0.12, 0.2, Math.PI], ["Chair_2", 0.12, 0.2, Math.PI], ["m:int-lamp", 0.38, 0.3, 0, 0, 1.7], ["m:int-plant", -0.38, 0.3, 0, 0, 1.3]],
  gym: [["m:int-rug", 0, 0, 0, 0, 3], ["Stool", -0.3, 0.3, 0], ["m:int-plant", 0.38, -0.38, 0, 0, 1.3], ["Bench", 0.25, 0.3, 0]],
  villa: [["Fireplace", 0, -0.38, 0], ["Carpet_1", 0, 0, Math.PI / 2], ["Couch_Large1", 0, 0.2, Math.PI], ["Couch_Small1", -0.3, 0, Math.PI / 2], ["Table_RoundSmall", 0, -0.05, 0], ["Bookshelf", 0.36, 0, -Math.PI / 2], ["Houseplant_2", -0.36, -0.36, 0]]
};
const ROOM_KIND = { shebeen: "tavern", "lc-tavern": "tavern", tuckshop: "store", phoneshop: "store", shopstrip: "store", studio: "studio", radiostation: "studio", library: "library", gym: "gym", wendy: "home", rdp2: "home", apartments: "home", matchbox: "home", rdp: "home", "kodas-building": "home", spaza: "store", warehouse: "gallery", tuscan: "villa" };
async function furnish(made, rec, x, z, base, size) {
  const kit = await furnitureKit(); if (!kit) return;
  const kind = ROOM_KIND[rec.model] || (/^(dt|uc|mc)/.test(rec.model || "") ? "office" : "home");
  const yaw = rec.door != null ? rec.door : (rec.rot || 0), cs = Math.cos(yaw), sn = Math.sin(yaw), S = 0.55;
  // The room's own floor: cast down onto the building at each spot, so nothing stands in the air or in the floor.
  const shell = made.meshes.slice(), ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const floorHere = (px, pz) => {
    ray.set(new THREE.Vector3(px, base + 2.4, pz), down); ray.far = 3.2;
    const hit = ray.intersectObjects(shell, true).find(h => h.face && h.face.normal && Math.abs(h.face.normal.y) > 0.3);
    return hit ? hit.point.y : base;
  };
  for (const [name, fx, fz, rot, up, msz] of FURNISH[kind]) {
    let m;
    if (name.startsWith("m:")) { const src = await staticModel(name.slice(2)); if (!src) continue; m = src.clone(true); const sz = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()); m.scale.multiplyScalar((msz || 1.5) / Math.max(0.01, sz.x, sz.y, sz.z)); }
    else { const src = kit[name]; if (!src) continue; m = src.clone(true); m.scale.multiplyScalar(S); }
    const lx = fx * size, lz = fz * size, px = x + lx * cs + lz * sn, pz = z - lx * sn + lz * cs;
    m.position.set(px, 0, pz); m.rotation.y = yaw + rot; m.updateMatrixWorld(true);
    // stand it on its feet: its lowest point on the floor (or on the table, for a desk lamp)
    const low = new THREE.Box3().setFromObject(m).min.y;
    m.position.y = floorHere(px, pz) + (up ? up * S : 0) + 0.01 - low;
    m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(m); made.meshes.push(m);
    // the big pieces are solid; small ones you can walk round or jump on
    const bb = new THREE.Box3().setFromObject(m), hgt = bb.max.y - bb.min.y;
    if (hgt > 0.5 && !/Carpet|Light|Houseplant|int-rug|int-lamp|int-plant/.test(name)) { const blk = { minX: bb.min.x, maxX: bb.max.x, minZ: bb.min.z, maxZ: bb.max.z, top: bb.max.y, base, mats: [], faded: false, piece: made }; blockers.push(blk); made.blocks.push(blk); }
  }
}
const cityPickMat = new THREE.MeshBasicMaterial({ visible: false });   // never drawn, only clicked
// The city's own buildings can be picked up in the builder like any piece. One that has been moved
// is saved under its name, and its first spot stays empty from then on.
function cityPieces() {
  const moved = new Set(placed.map(p => p.rec.label).filter(l => l && l.startsWith("city:")));
  for (const c of CITY) {
    if (moved.has(c.id)) { hideCity(c); continue; }
    const b = c.b, dt = c.dt;
    const rec = { kind: "building", model: dt ? "dt:" + b.fam + ":" + b.fl : b.model, label: c.id, x: b.x, z: b.z, rot: b.yaw, w: dt ? dt.w : b.foot, d: dt ? dt.d : b.foot, h: dt ? dt.h : b.h, interior: false, y: null };
    const made = { rec, meshes: [], blocks: [dt ? dt.blk : c.blk], roofs: [], lamps: [], city: c };
    if (dt) { const box = new THREE.Mesh(propGeo, cityPickMat); box.scale.set(dt.w, dt.h, dt.d); box.rotation.y = b.yaw; box.position.set(b.x, dt.base + dt.h / 2, b.z); scene.add(box); made.meshes.push(box); }
    else if (c.blk && c.blk.mesh) made.meshes.push(c.blk.mesh);
    made.blocks[0].piece = made;
    placed.push(made);
  }
  // The street's own pieces too: bus shelters, benches, bins, carts, fences, washing lines.
  for (const sp of STREET_PROPS) {
    if (sp.made) continue;
    if (moved.has(sp.id)) { if (sp.m.parent) sp.m.parent.remove(sp.m); if (sp.blk) { const i = blockers.indexOf(sp.blk); if (i >= 0) { blockers.splice(i, 1); navMark(sp.blk); } } sp.made = true; continue; }
    const rec = { kind: "kit", model: sp.name, label: sp.id, x: sp.x, z: sp.z, rot: sp.yaw, w: +sp.w.toFixed(2), d: +sp.d.toFixed(2), h: +sp.h.toFixed(2), interior: false, y: null };
    const made = { rec, meshes: [sp.m], blocks: sp.blk ? [sp.blk] : [], roofs: [], lamps: [], city: { prop: sp } };
    if (sp.blk) sp.blk.piece = made;
    sp.made = made; placed.push(made);
  }
}
function hideCity(c) {
  if (c.dt) downtownHide(c.dt); else if (c.blk && c.blk.mesh && c.blk.mesh.parent) c.blk.mesh.parent.remove(c.blk.mesh);
  const blk = c.dt ? c.dt.blk : c.blk, i = blockers.indexOf(blk); if (i >= 0) { blockers.splice(i, 1); navMark(blk); }
}
const CLUE_MADE = [];   // clue spot pieces, saved or from clues.js
// The starting clue spots from clues.js, unless one has been moved (a saved spot with its name).
async function seedClues() {
  const moved = new Set(placed.filter(p => p.rec.kind === "clue" || p.rec.interior).map(p => p.rec.label));
  const all = window.GILL_CLUES || {};
  for (const r0 of all.rooms || []) if (!moved.has(r0.id)) { const r = Object.assign({}, r0); clearOfRoads(r, Math.max(r.w, r.d) / 2 + 1, 40, false); placed.push(await makePiece({ kind: "building", model: r.model, label: r.id, x: r.x, z: r.z, rot: 0, w: r.w, d: r.d, h: r.h, interior: true, door: r.door, y: null })); }
  for (const id in all) if (id !== "rooms") for (const s of all[id]) if (!moved.has(s.id)) placed.push(await makePiece({ kind: "clue", label: s.id, x: s.x, z: s.z, rot: 0, w: 1, d: 1, h: 1.2, interior: false, y: null }));
}
const placed = [];   // pieces from Feelz Machine and the ones placed this visit
const stores = [];   // store pieces: walk up to one to shop
async function loadPieces() {
  if (!ONLINE) return;
  try {
    const { data, error } = await ONLINE.from("gill_world_pieces").select("id,kind,model,label,x,z,rot,w,d,h,interior,door,y").limit(5000);
    if (error || !data) return;
    for (const rec of data) placed.push(await makePiece(rec));
  } catch (e) { /* the city still plays without them */ }
}

/* Build mode itself. */
const B = { on: false, cat: "Buildings", i: 0, rot: 0, ghost: null, ghostKey: "", spot: null, near: null, saving: 0, undo: [] };
const ghostMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.35, depthWrite: false });
const ghostBad = new THREE.MeshBasicMaterial({ color: 0xff5a46, transparent: true, opacity: 0.35, depthWrite: false });
const ghostEdge = new THREE.LineBasicMaterial({ color: 0xffd27a });
const pickMat = new THREE.MeshBasicMaterial({ color: 0xff5a46, transparent: true, opacity: 0.25, depthWrite: false });
const catList = () => [...new Set(PIECES.map(p => p.cat))];
const catPieces = () => PIECES.filter(p => p.cat === B.cat);
function startBuild() {
  if (!buildOK()) return;
  if (!canBuild && !coop.ch && !myWorld && !(mission && mission.def.free)) return;
  audioCtx(); goLandscape();
  $("title").classList.add("hidden"); $("hud").classList.remove("hidden"); document.body.classList.add("building");
  $("build").classList.remove("hidden");
  if (phone) $("touch").classList.remove("hidden");
  // From free roam, building pauses the roam and Done comes back to it.
  B.roam = mission && mission.def.free ? mission : null;
  mission = null; state = "build"; B.on = true; calmGuards(6000);
  applyTheme(null, 0, true); if (!B.roam) { DAY.hour = 14; updateDayNight(0); }
  if (!koda.parent) scene.add(koda.root);
  koda.pos.y = groundAt(koda.pos.x, koda.pos.z);
  renderBuildBar(); updateCamera(0, true);
  if (myWorld) toast(saveTable() ? `Building in ${myWorld.name}. Everything you place is kept.` : "Building in your world. Keeping your builds comes with Feelz Machine Premium.", 3.5);
  else if (!canBuild && !coop.ch) toast("Building in free roam. Gather materials for blocks. Keep what you build in My worlds.", 3.5);
  else toast(canBuild && ONLINE ? (coop.ch ? "Building together. Your pieces are saved to the city and the room sees them." : "Build mode. Everything you place is saved to the city.") : coop.ch ? "Building together. Everyone in the room sees what you place." : "Build mode (trying it out: nothing is saved here).", 3.5);
}
// The build grid (2 m squares, a bold line every 10 m) under the cursor, and the outline of every
// lot in the city's blocks, so you can see where a house or a block of flats fits.
const LOTS = [];
for (const id in (window.GILL_REAL || {})) for (const b of window.GILL_REAL[id].buildings || []) if (!b.landmark) LOTS.push({ x: b.x, z: b.z, yaw: b.yaw, w: b.w || b.foot, d: b.d || b.foot });
let buildGrid = null, lotLines = null;
function showBuildGrid(x, y, z) {
  if (!buildGrid) {
    buildGrid = new THREE.Group();
    const fine = new THREE.GridHelper(60, 30, 0xffd27a, 0xffd27a); fine.material.transparent = true; fine.material.opacity = 0.18; fine.material.depthWrite = false;
    const bold = new THREE.GridHelper(60, 6, 0xffd27a, 0xffd27a); bold.material.transparent = true; bold.material.opacity = 0.45; bold.material.depthWrite = false;
    buildGrid.add(fine, bold); scene.add(buildGrid);
    const pts = [];
    for (const L of LOTS) {
      const cs = Math.cos(L.yaw), sn = Math.sin(L.yaw), c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new THREE.Vector3(L.x + a * L.w / 2 * cs + b * L.d / 2 * sn, terrainAt(L.x, L.z) + 0.12, L.z - a * L.w / 2 * sn + b * L.d / 2 * cs));
      for (let i = 0; i < 4; i++) pts.push(c[i], c[(i + 1) % 4]);
    }
    lotLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7fe39a, transparent: true, opacity: 0.7 }));
    scene.add(lotLines);
  }
  buildGrid.visible = false;   // no grid on the ground: just the lot outlines, and only while a building is in hand
  const hp = handPiece(); lotLines.visible = !!(hp && hp.kind === "building");
  buildGrid.position.set(Math.round(x / 10) * 10, y + 0.08, Math.round(z / 10) * 10);
}
function stopBuild() {
  calmGuards(6000);
  if (buildGrid) buildGrid.visible = lotLines.visible = false;
  B.on = false; if (B.ghost) { scene.remove(B.ghost); B.ghost = null; B.ghostKey = ""; }
  if (B.pick) { scene.remove(B.pick); B.pick = null; }
  $("build").classList.add("hidden"); document.body.classList.remove("building");
  if (B.roam) { mission = B.roam; B.roam = null; state = "play"; wakePlacedEnforcers(); lastT = performance.now(); refreshObjective(); updateCamera(0, true); return; }
  toTitle();
}
function renderBuildBar() {
  $("buildCats").innerHTML = catList().map(c => `<button class="bcat${c === B.cat ? " on" : ""}" data-c="${c}">${c}</button>`).join("");
  $("buildItems").innerHTML = catPieces().map((p, i) => `<button class="bitem${i === B.i ? " on" : ""}" data-i="${i}">${(p.kind === "building" || p.kind === "kit") && p.model ? `<img src="thumbs/${p.model}.webp" data-thumb="m:${p.model}" alt="">` : (p.kind === "block" || p.kind === "tile") ? `<img data-thumb="b:${p.mat || "stone"}|${/^#/.test(p.model || "") ? p.model : ""}" alt="">` : p.model && p.kind !== "enforcer" ? `<img src="thumbs/${p.model}.webp" data-thumb="m:${p.model}" alt="">` : `<i>${{ Cover: "▣", Climb: "☰", Nature: "♣", Blocks: "◼", Ground: "▦", Enforcers: "☗", Stores: "$", Animals: "♞", Street: "▥", Wreckage: "✕", Roads: "▬", People: "☺" }[p.cat] || "■"}</i>`}<span>${p.name}</span></button>`).join("");
  if (typeof thumbFill === "function") thumbFill($("buildItems"));
  $("buildName").textContent = (catPieces()[B.i] || {}).name || "";
}
// How many pieces sit in one row of the bar, so up and down on the d-pad move a row.
function buildCols() {
  const items = [...$("buildItems").children]; if (items.length < 2) return 1;
  const top = items[0].offsetTop; let c = 0; for (const it of items) { if (it.offsetTop !== top) break; c++; } return Math.max(1, c);
}
function buildPick(cat, i) {
  // Choosing from the bar while holding a moved piece puts that piece back where it was.
  if (B.carry) { const c = B.carry; B.carry = null; makePiece(c.rec).then(m => { placed.push(m); if (c.inWorld) worldMade.push(m); }); }
  if (cat) B.cat = cat; B.i = i || 0; B.ghostKey = ""; renderBuildBar();
  const on = $("buildItems").querySelector(".bitem.on"); if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
}
// The copy shown before placing is the real thing, see-through, at the size it will be built.
const ghostModelMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.4, depthWrite: false });
function fitBuilding(p, src) {
  const box = new THREE.Box3().setFromObject(src), sz = box.getSize(new THREE.Vector3());
  const k = Math.min(p.h / Math.max(0.001, sz.y), Math.max(p.w, p.d) / Math.max(0.001, sz.x, sz.z));
  p.fw = sz.x * k; p.fd = sz.z * k; p.fh = sz.y * k; p.fk = k;
}
function ghostFor(p) {
  const g = new THREE.Group();
  if (p.kind === "building" && p.model) staticModel(p.model).then(src => {
    if (!src || !g.parent) return;
    fitBuilding(p, src);
    // A small model floats over the spot, so a big building never fills the screen; its full
    // footprint is drawn on the ground, and it grows to full size once it's put down.
    const MINI = 0.22;
    const m = src.clone(true); m.scale.setScalar(p.fk * MINI);
    const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3());
    m.position.set(-c.x, -box.min.y + 1.2, -c.z);
    m.traverse(o => { if (o.isMesh) { o.material = ghostModelMat; o.castShadow = false; } });
    g.userData.box.scale.set(p.fw, 0.12, p.fd); g.userData.box.position.y = 0.06;
    g.userData.edge.scale.set(p.fw, 0.12, p.fd); g.userData.edge.position.y = 0.06; g.add(m);
  });
  const m = new THREE.Mesh(propGeo, ghostMat); m.scale.set(p.w, Math.max(0.2, p.h), p.d); m.position.y = Math.max(0.2, p.h) / 2; g.add(m);
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), ghostEdge); e.scale.copy(m.scale); e.position.copy(m.position); g.add(e); g.userData.edge = e;
  // A little arrow on the ground showing which way it faces (stairs climb that way, buildings open that way).
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.9, 3), ghostMat); arrow.rotation.x = Math.PI / 2; arrow.position.set(0, 0.1, p.d / 2 + 0.7); g.add(arrow);
  g.userData.box = m;
  // A building with no model of its own (a city block) shows as its footprint on the ground.
  if (p.kind === "building" && !p.model) { m.scale.y = 0.12; m.position.y = 0.06; e.scale.copy(m.scale); e.position.copy(m.position); }
  return g;
}
// What's in hand: the piece picked from the bar, or a placed piece picked up to move.
const handPiece = () => B.carry ? B.carry.def : catPieces()[B.i];
const raycaster = new THREE.Raycaster(), _ndc = new THREE.Vector2();
function mouseGround() {
  if (!B.mouse || performance.now() - B.mouse.t > 4000) return null;
  _ndc.set(B.mouse.x / innerWidth * 2 - 1, -(B.mouse.y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(_ndc, camera);
  const r = raycaster.ray, y = koda.pos.y;
  if (Math.abs(r.direction.y) < 1e-3) return null;
  let t = (y - r.origin.y) / r.direction.y;
  if (t < 0) return null;
  // Settle onto the land under the cursor (a couple of passes is plenty).
  for (let i = 0; i < 2; i++) { const px = r.origin.x + r.direction.x * t, pz = r.origin.z + r.direction.z * t; t = (terrainAt(px, pz) - r.origin.y) / r.direction.y; }
  return { x: r.origin.x + r.direction.x * t, z: r.origin.z + r.direction.z * t };
}
function pieceUnderMouse() {
  if (!B.mouse || performance.now() - B.mouse.t > 4000) return null;
  _ndc.set(B.mouse.x / innerWidth * 2 - 1, -(B.mouse.y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(_ndc, camera);
  const near = placed.filter(m => Math.hypot(m.rec.x - koda.pos.x, m.rec.z - koda.pos.z) < 60);
  const hits = raycaster.intersectObjects(near.flatMap(m => m.meshes.filter(Boolean)), true);
  if (!hits.length) return null;
  for (const m of near) { let o = hits[0].object; while (o) { if (m.meshes.includes(o)) return m; o = o.parent; } }
  return null;
}
function pieceSize(p, rot) {
  const turn = Math.round(rot / (Math.PI / 2)) & 3, pw = p.fw || p.w, pd = p.fd || p.d;
  return { w: turn % 2 ? pd : pw, d: turn % 2 ? pw : pd };
}
function updateBuild(dt) {
  readInput();
  if (!input.mag && updateGather(dt, keys.has("KeyE") || B.gathering)) koda.update(dt); else updateKoda(dt);
  const p = handPiece(); if (!p) return;
  const key = (B.carry ? "carry:" : "") + p.kind + (p.model || "") + p.name;
  if (B.ghostKey !== key) { if (B.ghost) scene.remove(B.ghost); B.ghost = ghostFor(p); scene.add(B.ghost); B.ghostKey = key; if (p.kind === "building") cam.zoom = Math.max(cam.zoom, 1.9); }
  const { w, d } = pieceSize(p, B.rot);
  // Where it goes: under the mouse if you're using one, otherwise a few metres in front of Koda.
  const mg = mouseGround();
  let x, z;
  if (mg) { x = mg.x; z = mg.z; }
  // Blocks and tiles: point at a block you've put down to stack on it (its top) or build out
  // from its side, Minecraft style, instead of aiming through it at the ground behind.
  if (mg && (p.kind === "block" || p.kind === "tile" || p.stack) && !B.carry) {
    const blocksNear = placed.filter(m => (m.rec.kind === "block" || m.rec.kind === "tile" || m.rec.y != null) && Math.hypot(m.rec.x - koda.pos.x, m.rec.z - koda.pos.z) < 60);
    const hits = raycaster.intersectObjects(blocksNear.flatMap(m => m.meshes.filter(Boolean)), true);
    if (hits.length && hits[0].face) {
      const h = hits[0], n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (n.y > 0.7) { x = h.point.x - n.x * 0.01; z = h.point.z - n.z * 0.01; }
      else { x = h.point.x + n.x * 0.5; z = h.point.z + n.z * 0.5; }
    }
  }
  else { const f = forward(koda), reach = Math.max(w, d) / 2 + 1.6; x = koda.pos.x + f.x * reach; z = koda.pos.z + f.y * reach; }
  // Blocks snap to a one-metre grid and stack on what's below; tiles to two metres; the rest to half metres.
  const grid = p.grid || (p.kind === "block" ? 1 : p.kind === "tile" ? 2 : 0.5);
  x = (Math.floor(x / grid) + (grid >= 1 ? 0.5 : 0)) * grid; z = (Math.floor(z / grid) + (grid >= 1 ? 0.5 : 0)) * grid;
  let y = terrainAt(x, z);
  if (p.kind === "block" || p.kind === "tile" || p.stack) { const g = groundAt(x, z); if (g !== MUD) y = Math.max(y, g); }
  const ok = !onRiver(x, z, Math.max(w, d) / 2) && ridgeAt(x, z) < 1 && x > 4 && z > 4 && x < WORLD_W - 4 && z < WORLD_H - 4 && Math.hypot(x - koda.pos.x, z - koda.pos.z) < 70;
  // A building near one of the city's lots drops into it, turned to face that lot's street.
  if (p.kind === "building") {
    let best = null, bd = 6;
    for (const L of LOTS) { const dd = Math.hypot(L.x - x, L.z - z); if (dd < bd && !blocked(L.x, L.z, 0.5)) { bd = dd; best = L; } }
    if (best) { x = best.x; z = best.z; B.rot = best.yaw; y = terrainAt(x, z); B.lot = best; } else B.lot = null;
  }
  showBuildGrid(x, y, z);
  B.spot = { x, z, y, ok };
  B.ghost.position.set(x, y, z); B.ghost.rotation.y = B.rot;
  B.ghost.userData.box.material = ok ? ghostMat : ghostBad;
  // The placed piece to pick up: the one under the mouse, or the one the copy is touching.
  let near = B.carry ? null : pieceUnderMouse();
  if (!near && !B.carry && !mg) {
    let nd = 1e9;
    for (const m of placed) {
      const bb = m.blocks[0], r = m.rec;
      const dd = bb ? Math.hypot(Math.max(0, bb.minX - x, x - bb.maxX), Math.max(0, bb.minZ - z, z - bb.maxZ)) : Math.hypot(r.x - x, r.z - z);
      if (dd < 1.2 && dd < nd) { nd = dd; near = m; }
    }
  }
  if (near !== B.near) {
    B.near = near;
    if (B.pick) { scene.remove(B.pick); B.pick = null; }
    if (near) {
      const bb = near.blocks[0], r = near.rec;
      B.pick = new THREE.Mesh(propGeo, pickMat);
      if (bb) { B.pick.scale.set(bb.maxX - bb.minX + 0.3, (bb.top - bb.base) + 0.3, bb.maxZ - bb.minZ + 0.3); B.pick.position.set((bb.minX + bb.maxX) / 2, (bb.top + bb.base) / 2, (bb.minZ + bb.maxZ) / 2); }
      else { B.pick.scale.set(r.w + 0.3, r.h + 0.3, r.d + 0.3); B.pick.position.set(r.x, terrainAt(r.x, r.z) + r.h / 2, r.z); }
      scene.add(B.pick);
    }
    $("bPickUp").disabled = !near;
  }
  $("bPlace").disabled = !ok;
  $("bPlace").textContent = B.carry ? "Put down" : "Place";
  drawInventory();
  updateDayNight(dt); updateAwnings(); updateOcclusion(); updateCamera(dt);
}
async function buildPlace() {
  const p = handPiece(); if (!p || !B.spot || !B.spot.ok) return;
  const carry = B.carry;
  // In your own world and in free roam, blocks and ground cost what you've gathered.
  if (!carry && usesMaterials() && p.cost && !spend(p.cost)) return;
  const stacks = p.kind === "block" || p.kind === "tile" || !!p.stack;
  const rec = carry ? Object.assign({}, carry.rec, { x: B.spot.x, z: B.spot.z, rot: B.rot, y: stacks ? B.spot.y : null })
    : { kind: p.kind, model: p.model || null, label: p.name, x: B.spot.x, z: B.spot.z, rot: B.rot, w: p.w, d: p.d, h: p.h, interior: false, y: stacks ? B.spot.y : null };
  B.carry = null;
  const made = await makePiece(rec); placed.push(made); B.near = undefined; sfxUnlock();
  B.undo.push(made);
  if (carry && carry.inWorld) worldMade.push(made);
  // A moved piece keeps its saved row: only where it stands changes.
  if (carry && rec.id) {
    if (coop.ch) coop.ch.send({ type: "broadcast", event: "piece", payload: { rec } });
    const table = saveTable();
    if (table) { const { error } = await ONLINE.from(table).update({ x: rec.x, z: rec.z, rot: rec.rot, y: rec.y }).eq("id", rec.id); $("buildSave").textContent = error ? "Couldn't save the move. Try again." : "Saved"; }
    return;
  }
  // In a room, everyone sees it straight away.
  if (coop.ch) { coop.ch.send({ type: "broadcast", event: "piece", payload: { rec } }); coopPiece(rec, made); if (typeof gillLog === "function") gillLog("build", rec.kind + (rec.model ? ":" + rec.model : ""), { x: Math.round(rec.x), z: Math.round(rec.z) }); }
  const table = saveTable();
  if (!table) return;
  if (table === "gill_world_items") { rec.world_id = myWorld.id; worldMade.push(made); }
  B.saving++; $("buildSave").textContent = "Saving…";
  const { data, error } = await ONLINE.from(table).insert(rec).select("id").single();
  B.saving--;
  if (error) { $("buildSave").textContent = "Couldn't save that piece. Check you're signed in to Feelz Machine."; unmakePiece(made); placed.splice(placed.indexOf(made), 1); return; }
  rec.id = data.id; $("buildSave").textContent = B.saving ? "Saving…" : "Saved";
}
// Pick up: the piece comes into your hand to put down somewhere else. Undo or a new piece from the bar drops it.
function buildPickUp(made) {
  if (!made) return;
  if (made.city && !canBuild) { popText("PART OF THE CITY"); return; }
  if (B.carry) return;
  const inWorld = worldMade.includes(made);
  unmakePiece(made); placed.splice(placed.indexOf(made), 1); if (inWorld) worldMade.splice(worldMade.indexOf(made), 1);
  if (coop.ch) coop.ch.send({ type: "broadcast", event: "unpiece", payload: { key: coopPieceKey(made.rec) } });
  const def = made.city && made.city.prop ? (PIECES.find(p => p.kind === "kit" && p.model === made.rec.model) || { kind: "kit", model: made.rec.model, name: "Street piece", w: made.rec.w, d: made.rec.d, h: made.rec.h, grid: 0.25, uniform: true })
    : made.city || /^dt:/.test(made.rec.model || "") ? { kind: "building", name: "City building", w: made.rec.w, d: made.rec.d, h: made.rec.h } : pieceDef(made.rec);
  B.carry = { rec: Object.assign({}, made.rec), def, inWorld };
  B.rot = made.rec.rot || 0; B.near = undefined; sfxHit(false); popText("MOVING");
}
async function buildRemove(made) {
  if (!made) return;
  if (made.city) { popText("PICK IT UP TO MOVE IT"); return; }
  unmakePiece(made); placed.splice(placed.indexOf(made), 1); B.near = undefined; sfxHit(false);
  if (coop.ch) { const key = coopPieceKey(made.rec); coop.ch.send({ type: "broadcast", event: "unpiece", payload: { key } }); const i = coop.pieces.findIndex(p => coopPieceKey(p.rec) === key); if (i >= 0) coop.pieces.splice(i, 1); }
  if (worldMade.includes(made)) worldMade.splice(worldMade.indexOf(made), 1);
  const table = saveTable();
  if (ONLINE && table && made.rec.id) {
    const { error } = await ONLINE.from(table).delete().eq("id", made.rec.id);
    $("buildSave").textContent = error ? "Couldn't remove it from the city. Try again." : "Saved";
  }
}
async function buildToggleInterior() {
  const made = B.near; if (!made || made.rec.kind !== "building") return;
  const rec = Object.assign({}, made.rec, { interior: !made.rec.interior, door: Math.atan2(koda.pos.x - made.rec.x, koda.pos.z - made.rec.z) });
  unmakePiece(made); placed.splice(placed.indexOf(made), 1);
  const again = await makePiece(rec); placed.push(again); B.near = undefined;
  popText(rec.interior ? "HAS AN INSIDE" : "NO INSIDE");
  if (worldMade.includes(made)) worldMade[worldMade.indexOf(made)] = again;
  const table = saveTable();
  if (ONLINE && table && rec.id) { const { error } = await ONLINE.from(table).update(table === "gill_world_pieces" ? { interior: rec.interior, door: rec.door, updated_at: new Date().toISOString() } : { interior: rec.interior, door: rec.door }).eq("id", rec.id); $("buildSave").textContent = error ? "Couldn't save that. Try again." : "Saved"; }
}
// Right click: bin what you're carrying, or take away what's under the mouse:
// a placed piece, or a crate, barrier, bin or stall of the city's own.
function buildRightClick() {
  if (B.carry) { B.carry = null; B.ghostKey = ""; popText("BINNED"); return; }
  const m = pieceUnderMouse();
  if (m && !m.city) { buildRemove(m); return; }
  const s = sceneryUnderMouse();
  if (s) { removeScenery(s, true); sfxHit(false); popText("REMOVED"); return; }
  if (m) popText("PICK IT UP TO MOVE IT");
}
function sceneryUnderMouse() {
  if (!B.mouse) return null;
  _ndc.set(B.mouse.x / innerWidth * 2 - 1, -(B.mouse.y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(_ndc, camera);
  const list = blockers.filter(bk => bk.prop && bk.mesh && bk.mesh.parent && Math.hypot((bk.minX + bk.maxX) / 2 - koda.pos.x, (bk.minZ + bk.maxZ) / 2 - koda.pos.z) < 90);
  const hits = raycaster.intersectObjects(list.map(bk => bk.mesh), true);
  if (!hits.length) return null;
  let o = hits[0].object; while (o) { const bk = list.find(q => q.mesh === o); if (bk) return bk; o = o.parent; }
  return null;
}
const goneKey = bk => Math.round((bk.minX + bk.maxX) / 2) + "," + Math.round((bk.minZ + bk.maxZ) / 2);
function removeScenery(bk, remember) {
  if (bk.mesh.parent) bk.mesh.parent.remove(bk.mesh);
  const i = blockers.indexOf(bk); if (i >= 0) { blockers.splice(i, 1); navMark(bk); }
  const cx = (bk.minX + bk.maxX) / 2, cz = (bk.minZ + bk.maxZ) / 2;
  for (let k = stalls.length - 1; k >= 0; k--) if (Math.hypot(stalls[k].x - cx, stalls[k].z - cz) < 4) stalls.splice(k, 1);
  if (remember) { try { const g = JSON.parse(localStorage.getItem("gill.gone") || "[]"); g.push(goneKey(bk)); localStorage.setItem("gill.gone", JSON.stringify(g)); } catch (e) {} }
}
// What you've taken away stays gone next time.
function applyGone() {
  let g = []; try { g = JSON.parse(localStorage.getItem("gill.gone") || "[]"); } catch (e) {}
  if (!g.length) return; const set = new Set(g);
  for (const bk of blockers.filter(q => q.prop && q.mesh)) if (set.has(goneKey(bk))) removeScenery(bk, false);
}
function buildTurn() { B.rot = (B.rot + Math.PI / 2) % (Math.PI * 2); }
function buildUndo() { const m = B.undo.pop(); if (m && placed.includes(m)) buildRemove(m); }
// Mouse in build mode: the copy follows the cursor; click a piece to pick it up and move it,
// click again to put it down; right click takes it away (R turns it).
addEventListener("pointermove", e => { if (state === "build" && e.pointerType === "mouse") B.mouse = { x: e.clientX, y: e.clientY, t: performance.now() }; });
addEventListener("pointerdown", e => {
  if (state !== "build" || e.pointerType !== "mouse" || e.target !== renderer.domElement) return;
  B.mouse = { x: e.clientX, y: e.clientY, t: performance.now() };
  if (e.button === 2) { buildRightClick(); return; }
  if (e.button === 1) { e.preventDefault(); buildTurn(); return; }   // middle click (the wheel) turns it
  if (e.button !== 0) return;
  // Holding a block or tile, clicking one you've put down stacks onto it (Minecraft style); otherwise a click on a piece picks it up.
  const hp = handPiece(), stacking = hp && (hp.kind === "block" || hp.kind === "tile" || hp.stack);
  if (!B.carry && !stacking && B.near && pieceUnderMouse() === B.near) buildPickUp(B.near); else buildPlace();
});
addEventListener("contextmenu", e => { if (state === "build") e.preventDefault(); });
(function buildControls() {
  $("buildCats").addEventListener("click", e => { const b = e.target.closest("button"); if (b) buildPick(b.dataset.c, 0); });
  $("buildItems").addEventListener("click", e => { const b = e.target.closest("button"); if (b) buildPick(null, +b.dataset.i); });
  const tap = (id, fn) => $(id).addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); if (state === "build") fn(); });
  tap("bTurn", buildTurn); tap("bPlace", buildPlace); tap("bPickUp", () => buildPickUp(B.near)); tap("bDelete", () => { if (B.carry) { B.carry = null; B.ghostKey = ""; popText("BINNED"); } else buildRemove(B.near); }); tap("bInside", buildToggleInterior); tap("bUndo", buildUndo); tap("bDone", stopBuild); tap("bView", () => setView(cam.view + 1));
  $("buildBtn").addEventListener("click", startBuild);
  const gb = $("bGather");
  gb.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); B.gathering = true; });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) gb.addEventListener(ev, () => { B.gathering = false; });
  addEventListener("keydown", e => {
    if (state !== "build" || e.repeat) return;
    if (e.code === "KeyR") buildTurn();
    else if (e.code === "Enter" || e.code === "KeyF") buildPlace();
    else if (e.code === "KeyX") buildPickUp(B.near);
    else if (e.code === "Delete" || e.code === "Backspace") { if (B.carry) { B.carry = null; B.ghostKey = ""; } else buildRemove(B.near); }
    else if (e.code === "KeyI") buildToggleInterior();
    else if (e.code === "KeyZ") buildUndo();
    else if (e.code === "Space") jump();
    else if (e.code === "Escape") stopBuild();
    else if (e.code === "BracketRight" || e.code === "Period") buildPick(null, (B.i + 1) % catPieces().length);
    else if (e.code === "BracketLeft" || e.code === "Comma") buildPick(null, (B.i - 1 + catPieces().length) % catPieces().length);
    else if (/^Digit[1-9]$/.test(e.code)) { const c = catList()[+e.code.slice(5) - 1]; if (c) buildPick(c, 0); }
  });
})();

/* ---------- town planning ----------
   Every place gets what a real neighbourhood has, set back from its open middle:
   a market row with a seller at every stall, a kiosk, a billboard by the road, and
   its district's own life: washing lines and hand carts in the Lower City, a freight
   depot in the Middle City, fountains and planted beds up the hill, gardens in the
   Restored City, rock spires and a fuel stop in the desert. */
const stalls = [];      // { x, z, yaw, q }: someone stands behind each one
const swayers = [];     // trees and plants that move in the wind
const leafMats = [0x3f6a34, 0x4f7d3a, 0x5d8f43, 0x2f5a2c].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }));
const flowerMats = [0xd9475a, 0xf2b544, 0xe7e1f2, 0xb16cd9, 0xf58b3c].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
// Stalls in different colours: the awnings and paint take a tint, so no two look the same.
const STALL_TINTS = [0xffffff, 0x8fd18a, 0x86b6ff, 0xffd06b, 0xd59cff, 0xff9c7a, 0x7fe0d0];
function tintStall(root, i) {
  const t = new THREE.Color(STALL_TINTS[i]);
  root.traverse(o => { if (o.isMesh && o.material && o.material.color) { o.material = o.material.clone(); o.material.color.multiply(t); } });
}
const STREET_PROPS = [];   // the street pieces the city put down: each can be picked up and moved like any piece
const washPoleMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.5, metalness: 0.6 }), washFootMat = new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.9 });
// A washing line stands on two poles planted in the ground at its ends.
function addWashPoles(m) {
  m.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(m);
  const along = (bb.max.x - bb.min.x) > (bb.max.z - bb.min.z), cxw = (bb.min.x + bb.max.x) / 2, czw = (bb.min.z + bb.max.z) / 2, half = (along ? bb.max.x - bb.min.x : bb.max.z - bb.min.z) / 2 - 0.12;
  for (const s of [-1, 1]) {
    const px = along ? cxw + s * half : cxw, pz = along ? czw : czw + s * half, g = terrainAt(px, pz), poleH = bb.max.y - g - 0.05;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, poleH, 8), washPoleMat);
    pole.position.set(px, g + poleH / 2, pz); pole.castShadow = true; m.add(pole); m.worldToLocal(pole.position); pole.scale.divideScalar(m.scale.x);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.12, 10), washFootMat);
    foot.position.set(px, g + 0.06, pz); m.add(foot); m.worldToLocal(foot.position); foot.scale.divideScalar(m.scale.x);
  }
}
async function placeThing(name, x, z, yaw, size, { h = null, solid = true, walk = false, low = false, pad = 0.6 } = {}) {
  if (onRoad(x, z, size * 0.45) || onRiver(x, z, size * 0.6) || ridgeAt(x, z) > 0.3 || blocked(x, z, size * 0.5 + pad)) return null;
  const src = await staticModel(name);
  if (!src) return null;
  const m = src.clone(true);
  m.rotation.y = yaw;
  const box = new THREE.Box3().setFromObject(m), sz = box.getSize(new THREE.Vector3());
  m.scale.setScalar(h ? h / Math.max(0.01, sz.y) : size / Math.max(0.01, sz.x, sz.z));
  const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3());
  const base = terrainAt(x, z);
  m.position.set(x - c.x, base - b2.min.y, z - c.z);
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(m);
  const bb = new THREE.Box3().setFromObject(m);
  if (name === "washline") addWashPoles(m);
  let blk = null;
  if (solid) {
    // Some props stand on legs: only the legs block. A billboard is a panel high on two posts, so you
    // walk under it; a water tank on its tower, a bus shelter you can walk into.
    const LEGS = { billboard: 0.22, watertank: 0.3, busstop: 0 };
    let x0 = bb.min.x, x1 = bb.max.x, z0 = bb.min.z, z1 = bb.max.z, top = bb.max.y, low2 = low;
    if (name in LEGS) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, k = LEGS[name];
      if (name === "billboard") {   // the base beam only, a step you can cross
        const along = (x1 - x0) > (z1 - z0);
        if (along) { z0 = cz - 0.35; z1 = cz + 0.35; } else { x0 = cx - 0.35; x1 = cx + 0.35; }
        top = base + 0.45; low2 = true;
      } else if (k > 0) { x0 = cx - (cx - x0) * k * 2; x1 = cx + (x1 - cx) * k * 2; z0 = cz - (cz - z0) * k * 2; z1 = cz + (z1 - cz) * k * 2; }
    }
    if (name !== "busstop") { blk = { minX: x0, maxX: x1, minZ: z0, maxZ: z1, top, base, walk: walk || name === "billboard", low: low2, mesh: m, mats: [], faded: false, prop: name }; blockers.push(blk); }
  }
  STREET_PROPS.push({ id: "prop:" + name + ":" + Math.round(x) + "," + Math.round(z), name, m, blk, x, z, yaw, w: bb.max.x - bb.min.x, d: bb.max.z - bb.min.z, h: bb.max.y - bb.min.y });
  return { m, b: blk, x, z };
}
// A tree that sways: a trunk and a few overlapping leaf clumps, each its own green.
// Trees from the nature kit: five leafy kinds and five twisted ones (the dry places get the twisted
// ones, like thorn trees), each a different shape, scaled to the height asked for.
const NATURE = {};
const natureModel = n => NATURE[n] || (NATURE[n] = loadGLB("models/nature/" + n + ".glb").then(g => {
  g.scene.traverse(o => { if (o.isMesh) { o.castShadow = !phone; o.receiveShadow = true; for (const m of [].concat(o.material)) if (m.map && m.transparent) { m.alphaTest = 0.4; m.transparent = false; } } });
  return g.scene;
}).catch(() => null));
async function natureAt(name, x, z, h, yaw) {
  const src = await natureModel(name); if (!src) return null;
  const g = src.clone(true), box = new THREE.Box3().setFromObject(g), sz = box.getSize(new THREE.Vector3());
  g.scale.setScalar(h / Math.max(0.01, sz.y)); g.rotation.y = yaw;
  const base = terrainAt(x, z); g.position.set(x, base - box.min.y * g.scale.y, z);
  scene.add(g); FAR_CULL.push(g);
  return g;
}
async function addTree(x, z, h, r, dry) {
  if (onRoad(x, z, 2) || onRiver(x, z, 3) || ridgeAt(x, z) > 0.3 || blocked(x, z, 1.2)) return;
  const kind = (dry ? "twistedtree_" : "commontree_") + (1 + Math.floor(r() * 5));
  const base = terrainAt(x, z);
  blockers.push({ minX: x - 0.35, maxX: x + 0.35, minZ: z - 0.35, maxZ: z + 0.35, top: base + h, base, mats: [] });
  const g = await natureAt(kind, x, z, h, r() * 6.28);
  if (g) { g.userData.tree = true; swayers.push({ g, ph: r() * 6.28, amp: 0.02 + r() * 0.015 }); }
}
// A flower bed: a low bush with flowers dotted over it.
function addBed(x, z, w, r) {
  if (onRoad(x, z, w) || onRiver(x, z, 2) || ridgeAt(x, z) > 0.3 || blocked(x, z, w * 0.6)) return;
  const kinds = ["bush_common_flowers", "bush_common", "flower_3_group", "flower_4_group", "fern_1", "plant_7"];
  return natureAt(kinds[Math.floor(r() * kinds.length)], x, z, 0.8 + r() * 0.7 + w * 0.15, r() * 6.28);
}
// Green places get greenery scattered through them: bushes, flowers, ferns and young trees, kept
// off the roads and out of buildings. More of it in the leafy suburbs.
async function scatterGreenery() {
  const REALS = window.GILL_REAL || {}, r = rng(4242), jobs = [];
  for (const q of S.quadrants) {
    const style = (REALS[q.id] || {}).style, green = districtOf(q) === "rc" || ["tuscan", "suburb", "hatfield", "mall"].includes(style);
    const dry = districtOf(q) === "de" || districtOf(q) === "lc" || ["township", "rdp"].includes(style);
    const nBed = green ? 34 : 10, nTree = green ? 14 : dry ? 6 : 5;
    for (let i = 0; i < nBed; i++) { const x = q.x0 + 4 + r() * (q.w - 8), z = q.z0 + 4 + r() * (q.d - 8); jobs.push(Promise.resolve(addBed(x, z, 1.5 + r(), r))); }
    for (let i = 0; i < nTree; i++) { const x = q.x0 + 6 + r() * (q.w - 12), z = q.z0 + 6 + r() * (q.d - 12); jobs.push(Promise.resolve(addTree(x, z, 5 + r() * 5, r, dry))); }
  }
  await Promise.all(jobs);
}
// Dust: running on sand kicks up little clouds at his feet.
const dust = { pool: [], t: 0, tex: null };
function dustTex() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, "rgba(255,240,215,.9)"); gr.addColorStop(1, "rgba(255,240,215,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
function onSand(x, z) { const q = zoneAt(x, z); return q ? districtOf(q) === "de" : !(S.quadrants.some(k => (districtOf(k) === "rc" || districtOf(k) === "uc") && Math.hypot(Math.max(0, k.x0 - x, x - k.x0 - k.w), Math.max(0, k.z0 - z, z - k.z0 - k.d)) < 30)) && !onRoad(x, z, 0); }
function updateDust(dt) {
  if (!dust.tex) dust.tex = dustTex();
  dust.t -= dt;
  if (koda && koda.moving && !air && dust.t <= 0 && onSand(koda.pos.x, koda.pos.z)) {
    dust.t = koda.sneaking ? 0.3 : 0.08;
    let p = dust.pool.find(p => p.life <= 0);
    if (!p && dust.pool.length < 40) { p = { s: new THREE.Sprite(new THREE.SpriteMaterial({ map: dust.tex, color: 0xd9b98a, transparent: true, depthWrite: false })), life: 0 }; scene.add(p.s); dust.pool.push(p); }
    if (p) { const f = forward(koda); p.s.position.set(koda.pos.x - f.x * 0.3 + (Math.random() - 0.5) * 0.4, koda.pos.y + 0.15, koda.pos.z - f.y * 0.3 + (Math.random() - 0.5) * 0.4); p.life = 0.9; p.s.visible = true; }
  }
  for (const p of dust.pool) {
    if (p.life <= 0) { p.s.visible = false; continue; }
    p.life -= dt; const k = 1 - p.life / 0.9;
    p.s.scale.setScalar(0.5 + k * 1.6); p.s.position.y += dt * 0.5; p.s.material.opacity = 0.55 * (1 - k);
  }
}
function updateSway(now) {
  const t = now / 1000;
  for (const s of swayers) { s.g.rotation.z = Math.sin(t * 1.3 + s.ph) * s.amp; s.g.rotation.x = Math.sin(t * 0.9 + s.ph * 1.7) * s.amp * 0.7; }
}
async function buildTownPlan() {
  const jobs = [];
  for (const q of S.quadrants) {
    const r = rng(q.id.charCodeAt(2) * 911 + 31), cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2, dist = districtOf(q);
    const face = (x, z) => Math.atan2(cx - x, cz - z);   // turned to look into the middle
    // Food stalls along the pavements of this place's streets, facing the road, each one different.
    // The place's longest street stretches (real ones bend), longest first, four stalls in all.
    const runs = [];
    for (const st of WD.roads.filter(rd => rd.street && rd.place === q.id && rd.width >= 6)) for (let i = 0; i + 1 < st.points.length; i++) {
      const [ax, az] = st.points[i], [bx, bz] = st.points[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (L > 24) runs.push({ st, ax, az, bx, bz, L });
    }
    runs.sort((a, b) => b.L - a.L);
    for (let k = 0; k < 4 && runs.length; k++) {
      const { st, ax, az, bx, bz, L } = runs[k % runs.length];
      const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, off = st.width / 2 + 2.6;
      {
        const side = k % 2 ? 1 : -1, t = L * (0.2 + 0.6 * ((k * 0.37 + r() * 0.2) % 1));
        const x = ax + ux * t + nx * off * side, z = az + uz * t + nz * off * side;
        if (Math.hypot(x - cx, z - cz) < 14) continue;   // the crossing in the middle stays clear
        const yaw = Math.atan2(-nx * side, -nz * side);   // counter to the road
        const kind = r() < 0.75 ? "stall" : "booth";
        jobs.push(placeThing(kind, x, z, yaw, kind === "stall" ? 3.6 + r() * 1.2 : 2.4, { pad: 0.2 }).then(t => {
          if (!t) return;
          tintStall(t.m, Math.floor(r() * STALL_TINTS.length));
          if (!q.hasTrade && t.b) { q.hasTrade = true; t.b.store = { lc: "wood", mc: "metal", uc: "glass", rc: "stone", de: "sand" }[dist] || "general"; }
          const fx = -nx * side, fz = -nz * side;   // the seller stands on the far side, facing the road
          stalls.push({ x: x - fx * 2.2, z: z - fz * 2.2, yaw: Math.atan2(fx, fz) + Math.PI, q });
        }));
      }
    }
    // Every place has a general store (the kiosk), and its first stall is its own trade.
    jobs.push(placeThing("booth", cx + 20, cz - 15, face(cx + 20, cz - 15), 2.6).then(t => { if (t && t.b) t.b.store = "general"; }));
    jobs.push(placeThing("billboard", cx - 24, cz - 20, face(cx - 24, cz - 20), 12, { h: 10 }));
    if (dist === "lc") {
      for (let i = 0; i < 3; i++) { const x = q.x0 + 14 + r() * (q.w - 28), z = q.z0 + 14 + r() * (q.d - 28); if (Math.hypot(x - cx, z - cz) > 22) jobs.push(placeThing("washline", x, z, r() * 3, 5, { solid: false })); }
      jobs.push(placeThing("handcart", cx - 14, cz + 10, r() * 6, 2.4, { walk: true, low: true }));
      jobs.push(placeThing("chimney", cx + 24, cz + 8, 0, 1.2, { h: 6 }));
      jobs.push(placeThing("vent", cx + 22, cz + 22, 0, 2.2, { walk: true, low: true }));
      jobs.push(placeThing("generator", cx - 22, cz + 6, face(cx - 22, cz + 6), 2.6, { walk: true }));
      jobs.push(placeThing("firepit", cx - 4, cz - 22, 0, 7, { solid: false }));
      jobs.push(placeThing("cage", cx + 6, cz - 24, r() * 3, 2.2, { walk: true }));
    } else if (dist === "mc") {
      // A freight depot: stacked containers, a conveyor and a hauler parked up.
      for (let i = 0; i < 4; i++) jobs.push(placeThing("container", cx - 26 + (i % 2) * 7, cz - 8 + Math.floor(i / 2) * 3.2, Math.PI / 2 * 0, 6.2, { walk: true, pad: 0.1 }));
      jobs.push(placeThing("conveyor", cx - 18, cz + 4, 0, 4, { walk: true, low: true }));
      jobs.push(placeThing("turnstile", cx + 10, cz - 22, 0, 3.2));
      jobs.push(placeThing("valve", cx + 24, cz - 6, 0, 2.2, { walk: true }));
      jobs.push(placeThing("filter", cx - 6, cz - 24, 0, 2.2, { walk: true }));
      jobs.push(placeThing("mast", cx + 2, cz + 26, 0, 1.4, { h: 8 }));
    } else if (dist === "uc" || dist === "rc") {
      jobs.push(placeThing("fountain", cx + 22, cz - 2, 0, 8, { walk: true }));
      const trees = dist === "rc" ? 16 : 9, beds = dist === "rc" ? 12 : 8, hedges = dist === "rc" ? 6 : 8;
      for (let i = 0; i < trees; i++) { const a = r() * Math.PI * 2, d = 18 + r() * Math.min(q.w, q.d) * 0.35; jobs.push(Promise.resolve(addTree(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 5 + r() * 4, r))); }
      for (let i = 0; i < beds; i++) { const a = r() * Math.PI * 2, d = 16 + r() * Math.min(q.w, q.d) * 0.35; jobs.push(Promise.resolve(addBed(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 2 + r() * 1.5, r))); }
      for (let i = 0; i < hedges; i++) { const a = i / hedges * Math.PI * 2, d = 15; jobs.push(placeThing("hedge", cx + Math.cos(a) * d, cz + Math.sin(a) * d, a, 3, { walk: true, low: true, pad: 0.2 })); }
      if (dist === "uc") jobs.push(placeThing("commtower", cx - 26, cz + 22, 0, 3, { h: 16 }));
    } else if (dist === "de") {
      for (let i = 0; i < 4; i++) { const x = q.x0 + 10 + r() * (q.w - 20), z = q.z0 + 10 + r() * (q.d - 20); if (Math.hypot(x - cx, z - cz) > 24) jobs.push(placeThing("rocks", x, z, r() * 6, 3, { h: 6 + r() * 5 })); }
      jobs.push(placeThing("skiff", cx - 22, cz + 8, r() * 6, 7));
      jobs.push(placeThing("firepit", cx + 4, cz - 22, 0, 7, { solid: false }));
      // A fuel stop: the shelter, a generator and two pumps, with a hauler filling up.
      jobs.push(placeThing("shelter", cx + 24, cz + 6, face(cx + 24, cz + 6), 7));
      jobs.push(placeThing("pump", cx + 18, cz + 12, -Math.PI / 2, 1, { h: 2 }));
      jobs.push(placeThing("pump", cx + 18, cz + 16, -Math.PI / 2, 1, { h: 2 }));
      jobs.push(placeThing("barrels", cx + 30, cz + 10, r() * 6, 2.4, { h: 1.2, walk: true }));
      jobs.push(placeThing("generator", cx + 28, cz + 16, 0, 2.4, { walk: true }));
    }
    // Street life everywhere: a bus shelter by the road, a phone box, a produce table by the kiosk,
    // and each district's own bits (water tanks and drums down the hill, dishes and planters up it).
    if (runs.length) { const { st, ax, az, bx, bz, L } = runs[0], ux = (bx - ax) / L, uz = (bz - az) / L, off = st.width / 2 + 2.2;
      const x = ax + ux * L * 0.72 + uz * off, z = az + uz * L * 0.72 - ux * off; jobs.push(placeThing("busstop", x, z, Math.atan2(-uz, ux) + Math.PI / 2, 4, { h: 3, pad: 0.3 })); }
    jobs.push(placeThing("phonebox", cx + 16, cz - 19, face(cx + 16, cz - 19), 1.2, { h: 2.4 }));
    jobs.push(placeThing("fruitcart", cx + 20, cz - 15, face(cx + 20, cz - 15), 2.4, { h: 2.4, pad: 0.3 }));
    jobs.push(placeThing("wheeliebin", cx + 14, cz - 21, face(cx + 14, cz - 21), 0.8, { h: 1.1, pad: 0.2 }));
    jobs.push(placeThing("trolley", cx + 25, cz - 9, r() * 6, 1, { h: 1, walk: true, pad: 0.2 }));
    jobs.push(placeThing("hawker", cx + 12, cz - 14, face(cx + 12, cz - 14), 2, { h: 2.3, pad: 0.3 }));
    jobs.push(placeThing("parkbench", cx - 8, cz + 21, face(cx - 8, cz + 21), 1.8, { h: 0.9, walk: true, pad: 0.2 }));
    jobs.push(placeThing("substation", cx + 27, cz + 20, face(cx + 27, cz + 20), 2, { h: 1.9, pad: 0.3 }));
    if (dist === "lc" || dist === "de") { jobs.push(placeThing("tap", cx - 21, cz - 6, 0, 1, { h: 1.2, walk: true, pad: 0.2 })); jobs.push(placeThing("mieliestand", cx + 9, cz - 22, face(cx + 9, cz - 22), 1.6, { h: 1.1, walk: true, pad: 0.2 })); }
    if (dist === "mc" || dist === "uc") { jobs.push(placeThing("atm", cx - 14, cz - 20, face(cx - 14, cz - 20), 1, { h: 2.2, pad: 0.2 })); jobs.push(placeThing("aloe", cx + 6, cz + 24, 0, 1.2, { h: 1.8, pad: 0.2 })); jobs.push(placeThing("aloe", cx - 6, cz + 24, 0, 1.2, { h: 1.8, pad: 0.2 })); }
    // a kickabout pitch: two goals facing each other, a little stand, and a jungle gym for the small ones
    if (dist === "lc" || dist === "mc") {
      const px = cx - 30, pz = cz - 28;
      jobs.push(placeThing("goal", px - 13, pz, Math.PI / 2, 7.3, { h: 2.4, pad: 0.2 }));
      jobs.push(placeThing("goal", px + 13, pz, -Math.PI / 2, 7.3, { h: 2.4, pad: 0.2 }));
      jobs.push(placeThing("bleacher", px, pz + 10, Math.PI, 6, { h: 2.6, pad: 0.3 }));
      jobs.push(placeThing("junglegym", px + 20, pz + 10, r() * 6, 3.5, { h: 3, pad: 0.3 }));
    }
    if (runs.length > 2) { const { st, ax, az } = runs[2], off = st.width / 2 + 1; jobs.push(placeThing("signpost", ax + off, az + off, 0, 0.6, { h: 3, pad: 0.2 })); }
    if (dist === "lc" || dist === "de") jobs.push(placeThing("braai", cx - 18, cz + 14, r() * 6, 1.1, { h: 1, walk: true, pad: 0.3 }));
    jobs.push(placeThing("produce", cx + 23, cz - 12, face(cx + 23, cz - 12), 2, { h: 1.4, walk: true, pad: 0.2 }));
    if (dist === "lc" || dist === "mc") {
      jobs.push(placeThing("watertank", cx - 26, cz - 24, r() * 6, 3, { h: 6 }));
      for (let i = 0; i < 2; i++) jobs.push(placeThing("barrels", cx - 18 + i * 30, cz + 24 - i * 6, r() * 6, 2.4, { h: 1.2, walk: true }));
    }
    if (dist === "mc" || dist === "uc") jobs.push(placeThing("dish", cx + 26, cz + 24, r() * 6, 2.5, { h: 4 }));
    if (dist === "uc" || dist === "rc") for (let i = 0; i < (dist === "rc" ? 6 : 4); i++) { const a = i / (dist === "rc" ? 6 : 4) * Math.PI * 2 + 0.4, d = 12; jobs.push(placeThing("planter", cx + Math.cos(a) * d, cz + Math.sin(a) * d, r() * 6, 1.4, { h: 1.6, pad: 0.2 })); }
    // Street cats: one sat up, one curled, somewhere quiet.
    for (let i = 0; i < 2; i++) { const a = r() * Math.PI * 2, d = 10 + r() * 16; jobs.push(placeThing(i ? "cat2" : "cat", cx + Math.cos(a) * d, cz + Math.sin(a) * d, r() * 6, 0.4, { h: i ? 0.25 : 0.42, solid: false }).then(t => { if (t) critters.push({ m: t.m, base: t.m.scale.y, ph: r() * 6 }); })); }
    // A few palms and shrubs out in the dry places too, so nowhere is bare.
    if (dist === "de" || dist === "lc") for (let i = 0; i < 3; i++) { const a = r() * Math.PI * 2, d = 20 + r() * 18; jobs.push(Promise.resolve(addTree(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 4 + r() * 2, r, true))); }
  }
  await Promise.all(jobs);
  await scatterGreenery();
  await placeWild();
  // Wreckage left by the Veil: toppled masts and chimneys, split containers, scrap. Gather metal from it.
  const dr = rng(777);
  for (const q of S.quadrants) for (let i = 0; i < 2; i++) {
    const cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2, a = dr() * 6.28, d = 20 + dr() * Math.min(q.w, q.d) * 0.3;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (onRoad(x, z, 5) || blocked(x, z, 3.5) || onRiver(x, z, 4)) continue;
    const g = new THREE.Group(), base = terrainAt(x, z);
    const hero = ["carwreck", "lampfall", "trafficfall"][(S.quadrants.indexOf(q) + i) % 3];
    for (const [name, size, rx, rz, ox, oz] of [[hero, hero === "carwreck" ? 4 : 5, 0, 0, 0.5, -0.4], ["container", 5, 0.25, 0.5, 2.2, 1.5], ["chimney", 5, 1.45, 0.6, -2, -1.4]]) {
      const src = await staticModel(name); if (!src) continue;
      const m = src.clone(true), bx = new THREE.Box3().setFromObject(m), sz = bx.getSize(new THREE.Vector3());
      m.scale.setScalar(size / Math.max(sz.x, sz.y, sz.z)); m.rotation.set(rx, dr() * 6, rz);
      const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3()); m.position.set(ox - c.x, -b2.min.y - 0.3, oz - c.z);
      m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.material = o.material.clone(); o.material.color.multiplyScalar(0.7); } });
      g.add(m);
    }
    for (let k = 0; k < 8; k++) { const ch = new THREE.Mesh(propGeo, rubbleMat); const sz = 0.3 + dr() * 0.7; ch.scale.set(sz, sz * 0.6, sz); ch.position.set((dr() - 0.5) * 5, sz * 0.25, (dr() - 0.5) * 4); ch.rotation.set(dr(), dr() * 3, dr()); ch.castShadow = true; g.add(ch); }
    g.position.set(x, base, z); scene.add(g);
    blockers.push({ minX: x - 2.6, maxX: x + 2.6, minZ: z - 2.2, maxZ: z + 2.2, top: base + 1.4, base, walk: true, low: false, mesh: g, mats: [], prop: "debris" });
  }
  // Air traffic: haulers and shuttles fly loops high over the city.
  const fr = rng(2024);
  for (const [name, size, n] of [["hauler", 24, 2], ["shuttle", 20, 2]]) for (let i = 0; i < n; i++) {
    const src = await staticModel(name); if (!src) continue;
    const m = src.clone(true), box = new THREE.Box3().setFromObject(m), sz = box.getSize(new THREE.Vector3());
    m.scale.setScalar(size / Math.max(sz.x, sz.z));
    m.rotation.y = Math.PI / 2;   // made nose towards -x: turned so it flies nose first along +z
    const c = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()); m.position.sub(c);
    const g = new THREE.Group(); g.add(m); m.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g);
    addNavLights(g, new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()));
    flyers.push(newFlyer(g, 72 + fr() * 28, 16 + fr() * 6, 0.18, fr));
  }
  // Sky taxis: hover cars on the skyway, lower and quicker, above the main roads.
  if (!phone) for (let i = 0; i < 6; i++) {
    const kind = CAR_KINDS[i % CAR_KINDS.length], c = await makeCar(kind); if (!c) continue;
    c.glow.visible = false;
    addNavLights(c.g, new THREE.Vector3(kind.len * 0.45, 1.4, kind.len));
    flyers.push(newFlyer(c.g, 38 + fr() * 12, 20 + fr() * 6, 0.45, fr, c));
  }
}
// Cats breathe, and now and then look round.
const critters = [];
function updateCritters(now) {
  const t = now / 1000, dt = Math.min(0.1, updateCritters.last ? t - updateCritters.last : 0); updateCritters.last = t;
  for (const c of critters) {
    if (!c.m.parent) continue;
    c.m.scale.y = c.base * (1 + Math.sin(t * 2.4 + c.ph) * 0.025);
    const w = c.wild; if (!w || !c.m.visible) continue;
    // Wild animals graze about their home ground, and run off when Koda comes close.
    const kx = koda ? koda.pos.x - c.m.position.x : 99, kz = koda ? koda.pos.z - c.m.position.z : 99, kd = Math.hypot(kx, kz);
    if (w.shy && kd < 7) { w.tx = c.m.position.x - kx / kd * 14; w.tz = c.m.position.z - kz / kd * 14; w.run = 2.5; }
    const dx = w.tx - c.m.position.x, dz = w.tz - c.m.position.z, d = Math.hypot(dx, dz);
    if (d < 0.4) { if (Math.random() < 0.004) { const a = Math.random() * 6.28, rr = Math.random() * 10; w.tx = w.hx + Math.cos(a) * rr; w.tz = w.hz + Math.sin(a) * rr; w.run = 1; } continue; }
    const step = Math.min(d, w.speed * (w.run || 1) * dt), nx = c.m.position.x + dx / d * step, nz = c.m.position.z + dz / d * step;
    if (onRoad(nx, nz, 1) || blocked(nx, nz, 0.4)) { w.tx = w.hx; w.tz = w.hz; continue; }
    c.m.position.x = nx; c.m.position.z = nz; c.m.position.y += (terrainAt(nx, nz) - w.y0) - (c.m.position.y - w.my0); 
    c.m.rotation.y = Math.atan2(dx, dz) + (w.face || 0);
  }
}
// The open land between places: desert plants everywhere, thickest out east, and its animals.
const WILD_PLANTS = [["cactus", 2.4], ["cactus2", 1.8], ["aloe", 1.4], ["aloe2", 1.2], ["succulent", 0.6], ["acacia", 7], ["baobab", 10], ["tumbleweed", 0.9], ["grasstuft", 0.5], ["deadtree", 5], ["bush", 1.2]];
const WILD_ANIMALS = [["springbok", 1.3, 1.2, 1], ["gemsbok", 1.7, 1, 1], ["ostrich", 2.3, 1.4, 1], ["jackal", 0.8, 1.3, 1], ["hyena", 1.1, 1, 1], ["camel", 2.6, 0.6, 0], ["tortoise", 0.4, 0.15, 0], ["lizard", 0.25, 0.8, 1], ["scorpion", 0.15, 0.3, 0], ["snake", 0.15, 0.4, 1], ["vulture", 0.9, 0, 0]];
async function placeWild() {
  const r = rng(4242), jobs = [];
  const open = (x, z) => !S.quadrants.some(q => x > q.x0 - 8 && x < q.x0 + q.w + 8 && z > q.z0 - 8 && z < q.z0 + q.d + 8);
  const spot = () => { const east = r() < 0.55; return [east ? 560 + r() * (WORLD_W - 570) : 10 + r() * (WORLD_W - 20), 10 + r() * (WORLD_H - 20)]; };
  for (let i = 0; i < (phone ? 260 : 700); i++) {
    const [x, z] = spot(); if (!open(x, z)) continue;
    const [n, h] = WILD_PLANTS[Math.floor(r() * WILD_PLANTS.length)], hh = h * (0.8 + r() * 0.5);
    jobs.push(placeThing("d-" + n, x, z, r() * 6, Math.max(0.6, hh * 0.5), { h: hh, solid: hh > 3, pad: 0.2 }).then(t => { if (t) FAR_CULL.push(t.m); }));
  }
  for (let i = 0; i < (phone ? 70 : 180); i++) {
    const [x, z] = spot(); if (!open(x, z)) continue;
    const [n, h, speed, shy] = WILD_ANIMALS[Math.floor(r() * WILD_ANIMALS.length)];
    jobs.push(placeThing("d-" + n, x, z, r() * 6, Math.max(0.4, h * 0.6), { h, solid: false, pad: 0.2 }).then(t => {
      if (!t) return; FAR_CULL.push(t.m);
      critters.push({ m: t.m, base: t.m.scale.y, ph: r() * 6, wild: speed ? { hx: x, hz: z, tx: x, tz: z, speed, shy: !!shy, y0: terrainAt(x, z), my0: t.m.position.y, face: 0 } : null });
    }));
  }
  await Promise.all(jobs);
}
/* Air traffic flies like aircraft: long straight legs across the city from one waypoint to the
   next, turning gently and banking into the turn, holding its height, with red and green lights
   on its sides and a white light blinking at the tail. */
const flyers = [];
const navMats = { r: new THREE.MeshBasicMaterial({ color: 0xff2a2a, fog: false }), g: new THREE.MeshBasicMaterial({ color: 0x2aff6a, fog: false }), w: new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }) };
const navGeo = new THREE.SphereGeometry(0.22, 8, 6);
function addNavLights(g, size) {
  const L = new THREE.Mesh(navGeo, navMats.r), R = new THREE.Mesh(navGeo, navMats.g), T = new THREE.Mesh(navGeo, navMats.w);
  L.position.set(size.x * 0.5, 0, 0); R.position.set(-size.x * 0.5, 0, 0); T.position.set(0, size.y * 0.3, -size.z * 0.5);
  const k = Math.max(1, size.x / 6); for (const m of [L, R, T]) { m.scale.setScalar(k); g.add(m); }
  g.userData.strobe = T;
}
function flyerWaypoint(f) {
  const pad = 120, r = f.rnd;
  f.tx = -pad + r() * (WORLD_W + pad * 2); f.tz = -pad + r() * (WORLD_H + pad * 2);
}
function newFlyer(g, y, speed, turn, r, car = null) {
  const f = { g, y, speed, turn, rnd: r, car, x: r() * WORLD_W, z: r() * WORLD_H, yaw: r() * 6.28, bank: 0, t: r() * 10 };
  flyerWaypoint(f); return f;
}
function updateFlyers(dt) {
  for (const f of flyers) {
    f.t += dt;
    const want = Math.atan2(f.tx - f.x, f.tz - f.z), d = Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw));
    const rate = clamp(d, -f.turn, f.turn);   // a steady, limited turn rate
    f.yaw += rate * dt;
    f.bank += (-rate / f.turn * 0.35 - f.bank) * Math.min(1, dt * 1.5);
    f.x += Math.sin(f.yaw) * f.speed * dt; f.z += Math.cos(f.yaw) * f.speed * dt;
    if (Math.hypot(f.tx - f.x, f.tz - f.z) < 60) flyerWaypoint(f);
    f.g.position.set(f.x, f.y + Math.sin(f.t * 0.5) * 0.6, f.z);
    f.g.rotation.set(0, f.yaw, 0); f.g.rotateZ(f.bank);
    if (f.car) f.car.body.rotation.set(0, 0, 0);
    const st = f.g.userData.strobe; if (st) st.visible = (f.t % 1.4) < 0.12;
  }
}

/* ---------- horses ----------
   Horses stand hitched at a rail in every place, and some enforcers ride: they patrol on
   horseback, see further from up there, and gallop after Koda, jumping down to fight once
   they reach him. Walk up to any horse without a rider and press ACTION to ride it; ACTION
   or JUMP gets off. A hit knocks a rider (Koda too) out of the saddle.
   Each horse is one mesh on its own little skeleton, built here from simple shapes, and it
   walks, trots and gallops with its legs in a real horse's order. */
const horses = [];
let HORSE_SEAT = 1.6;
let myHorse = null;   // the saddle, above the ground
// Bay, chestnut, black, dapple grey, palomino, dark bay, liver chestnut: kept deep enough to read against the sand.
const HORSE_COATS = [0x5a3018, 0x7a3a1c, 0x1e1813, 0x6a655e, 0x9a7440, 0x3a2212, 0x5e3a22];
const HORSE_CLOTHS = [0x2f5d8a, 0x8a6a2f, 0x3f6a34, 0x6a2f5d, 0x2f2f2f];
const ENFORCER_CLOTH = 0x7a1515;
// A real coat: fine hair grain running along the body, soft dapples, a lighter belly and a
// satin sheen, all worked out from where on the horse each point is (the horse has no texture of its own).
const horseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.02 });
horseMat.onBeforeCompile = sh => {
  sh.vertexShader = "varying vec3 vHP;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvHP = position;");
  sh.fragmentShader = `varying vec3 vHP;
    float hh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
    float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hh(i), hh(i + vec3(1,0,0)), f.x), mix(hh(i + vec3(0,1,0)), hh(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hh(i + vec3(0,0,1)), hh(i + vec3(1,0,1)), f.x), mix(hh(i + vec3(0,1,1)), hh(i + vec3(1,1,1)), f.x), f.y), f.z); }
  ` + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
    {
      float grain = vn(vHP * vec3(90.0, 90.0, 14.0)) * 0.6 + vn(vHP * vec3(160.0, 160.0, 30.0)) * 0.4;   // hair, running nose to tail
      float dapple = smoothstep(0.55, 0.8, vn(vHP * 5.0 + 3.1));
      float belly = 1.0 - smoothstep(0.95, 1.2, vHP.y);
      float coat = step(0.06, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
      diffuseColor.rgb *= mix(1.0, 0.86 + grain * 0.26, coat);
      diffuseColor.rgb += diffuseColor.rgb * dapple * 0.14 * coat;
      diffuseColor.rgb *= 1.0 + belly * 0.12 * coat;
    }`);
};
horseMat.customProgramCacheKey = () => "gill-horse";
const horseGeoCache = {};
// The skeleton at rest: [name, parent, x, y, z]. Legs are front left, front right, hind left, hind right.
const HORSE_BONES = [["root", -1, 0, 0, 0], ["body", 0, 0, 1.2, 0], ["neck", 1, 0, 1.38, 0.68], ["head", 2, 0, 1.86, 1.32], ["tail", 1, 0, 1.4, -0.92],
  ["lf", 1, 0.19, 1.02, 0.6], ["lf2", 5, 0.19, 0.55, 0.6], ["rf", 1, -0.19, 1.02, 0.6], ["rf2", 7, -0.19, 0.55, 0.6],
  ["lh", 1, 0.19, 1.02, -0.62], ["lh2", 9, 0.19, 0.55, -0.62], ["rh", 1, -0.19, 1.02, -0.62], ["rh2", 11, -0.19, 0.55, -0.62]];
function horseGeometry(coat, cloth) {
  const key = coat + ":" + cloth;
  if (horseGeoCache[key]) return horseGeoCache[key];
  const parts = [], dark = 0x1c1612, hoof = 0x2a2420, leather = 0x4a2e1a;
  const put = (g, bone, colour, fn) => { if (fn) fn(g); parts.push([g, bone, colour]); };
  put(new THREE.CapsuleGeometry(0.37, 1.2, 6, 14), 1, coat, g => { g.rotateX(Math.PI / 2); g.scale(0.95, 1.12, 1); g.translate(0, 1.2, 0); });
  put(new THREE.SphereGeometry(0.36, 12, 10), 1, coat, g => { g.scale(0.9, 1.05, 0.8); g.translate(0, 1.3, 0.62); });   // chest
  put(new THREE.CylinderGeometry(0.15, 0.3, 0.86, 12), 2, coat, g => { g.rotateX(0.95); g.translate(0, 1.62, 1.01); });
  put(new THREE.CylinderGeometry(0.08, 0.14, 0.58, 12), 3, coat, g => { g.rotateX(2.45); g.translate(0, 1.65, 1.52); });
  put(new THREE.SphereGeometry(0.15, 10, 8), 3, coat, g => { g.scale(0.85, 1, 1.2); g.translate(0, 1.88, 1.38); });
  put(new THREE.SphereGeometry(0.09, 8, 6), 3, dark, g => { g.scale(1, 0.8, 1); g.translate(0, 1.44, 1.69); });   // muzzle
  for (const s of [1, -1]) put(new THREE.ConeGeometry(0.04, 0.15, 6), 3, coat, g => { g.rotateX(-0.3); g.translate(s * 0.07, 2.04, 1.3); });
  put(new THREE.BoxGeometry(0.07, 0.2, 0.9), 2, dark, g => { g.rotateX(0.95 - Math.PI / 2); g.translate(0, 1.72, 0.95); });
  put(new THREE.CylinderGeometry(0.035, 0.1, 0.8, 7), 4, dark, g => { g.rotateX(-0.3); g.translate(0, 1.06, -1.04); });
  for (const [i, x, z] of [[5, 0.19, 0.6], [7, -0.19, 0.6], [9, 0.19, -0.62], [11, -0.19, -0.62]]) {
    put(new THREE.CylinderGeometry(0.08, z > 0 ? 0.1 : 0.13, 0.5, 8), i, coat, g => g.translate(x, 0.8, z));
    put(new THREE.CylinderGeometry(0.045, 0.06, 0.48, 7), i + 1, coat, g => g.translate(x, 0.32, z));
    put(new THREE.CylinderGeometry(0.068, 0.075, 0.09, 8), i + 1, hoof, g => g.translate(x, 0.045, z));
  }
  put(new THREE.BoxGeometry(0.72, 0.05, 0.86), 1, cloth, g => g.translate(0, 1.58, -0.06));
  put(new THREE.BoxGeometry(0.5, 0.12, 0.6), 1, leather, g => g.translate(0, 1.63, -0.06));
  put(new THREE.BoxGeometry(0.34, 0.16, 0.1), 1, leather, g => g.translate(0, 1.71, 0.22));
  // One geometry for the whole horse: positions, normals, a colour per part, and the bone it rides on.
  let nv = 0, ni = 0;
  for (const [g] of parts) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4), idx = new Uint32Array(ni);
  let v = 0, k = 0;
  const c = new THREE.Color();
  for (const [g, bone, colour] of parts) {
    c.setHex(colour);
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (v + i) * 3); nor.set([n.getX(i), n.getY(i), n.getZ(i)], (v + i) * 3);
      col.set([c.r, c.g, c.b], (v + i) * 3); si[(v + i) * 4] = bone; sw[(v + i) * 4] = 1;
    }
    for (let i = 0; i < g.index.count; i++) idx[k + i] = g.index.getX(i) + v;
    v += p.count; k += g.index.count; g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4)); geo.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return (horseGeoCache[key] = geo);
}
function makeHorse(x, z, yaw, { coat = HORSE_COATS[0], cloth = HORSE_CLOTHS[0], owner = "town" } = {}) {
  const bones = HORSE_BONES.map(([name]) => Object.assign(new THREE.Bone(), { name }));
  HORSE_BONES.forEach(([, p, bx, by, bz], i) => {
    if (p < 0) bones[i].position.set(bx, by, bz);
    else { const q = HORSE_BONES[p]; bones[i].position.set(bx - q[2], by - q[3], bz - q[4]); bones[p].add(bones[i]); }
  });
  const mesh = new THREE.SkinnedMesh(horseGeometry(coat, cloth), horseMat);
  mesh.add(bones[0]); mesh.castShadow = true; mesh.frustumCulled = false;
  const root = new THREE.Group(); root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  const B = {}; bones.forEach(b => { B[b.name] = b; });
  const h = { root, mesh, B, pos: new THREE.Vector3(x, terrainAt(x, z), z), yaw, v: 0, ph: Math.random(), t: Math.random() * 10, graze: 0, rider: null, owner, last: new THREE.Vector3(x, 0, z), hitched: false, key: Math.round(x) + ":" + Math.round(z) };   // key: the same horse on every player's screen
  h.pos.y = groundAt(x, z);
  root.position.copy(h.pos); root.rotation.y = yaw;
  scene.add(root); horses.push(h);
  return h;
}
function removeHorse(h) { scene.remove(h.root); const i = horses.indexOf(h); if (i >= 0) horses.splice(i, 1); }
// The gaits: which leg steps when (as a share of one stride) and how far the legs reach.
const GAITS = {
  walk: { stride: 1.7, amp: 0.32, lift: 0.7, off: { lf: 0.25, rf: 0.75, lh: 0, rh: 0.5 }, bob: 0.02 },
  trot: { stride: 2.6, amp: 0.48, lift: 1.0, off: { lf: 0, rh: 0, rf: 0.5, lh: 0.5 }, bob: 0.05 },
  gallop: { stride: 4.6, amp: 0.78, lift: 1.3, off: { lh: 0, rh: 0.1, lf: 0.45, rf: 0.55 }, bob: 0.09 }
};
function poseHorse(h, dt) {
  const B = h.B, v = h.v, t = (h.t += dt);
  const gait = v > 7 ? GAITS.gallop : v > 3.2 ? GAITS.trot : GAITS.walk;
  const moving = Math.min(1, v / 0.6);
  h.ph = (h.ph + dt * v / gait.stride) % 1;
  for (const leg of ["lf", "rf", "lh", "rh"]) {
    const s = (h.ph + gait.off[leg]) * Math.PI * 2, front = leg[1] === "f";
    B[leg].rotation.x = -gait.amp * Math.sin(s) * moving;
    // The leg folds while it swings forward through the air.
    B[leg + "2"].rotation.x = (front ? 1 : 0.6) * gait.lift * Math.max(0, Math.cos(s)) * moving;
  }
  const s2 = h.ph * Math.PI * 4;
  B.body.position.y = 1.2 + Math.abs(Math.sin(s2)) * gait.bob * moving;
  B.body.rotation.x = v > 7 ? Math.sin(h.ph * Math.PI * 2) * 0.06 : 0;
  // Standing: the head goes down to graze now and then, the tail swishes, an ear-flick nod.
  if (v < 0.3 && !h.rider) { h.graze -= dt; if (h.graze < -9) h.graze = 4 + Math.random() * 3; }
  else h.graze = Math.min(h.graze, 0);
  const down = h.graze > 0 ? 1 : 0;
  B.neck.rotation.x += ((h.graze > 0 ? 0.95 : v > 7 ? 0.25 : 0) + Math.sin(t * 1.3) * 0.03 - B.neck.rotation.x) * Math.min(1, dt * 2.5);
  B.head.rotation.x = Math.sin(t * 0.8) * 0.05 + down * 0.2;
  B.tail.rotation.z = Math.sin(t * (v > 3 ? 3 : 1.6)) * 0.28;
  B.tail.rotation.x = -0.25 - Math.min(0.7, v * 0.07);
}
function updateHorses(dt) {
  for (const h of horses) {
    if (h.rider) { h.pos.copy(h.rider.pos); h.yaw = h.rider.yaw; }
    const near = koda && Math.hypot(h.pos.x - koda.pos.x, h.pos.z - koda.pos.z) < 70;
    h.root.visible = near && !h.hidden;
    if (!near) { h.last.copy(h.pos); continue; }
    // Speed measured from how far it really moved, so the legs never slide.
    const moved = dt > 0 ? Math.hypot(h.pos.x - h.last.x, h.pos.z - h.last.z) / dt : 0;
    h.last.copy(h.pos);
    h.v += (Math.min(moved, 22) - h.v) * Math.min(1, dt * 8);
    h.root.position.copy(h.pos); h.root.rotation.y = h.yaw;
    poseHorse(h, dt);
  }
}
// A rider's pose: thighs out and forward over the saddle, knees bent, hands on the reins.
/* How Koda sits on each thing he rides. Tweak these per vehicle (hover-bike, taxi seat, bus...):
   spread  how far apart the knees go (radians, each side)
   thigh   how far the thighs come forward;  shin  how far the knees bend back
   reach   hands forward (0 to 1);  together  upper arms turned in, bringing the hands close
   reins   straps from his hands to the horse's head */
const MOUNT_POSE = {
  horse: { spread: 0.2, thigh: -1.25, shin: 1.35, reach: 0.8, together: 0.45, reins: true },
  scooter: { spread: 0.08, thigh: -1.4, shin: 1.45, reach: 0.7, together: 0.25 },
  slide: { spread: 0.12, thigh: -1.45, shin: 0.15, reach: 0.35, together: 0.3 },
  car: { spread: 0.14, thigh: -1.45, shin: 0.65, reach: 0.55, together: 0.3 }   // legs out under the dash, feet on the pedals, not hanging through the floor
};
function seatPose(root, pose = MOUNT_POSE.horse) {
  if (!root.userData.seat) root.userData.seat = ["UpLeg", "Leg"].map(part => ["Left", "Right"].map(sd => { let f = null; root.traverse(o => { if (!f && o.isBone && new RegExp("mixamorig:?" + sd + part + "$").test(o.name)) f = o; }); return f; }));
  root.updateMatrixWorld(true);
  root.getWorldQuaternion(_ai.rq);
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(_ai.rq).normalize(), ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(_ai.rq).normalize();
  const turn = (bone, axis, ang) => { if (!bone) return; bone.parent.getWorldQuaternion(_ai.pq); _ai.q.setFromAxisAngle(axis, ang); bone.quaternion.premultiply(_ai.pq.clone().invert().multiply(_ai.q).multiply(_ai.pq)); bone.updateMatrixWorld(true); };
  const [thighs, shins] = root.userData.seat;
  thighs.forEach((b, i) => { turn(b, ahead, (i === 0 ? 1 : -1) * pose.spread); turn(b, across, pose.thigh); });
  shins.forEach(b => turn(b, across, pose.shin));
  armsReach(root, pose.reach);
  // Hands in close together over the horse's neck, as if holding the reins.
  if (pose.together) {
    if (!root.userData.uppers) root.userData.uppers = ["Left", "Right"].map(sd => { let f = null; root.traverse(o => { if (!f && o.isBone && new RegExp("mixamorig:?" + sd + "Arm$").test(o.name)) f = o; }); return f; });
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(_ai.rq).normalize();
    root.userData.uppers.forEach((bn, i) => turn(bn, up, (i === 0 ? -1 : 1) * pose.together));
  }
}
function seat(a, on) {
  a.seated = on ? { kind: "horse", lift: HORSE_SEAT - (a.hipsH || 0.95) + 0.02 } : null;
  if (!on) { a.model.position.y = a.baseY; a.model.position.z = 0; }
}
// Koda gets on and off.
function nearHorse(r = 2.6) {
  let best = null, bd = r;
  for (const h of horses) { if (h.rider || h.remoteBy) continue; const d = Math.hypot(h.pos.x - koda.pos.x, h.pos.z - koda.pos.z); if (d < bd) { bd = d; best = h; } }
  return best;
}
function mount(h) {
  koda.pushing = null; input.sneak = false; $("btnSneak").classList.remove("on");
  h.hitched = false; h.rider = koda; koda.riding = h; h.v = 0; myHorse = h;   // the horse you ride is yours until you take another
  if (typeof lifeMounted === "function") lifeMounted(h);   // whose horse it is: yours, nobody's, or another player's (that's theft)
  koda.pos.set(h.pos.x, groundAt(h.pos.x, h.pos.z), h.pos.z); koda.face(h.yaw, 1);
  seat(koda, true); koda.play("idle", { fade: 0.1 });
  if (!save.rodeOnce) { save.rodeOnce = true; writeSave(); toast("Riding. Push further to trot, all the way (or Shift / RT) to gallop. ACTION or JUMP to get off.", 4); }
}
// The reins: a strap from each hand to the horse's bit, redrawn every frame.
const reinMat = new THREE.LineBasicMaterial({ color: 0x3a2414 });
let reins = null;
function updateReins() {
  const h = koda.riding;
  if (!h || !(MOUNT_POSE[(koda.seated || {}).kind] || {}).reins) { if (reins) reins.visible = false; return; }
  if (!reins) { reins = new THREE.Line(new THREE.BufferGeometry().setFromPoints([0, 0, 0, 0, 0].map(() => new THREE.Vector3())), reinMat); reins.frustumCulled = false; scene.add(reins); }
  const find = (root, re, key) => { if (!root.userData[key]) root.traverse(o => { if (!root.userData[key] && o.isBone && re.test(o.name)) root.userData[key] = o; }); return root.userData[key]; };
  const lh = find(koda.model, /mixamorig:?LeftHand$/, "lhand"), rh = find(koda.model, /mixamorig:?RightHand$/, "rhand");
  const head = h.q ? find(h.q.root, /^Head$/, "hhead") : null;
  if (!lh || !rh) { reins.visible = false; return; }
  const L = lh.getWorldPosition(new THREE.Vector3()), Rr = rh.getWorldPosition(new THREE.Vector3());
  const bit = head ? head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(h.pos.x + Math.sin(h.yaw) * 1.1, HORSE_SEAT + 0.3, h.pos.z + Math.cos(h.yaw) * 1.1);
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), sx = Math.cos(h.yaw), sz = -Math.sin(h.yaw);
  const bl = bit.clone().add(new THREE.Vector3(fx * 0.15 + sx * 0.1, -0.12, fz * 0.15 + sz * 0.1)), br = bit.clone().add(new THREE.Vector3(fx * 0.15 - sx * 0.1, -0.12, fz * 0.15 - sz * 0.1));
  const mid = L.clone().lerp(Rr, 0.5); mid.y -= 0.12;   // the loop of strap sags between his hands
  const p = reins.geometry.attributes.position; [bl, L, mid, Rr, br].forEach((v, i) => p.setXYZ(i, v.x, v.y, v.z)); p.needsUpdate = true;
  reins.visible = true;
}
function dismount(knocked = false) {
  const h = koda.riding; if (!h) return;
  koda.riding = null; h.rider = null; h.v = 0; seat(koda, false); updateReins();
  const sx = Math.cos(koda.yaw), sz = -Math.sin(koda.yaw);   // off to his left
  const s = freeSpot(koda.pos.x + sx * 1.1, koda.pos.z + sz * 1.1, 0.5);
  koda.pos.set(s.x, groundAt(s.x, s.z), s.z);
  if (knocked) { koda.play("hurt", { once: true }); attackLock = 0.5; }
  else koda.play("idle", { fade: 0.1 });
}
function ride(dt) {
  const h = koda.riding;
  // Walk, canter and gallop: a horse is far quicker than Koda on foot (he runs at 6.8).
  // Shift, a full stick or RT gallops.
  const gallop = input.mag > 0.93 || boost.on || (pad.mag && pad.mag >= 0.99);
  const target = !input.mag ? 0 : input.mag < 0.55 ? 3 : gallop ? 19 : 11;
  h.cmd = (h.cmd || 0) + (target - (h.cmd || 0)) * Math.min(1, dt * (target > (h.cmd || 0) ? 2.2 : 3));
  if (input.mag) koda.face(Math.atan2(input.x, input.z), Math.min(1, dt * (h.cmd > 12 ? 2.4 : 3.8)));
  if (h.cmd > 0.05) {
    const bx = koda.pos.x, bz = koda.pos.z;
    moveWithCollision(koda.pos, Math.sin(koda.yaw) * h.cmd * dt, Math.cos(koda.yaw) * h.cmd * dt, 0.6, true);
    const got = Math.hypot(koda.pos.x - bx, koda.pos.z - bz) / dt;
    if (got < h.cmd * 0.4) h.cmd = Math.max(got, h.cmd * 0.6);   // walked into something: pull up
    // Wedged (mounted inside a rail or fence and can't go any way): step clear of it.
    h.stuckT = target > 0 && got < 0.3 ? (h.stuckT || 0) + dt : 0;
    if (h.stuckT > 0.8) { h.stuckT = 0; const sp = freeSpot(koda.pos.x, koda.pos.z, 1.3); koda.pos.x = sp.x; koda.pos.z = sp.z; }
  } else if (target > 0) {
    h.stuckT = (h.stuckT || 0) + dt;
    if (h.stuckT > 0.8) { h.stuckT = 0; h.cmd = 1; const sp = freeSpot(koda.pos.x, koda.pos.z, 1.3); koda.pos.x = sp.x; koda.pos.z = sp.z; }
  }
  const g = groundAt(koda.pos.x, koda.pos.z);
  if (g === MUD || swimming()) { dismount(); air = { vy: 0, speed: 0, kick: false, fall: true }; return; }
  koda.pos.y = g;
  if (koda.seated) koda.seated.v = h.v || h.cmd;
  koda.moving = h.cmd > 0.3; koda.sprinting = h.cmd > 7; koda.sneaking = false; koda.inCover = null;
  koda.play("idle");
  koda.update(dt);
  updateReins();
}
// Enforcers on horseback.
function riderOff(e) {
  const h = e.horse; if (!h) return;
  e.horse = null; h.rider = null; h.v = 0; seat(e.a, false);
  const f = forward(e.a), s = freeSpot(e.a.pos.x + f.y * 1.1, e.a.pos.z - f.x * 1.1, 0.5);
  e.a.pos.set(s.x, floorAt(s.x, s.z), s.z);
  e.speed = 2 + Math.random() * 0.5;
}
function makeRider(kind, x, z, route, extra = {}) {
  return makeActor(kind + ".glb", ENEMIES[kind] || 1.9).then(a => {
    const h = makeHorse(x, z, 0, { coat: HORSE_COATS[Math.floor(Math.random() * HORSE_COATS.length)], cloth: ENFORCER_CLOTH, owner: "enemy" });
    a.pos.set(x, floorAt(x, z), z); scene.add(a.root); seat(a, true); a.play("fight_idle");
    h.rider = a;
    const e = Object.assign({ a, qd: null, route, leg: 1, state: "patrol", meter: 0, hp: kind === "gilded" ? 12 : 8, hidden: false, cool: 0.5, hitT: 0, lastSeen: new THREE.Vector3(), searchT: 0, speed: 2.1, kind, shiftT: 0, horse: h }, extra);
    enemies.push(e);
    return e;
  });
}
// A hitching rail: two posts and a bar, with horses tied to it, heads to the rail.
const railMat = new THREE.MeshStandardMaterial({ color: 0x6e4a2a, roughness: 0.9 });
function addHitch(x, z, yaw, n, r = Math.random) {
  const len = 1.6 * n + 0.6, base = terrainAt(x, z);
  const g = new THREE.Group();
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.15, 7), railMat); p.position.set(s * len / 2, 0.57, 0); p.castShadow = true; g.add(p); }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len + 0.1, 7), railMat); bar.rotation.z = Math.PI / 2; bar.position.y = 1.05; bar.castShadow = true; g.add(bar);
  const trough = new THREE.Mesh(new THREE.BoxGeometry(len * 0.8, 0.35, 0.45), railMat); trough.position.set(0, 0.18, 0.5); trough.castShadow = true; g.add(trough);
  g.position.set(x, base, z); g.rotation.y = yaw; scene.add(g);
  const cx = Math.cos(yaw), sx = Math.sin(yaw);
  // Solid round the rail and the trough: the corners of that strip, turned with the rail.
  const pts = [[-len / 2, -0.1], [len / 2, -0.1], [-len / 2, 0.75], [len / 2, 0.75]].map(([lx, lz]) => [x + cx * lx + sx * lz, z - sx * lx + cx * lz]);
  const b = { minX: Math.min(...pts.map(q => q[0])), maxX: Math.max(...pts.map(q => q[0])), minZ: Math.min(...pts.map(q => q[1])), maxZ: Math.max(...pts.map(q => q[1])), top: base + 1.1, base, walk: false, low: true, mesh: g, mats: [] };
  blockers.push(b);
  const made = [];
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * 1.6, ax = x + cx * off + sx * 2.1, az = z - sx * off + cx * 2.1;
    const h = makeHorse(ax, az, yaw + Math.PI, { coat: HORSE_COATS[Math.floor(r() * HORSE_COATS.length)], cloth: HORSE_CLOTHS[Math.floor(r() * HORSE_CLOTHS.length)] });
    h.hitched = true; made.push(h);
  }
  return { g, horses: made, b };
}
function buildHitches() {
  for (const q of S.quadrants) {
    const r = rng(q.id.charCodeAt(2) * 313 + 7), cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2;
    for (let tries = 0; tries < 14; tries++) {
      const a = r() * Math.PI * 2, d = 17 + r() * Math.min(q.w, q.d) * 0.25, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (onRoad(x, z, 4) || onRiver(x, z, 5) || ridgeAt(x, z) > 0.2 || blocked(x, z, 4.2)) continue;
      addHitch(x, z, Math.atan2(cx - x, cz - z) + Math.PI, 2 + (r() < 0.4 ? 1 : 0), r);
      break;
    }
  }
}
// Free roam: riders patrol the roads, two to a district.
function spawnRoadRiders() {
  const r = rng(4242), kinds = Object.keys(ENEMIES).filter(k => k !== "gilded"), m = mission;
  for (const q of S.quadrants) {
    if (r() < 0.45) continue;
    const cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2, route = [];
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + r(), s = freeSpot(cx + Math.cos(a) * 24, cz + Math.sin(a) * 24, 1); route.push(new THREE.Vector3(s.x, floorAt(s.x, s.z), s.z)); }
    makeRider(kinds[Math.floor(r() * kinds.length)], route[0].x, route[0].z, route, { roam: true }).then(e => { if (mission !== m) { scene.remove(e.a.root); removeHorse(e.horse); enemies.splice(enemies.indexOf(e), 1); } }).catch(() => null);
  }
}

/* ---------- townsfolk at work ----------
   The place Koda is in comes alive: a seller behind every stall and people walking
   between spots, stopping to stand a while. Only nearby places are filled, to keep it smooth. */
const ambient = [];   // { a, job: "sell" | "walk", q, to, wait, line }
const HAILERS = new Set();   // people at the kerb waving down a taxi; a passing minibus taxi stops for them
// A taxi that stopped for someone: they get in and are gone for a while.
function boardTaxi(p, c) { HAILERS.delete(p); p.mode = null; p.wait = 0; if (c && typeof taxiBoard === "function") return taxiBoard(p, c); p.gone = 40 + Math.random() * 60; p.a.root.visible = false; }
const SELLER_LINES = ["Fresh bread, still warm.", "Two for one, today only.", "You look hungry. Sit, eat.", "Best spice on the street.", "Mind the Veil wardens. They don't pay.", "Music's back on the radio. Good sign."];
let ambientQ = null, ambientBusy = false;
async function updateAmbient(dt) {
  const q = zoneAt(koda.pos.x, koda.pos.z) || null;
  if (q !== ambientQ && !ambientBusy) {
    ambientBusy = true; ambientQ = q;
    for (const p of ambient.splice(0)) scene.remove(p.a.root);
    HAILERS.clear();
    if (q) {
      const r = rng(q.id.charCodeAt(2) * 77 + Math.floor(performance.now() / 60000));
      const jobs = [];
      for (const st of stalls.filter(s => s.q === q)) jobs.push(makeActor("townsfolk/" + TOWNSFOLK[Math.floor(r() * TOWNSFOLK.length)] + ".glb", 1.65).then(a => { if (!a || ambientQ !== q) return; a.pos.set(st.x, floorAt(st.x, st.z), st.z); a.face(st.yaw + Math.PI, 1); a.play("idle"); scene.add(a.root); ambient.push({ a, job: "sell", q, line: SELLER_LINES[Math.floor(r() * SELLER_LINES.length)] }); }).catch(() => null));
      for (let i = 0; i < (phone ? 6 : BUSY ? 22 : 10); i++) jobs.push(makeActor("townsfolk/" + TOWNSFOLK[Math.floor(r() * TOWNSFOLK.length)] + ".glb", 1.65).then(a => { if (!a || ambientQ !== q) return; const s = freeSpot(q.x0 + 10 + r() * (q.w - 20), q.z0 + 10 + r() * (q.d - 20), 0.8, r); a.pos.set(s.x, floorAt(s.x, s.z), s.z); a.play("idle"); scene.add(a.root); ambient.push({ a, job: "walk", q, to: null, wait: r() * 3 }); }).catch(() => null));
      await Promise.all(jobs);
    }
    ambientBusy = false;
  }
  for (const p of ambient) {
    const a = p.a;
    if (p.board) { taxiBoardStep(p, dt); continue; }
    if (p.job === "walk") {
      // Away in a taxi: back in a while somewhere else in the place, as if home from the shops.
      if (p.gone) { p.gone -= dt; if (p.gone <= 0) { p.gone = 0; const sp = freeSpot(p.q.x0 + 10 + Math.random() * (p.q.w - 20), p.q.z0 + 10 + Math.random() * (p.q.d - 20), 0.8); a.pos.set(sp.x, floorAt(sp.x, sp.z), sp.z); a.root.visible = true; p.mode = null; } continue; }
      if (p.wait > 0) {
        p.wait -= dt; a.play("idle");
        if (p.mode === "shop" && p.stall) a.faceTo(p.stall.x, p.stall.z, Math.min(1, dt * 4));
        if (p.mode === "hail" && p.wait <= 0) { p.mode = null; HAILERS.delete(p); }   // gave up and walked
      }
      else {
        if (!p.to) {
          // A day in the place: off to buy something at a stall, to the kerb for a taxi, or a walk.
          const roll = Math.random(), RT = routineNow(), myStalls = stalls.filter(st => st.q === p.q);
          if (roll < RT.shop && myStalls.length) { const st = myStalls[Math.floor(Math.random() * myStalls.length)]; p.stall = st; p.mode = "shop"; p.to = freeSpot(st.x + Math.sin(st.yaw) * 1.8, st.z + Math.cos(st.yaw) * 1.8, 0.5); }
          else if (roll < RT.shop + RT.hail && typeof NET !== "undefined" && NET.edges.length) {
            for (let t = 0; t < 20 && !p.to; t++) { const e = NET.edges[Math.floor(Math.random() * NET.edges.length)], sp = edgeAt(e, Math.random() * e.len), off = e.width / 2 + 1.1, kx = sp.x - sp.uz * off, kz = sp.z + sp.ux * off; if (kx > p.q.x0 && kx < p.q.x0 + p.q.w && kz > p.q.z0 && kz < p.q.z0 + p.q.d && !blocked(kx, kz, 0.6)) { p.to = { x: kx, z: kz }; p.mode = "hail"; p.kerbYaw = Math.atan2(sp.uz, -sp.ux); } }
          }
          if (!p.to) { p.mode = null; for (let t = 0; t < 12; t++) { const s = freeSpot(p.q.x0 + 8 + Math.random() * (p.q.w - 16), p.q.z0 + 8 + Math.random() * (p.q.d - 16), 0.8); if (!onRoad(s.x, s.z, 1)) { p.to = s; break; } } }
          if (!p.to) { p.wait = 2; continue; }
        }
        const dx = p.to.x - a.pos.x, dz = p.to.z - a.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.8) {
          p.to = null;
          if (p.mode === "shop") { p.wait = 4 + Math.random() * 4; const seller = ambient.find(o => o.job === "sell" && Math.hypot(o.a.pos.x - p.stall.x, o.a.pos.z - p.stall.z) < 3); if (seller) seller.a.faceTo(a.pos.x, a.pos.z); }
          else if (p.mode === "hail") { p.wait = 25 + Math.random() * 20; a.face(p.kerbYaw, 1); HAILERS.add(p); }
          else p.wait = 2 + Math.random() * 5;
        }
        else {
          const before = a.pos.x + a.pos.z;
          // People keep to the blocks and pavements: a step into the street turns them back
          // (except the last step to the kerb, for someone waiting on a taxi).
          if (!(p.mode === "hail" && d < 3) && onRoad(a.pos.x + dx / d * 0.6, a.pos.z + dz / d * 0.6, 0.2)) { p.to = null; p.wait = 1 + Math.random() * 2; a.play("idle"); a.update(dt); continue; }
          moveWithCollision(a.pos, dx / d * 1.3 * dt, dz / d * 1.3 * dt, 0.4);
          a.pos.y = floorAt(a.pos.x, a.pos.z);
          a.face(Math.atan2(dx, dz), Math.min(1, dt * 5)); a.play("walk");
          p.stuck = Math.abs(a.pos.x + a.pos.z - before) < 0.002 ? (p.stuck || 0) + dt : 0;
          if (p.stuck > 1) { p.to = null; p.stuck = 0; }
        }
      }
    } else if (dist2(a.pos, koda.pos) < 4) a.faceTo(koda.pos.x, koda.pos.z, Math.min(1, dt * 3));
    a.update(dt);
  }
}
// People placed at their posts: they face their way, turn to you when you come close, and say their piece.
const people = [];
function updatePeople(dt) {
  for (let i = people.length - 1; i >= 0; i--) {
    const p = people[i]; if (p.made.gone) { people.splice(i, 1); continue; }
    const d = koda ? Math.hypot(p.a.pos.x - koda.pos.x, p.a.pos.z - koda.pos.z) : 99;
    if (d > 70) continue;
    if (d < 3) p.a.faceTo(koda.pos.x, koda.pos.z, Math.min(1, dt * 3)); else p.a.face(p.yaw, Math.min(1, dt * 2));
    p.a.update(dt);
  }
}
function talkToAmbient() {
  const pp = koda && people.find(p => !p.made.gone && dist2(p.a.pos, koda.pos) < 2.8);
  if (pp) { const r = ROLES[pp.role] || ROLES.vendor; pp.a.faceTo(koda.pos.x, koda.pos.z); pushMsg("note", `${r.name}: "${r.lines[Math.floor(Math.random() * r.lines.length)]}"`, 4); if (pp.role === "realtor" && typeof lifeHomeHint === "function") lifeHomeHint(); return true; }
  const p = ambient.find(p => dist2(p.a.pos, koda.pos) < 2.8);
  if (!p) return false;
  p.a.faceTo(koda.pos.x, koda.pos.z);
  if (p.job === "sell") { openStall(p.line); return true; }
  toast(p.job === "sell" ? `"${p.line}"` : `"${["Evening.", "Stay out of the wardens' way.", "Heard the music tonight?", "Busy day."][Math.floor(Math.random() * 4)]}"`, 2.5);
  if (p.job === "walk") { p.wait = 3; p.to = null; }
  return true;
}

/* ---------- prayer points ----------
   One in every place. Find it and pray (ACTION) to light it; from then on the pause map
   can take you straight there. */
const shrines = [];
const shrineStone = new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.95 });
const shrineGlow = new THREE.MeshStandardMaterial({ color: 0x3a3428, emissive: 0x000000, roughness: 0.4 });
function buildShrines() {
  for (const q of S.quadrants) {
    const r = rng(q.id.charCodeAt(2) * 313 + 7);
    const spot = freeSpot(q.x0 + q.w * (0.25 + r() * 0.1), q.z0 + q.d * (0.72 + r() * 0.1), 1.6, r);
    const g = new THREE.Group(), base = terrainAt(spot.x, spot.z);
    const step = new THREE.Mesh(propGeo, shrineStone); step.scale.set(2.2, 0.3, 2.2); step.position.y = 0.15; g.add(step);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.5, 8), shrineStone); pillar.position.y = 1.05; g.add(pillar);
    const mat = shrineGlow.clone();
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.32), mat); flame.position.y = 2.1; g.add(flame);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.position.set(spot.x, base, spot.z); scene.add(g);
    blockers.push({ minX: spot.x - 0.45, maxX: spot.x + 0.45, minZ: spot.z - 0.45, maxZ: spot.z + 0.45, top: base + 1.8, base, mats: [] });
    shrines.push({ q, x: spot.x, z: spot.z, flame, mat });
  }
  lightShrines();
}
function lightShrines() {
  for (const sh of shrines) {
    const lit = !!(save.shrines && save.shrines[sh.q.id]);
    sh.mat.color.setHex(lit ? 0xffd27a : 0x3a3428); sh.mat.emissive.setHex(lit ? 0xffa83a : 0x000000); sh.mat.emissiveIntensity = lit ? 1.4 : 0;
  }
}
function prayNear() {
  const sh = shrines.find(s => Math.hypot(koda.pos.x - s.x, koda.pos.z - s.z) < 3);
  if (!sh) return false;
  save.shrines = save.shrines || {};
  if (!save.shrines[sh.q.id]) {
    save.shrines[sh.q.id] = true; writeSave(); lightShrines(); sfxUnlock(); koda.faceTo(sh.x, sh.z); playCine("prayer");
    toast(`Prayer point found in ${sh.q.name}. Travel here any time from the map.`, 3.5);
  } else popText("PRAYED");
  return true;
}
function travelTo(sh) {
  const busy = race || (mission && mission.quads.some(q => q.arena && q.arena.started && !q.arena.open));
  if (busy) { toast("Finish what you're in the middle of first.", 2.5); return; }
  resume();
  koda.pushing = null; air = null;
  const s = freeSpot(sh.x, sh.z + 2.2, 0.8);
  koda.pos.set(s.x, groundAt(s.x, s.z), s.z); lastSafe.copy(koda.pos);
  if (zora && zora.following) zora.pos.set(s.x + 1, floorAt(s.x + 1, s.z), s.z);
  updateCamera(0, true);
  toast(`You arrive at the prayer point in ${sh.q.name}.`, 2.5);
}
function renderTravel() {
  const box = $("pauseTravel"); if (!box) return;
  const lit = shrines.filter(s => save.shrines && save.shrines[s.q.id]);
  box.innerHTML = lit.length ? '<span class="travel-label">Travel to</span>' + lit.map((s, i) => `<button class="ghost" data-i="${shrines.indexOf(s)}">${s.q.name}</button>`).join("") : '<span class="travel-label">Find prayer points to travel between places.</span>';
}
$("pauseTravel") && $("pauseTravel").addEventListener("click", e => { const b = e.target.closest("button"); if (b) travelTo(shrines[+b.dataset.i]); });

/* ---------- play together ----------
   A room is a four-letter code. Everyone in it sees everyone else walking the city as
   Koda with their own colour ring and name over their head, and can build together:
   pieces anyone places show up for the whole room (an admin's are also kept in the city).
   Runs over Feelz Machine's live connection, so it works on the real site. */
const COOP_COLOURS = [0xf2b544, 0x5ad1ff, 0xff5a8a, 0x7fe39a, 0xb16cd9, 0xff8a3c];
const coop = { bounties: new Map(), present: 0, ch: null, code: "", id: Math.random().toString(36).slice(2, 10), colour: 0, others: new Map(), sendT: 0, pieces: [] };
try { coop.colour = +(localStorage.getItem("gill.coopColour") || 0) % COOP_COLOURS.length; } catch (e) { /* no storage */ }
function coopName() { return ["Gold", "Sky", "Rose", "Mint", "Violet", "Flame"][coop.colour]; }
// Who's in the room comes from the room's own list, so it counts people still on the start screen too.
// What everyone in the room knows about you: your colour, when you came, your account, your horse.
const coopMeta = () => ({ colour: coop.colour, at: coop.joinedAt, uid: typeof myUid !== "undefined" ? myUid : null, horse: typeof life !== "undefined" ? life.ownedHorse || null : null, name: coopName(), car: typeof coopCarMeta === "function" ? coopCarMeta() : null });
function coopWho(id) { try { const v = coop.ch && coop.ch.presenceState()[id]; return (v && v[0]) || null; } catch (e) { return null; } }
const coopCount = () => Math.max(coop.present, coop.others.size);
function coopRender() {
  $("coopColours").innerHTML = COOP_COLOURS.map((c, i) => `<button class="${i === coop.colour ? "on" : ""}" data-i="${i}" style="background:${hexCol(c)}" aria-label="${["Gold", "Sky", "Rose", "Mint", "Violet", "Flame"][i]}"></button>`).join("");
  $("coopStatus").innerHTML = coop.ch ? `In room${"<big>" + coop.code + (coop.shard > 1 ? " " + coop.shard : "") + "</big>"}${coopCount()} other${coopCount() === 1 ? "" : "s"} here` : (ONLINE ? "" : "Playing together works on feelzmachine.com.");
  $("coopPill").classList.toggle("hidden", !coop.ch);
  $("coopPill").textContent = coop.ch ? `ROOM ${coop.code}${coop.shard > 1 ? " " + coop.shard : ""} · ${coopCount() + 1}` : "";
  $("coopClose").textContent = coop.ch && state === "title" ? "Start playing together" : "Done";
  $("coopClose").classList.toggle("primary", !!(coop.ch && state === "title"));
  showBuildBtn();
}
function nameTag(text, colour) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 64;
  const g = c.getContext("2d"); g.fillStyle = "rgba(0,0,0,.75)"; g.beginPath(); g.roundRect(8, 8, 240, 48, 24); g.fill();
  g.fillStyle = hexCol(colour); g.font = "900 30px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 128, 33);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  sp.scale.set(1.6, 0.4, 1); sp.renderOrder = 5; return sp;
}
// A full room spills over: once ROOM_MAX are in, the next to arrive gets the room's next copy
// (ABCD, then ABCD 2, ABCD 3...), so a crowd never overloads one city.
const ROOM_MAX = 8;
async function coopJoin(code, shard = 1) {
  code = (code || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  if (!ONLINE) { coopRender(); return; }
  if (code.length !== 4) { $("coopStatus").textContent = "A room code is four letters."; return; }
  if (typeof safetyStatus === "function") { await safetyStatus(); if (safetyBanned()) { $("coopStatus").textContent = "Your account can't play online right now."; return; } }
  await coopLeave();
  coop.code = code; coop.shard = shard; coop.joinedAt = Date.now(); coop.checked = false;
  setTimeout(() => { if (typeof gillLog === "function" && coop.ch) gillLog("join", code); }, 1500);
  const ch = ONLINE.channel("gill-room-" + code + (shard > 1 ? "-" + shard : ""), { config: { broadcast: { self: false }, presence: { key: coop.id } } });
  ch.on("broadcast", { event: "pos" }, ({ payload: m }) => coopPos(m));
  voiceWire(ch);
  ch.on("broadcast", { event: "piece" }, ({ payload: m }) => coopPiece(m.rec, false));
  ch.on("broadcast", { event: "unpiece" }, ({ payload: m }) => coopUnpiece(m.key));
  ch.on("broadcast", { event: "paint" }, ({ payload: m }) => coopPaint(m.key, m.colour));
  ch.on("broadcast", { event: "paints" }, ({ payload: m }) => { if (m.to === coop.id) for (const k in m.list) coopPaint(k, m.list[k]); });
  ch.on("broadcast", { event: "pieces" }, ({ payload: m }) => { if (m.to === coop.id) for (const rec of m.list) coopPiece(rec, false); });
  ch.on("presence", { event: "join" }, ({ key }) => {
    // Whoever has been here longest hands the newcomer what the room has built so far.
    const list = coop.pieces.map(p => p.rec).concat(worldMade.filter(m => !coop.pieces.some(p => p.made === m)).map(m => m.rec));
    if (key !== coop.id && list.length) ch.send({ type: "broadcast", event: "pieces", payload: { to: key, list } });
    if (key !== coop.id) setTimeout(bountyAnnounce, 1500);   // anyone arriving hears about a bounty on you
    { const list = {}; for (const k in HOUSE_PAINT) if (HOUSE_PAINT[k]) list[k] = HOUSE_PAINT[k];   // and sees the houses you painted
      if (key !== coop.id && Object.keys(list).length) ch.send({ type: "broadcast", event: "paints", payload: { to: key, list } }); }
  });
  ch.on("presence", { event: "sync" }, () => {
    let st = {}; try { st = ch.presenceState(); } catch (e) {}
    const all = Object.entries(st).map(([k, v]) => ({ k, at: (v[0] && v[0].at) || 0 }));
    coop.present = Math.max(0, all.length - 1);
    // Too many here: the latest arrivals move on to the next copy of the room.
    if (!coop.checked && all.some(p => p.k === coop.id)) {
      coop.checked = true;
      all.sort((a, b) => a.at - b.at || (a.k < b.k ? -1 : 1));
      if (all.findIndex(p => p.k === coop.id) >= ROOM_MAX && shard < 50) { toast(`Room ${code} is full. Opening the next one.`, 2.5); setTimeout(() => coopJoin(code, shard + 1), 50); return; }
    }
    coopRender();
  });
  // Whoever presses Start brings everyone still on the start screen into the city with them.
  ch.on("broadcast", { event: "bounty" }, ({ payload: m }) => bountyHeard(m));
  ch.on("broadcast", { event: "pvp" }, ({ payload: m }) => { if (m.to === coop.id) pvpHit(m.from); });
  ch.on("broadcast", { event: "petsteal" }, ({ payload: m }) => petStolenHeard(m));
  ch.on("broadcast", { event: "dronezap" }, ({ payload: m }) => { if (typeof prankHeard === "function") prankHeard(m); });
  ch.on("broadcast", { event: "carsteal" }, ({ payload: m }) => { if (typeof carStolenHeard === "function") carStolenHeard(m); });
  ch.on("broadcast", { event: "caught" }, ({ payload: m }) => caughtHeard(m));
  ch.on("broadcast", { event: "start" }, () => { if (state === "title" && !$("playBtn").disabled) { $("coop").classList.add("hidden"); startFreeRoam(); } });
  ch.on("presence", { event: "leave" }, ({ key }) => { const o = coop.others.get(key); if (o && o.horse) { o.horse.remoteBy = null; o.horse = null; } if (o) dropRemotePet(o); if (o) { scene.remove(o.root); coop.others.delete(key); coopRender(); } });
  voiceCheck();
  ch.subscribe(async st => { if (st === "SUBSCRIBED") { await ch.track(coopMeta()); coopRender(); toast(`You're in room ${code}. Share the code to play together.`, 3); setTimeout(bountyAnnounce, 2000); } });
  coop.ch = ch;
  coopRender();
}
async function coopLeave() {
  if (!coop.ch) return;
  try { await coop.ch.unsubscribe(); } catch (e) { /* gone already */ }
  if (voice.on) await voiceToggle();
  coop.ch = null; coop.code = ""; coop.present = 0; coop.bounties.clear();
  for (const o of coop.others.values()) scene.remove(o.root);
  coop.others.clear();
  for (const p of coop.pieces) if (!p.rec.id && !worldMade.includes(p.made)) { unmakePiece(p.made); if (placed.includes(p.made)) placed.splice(placed.indexOf(p.made), 1); }
  coop.pieces = [];
  coopRender();
}
async function coopPos(m) {
  let o = coop.others.get(m.id);
  if (!o) {
    o = { loading: true, root: new THREE.Group(), tx: m.x, ty: m.y, tz: m.z, yaw: m.yaw };
    coop.others.set(m.id, o); scene.add(o.root);
    const a = await makeActor("koda.glb", 1.62).catch(() => null);
    if (!a || !coop.others.has(m.id)) return;
    a.armIn = KODA_ARM_IN; a.reach = 0; o.a = a; o.root.add(a.root); a.pos.set(0, 0, 0);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 32), new THREE.MeshBasicMaterial({ color: COOP_COLOURS[m.c % COOP_COLOURS.length], transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; o.root.add(ring); o.ring = ring; o.colour = COOP_COLOURS[m.c % COOP_COLOURS.length]; if (coop.bounties.has(m.id)) ring.material.color.set(0xff3b30);
    const tag = nameTag(["Gold", "Sky", "Rose", "Mint", "Violet", "Flame"][m.c % 6], COOP_COLOURS[m.c % COOP_COLOURS.length]); tag.position.y = 2.15; o.root.add(tag);
    o.root.position.set(m.x, m.y, m.z); o.loading = false; coopRender();
  }
  o.c = m.c; o.dv = m.dv || null; o.ps = m.ps || null;
  o.tx = m.x; o.ty = m.y; o.tz = m.z; o.yaw = m.yaw; o.anim = m.an; o.rh = m.rh || null; o.pk = m.pk || null; o.seen = performance.now(); coopGear(o, m);
}
function updateCoop(dt) {
  if (!coop.ch) return;
  coop.sendT -= dt;
  if (coop.sendT <= 0 && koda) {
    coop.sendT = 0.12;
    const an = koda.current ? koda.current.getClip().name : "idle";
    coop.ch.send({ type: "broadcast", event: "pos", payload: { id: coop.id, c: coop.colour, x: +koda.pos.x.toFixed(2), y: +koda.pos.y.toFixed(2), z: +koda.pos.z.toFixed(2), yaw: +koda.yaw.toFixed(2), an, rh: koda.riding ? koda.riding.key : null, pk: LIFE.pet ? LIFE.pet.kind : null, gr: gearSig(), jf: jet.on ? 1 : 0, dv: typeof coopDriveSig === "function" ? coopDriveSig() : null, ps: typeof PASSENGER !== "undefined" ? PASSENGER.of : null } });
  }
  for (const [id, o] of coop.others) {
    if (!o.a) continue;
    const k = Math.min(1, dt * 10);
    o.root.position.x += (o.tx - o.root.position.x) * k; o.root.position.y += (o.ty - o.root.position.y) * k; o.root.position.z += (o.tz - o.root.position.z) * k;
    o.a.face(o.yaw, Math.min(1, dt * 10));
    if (o.anim && o.a.has(o.anim)) o.a.play(o.anim, { once: /^(punch|combo|elbowup|knee|hurricane|roundhouse|spinflip|crescent|frontflip|backflip|roll|dodge|jump|vault|takedown|kick|flykick)$/.test(o.anim) && o.a.current && o.a.current.getClip().name !== o.anim });
    o.a.update(dt);
    coopRide(id, o); coopPet(id, o); if (typeof coopCarTick === "function") try { coopCarTick(id, o, dt); } catch (e) { }
  }
}
function coopPieceKey(rec) { return rec.id || `${rec.kind}:${rec.x.toFixed(1)}:${rec.z.toFixed(1)}`; }
async function coopPiece(rec, mine) {
  if (coop.pieces.some(p => coopPieceKey(p.rec) === coopPieceKey(rec)) || placed.some(m => m.rec.id && m.rec.id === rec.id)) return;
  const made = mine || await makePiece(rec);
  coop.pieces.push({ rec, made });
  if (!mine) {
    placed.push(made);
    // A friend built it in my world: I keep it for them.
    if (myWorld && canSaveWorlds && ONLINE && !rec.id) {
      const row = Object.assign({}, rec, { world_id: myWorld.id }); delete row.id;
      ONLINE.from("gill_world_items").insert(row).select("id").single().then(({ data }) => { if (data) { made.rec.id = data.id; worldMade.push(made); } });
    }
  }
}
function coopUnpiece(key) {
  const i = coop.pieces.findIndex(p => coopPieceKey(p.rec) === key);
  if (i < 0) return;
  const p = coop.pieces.splice(i, 1)[0];
  if (placed.includes(p.made)) { unmakePiece(p.made); placed.splice(placed.indexOf(p.made), 1); }
  if (worldMade.includes(p.made)) { worldMade.splice(worldMade.indexOf(p.made), 1); if (ONLINE && canSaveWorlds && p.made.rec.id) ONLINE.from("gill_world_items").delete().eq("id", p.made.rec.id); }
}
(function coopControls() {
  $("coopBtn").addEventListener("click", () => { $("coop").classList.remove("hidden"); coopRender(); });
  $("coopX").addEventListener("click", () => $("coop").classList.add("hidden"));
  $("coopClose").addEventListener("click", () => {
    $("coop").classList.add("hidden");
    if (coop.ch && state === "title") {
      if ($("playBtn").disabled) { toast("The city's still loading. One moment.", 2); $("coop").classList.remove("hidden"); return; }
      coop.ch.send({ type: "broadcast", event: "start", payload: {} });
      startFreeRoam();
    }
  });
  $("coopColours").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; coop.colour = +b.dataset.i; try { localStorage.setItem("gill.coopColour", coop.colour); } catch (er) { /* no storage */ } if (coop.ch) coop.ch.track(coopMeta()); coopRender(); });
  $("coopMake").addEventListener("click", () => { const L = "ABCDEFGHJKMNPQRSTUVWXYZ"; let c = ""; for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)]; coopJoin(c); });
  $("coopJoin").addEventListener("click", () => coopJoin($("coopCode").value));
  $("coopCode").addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") coopJoin($("coopCode").value); });
})();

/* ---------- my worlds ----------
   A world is the city plus everything one player builds in it, kept on their Feelz Machine
   account (Premium keeps it; anyone can play and try building). Open it from My worlds: it plays
   as free roam with your pieces in place. Make a room from inside it and friends walk and
   build in it with you; what they place is kept in your world. The official city (Steve's
   pieces, the missions) is the same for everyone. */
let myWorld = null, canSaveWorlds = false;
const worldMade = [];
function saveTable() {
  if (!ONLINE) return null;
  if (myWorld) return canSaveWorlds ? "gill_world_items" : null;
  return canBuild ? "gill_world_pieces" : null;
}
async function checkWorlds() {
  canSaveWorlds = false;
  if (!ONLINE) return false;
  try { const { data: s2 } = await ONLINE.auth.getSession(); if (!s2 || !s2.session) return false; const { data } = await ONLINE.rpc("gill_can_save_worlds"); canSaveWorlds = data === true; } catch (e) { canSaveWorlds = false; }
  return canSaveWorlds;
}
async function renderWorlds() {
  const list = $("worldList"), note = $("worldsNote");
  list.innerHTML = ""; $("worldNew").disabled = true;
  if (!ONLINE) { note.textContent = "Worlds are kept on feelzmachine.com."; return; }
  const { data: s2 } = await ONLINE.auth.getSession();
  if (!s2 || !s2.session) { note.textContent = "Sign in to Feelz Machine in this browser to keep worlds."; return; }
  await checkWorlds();
  note.textContent = canSaveWorlds ? "Your worlds, kept on your Feelz Machine account." : "Making your own worlds comes with Feelz Machine Premium. The game, Free roam and rooms are free for everyone, and you can build in them.";
  $("worldNew").disabled = !canSaveWorlds;
  const { data } = await ONLINE.from("gill_worlds").select("id,name,updated_at").order("updated_at", { ascending: false });
  list.innerHTML = (data || []).map(w => `<div class="world-row" data-id="${w.id}"><b>${w.name.replace(/[<>&]/g, "")}</b><small>${new Date(w.updated_at).toLocaleDateString()}</small><button class="primary" data-act="play">Play</button><button class="ghost" data-act="rename">Rename</button></div>`).join("") || (canSaveWorlds ? '<p class="coop-or">No worlds yet. Make your first one.</p>' : "");
  list._worlds = data || [];
}
async function enterWorld(w) {
  $("worlds").classList.add("hidden");
  startFreeRoam();
  myWorld = { id: w.id, name: w.name }; loadInv(); drawInventory();
  $("worldPill").textContent = w.name.toUpperCase(); $("worldPill").classList.remove("hidden");
  toast(`Welcome to ${w.name}.`, 2.5);
  const { data } = await ONLINE.from("gill_world_items").select("id,kind,model,label,x,z,rot,w,d,h,interior,door,y").eq("world_id", w.id).limit(5000);
  if (!myWorld || myWorld.id !== w.id) return;
  for (const rec of data || []) { const made = await makePiece(rec); placed.push(made); worldMade.push(made); }
  wakePlacedEnforcers();
  showBuildBtn();
}
function leaveWorld() {
  for (const m of worldMade.splice(0)) { unmakePiece(m); if (placed.includes(m)) placed.splice(placed.indexOf(m), 1); }
  myWorld = null; $("worldPill").classList.add("hidden");
}
(function worldControls() {
  $("worldsBtn").addEventListener("click", () => { $("worlds").classList.remove("hidden"); renderWorlds(); });
  $("worldsClose").addEventListener("click", () => $("worlds").classList.add("hidden"));
  $("worldNew").addEventListener("click", async () => {
    const n = (($("worldList")._worlds || []).length) + 1;
    const { data, error } = await ONLINE.from("gill_worlds").insert({ name: "My world " + n }).select("id,name").single();
    if (error) { $("worldsNote").textContent = /10 worlds/.test(error.message) ? "You can keep up to 10 worlds." : "Couldn't make a world. Try again."; return; }
    enterWorld(data);
  });
  $("worldList").addEventListener("click", async e => {
    const b = e.target.closest("button"), row = e.target.closest(".world-row"); if (!b || !row) return;
    const w = ($("worldList")._worlds || []).find(x => x.id === row.dataset.id); if (!w) return;
    if (b.dataset.act === "play") return enterWorld(w);
    // Rename in place: the name becomes a box to type into.
    const box = document.createElement("input"); box.value = w.name; box.maxLength = 40; box.className = "world-name";
    row.querySelector("b").replaceWith(box); box.focus(); box.select();
    const done = async () => { const v = box.value.trim().slice(0, 40); if (v && v !== w.name) await ONLINE.from("gill_worlds").update({ name: v, updated_at: new Date().toISOString() }).eq("id", w.id); renderWorlds(); };
    box.addEventListener("keydown", ev => { ev.stopPropagation(); if (ev.key === "Enter") done(); });
    box.addEventListener("blur", done, { once: true });
  });
})();

/* ---------- gathering, Minecraft style ----------
   In free roam and in your own worlds, blocks and ground cost materials you gather yourself:
   hold ACTION (E, Y, or the Gather button while building) by a tree for wood, by rocks and
   hills for stone, on open sand for sand. Admins building the official city build for free. */
// Signed in: materials live on your Feelz Machine account (bought with credits or gathered).
// Not signed in: they live in this browser.
const MATS = ["wood", "stone", "sand", "metal", "glass"];
let inv = { wood: 0, stone: 0, sand: 0, metal: 0, glass: 0 }, invOnline = false, credits = 0, invPending = {};
const invKey = () => "gill.inv." + (myWorld ? myWorld.id : "roam");
async function refreshInv() {
  if (!ONLINE) return false;
  try {
    const { data: s2 } = await ONLINE.auth.getSession(); if (!s2 || !s2.session) return false;
    const { data, error } = await ONLINE.rpc("gill_inv"); if (error || !data) return false;
    for (const k of MATS) inv[k] = data[k] || 0; credits = data.credits || 0; invOnline = true; drawInventory(); return data;
  } catch (e) { return false; }
}
function loadInv() {
  if (invOnline) { refreshInv(); return; }
  try { inv = Object.assign({ wood: 0, stone: 0, sand: 0, metal: 0, glass: 0 }, JSON.parse(localStorage.getItem(invKey()) || "{}")); } catch (e) { inv = { wood: 0, stone: 0, sand: 0, metal: 0, glass: 0 }; }
}
function saveInv() { if (invOnline) return; try { localStorage.setItem(invKey(), JSON.stringify(inv)); } catch (e) { /* no storage */ } }
// Gathered units go to the account a few at a time.
setInterval(async () => {
  if (!invOnline) return;
  for (const k of Object.keys(invPending)) {
    const n = invPending[k]; if (!n) continue; invPending[k] = 0;
    const { data } = await ONLINE.rpc("gill_gather", { p_kind: k, p_n: n });
    if (data) { for (const m of MATS) inv[m] = data[m] || 0; drawInventory(); }
  }
}, 3000);
function usesMaterials() { return !(saveTable() === "gill_world_pieces") && (!!myWorld || state === "build" || (mission && mission.def.free)); }
function spend(cost) {
  if (creative()) return true;   // creative: build with anything
  for (const k in cost) if ((inv[k] || 0) < cost[k]) { popText(`NEED ${cost[k]} ${k.toUpperCase()}`); toast(`You need ${cost[k]} ${k}. Gather it (hold ACTION) or buy it at a store.`, 2.5); return false; }
  for (const k in cost) inv[k] -= cost[k];
  saveInv(); drawInventory();
  if (invOnline) ONLINE.rpc("gill_spend", { p_cost: cost }).then(({ data, error }) => { if (error) { refreshInv(); toast("Couldn't take those materials from your account.", 2.5); } else if (data) { for (const m of MATS) inv[m] = data[m] || 0; drawInventory(); } });
  return true;
}
function drawInventory() {
  const el = $("inv"), show = usesMaterials() && (state === "build" || (mission && mission.def.free));
  el.classList.toggle("hidden", !show);
  if (show) el.innerHTML = `<b title="Wood">🪵 ${inv.wood}</b><b title="Stone">🪨 ${inv.stone}</b><b title="Sand">⏳ ${inv.sand}</b><b title="Metal">⚙️ ${inv.metal}</b><b title="Glass">💎 ${inv.glass}</b>`;
}
const gather = { t: 0, what: null };
function gatherable() {
  const x = koda.pos.x, z = koda.pos.z;
  if (swayers.some(sw => (sw.g.userData.tree || sw.g.children.length > 2) && Math.hypot(sw.g.position.x - x, sw.g.position.z - z) < 2.4) || placed.some(m => (m.rec.kind === "tree" || m.rec.kind === "palm") && Math.hypot(m.rec.x - x, m.rec.z - z) < 2.2)) return "wood";
  if (nearBlocks(x, z, 2.5).some(b => b.prop === "debris")) return "metal";
  if (ridgeAt(x, z) > 0.2 || nearBlocks(x, z, 2).some(b => b.prop === "rocks") || placed.some(m => (m.rec.kind === "rock" || m.rec.kind === "boulder") && Math.hypot(m.rec.x - x, m.rec.z - z) < 3.5)) return "stone";
  if (onSand(x, z)) return "sand";
  return null;
}
function updateGather(dt, holding) {
  const what = holding ? gatherable() : null;
  if (!what) { gather.t = 0; gather.what = null; return false; }
  if (gather.what !== what) { gather.what = what; gather.t = 0; }
  gather.t += dt;
  koda.play(koda.has("pound") ? "pound" : "idle");
  if (gather.t >= 0.9 / toolSpeed(what)) { gather.t = 0; inv[what]++; if (invOnline) invPending[what] = (invPending[what] || 0) + 1; saveInv(); drawInventory(); popText(`+1 ${what.toUpperCase()}`); sfxHit(false); }
  return true;
}
// Enforcers placed by builders patrol in free roam and in worlds.
function wakePlacedEnforcers() {
  for (const m of placed) {
    if (m.rec.kind !== "enforcer" || m.awake) continue;
    m.awake = true;
    if (m.actor) m.actor.root.visible = false;
    const r = m.rec, route = [];
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + (r.rot || 0), s2 = freeSpot(r.x + Math.cos(a) * 5, r.z + Math.sin(a) * 5, 0.6); route.push(new THREE.Vector3(s2.x, floorAt(s2.x, s2.z), s2.z)); }
    const mounted = /^horse:/.test(r.model || ""), kind = mounted ? r.model.slice(6) : r.model;
    if (mounted) { if (m.horse) m.horse.hidden = true; makeRider(kind, r.x, r.z, route, { placed: m }).catch(() => null); continue; }
    makeActor(kind + ".glb", ENEMIES[kind] || 1.9).then(a => {
      if (!a || !(mission && mission.def.free)) return;
      a.pos.set(r.x, floorAt(r.x, r.z), r.z); scene.add(a.root); a.play("walk");
      enemies.push({ a, qd: null, route, leg: 1, state: "patrol", meter: 0, hp: r.model === "gilded" ? 12 : 8, hidden: false, cool: 0.5, hitT: 0, lastSeen: new THREE.Vector3(), searchT: 0, speed: 2.2, kind: r.model, shiftT: 0, placed: m });
    }).catch(() => null);
  }
}
function sleepPlacedEnforcers() { for (const m of placed) if (m.rec.kind === "enforcer") { m.awake = false; if (m.actor) m.actor.root.visible = true; if (m.horse) m.horse.hidden = false; } }

/* ---------- stores ----------
   Every place has stores. Walk up to one and press ACTION: buy wood, stone, sand, metal and
   glass with your Feelz Machine credits (the ones Feelz Run pays out). */
const SHOP_ITEMS = { wood: ["Wood", "🪵", 20], stone: ["Stone", "🪨", 20], sand: ["Sand", "⏳", 10], metal: ["Metal", "⚙️", 40], glass: ["Glass", "💎", 30] };
let shopSells = null;
function storeNear() {
  const x = koda.pos.x, z = koda.pos.z;
  const s2 = stores.find(m => Math.hypot(m.rec.x - x, m.rec.z - z) < Math.max(m.rec.w, m.rec.d) / 2 + 2.2);
  if (s2) return s2.store;
  const tb = nearBlocks(x, z, 2.6).find(b => b.store);
  return tb ? tb.store : null;
}
async function openShop(sells) {
  shopSells = sells;
  const names = { general: "General store", wood: "Timber yard", stone: "Quarry", sand: "Sand pit", metal: "Scrap yard", glass: "Glassworks" };
  $("shopTitle").textContent = names[sells] || "Store";
  $("shop").classList.remove("hidden");
  if (state === "play") { state = "paused"; shopOpen = true; }
  await renderShop();
}
let shopOpen = false;
function closeShop() { $("shop").classList.add("hidden"); if (shopOpen) { shopOpen = false; state = "play"; lastT = performance.now(); } }
async function renderShop() {
  const kinds = shopSells === "general" ? Object.keys(SHOP_ITEMS) : [shopSells];
  const online = await refreshInv();
  $("shopNote").textContent = online ? `You have ${credits} credits. Feelz Run finds turn into credits.` : `You have ${life.coins || 0} cr on this device. Sign in to Feelz Machine to shop with your credits.`;
  $("shopList").innerHTML = kinds.map(k => `<div class="shop-row" data-k="${k}"><span>${SHOP_ITEMS[k][1]}</span><b>${SHOP_ITEMS[k][0]}</b><small>${SHOP_ITEMS[k][2]} each · you have ${inv[k] || 0}</small><button class="ghost" data-n="1">Buy 1</button><button class="primary" data-n="10">Buy 10</button></div>`).join("");
  $("shopConvert").disabled = !online;
}
(function shopControls() {
  $("shopClose").addEventListener("click", closeShop);
  $("shopList").addEventListener("click", async e => {
    const b = e.target.closest("button"), row = e.target.closest(".shop-row"); if (!b || !row) return;
    b.disabled = true;
    if (!invOnline) {   // signed out: pay with the cash on this device
      const k = row.dataset.k, n = +b.dataset.n, cost = SHOP_ITEMS[k][2] * n;
      if ((life.coins || 0) < cost) { $("shopNote").textContent = "Not enough cash. Take a job from the BAG, or gather by hand."; b.disabled = false; return; }
      life.coins -= cost; inv[k] = (inv[k] || 0) + n; saveInv(); lifeSave(); drawInventory(); drawHotbar(); sfxUnlock(); await renderShop(); return;
    }
    const { data, error } = await ONLINE.rpc("gill_buy", { p_kind: row.dataset.k, p_qty: +b.dataset.n });
    if (error) $("shopNote").textContent = /Not enough credits/.test(error.message) ? "Not enough credits. Play Feelz Run for more, or gather by hand." : "Couldn't buy that. Try again.";
    else { for (const m of MATS) inv[m] = data[m] || 0; credits = data.credits; sfxUnlock(); await renderShop(); }
  });
  $("shopConvert").addEventListener("click", async () => {
    const { error } = await ONLINE.rpc("game_convert");
    $("shopNote").textContent = error ? (/Nothing to convert/.test(error.message) ? "Nothing to turn in yet. Play Feelz Run to find records, notes, pages and coins." : "Couldn't turn them in. Try again.") : "Done!";
    if (!error) renderShop();
  });
})();

/* ---------- chat and voice ----------
   In a room: everyone can type (T or the Chat button). Voice is for adults only: the button
   shows when your Feelz Machine account has a birth date showing 18 or over. */
const CHAT_BAD = /\b(fuck|shit|bitch|cunt|nigg|fag|dick|pussy|slut|whore)\w*/gi;
function chatShow(name, colour, text, cid) {
  if (cid && typeof SAFETY !== "undefined" && SAFETY.muted.has(cid)) return;
  if (typeof PHONE_CHAT !== "undefined") { PHONE_CHAT.push({ name: name.replace(/ \(you\)$/, ""), text, me: / \(you\)$/.test(name), cid: cid || null }); if (RADIO.open && RADIO.app === "chat") RADIO.draw(); }
  const p2 = document.createElement("p");
  p2.innerHTML = `<b style="color:${hexCol(colour)}"></b><span></span>`;
  p2.querySelector("b").textContent = name; p2.querySelector("span").textContent = text;
  const log = $("chatLog"); log.appendChild(p2); while (log.children.length > 6) log.firstChild.remove();
  setTimeout(() => { p2.style.opacity = "0"; setTimeout(() => p2.remove(), 700); }, 9000);
}
async function chatSend() {
  const box = $("chatInput"), text = box.value.trim().slice(0, 120).replace(CHAT_BAD, m => "*".repeat(m.length));
  box.value = ""; $("chatBox").classList.add("hidden"); box.blur();
  if (!text || !coop.ch) return;
  if (!(await safeChatSend(text))) return;   // logged, checked, and refused for muted or banned players
  coop.ch.send({ type: "broadcast", event: "chat", payload: { id: coop.id, c: coop.colour, text } });
  chatShow(coopName() + " (you)", COOP_COLOURS[coop.colour], text);
}
function chatOpen() { if (!coop.ch) return; $("chatBox").classList.remove("hidden"); $("chatInput").focus(); }
$("btnChat").addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); chatOpen(); });
$("chatSend").addEventListener("click", chatSend);
$("chatInput").addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") chatSend(); if (e.key === "Escape") { $("chatBox").classList.add("hidden"); e.target.blur(); } });
addEventListener("keydown", e => { if (e.code === "KeyT" && coop.ch && (state === "play" || state === "build") && document.activeElement !== $("chatInput") && (!document.activeElement || document.activeElement.id !== "phoneChat")) { e.preventDefault(); if (typeof togglePlayer === "function") { RADIO.style = "phone"; RADIO.app = "chat"; togglePlayer(true); setTimeout(() => { const c = $("phoneChat"); if (c) c.focus(); }, 50); } else chatOpen(); } });
// Voice: a direct audio link to each other adult in the room who has their voice on.
const voice = { ok: false, on: false, stream: null, peers: new Map() };
async function voiceCheck() { if (!ONLINE) return false; try { const { data } = await ONLINE.rpc("gill_voice_ok"); voice.ok = data === true; } catch (e) { voice.ok = false; } return voice.ok; }
function voicePeer(id) {
  let pc = voice.peers.get(id);
  if (pc) return pc;
  pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  voice.peers.set(id, pc);
  if (voice.stream) for (const t of voice.stream.getTracks()) pc.addTrack(t, voice.stream);
  pc.onicecandidate = ev => { if (ev.candidate && coop.ch) coop.ch.send({ type: "broadcast", event: "rtc", payload: { from: coop.id, to: id, cand: ev.candidate } }); };
  pc.ontrack = ev => { let el = document.getElementById("va-" + id); if (!el) { el = Object.assign(document.createElement("audio"), { id: "va-" + id, autoplay: true }); document.body.appendChild(el); } el.srcObject = ev.streams[0]; };
  return pc;
}
async function voiceToggle() {
  if (!voice.ok || !coop.ch) return;
  if (voice.on) {
    voice.on = false; for (const pc of voice.peers.values()) pc.close(); voice.peers.clear();
    if (voice.stream) voice.stream.getTracks().forEach(t => t.stop()); voice.stream = null;
    document.querySelectorAll("audio[id^=va-]").forEach(a => a.remove());
    coop.ch.track({ colour: coop.colour, voice: false });
  } else {
    try { voice.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { toast("Your browser didn't allow the microphone.", 2.5); return; }
    voice.on = true; coop.ch.track({ colour: coop.colour, voice: true });
    coop.ch.send({ type: "broadcast", event: "voice-hello", payload: { from: coop.id } });
  }
  $("btnVoice").classList.toggle("on", voice.on);
  $("btnVoice").textContent = voice.on ? "Voice on" : "Voice";
}
$("btnVoice").addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); voiceToggle(); });
function voiceWire(ch) {
  ch.on("broadcast", { event: "chat" }, ({ payload: m }) => { const text = String(m.text || "").slice(0, 120).replace(CHAT_BAD, x => "*".repeat(x.length)); chatShow(["Gold", "Sky", "Rose", "Mint", "Violet", "Flame"][m.c % 6], COOP_COLOURS[m.c % COOP_COLOURS.length], text, m.id); });
  // Someone switched voice on: if mine is on too, call them (the one with the lower id calls).
  ch.on("broadcast", { event: "voice-hello" }, async ({ payload: m }) => {
    if (!voice.on || m.from === coop.id) return;
    if (coop.id < m.from) { const pc = voicePeer(m.from); const offer = await pc.createOffer(); await pc.setLocalDescription(offer); ch.send({ type: "broadcast", event: "rtc", payload: { from: coop.id, to: m.from, sdp: pc.localDescription } }); }
    else ch.send({ type: "broadcast", event: "voice-hello", payload: { from: coop.id } });
  });
  ch.on("broadcast", { event: "rtc" }, async ({ payload: m }) => {
    if (!voice.on || m.to !== coop.id) return;
    const pc = voicePeer(m.from);
    if (m.sdp) {
      await pc.setRemoteDescription(m.sdp);
      if (m.sdp.type === "offer") { const ans = await pc.createAnswer(); await pc.setLocalDescription(ans); ch.send({ type: "broadcast", event: "rtc", payload: { from: coop.id, to: m.from, sdp: pc.localDescription } }); }
    } else if (m.cand) { try { await pc.addIceCandidate(m.cand); } catch (e) { /* late candidate */ } }
  });
}
function showRoomButtons() {
  const inRoom = !!coop.ch && (state === "play" || state === "build");
  // chat and voice live on the phone now
  $("btnChat").classList.add("hidden"); $("btnVoice").classList.add("hidden");
  document.body.classList.toggle("roam", !!(mission && mission.def.free));
}

/* ---------- boot ---------- */
(async function boot() {
  $("playBtn").disabled = true;
  titleShowStart();
  buildGround();
  requestAnimationFrame(frame);
  try {
    koda = await makeActor("koda.glb", 1.62);
    koda.armIn = KODA_ARM_IN; koda.reach = 0;
    applyGear(koda, save.gear);
    scene.add(koda.root);
    koda.play("idle");
    const q0 = S.quadrants[0], c = zoneCenter(q0);
    koda.pos.set(c.x, terrainAt(c.x, c.y + q0.d / 2 - 6), c.y + q0.d / 2 - 6); koda.face(Math.PI, 1);
    updateCamera(0, true);
  } catch (e) {
    $("loading").textContent = "Koda couldn't load. Check your connection and reload.";
    console.error(e);
    return;
  }
  cam.view = save.view || 0; $("btnView").textContent = VIEWS[cam.view];
  await buildCity(p => { $("loading").textContent = "Building the city… " + Math.round(p * 100) + "%"; });
  buildRivers();
  buildShrines();
  buildProps();
  $("loading").textContent = "Setting up the streets…";
  await buildTownPlan();
  buildHitches();
  buildAwnings();
  buildNav();
  buildRoadNet();
  $("loading").textContent = "Adding the city's own pieces…";
  applyGone();
  await loadPieces();
  await seedClues();
  cityPieces();
  // Opened with ?build=1 but building isn't open to this browser: the button says why.
  checkBuilder().then(showBuildBtn).then(showBuildChoices);
  refreshInv();
  $("loading").textContent = "";
  $("playBtn").disabled = false;
  toTitle();
  window.GILL_FLOATS = () => floats; window.GILL_DRONES = () => drones;
  window.GILL_DBG = { get placed() { return placed; }, get cam() { return cam; }, STREET_PROPS };
  window.GILL = { mount, action, updateDayNight, horses, blockers, camera, setView, FAR_CULL, CLUE_MADE, critters, give: (k, n) => { inv[k] = (inv[k] || 0) + n; drawInventory(); }, startMission, currentTarget, startBuild, B, buildPick, buildPlace, buildPickUp, placedCount: () => placed.length, inv: () => Object.assign({}, inv), dustCount: () => dust.pool.filter(p => p.life > 0).length, flyerCount: () => flyers.length, zones: S.quadrants, ambientCount: () => ambient.map(p => p.job).join(","), moveWithCollision, shrines, travelTo, prayNear, guideRoute, buildStep: dt => updateBuild(dt), scene, DAY, terrainAt, groundAt, ridgeAt, blocked, pathLine, camera, CAM_OFFSET, get koda() { return koda; }, get zora() { return zora; }, get mission() { return mission; },
    enemies, npcs, get state() { return state; }, save: () => save, blockers, keys, input, cardContinue, pause, resume, drawBigMap, pathNext, stick, FOCUS, beat, songTime, boost, get lastSafe() { return lastSafe; }, fightFoe, get camZoom() { return camZoom; }, attack, jump, action, objectiveTarget, get health() { return health; }, get music() { return music; },
    makeActor, horses, mount, dismount, nearHorse, critters, placeThing, staticModel: n => staticModel(n),
    sim(seconds) { let t = performance.now(); for (let i = 0; i < seconds * 30; i++) { t += 33; tick(1 / 30, t); } } };
})();

/* ===========================================================================
   LIFE IN THE CITY: the Minecraft side of G.I.L.L.
   Animals that really move (Quaternius, CC0), pets, farming, tools and crafting,
   digging, fishing, chests, beds, signs, doors, switches, painting blocks, and
   creative or survival play. Everything here is kept on this device ("gill.life").
   Controls: 1 to 9 (or LB/RB taps, or d-pad left/right) choose what Koda holds,
   ACTION uses it, I (or d-pad down) opens the backpack.
   =========================================================================== */
const LIFE_KEY = "gill.life";
let life = (() => { try { return JSON.parse(localStorage.getItem(LIFE_KEY)) || {}; } catch (e) { return {}; } })();
life = Object.assign({ mode: "survival", items: { seeds_maize: 3, seeds_pumpkin: 2, seeds_carrot: 2 }, sel: 0, chests: {}, plots: [], digs: {}, pet: null, spawn: null, paint: "#c0392b" }, life);
/* Money: signed in to Feelz Machine, it's your Feelz credits (the ones Feelz Run pays out),
   kept on your account. Playing without signing in, the city keeps a wallet on this device. */
let myUid = null;
// Until the account side of houses and jobs is switched on, the wallet stays on this device.
let serverHomes = true;
const missingFn = e => !!(e && (e.code === "PGRST202" || /Could not find the function/i.test(e.message || "")));
const online = () => typeof invOnline !== "undefined" && invOnline && ONLINE && serverHomes;
const wallet = () => online() ? credits : (life.coins || 0);
const money = n => `${n} cr`;
function lifeSave() { try { localStorage.setItem(LIFE_KEY, JSON.stringify(life)); } catch (e) { /* private mode */ } }
const creative = () => life.mode === "creative";

const ITEMS = {
  hand: ["Hands", "✋"], axe: ["Axe", "🪓"], pickaxe: ["Pickaxe", "⛏️"], shovel: ["Shovel", "🪏"], hoe: ["Hoe", "🌾"],
  rod: ["Fishing rod", "🎣"], brush: ["Paint brush", "🖌️"], seeds: ["Seeds", "🌱"], treat: ["Pet treat", "🦴"],
  seeds_maize: ["Maize seeds", "🌱"], seeds_pumpkin: ["Pumpkin seeds", "🌱"], seeds_carrot: ["Carrot seeds", "🌱"],
  maize: ["Maize", "🌽"], pumpkin: ["Pumpkin", "🎃"], carrot: ["Carrot", "🥕"], fish: ["Fish", "🐟"]
};
const HOTBAR = ["hand", "axe", "pickaxe", "shovel", "hoe", "seeds", "rod", "treat"];   // painting is done at home and in the garage, not from the tool bar
const RECIPES = [
  { make: "axe", need: { wood: 2, stone: 1 }, note: "Gathers wood twice as fast" },
  { make: "pickaxe", need: { wood: 2, stone: 2 }, note: "Gathers stone and metal twice as fast" },
  { make: "shovel", need: { wood: 2, metal: 1 }, note: "Digs the ground, gathers sand faster" },
  { make: "hoe", need: { wood: 2, stone: 1 }, note: "Turns ground into a farm plot" },
  { make: "rod", need: { wood: 3, metal: 1 }, note: "Fish in the river or any water" },
  { make: "brush", need: { wood: 1, sand: 1 }, note: "Paints the blocks you build and the walls of any house" },
  { make: "treat", need: { fish: 1 }, note: "Make friends with a stray dog" },
  { make: "treat", need: { carrot: 1 }, note: "Make friends with a stray dog" }
];
const PAINTS = ["#c0392b", "#e67e22", "#f2b544", "#27ae60", "#2980b9", "#8e44ad", "#ecf0f1", "#2c3e50", "#a0522d", "#ff9ad5",
  "#f4efe6", "#f2d16b", "#ef6f3c", "#e94f8b", "#b06ad9", "#3a86ff", "#2fb7e8", "#2fb7a8", "#a3c94f", "#c9a27a"];
const have = k => creative() || k === "hand" || (k === "seeds" ? seedKind() !== null : (life.items[k] || 0) > 0);
const count = k => k === "seeds" ? ["seeds_maize", "seeds_pumpkin", "seeds_carrot"].reduce((s, q) => s + (life.items[q] || 0), 0) : (life.items[k] || 0);
function seedKind() { const order = ["seeds_" + (life.seed || "maize"), "seeds_maize", "seeds_pumpkin", "seeds_carrot"]; for (const s of order) if (creative() || (life.items[s] || 0) > 0) return s; return null; }
const holding = () => HOTBAR[life.sel] || "hand";
function giveItem(k, n = 1) { life.items[k] = (life.items[k] || 0) + n; lifeSave(); drawHotbar(); }
function takeItem(k, n = 1) { if (creative()) return true; if ((life.items[k] || 0) < n) return false; life.items[k] -= n; lifeSave(); drawHotbar(); return true; }
// Tools make gathering faster.
function toolSpeed(what) {
  const h = holding();
  if (what === "wood" && h === "axe" && have("axe")) return 2;
  if ((what === "stone" || what === "metal") && h === "pickaxe" && have("pickaxe")) return 2;
  if (what === "sand" && h === "shovel" && have("shovel")) return 2;
  return 1;
}

/* ---------- the look: hotbar, backpack, and their styles (built here, so nothing else needs changing) ---------- */
(function lifeUI() {
  const css = document.createElement("style");
  css.textContent = `
  .hotbar { position: absolute; left: 50%; bottom: calc(10px + var(--sab, 0px)); transform: translateX(-50%); display: flex; gap: 4px; padding: 5px; border-radius: 14px; background: rgba(8,8,10,.72); border: 1px solid rgba(255,255,255,.12); z-index: 5; pointer-events: auto; }
  .hotbar button { position: relative; width: 44px; height: 44px; border-radius: 10px; border: 2px solid transparent; background: rgba(255,255,255,.06); font-size: 22px; line-height: 1; color: #fff; padding: 0; }
  .hotbar button.on { border-color: #f2b544; background: rgba(242,181,68,.16); }
  .hotbar button.off { opacity: .28; }
  .hotbar button i { position: absolute; right: 3px; bottom: 1px; font-size: 10px; font-style: normal; font-weight: 800; }
  .hotbar .mode { width: auto; padding: 0 8px; font-size: 10px; letter-spacing: .12em; font-weight: 800; color: #9fd3ff; }
  body.building .hotbar { display: none; }
  @media (pointer: coarse) { .hotbar { bottom: calc(6px + var(--sab, 0px)); } .hotbar button { width: 34px; height: 34px; font-size: 17px; } }
  #pack { position: absolute; inset: 0; z-index: 45; display: flex; align-items: center; justify-content: center; background: rgba(20,15,36,.6); }
  #pack.hidden { display: none; }
  .pack-card { width: min(760px, 94vw); max-height: 86vh; overflow: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; background: rgba(20,15,36,.95); border: 1px solid rgba(106, 50, 201,.35); border-radius: 18px; padding: 18px; color: #ece8f4; }
  .pack-card, .pack-card * { touch-action: pan-y; }   /* the game stops the page scrolling; the bag must scroll on a phone */
  .pack-card h3 { margin: 0 0 4px; font-size: 13px; letter-spacing: .18em; color: #6a32c9; }
  .pack-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 14px; }
  .pack-row .it { padding: 7px 10px; border-radius: 10px; background: rgba(255,255,255,.06); font-size: 13px; }
  .pack-row button { padding: 8px 12px; border-radius: 10px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.14); color: #fff; font-weight: 700; font-size: 13px; }
  .pack-row button.on { border-color: #6a32c9; color: #bba4e8; }
  .pack-row button:disabled { opacity: .35; }
  .pack-row .sw { width: 30px; height: 30px; border-radius: 50%; padding: 0; }
  .pack-close { float: right; }`;
  document.head.appendChild(css);
  const hud = $("hud") || document.body;
  const bar = document.createElement("div"); bar.className = "hotbar hidden"; bar.id = "hotbar"; hud.appendChild(bar);
  bar.addEventListener("pointerdown", e => { const b = e.target.closest("button"); if (!b) return; e.preventDefault(); e.stopPropagation(); if (b.dataset.i) { life.sel = +b.dataset.i; lifeSave(); drawHotbar(); } else openPack(); });
  const pack = document.createElement("div"); pack.id = "pack"; pack.className = "hidden"; pack.innerHTML = `<div class="pack-card" id="packCard"></div>`; document.body.appendChild(pack);
  pack.addEventListener("click", e => packClick(e));   // looked up each time, so the Gauteng market can add its own buttons
})();
function drawHotbar() {
  if (drawHotbar.was === undefined && HOTBAR[life.sel] !== "hand" && !have(HOTBAR[life.sel])) life.sel = Math.max(0, HOTBAR.indexOf("hand"));   // start empty-handed, not holding a tool you don't have
  { const k = HOTBAR[life.sel]; if (k && k !== "hand" && k !== drawHotbar.was && !have(k) && ITEMS[k]) toast(k === "seeds" ? "No seeds yet: hoe some open ground to turn some up." : `You haven't made a ${ITEMS[k][0].toLowerCase()} yet. Craft one on the phone, in the Bag's Craft tab.`, 3); drawHotbar.was = k; }
  const bar = $("hotbar"); if (!bar) return;
  const show = state === "play" && mission && mission.def.free;
  bar.classList.toggle("hidden", !show);
  if (!show) return;
  bar.innerHTML = HOTBAR.map((k, i) => `<button data-i="${i}" class="${i === life.sel ? "on" : ""} ${have(k) ? "" : "off"}" title="${ITEMS[k][0]}">${k === "seeds" ? ITEMS[seedKind() || "seeds_maize"][1] : ITEMS[k][1]}${!["hand", "axe", "pickaxe", "shovel", "hoe", "rod", "brush"].includes(k) && !creative() ? `<i>${count(k)}</i>` : ""}</button>`).join("") + `<button class="mode" title="Backpack, crafting, jobs and houses">BAG · ${money(wallet())}</button>`;
}
let packChest = null;
function openPack(chestKey) {
  packChest = chestKey || null;
  $("pack").classList.remove("hidden");
  if (state === "play") { state = "paused"; life.packPaused = true; }
  drawPack();
}
function closePack() { housesOpen = false; $("pack").classList.add("hidden"); if (life.packPaused) { life.packPaused = false; state = "play"; lastT = performance.now(); } drawHotbar(); }
function drawPack() {
  setTimeout(() => { if (typeof thumbFill === "function") thumbFill($("packCard")); }, 0);
  const mats = MATS.map(m => `<span class="it">${({ wood: "🪵", stone: "🪨", sand: "⏳", metal: "⚙️", glass: "💎" })[m]} ${m} ${creative() ? "∞" : inv[m] || 0}</span>`).join("");
  const items = Object.keys(life.items).filter(k => life.items[k] > 0 && ITEMS[k]).map(k => `<span class="it">${ITEMS[k][1]} ${ITEMS[k][0]} ×${life.items[k]}</span>`).join("") || `<span class="it">Nothing yet. Gather, farm and fish to fill it.</span>`;
  const can = need => creative() || Object.entries(need).every(([k, n]) => (MATS.includes(k) ? inv[k] || 0 : life.items[k] || 0) >= n);
  const recipes = RECIPES.map((r, i) => `<button data-craft="${i}" ${can(r.need) ? "" : "disabled"} title="${r.note}">${ITEMS[r.make][1]} ${ITEMS[r.make][0]} <small>(${Object.entries(r.need).map(([k, n]) => n + " " + k).join(", ")})</small></button>`).join("");
  const seeds = ["maize", "pumpkin", "carrot"].map(s => `<button data-seed="${s}" class="${(life.seed || "maize") === s ? "on" : ""}">${ITEMS[s][1]} ${ITEMS[s][0]} (${life.items["seeds_" + s] || 0})</button>`).join("");
  const paints = PAINTS.map(c => `<button class="sw ${life.paint === c ? "on" : ""}" data-paint="${c}" style="background:${c}"></button>`).join("");
  let chest = "";
  if (packChest) {
    const c = life.chests[packChest] || (life.chests[packChest] = {});
    chest = `<h3>THIS CHEST</h3><div class="pack-row">${MATS.map(m => `<span class="it">${m} ${c[m] || 0}</span><button data-put="${m}">Put 5</button><button data-take="${m}">Take 5</button>`).join("")}</div>`;
  }
  $("packCard").innerHTML = `<div class="pack-row pack-nav" style="margin-top:0">${[["sec-garage", "\u{1F697} Garage"], ["sec-home", "\u{1F3E0} Home"], ["sec-jobs", "\u{1F4BC} Jobs"], ["sec-craft", "\u{1F6E0}️ Craft"]].map(([id, t]) => `<button data-go="${id}">${t}</button>`).join("")}<button class="pack-close" data-close="1" style="margin-left:auto">Done</button></div>
    <h3>BACKPACK</h3><div class="pack-row">${mats}</div><div class="pack-row">${items}</div>${chest}
    <h3 id="sec-craft">CRAFT</h3><div class="pack-row">${recipes}</div>
    <h3>SEEDS TO PLANT</h3><div class="pack-row">${seeds}</div>
    <h3>PAINT COLOUR</h3><div class="pack-row">${paints}</div>
    <h3 id="sec-jobs">JOBS ${job ? "· NOW: " + JOBS[job.kind].name.toUpperCase() : ""}</h3><div class="pack-row">${Object.entries(JOBS).map(([k, j]) => `<button data-job="${k}" class="${job && job.kind === k ? "on" : ""}" title="${j.about}">${j.icon} ${j.name} <small>${money(j.pay)}</small></button>`).join("")}${job ? `<button data-quit="1">Drop this job</button>` : ""}</div>
    ${housesOpen || !life.home ? housesHTML() : ""}
    <div id="sec-garage"></div>${carStoreHTML()}
    <h3 id="sec-home">HOME</h3><div class="pack-row">${life.home ? `<button data-home="1">\u{1F3E0} Go home</button><button data-homeshow="1">Show me the way</button>` : ""}<button data-houses="1">Houses for sale</button></div>
    <h3>HOW YOU PLAY</h3><div class="pack-row"><button data-mode="survival" class="${life.mode === "survival" ? "on" : ""}">Survival: gather everything yourself</button><button data-mode="creative" class="${life.mode === "creative" ? "on" : ""}">Creative: build with anything, no harm</button></div>`;
}
function packClick(e) {
  const b = e.target.closest("button"); if (!b) { if (e.target.id === "pack") closePack(); return; }
  const d = b.dataset;
  if (d.close) return closePack();
  if (d.go) { const el = document.getElementById(d.go); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (d.craft) {
    const r = RECIPES[+d.craft];
    if (!creative()) { for (const [k, n] of Object.entries(r.need)) { if (MATS.includes(k)) { if ((inv[k] || 0) < n) return; } else if ((life.items[k] || 0) < n) return; }
      for (const [k, n] of Object.entries(r.need)) { if (MATS.includes(k)) inv[k] -= n; else life.items[k] -= n; } saveInv(); drawInventory(); }
    giveItem(r.make); sfxUnlock(); popText("+1 " + ITEMS[r.make][0].toUpperCase());
  }
  if (carPackClick(d)) return;
  if (d.houses) { housesOpen = true; drawPack(); return; }
  if (d.buy) { buyHouse(+d.buy); return; }
  if (d.see) { const o = houseOptions()[+d.see]; if (o) { seeHouse = o.c.id; homeShowUntil = performance.now() + 60000; closePack(); pushMsg("task", "Follow the gold marker to have a look. Open the BAG to buy it.", 6); } return; }
  if (d.home) { goHome(); return; }
  if (d.homeshow) { lifeHomeHint(); closePack(); return; }
  if (d.job) { startJob(d.job); return; }
  if (d.quit) { endJob(); }
  if (d.seed) { life.seed = d.seed; }
  if (d.paint) { life.paint = d.paint; }
  if (d.mode) { life.mode = d.mode; toast(creative() ? "Creative: build with anything, nothing can hurt you." : "Survival: gather and craft what you need.", 3); drawInventory(); }
  if (d.put || d.take) {
    const c = life.chests[packChest], m = d.put || d.take;
    if (d.put) { const n = Math.min(5, inv[m] || 0); inv[m] -= n; c[m] = (c[m] || 0) + n; }
    else { const n = Math.min(5, c[m] || 0); c[m] -= n; inv[m] = (inv[m] || 0) + n; }
    saveInv(); drawInventory();
  }
  lifeSave(); drawPack(); drawHotbar();
}
addEventListener("keydown", e => {
  if (state !== "play" || !(mission && mission.def.free)) { if (e.code === "Escape" && !$("pack").classList.contains("hidden")) closePack(); return; }
  if (/^Digit[1-9]$/.test(e.code)) { life.sel = +e.code.slice(5) - 1; lifeSave(); drawHotbar(); }
  if (e.code === "KeyI") openPack();
});
// Controller: d-pad left/right (or a quick tap of LB/RB) changes what he holds, d-pad down opens the backpack.
const lifePad = { prev: [], held: [0, 0] };
function lifePadPoll(dt) {
  const g = getPad(); if (!g) return;
  const btn = i => !!(g.buttons[i] && g.buttons[i].pressed), press = i => btn(i) && !lifePad.prev[i];
  // the phone (and the bag on it) or a shop panel open: the pad works them, not the tools in your hands
  const packOpen = (typeof RADIO !== "undefined" && RADIO.open) || (typeof STREET !== "undefined" && STREET.open) || !$("pack").classList.contains("hidden");
  if (packOpen) { if (press(1) && typeof RADIO !== "undefined" && RADIO.open && !(typeof STREET !== "undefined" && STREET.open)) closePack(); }
  else if (state === "play" && mission && mission.def.free) {
    if (press(15)) { life.sel = (life.sel + 1) % HOTBAR.length; drawHotbar(); }
    if (press(14)) { life.sel = (life.sel - 1 + HOTBAR.length) % HOTBAR.length; drawHotbar(); }
    if (press(13) && typeof openMapView === "function") openMapView();   // d-pad down: the big map (the bag is on the phone: Select)
    for (const [k, i] of [[0, 4], [1, 5]]) {
      if (btn(i)) lifePad.held[k] += dt;
      else { if (lifePad.prev[i] && lifePad.held[k] < 0.22) { life.sel = (life.sel + (k ? 1 : -1) + HOTBAR.length) % HOTBAR.length; drawHotbar(); } lifePad.held[k] = 0; }
    }
  }
  lifePad.prev = g.buttons.map((b, i) => btn(i));
}

/* ---------- ACTION with what he's holding ---------- */
function spotAhead(dist = 1.6) { const f = forward(koda); return { x: koda.pos.x + f.x * dist, z: koda.pos.z + f.y * dist }; }
const inPlace = (x, z) => S.quadrants.some(q => x >= q.x0 && x <= q.x0 + q.w && z >= q.z0 && z <= q.z0 + q.d);
function lifeAction() {
  if (!(mission && mission.def.free)) return false;
  if (!carDriving() && typeof marketNear === "function" && marketNear()) { openMarket(); return true; }
  if (carDriving() && pumpNear()) return openFuel();   // stopped in the circle at the pumps
  if (!carDriving() && dealerNear() && !carNear()) return openDealer();   // Feelz Motors
  if (carAction()) return true;   // get in (or out of) a hover car
  if (!carDriving() && typeof wildAction === "function" && wildAction()) return true;   // forage, gather eggs, milk, shear
  if (fishing && fishing.bite) { fishing = null; giveItem("fish"); popText("+1 FISH"); sfxUnlock(); return true; }
  // the things he built that do something
  const near = placed.filter(m => LIFE_USE.has(m.rec.kind) && Math.hypot(m.rec.x - koda.pos.x, m.rec.z - koda.pos.z) < Math.max(m.rec.w, m.rec.d) / 2 + 1.6)
    .sort((a, b) => Math.hypot(a.rec.x - koda.pos.x, a.rec.z - koda.pos.z) - Math.hypot(b.rec.x - koda.pos.x, b.rec.z - koda.pos.z))[0];
  if (near && holding() !== "brush") return usePiece(near);
  // another player's pet: a treat lures it away, and that's theft
  { const rp = LIFE.animals.find(a => a.follow && a.ownerId && Math.hypot(a.root.position.x - koda.pos.x, a.root.position.z - koda.pos.z) < 2.6);
    if (rp) { const who = coopWho(rp.ownerId), nm = (who && who.name) || "someone";
      if (holding() === "treat" && takeItem("treat")) { stealPet(rp, who); return true; }
      toast(`That's ${nm}'s ${rp.kind === "husky" ? "husky" : "dog"}. A treat might lure it away, but that's stealing.`, 3.5); return true; } }
  // a stray dog, with a treat in hand
  const dog = LIFE.animals.find(a => a.stray && Math.hypot(a.root.position.x - koda.pos.x, a.root.position.z - koda.pos.z) < 2.6);
  if (dog) { if (holding() === "treat" && takeItem("treat")) return tame(dog); toast("This dog's wary of you. A pet treat would help (craft one from a fish or a carrot).", 3); return true; }
  // something ripe to pick
  const plot = life.plots.find(p => p.crop && Math.hypot(p.x - koda.pos.x, p.z - koda.pos.z) < 2.2);
  if (plot && cropStage(plot) >= 3) { giveItem(plot.crop, plot.crop === "pumpkin" ? 1 : 3); giveItem("seeds_" + plot.crop, 1 + (Math.random() < 0.5 ? 1 : 0)); popText("+ " + ITEMS[plot.crop][0].toUpperCase()); plot.crop = null; plot.at = 0; lifeSave(); drawPlot(plot); sfxUnlock(); return true; }
  const h = holding();
  if (!have(h) && h === "seeds") { toast("No seeds yet. Hoe some open ground: it turns seeds up, and picked crops give seeds back.", 3.5); return true; }
  if (!have(h)) return false;   // a tool you haven't made yet does nothing, and gets in the way of nothing else
  const s = spotAhead();
  if (h === "hoe") {
    const gx = Math.round(s.x / 2) * 2, gz = Math.round(s.z / 2) * 2;
    if (life.plots.some(p => p.x === gx && p.z === gz)) { toast("Already a farm plot. Plant seeds in it.", 2); return true; }
    if (onRoad(gx, gz, 0.6) || onRiver(gx, gz, 1) || blocked(gx, gz, 0.6)) { toast("Can't farm here. Try open ground.", 2); return true; }
    const p = { x: gx, z: gz, crop: null, at: 0 }; life.plots.push(p); lifeSave(); drawPlot(p); koda.play(koda.has("pound") ? "pound" : "idle"); popText("FARM PLOT"); if (Math.random() < 0.3) giveItem("seeds_" + ["maize", "pumpkin", "carrot"][Math.floor(Math.random() * 3)]); return true;
  }
  if (h === "seeds") {
    let p = life.plots.filter(q => !q.crop).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0];
    let p2 = p && Math.hypot(p.x - s.x, p.z - s.z) <= 2.6 ? p : null;
    if (!p2) {
      // No plot here: he scrapes one in the open ground and plants straight away.
      const gx = Math.round(s.x / 2) * 2, gz = Math.round(s.z / 2) * 2;
      if (life.plots.some(q => q.x === gx && q.z === gz)) { toast("Something's already growing here.", 2); return true; }
      if (onRoad(gx, gz, 0.6) || onRiver(gx, gz, 1) || blocked(gx, gz, 0.6)) { toast("Can't plant here. Find open ground off the road.", 2.5); return true; }
      p2 = { x: gx, z: gz, crop: null, at: 0 }; life.plots.push(p2);
    }
    p = p2;
    const sk = seedKind(); if (!sk || !takeItem(sk)) return true;
    p.crop = sk.slice(6); p.at = Date.now(); lifeSave(); drawPlot(p); popText("PLANTED"); return true;
  }
  if (h === "shovel") return dig(s.x, s.z);
  if (h === "rod") {
    const water = onRiver(s.x, s.z, 3) || placed.some(m => m.rec.kind === "tile" && /Water/.test(m.rec.label || "") && Math.hypot(m.rec.x - s.x, m.rec.z - s.z) < 3);
    if (!water) { toast("Fish by the river, or by water you've laid.", 2.5); return true; }
    fishing = { t: 2 + Math.random() * 4, bite: false }; popText("FISHING…"); return true;
  }
  if (h === "brush") {
    const b = placed.filter(m => m.rec.kind === "block" && Math.hypot(m.rec.x - koda.pos.x, m.rec.z - koda.pos.z) < 2.8).sort((a, c) => Math.hypot(a.rec.x - s.x, a.rec.z - s.z) - Math.hypot(c.rec.x - s.x, c.rec.z - s.z))[0];
    if (!b) {
      // No block here: a house wall. Any home can be painted, his own or the street's.
      const out = (k) => Math.hypot(Math.max(k.minX - koda.pos.x, 0, koda.pos.x - k.maxX), Math.max(k.minZ - koda.pos.z, 0, koda.pos.z - k.maxZ));
      const house = blockers.filter(k => k.paintKey && k.mesh && out(k) < 2.4).sort((a, c) => out(a) - out(c))[0];
      if (!house) { toast("Stand by a block or a house wall to paint it. Pick the colour in the BAG.", 2.5); return true; }
      repaintBuilding(house, life.paint); if (coop.ch) coop.ch.send({ type: "broadcast", event: "paint", payload: { key: house.paintKey, colour: life.paint || "" } }); popText("PAINTED"); sfxUnlock(); return true;
    }
    b.rec.model = life.paint; for (const m of b.meshes) if (m.material) { m.material = m.material.clone(); m.material.color.set(life.paint); }
    const table = typeof saveTable === "function" && saveTable(); if (table && b.rec.id && ONLINE) ONLINE.from(table).update({ model: life.paint }).eq("id", b.rec.id).then(() => {});
    popText("PAINTED"); return true;
  }
  return false;
}
let fishing = null;

/* ---------- farming ---------- */
const CROP_MS = 60000;   // each stage of growing takes a minute
const cropStage = p => p.crop ? Math.min(3, Math.floor((Date.now() - p.at) / CROP_MS) + 1) : 0;
const soilMat = new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 1 });
const leafy = new THREE.MeshStandardMaterial({ color: 0x4f8a2e, roughness: 0.8 }), cobMat = new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.6 });
const pumpMat = new THREE.MeshStandardMaterial({ color: 0xe67e22, roughness: 0.6 }), carrotMat = new THREE.MeshStandardMaterial({ color: 0xf08a24, roughness: 0.6 });
function drawPlot(p) {
  if (p.g) scene.remove(p.g);
  const g = new THREE.Group(), y = terrainAt(p.x, p.z);
  const soil = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 1.9), soilMat); soil.position.y = 0.04; soil.receiveShadow = true; g.add(soil);
  for (let r = -1; r <= 1; r += 2) { const row = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.28), soilMat); row.position.set(0, 0.12, r * 0.45); g.add(row); }
  const st = cropStage(p), k = st / 3;
  if (p.crop) for (const [ox, oz] of [[-0.5, -0.45], [0, -0.45], [0.5, -0.45], [-0.5, 0.45], [0, 0.45], [0.5, 0.45]]) {
    if (p.crop === "maize") {
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.6 * k, 5), leafy); stalk.position.set(ox, 0.12 + 0.8 * k, oz); g.add(stalk);
      if (st >= 3) { const cob = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 3, 6), cobMat); cob.position.set(ox + 0.05, 0.9, oz); cob.rotation.z = 0.3; g.add(cob); }
    } else if (p.crop === "pumpkin") {
      if (ox === 0) continue;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.18 + 0.1 * k, 7, 5), leafy); leaf.scale.y = 0.35; leaf.position.set(ox, 0.18, oz); g.add(leaf);
      if (st >= 2) { const pk = new THREE.Mesh(new THREE.SphereGeometry(0.1 + 0.16 * (k - 0.33), 10, 8), pumpMat); pk.scale.y = 0.8; pk.position.set(ox + 0.15, 0.25, oz); g.add(pk); }
    } else {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.35 * k + 0.05, 5), leafy); tuft.position.set(ox, 0.15 + 0.17 * k, oz); g.add(tuft);
      if (st >= 3) { const top = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 6), carrotMat); top.rotation.x = Math.PI; top.position.set(ox, 0.15, oz); g.add(top); }
    }
  }
  g.position.set(p.x, y, p.z); scene.add(g); p.g = g; p.shown = st;
}

/* ---------- digging: the shovel takes the ground down a metre at a time ---------- */
function dig(x, z) {
  if (inPlace(x, z) || onRoad(x, z, 1) || onRiver(x, z, 1)) { toast("The ground here is paved. Dig out on open land.", 2.5); return true; }
  const i = Math.round(x / TH.cell), j = Math.round(z / TH.cell), key = i + "," + j;
  const deep = life.digs[key] || 0; if (deep >= 4) { toast("That's as deep as it goes.", 2); return true; }
  life.digs[key] = deep + 1; lifeSave(); applyDig(i, j, 1);
  const got = ridgeAt(x, z) > 0.2 ? "stone" : "sand"; if (!creative()) { inv[got] = (inv[got] || 0) + 1; saveInv(); drawInventory(); }
  koda.play(koda.has("pound") ? "pound" : "idle"); popText("DUG +1 " + got.toUpperCase()); sfxHit(false); return true;
}
function applyDig(i, j, by) {
  if (!TH.data) return;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= TH.w || jj >= TH.h) continue;
    TH.data[jj * TH.w + ii] -= by * (di === 0 && dj === 0 ? 1 : 0.45);
  }
  const L = window.GILL_LAND; if (!L) return;
  const p = L.geo.attributes.position, cx = i * TH.cell, cz = j * TH.cell;
  for (let k = 0; k < p.count; k++) {
    const wx = p.getX(k) + WORLD_W / 2, wz = p.getZ(k) + WORLD_H / 2;
    if (Math.abs(wx - cx) <= 6 && Math.abs(wz - cz) <= 6) p.setY(k, terrainAt(clamp(wx, 0, WORLD_W), clamp(wz, 0, WORLD_H)) - 0.05);
  }
  p.needsUpdate = true; L.geo.computeVertexNormals();
}
function restoreDigs() { for (const key in life.digs) { const [i, j] = key.split(",").map(Number); applyDig(i, j, life.digs[key]); } }

/* ---------- pieces that do something: chest, bed, sign, door, switch, workbench ---------- */
const LIFE_USE = new Set(["chest", "bed", "sign", "door", "switch", "bench"]);
const LIFE_PIECES = [
  { kind: "bench", name: "Workbench", cat: "Life", w: 2, d: 1, h: 1, cost: { wood: 4 } },
  { kind: "chest", name: "Chest", cat: "Life", w: 1, d: 0.7, h: 0.8, cost: { wood: 6 } },
  { kind: "bed", name: "Bed", cat: "Life", w: 1.2, d: 2.2, h: 0.8, cost: { wood: 4, sand: 2 } },
  { kind: "door", name: "Door", cat: "Life", w: 1.2, d: 0.2, h: 2.3, cost: { wood: 4 } },
  { kind: "sign", name: "Sign", cat: "Life", w: 1.2, d: 0.2, h: 1.6, cost: { wood: 2 } },
  { kind: "switch", name: "Light switch", cat: "Life", w: 0.4, d: 0.3, h: 1.2, cost: { metal: 1 } },
  { kind: "lamp", name: "Lamp", cat: "Life", w: 0.4, d: 0.4, h: 4.4, cost: { metal: 1, glass: 1 } }
];
PIECES.push(...LIFE_PIECES);
const woodMat = new THREE.MeshStandardMaterial({ color: 0x7a5233, roughness: 0.85 }), bandMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3e, metalness: 0.6, roughness: 0.4 });
const sheetMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.9 }), pillowMat = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.9 });
async function lifeMakePiece(made, rec, x, z, base, w, d, h, box, block) {
  const yaw = rec.rot || 0, cs = Math.cos(yaw), sn = Math.sin(yaw);
  const at = (lx, ly, lz, mesh) => { mesh.position.set(x + lx * cs + lz * sn, base + ly, z - lx * sn + lz * cs); mesh.rotation.y = yaw; mesh.castShadow = true; scene.add(mesh); made.meshes.push(mesh); return mesh; };
  const cube = (mat, bw, bh, bd, lx = 0, ly = 0, lz = 0) => at(lx, ly + bh / 2, lz, new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat));
  if (rec.kind === "chest") { cube(woodMat, 1, 0.55, 0.7); cube(woodMat, 1.02, 0.22, 0.72, 0, 0.55); cube(bandMat, 1.04, 0.06, 0.74, 0, 0.5); cube(bandMat, 0.12, 0.14, 0.04, 0, 0.42, 0.37); block({ walk: true, low: true }); }
  if (rec.kind === "bench") { cube(woodMat, 2, 0.12, 1, 0, 0.88); for (const [a, b] of [[-0.9, -0.4], [0.9, -0.4], [-0.9, 0.4], [0.9, 0.4]]) cube(woodMat, 0.12, 0.88, 0.12, a, 0, b); cube(bandMat, 0.5, 0.18, 0.3, 0.5, 1); block({ walk: true }); }
  if (rec.kind === "bed") { cube(woodMat, 1.2, 0.35, 2.2); cube(sheetMat, 1.12, 0.2, 2.0, 0, 0.35, 0.05); cube(pillowMat, 0.9, 0.14, 0.4, 0, 0.55, -0.8); cube(woodMat, 1.2, 0.9, 0.1, 0, 0, -1.1); block({ walk: true, low: true }); }
  if (rec.kind === "door") {
    cube(woodMat, 0.12, 2.4, 0.22, -0.6); cube(woodMat, 0.12, 2.4, 0.22, 0.6); cube(woodMat, 1.32, 0.14, 0.22, 0, 2.3);
    const hinge = new THREE.Group(); hinge.position.set(x + -0.54 * cs, base, z - -0.54 * sn); hinge.rotation.y = yaw; scene.add(hinge); made.meshes.push(hinge);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.08, 2.25, 0.07), woodMat); panel.position.set(0.54, 1.13, 0); panel.castShadow = true; hinge.add(panel);
    made.door = { hinge, open: false, yaw };
    made.doorBlock = { minX: x - 0.6, maxX: x + 0.6, minZ: z - 0.6, maxZ: z + 0.6, top: base + 2.3, base, mats: [], piece: made, cells: [{ minX: x - 0.55 * Math.abs(cs) - 0.1, maxX: x + 0.55 * Math.abs(cs) + 0.1, minZ: z - 0.55 * Math.abs(sn) - 0.1, maxZ: z + 0.55 * Math.abs(sn) + 0.1 }] };
    blockers.push(made.doorBlock); made.blocks.push(made.doorBlock);
  }
  if (rec.kind === "sign") {
    cube(woodMat, 0.12, 1.1, 0.12, 0, 0, 0);
    const c = document.createElement("canvas"); c.width = 256; c.height = 128; const g = c.getContext("2d");
    g.fillStyle = "#8a6a45"; g.fillRect(0, 0, 256, 128); g.fillStyle = "#1a1208"; g.font = "bold 30px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    const words = (rec.label && rec.label !== "Sign" ? rec.label : "Hold ACTION here").split(" "), lines = [""];
    for (const wd of words) { if ((lines[lines.length - 1] + " " + wd).length > 14) lines.push(wd); else lines[lines.length - 1] = (lines[lines.length - 1] + " " + wd).trim(); }
    lines.slice(0, 3).forEach((l, i, a) => g.fillText(l, 128, 64 + (i - (a.length - 1) / 2) * 34));
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    cube(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }), 1.2, 0.6, 0.08, 0, 1.0, 0);
    block({ minX: x - 0.15, maxX: x + 0.15, minZ: z - 0.15, maxZ: z + 0.15, walk: false });
  }
  if (rec.kind === "switch") {
    cube(bandMat, 0.1, 1.0, 0.1); const plate = cube(new THREE.MeshStandardMaterial({ color: 0xf2b544, emissive: 0xf2b544, emissiveIntensity: 0.6 }), 0.3, 0.3, 0.08, 0, 1.0, 0);
    made.plate = plate; block({ minX: x - 0.1, maxX: x + 0.1, minZ: z - 0.1, maxZ: z + 0.1, walk: false });
  }
}
function usePiece(m) {
  const k = m.rec.kind;
  if (k === "chest") { openPack(Math.round(m.rec.x) + "," + Math.round(m.rec.z)); return true; }
  if (k === "bench") { openPack(); return true; }
  if (k === "bed") {
    life.spawn = { x: m.rec.x, z: m.rec.z + 1.6 }; lifeSave();
    if (DAY.hour > 17 || DAY.hour < 6) { DAY.hour = 7; updateDayNight(0); toast("Slept till morning. You'll wake up here from now on.", 3); }
    else toast("You'll wake up here from now on. Sleep comes at night.", 3);
    return true;
  }
  if (k === "door") {
    const D = m.door; D.open = !D.open; D.hinge.rotation.y = D.yaw + (D.open ? -Math.PI / 2 : 0);
    const i = blockers.indexOf(m.doorBlock); if (D.open && i >= 0) blockers.splice(i, 1); else if (!D.open && i < 0) blockers.push(m.doorBlock);
    sfxHit(false); return true;
  }
  if (k === "sign") {
    const t = window.prompt("What does the sign say?", m.rec.label && m.rec.label !== "Sign" ? m.rec.label : "");
    if (t === null) return true;
    const rec = Object.assign({}, m.rec, { label: t.slice(0, 60) });
    unmakePiece(m); placed.splice(placed.indexOf(m), 1);
    makePiece(rec).then(n => placed.push(n));
    const table = typeof saveTable === "function" && saveTable(); if (table && rec.id && ONLINE) ONLINE.from(table).update({ label: rec.label }).eq("id", rec.id).then(() => {});
    return true;
  }
  if (k === "switch") {
    m.on = !m.on;
    const lit = placed.filter(p => p.rec.kind === "lamp" && Math.hypot(p.rec.x - m.rec.x, p.rec.z - m.rec.z) < 18);
    for (const p of lit) {
      for (const me of p.meshes) if (me.geometry && me.geometry.type === "SphereGeometry") { me.material = me.material.clone(); me.material.emissiveIntensity = m.on ? 0.05 : 1.2; me.material.color.set(m.on ? 0x333333 : 0xfff2c4); }
      for (const l of p.lamps) { const i = lamps.indexOf(l); if (m.on && i >= 0) lamps.splice(i, 1); else if (!m.on && i < 0) lamps.push(l); }
    }
    if (m.plate) m.plate.material.emissiveIntensity = m.on ? 0.05 : 0.6;
    popText(m.on ? "LIGHTS OFF" : "LIGHTS ON"); sfxHit(false); return true;
  }
  return false;
}

/* ---------- animals that move, and pets ---------- */
const LIFE = { animals: [], pet: null };
const ANIMAL_H = { cow: 1.5, bull: 1.6, donkey: 1.4, alpaca: 1.7, deer: 1.6, stag: 1.9, fox: 0.55, wolf: 0.9, husky: 0.75, shibainu: 0.6, horse: 1.9, horse_white: 1.9 };
async function spawnAnimal(kind, x, z, opts = {}) {
  let g; try { g = await loadGLB("models/animals/" + kind + ".glb"); } catch (e) { return null; }
  const root = new THREE.Group(), m = g.scene;
  // Measured from the skeleton (the mesh's own numbers don't match how it's drawn), hooves on the ground.
  m.updateMatrixWorld(true);
  let lo = Infinity, hi = -Infinity; const v = new THREE.Vector3();
  m.traverse(o => { if (o.isBone) { o.getWorldPosition(v); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); } });
  if (!isFinite(lo)) { const box = new THREE.Box3().setFromObject(m); lo = box.min.y; hi = box.max.y; }
  const H = ANIMAL_H[kind] || 1, k = H * 0.9 / Math.max(0.01, hi - lo);
  m.scale.setScalar(k); m.position.y = -lo * k + H * 0.03;
  m.traverse(o => { if (o.isMesh) { o.castShadow = !phone; o.frustumCulled = false; } });
  root.add(m); root.position.set(x, terrainAt(x, z), z); root.rotation.y = Math.random() * 6.28; scene.add(root);
  const mixer = new THREE.AnimationMixer(m), clips = {};
  for (const c of g.animations) clips[c.name] = mixer.clipAction(c);
  const a = Object.assign({ kind, root, mixer, clips, cur: null, home: { x, z }, tx: x, tz: z, speed: 1.2, run: 1, shy: false, wait: Math.random() * 5 }, opts);
  playA(a, "Idle"); LIFE.animals.push(a); FAR_CULL.push(root);
  return a;
}
function playA(a, name, scale = 1) {
  const c = a.clips[name] || a.clips.Idle; if (!c) return;
  c.timeScale = scale;
  if (a.cur === c) return;
  c.reset().fadeIn(0.25).play(); if (a.cur) a.cur.fadeOut(0.25); a.cur = c;
}
function updateAnimals(dt) {
  const cx = camera.position.x, cz = camera.position.z;
  // The first time he walks up to a stray, say how to win it over.
  if (koda && !life.toldStray && mission && mission.def.free) {
    const d = LIFE.animals.find(a => a.stray && Math.hypot(a.root.position.x - koda.pos.x, a.root.position.z - koda.pos.z) < 9);
    if (d) { life.toldStray = true; lifeSave(); toast("A stray dog. Make a pet treat from a fish or a carrot (BAG, Craft), hold it and press ACTION by the dog to make a friend.", 6); }
  }
  for (const a of LIFE.animals) {
    const p = a.root.position;
    if (!a.root.visible || Math.hypot(p.x - cx, p.z - cz) > 120) continue;
    a.mixer.update(dt);
    let tx = a.tx, tz = a.tz, sp = a.speed;
    if ((a.pet && koda) || a.follow) {
      // a pet stays close: it waits by its owner, trots to catch up, runs when they're far
      const o = a.follow ? a.follow.root.position : koda.pos;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d > 30) { p.set(o.x - 1.5, o.y, o.z - 1.5); continue; }
      if (d < 2.2) { playA(a, a.clips.Idle_2 && Math.sin(performance.now() / 4000) > 0.6 ? "Idle_2" : "Idle"); continue; }
      if (a.pet && !a.follow && !driving) { const hl = petHeel(); tx = hl.x; tz = hl.z; } else { tx = o.x; tz = o.z; }
      sp = d > 7 ? 7 : 3;
    } else {
      const kd = koda ? Math.hypot(koda.pos.x - p.x, koda.pos.z - p.z) : 99;
      if (a.shy && kd < 7) { a.tx = p.x - (koda.pos.x - p.x) / kd * 14; a.tz = p.z - (koda.pos.z - p.z) / kd * 14; a.run = 3; }
      const d0 = Math.hypot(a.tx - p.x, a.tz - p.z);
      if (d0 < 0.5) {
        a.wait -= dt;
        playA(a, a.wait > 2 && a.clips.Eating ? "Eating" : "Idle");
        if (a.wait < 0) { const ang = Math.random() * 6.28, r = Math.random() * 12; a.tx = a.home.x + Math.cos(ang) * r; a.tz = a.home.z + Math.sin(ang) * r; a.run = 1; a.wait = 3 + Math.random() * 6; }
        continue;
      }
      tx = a.tx; tz = a.tz; sp = a.speed * a.run;
    }
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), step = Math.min(d, sp * dt);
    let nx = p.x + dx / d * step, nz = p.z + dz / d * step;
    if (a.pet || a.follow) { if (d < 0.25) { playA(a, "Idle"); continue; } const ps = petStep(a, p, dx / d, dz / d, step); if (!ps) { playA(a, "Idle"); continue; } nx = ps[0]; nz = ps[1]; }
    else if (onRoad(nx, nz, 0.5) || blocked(nx, nz, 0.4)) { a.tx = a.home.x; a.tz = a.home.z; continue; }
    const mvx = nx - p.x, mvz = nz - p.z;
    p.x = nx; p.z = nz; p.y = groundAt(nx, nz) === MUD ? terrainAt(nx, nz) : groundAt(nx, nz);
    if (Math.abs(mvx) + Math.abs(mvz) > 1e-4) a.root.rotation.y = angleLerp(a.root.rotation.y, Math.atan2(mvx, mvz), Math.min(1, dt * 6));
    playA(a, sp > 4 ? "Gallop" : "Walk", sp > 4 ? sp / 6 : sp / 1.4);
  }
}
function tame(dog) {
  if (LIFE.pet && LIFE.pet !== dog) { LIFE.pet.pet = false; LIFE.pet.stray = true; }
  dog.stray = false; dog.pet = true; dog.shy = false; LIFE.pet = dog; life.pet = dog.kind; lifeSave();
  playA(dog, dog.clips.Jump_toIdle ? "Jump_toIdle" : "Idle");
  toast(`You've got a friend. Your ${dog.kind === "husky" ? "husky" : "shiba"} follows you now.`, 3.5); sfxUnlock();
  return true;
}
// Who lives where: herds on the open land, deer by the gardens, foxes and wolves out east, strays in the townships.
async function placeAnimals() {
  const r = rng(9090), jobs = [], n = phone ? 0.5 : BUSY ? 2 : 1;
  const open = (x, z) => !inPlace(x, z) && !onRoad(x, z, 2) && !onRiver(x, z, 2) && ridgeAt(x, z) < 0.3 && !blocked(x, z, 1);
  const herd = (kind, cx, cz, count, opts) => { for (let i = 0; i < Math.round(count * n); i++) { for (let t = 0; t < 12; t++) { const x = cx + (r() - 0.5) * 40, z = cz + (r() - 0.5) * 40; if (open(x, z)) { jobs.push(spawnAnimal(kind, x, z, opts)); break; } } } };
  const Q = id => S.quadrants.find(q => q.id === id), edge = (q, side) => ({ x: side === "w" ? q.x0 - 22 : side === "e" ? q.x0 + q.w + 22 : q.x0 + q.w / 2, z: side === "n" ? q.z0 - 22 : side === "s" ? q.z0 + q.d + 22 : q.z0 + q.d / 2 });
  let e = edge(Q("q01"), "w"); herd("cow", e.x, e.z, 4, { speed: 0.9 }); herd("bull", e.x, e.z, 1, { speed: 0.9 });
  e = edge(Q("q09"), "s"); herd("donkey", e.x, e.z, 3, { speed: 1 }); herd("alpaca", e.x, e.z, 2, { speed: 1 });
  e = edge(Q("q07"), "n"); herd("deer", e.x, e.z, 3, { speed: 1.4, shy: true }); herd("stag", e.x, e.z, 1, { speed: 1.4, shy: true });
  e = edge(Q("q06"), "n"); herd("deer", e.x, e.z, 3, { speed: 1.4, shy: true });
  e = edge(Q("q12"), "e"); herd("fox", e.x, e.z, 3, { speed: 1.8, shy: true }); herd("wolf", e.x, e.z, 2, { speed: 1.6, shy: true });
  e = edge(Q("q11"), "e"); herd("wolf", e.x, e.z, 2, { speed: 1.6, shy: true });
  // strays: in the townships, by the walls
  // Every township has a few, and there are always two on Koda's own street.
  const dogPlaces = new Set(["q01", "q08", "q09", ...S.quadrants.filter(q => districtOf(q) === "lc").map(q => q.id)]);
  for (const id of dogPlaces) {
    const q = Q(id); if (!q) continue;
    for (let i = 0; i < (id === "q01" ? 3 : 2); i++) for (let t = 0; t < 20; t++) {
      const x = q.x0 + 10 + r() * (q.w - 20), z = q.z0 + 10 + r() * (q.d - 20);
      if (!onRoad(x, z, 1) && !blocked(x, z, 0.8)) { jobs.push(spawnAnimal(i % 2 ? "shibainu" : "husky", x, z, { stray: true, speed: 1.3 })); break; }
    }
  }
  await Promise.all(jobs);
}
// The ridden horses get Quaternius' horse, moving with its own walk and gallop.
// The saddle sits on the real horse's back: the highest point of its body over the middle.
let seatMeasured = false;
function measureSeat(a) {
  a.root.updateMatrixWorld(true);
  const pts = [], v = new THREE.Vector3(), inv = new THREE.Matrix4().copy((a.root.parent || a.root).matrixWorld).invert();
  a.root.traverse(o => {
    if (!o.isMesh) return; const pos = o.geometry.attributes.position; if (!pos) return;
    if (o.isSkinnedMesh) o.skeleton.update();
    for (let i = 0; i < pos.count; i += 3) { v.fromBufferAttribute(pos, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, v); v.applyMatrix4(o.matrixWorld).applyMatrix4(inv); pts.push(v.x, v.y, v.z); }
  });
  if (!pts.length) return;
  let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
  for (let i = 0; i < pts.length; i += 3) { mnx = Math.min(mnx, pts[i]); mxx = Math.max(mxx, pts[i]); mnz = Math.min(mnz, pts[i + 2]); mxz = Math.max(mxz, pts[i + 2]); }
  const lenX = mxx - mnx > mxz - mnz, cx = (mnx + mxx) / 2, cz = (mnz + mxz) / 2, L = Math.max(mxx - mnx, mxz - mnz);
  let top = 0;
  for (let i = 0; i < pts.length; i += 3) { const along = lenX ? pts[i] - cx : pts[i + 2] - cz, across = lenX ? pts[i + 2] - cz : pts[i] - cx; if (Math.abs(along) < L * 0.08 && Math.abs(across) < L * 0.06) top = Math.max(top, pts[i + 1]); }
  if (top > 0.6 && top < 2.6) HORSE_SEAT = top + 0.04;
  for (const h of horses) if (h.rider) seat(h.rider, true);
  if (koda && koda.riding) seat(koda, true);
}
function dressHorse(h) {
  spawnAnimal(Math.random() < 0.4 ? "horse_white" : "horse", 0, 0).then(a => {
    if (!a) return;
    LIFE.animals.splice(LIFE.animals.indexOf(a), 1); FAR_CULL.splice(FAR_CULL.indexOf(a.root), 1); scene.remove(a.root);
    a.root.position.set(0, 0, 0); a.root.rotation.y = 0; h.root.add(a.root); h.mesh.visible = false; h.q = a;
    if (!seatMeasured) { seatMeasured = true; measureSeat(a); }
    if (h.rider) seat(h.rider, true);
  });
}
function horseAnim(h, dt) {
  const a = h.q; if (!a) return;
  a.mixer.update(dt);
  const v = h.v || 0;
  if (v < 0.3) playA(a, h.graze > 0 && a.clips.Eating ? "Eating" : "Idle"); else if (v < 6) playA(a, "Walk", Math.min(2.2, v / 1.7)); else playA(a, "Gallop", v / 11);
}

/* ---------- every frame ---------- */
function lifeTick(dt) {
  lifePadPoll(dt);
  updateWalkers(dt);
  updateJob(dt); updateTaxi(dt);
  { const bar = $("hotbar"), show = state === "play" && mission && mission.def.free; if (bar && bar.classList.contains("hidden") === !!show) drawHotbar(); }
  if (!koda) return;
  updateAnimals(dt);
  for (const h of horses) { if (!h.q && !h.dressing) { h.dressing = true; dressHorse(h); } horseAnim(h, dt); }
  for (const p of life.plots) if (p.g && p.crop && cropStage(p) !== p.shown) drawPlot(p);
  if (fishing) {
    fishing.t -= dt;
    if (!fishing.bite && fishing.t <= 0) { fishing.bite = true; fishing.t = 1.3; popText("BITE! PRESS ACTION"); sfxHit(false); }
    else if (fishing.bite && fishing.t <= 0) { fishing = null; popText("IT GOT AWAY"); }
  }
}
/* ---------- your starter house ----------
   Everyone who comes into the city gets a house of their own: a matchbox or RDP house near
   where they arrive, with an inside to walk into. Friends in a room each get a different one. */
let homeShowUntil = 0, seeHouse = null;
function homeMade() { return life.home ? placed.find(m => m.rec.label === life.home && !m.gone) : null; }
async function settleHome() {
  if (!koda) return;
  if (!life.home) {
    // A welcome grant, once, so the cheapest house is within reach on day one.
    if (!online() && !life.granted) { life.granted = true; life.coins = (life.coins || 0) + 1200; lifeSave(); }   // the same welcome the server gives signed-in players
    setTimeout(() => { if (!life.home) { pushMsg("task", "Welcome to the city. Pick your first house: three are for sale near you.", 8); openHouses(); } }, 2500);
  }
  // Give it an inside (once per visit: the city's own copy of it has none).
  const m = homeMade();
  if (m && !m.rec.interior) {
    const rec = Object.assign({}, m.rec, { interior: true, door: m.rec.rot || 0 });
    unmakePiece(m); placed.splice(placed.indexOf(m), 1);
    placed.push(await makePiece(rec));
  }
}
// Houses for sale: three different kinds near you, each with its price. Buy one with your rand.
const HOUSE_PRICE = { rdp: 1200, matchbox: 1500, tuscan: 6000 };   // the server's own prices match these
const HOUSE_NAME = { rdp: "RDP house", matchbox: "Matchbox house", tuscan: "Tuscan villa", dt: "City apartment" };
let houseOffer = null, housesOpen = false;
function houseOptions() {
  if (houseOffer && houseOffer.every(o => CITY.includes(o.c))) return houseOffer;
  const near = c => Math.hypot(c.b.x - koda.pos.x, c.b.z - koda.pos.z);
  const kinds = ["rdp", "matchbox", "tuscan"], out = [];
  for (const k of kinds) { const list = CITY.filter(c => c.b.model === k && !c.dt).sort((a, b) => near(a) - near(b)); if (list.length) out.push(list[Math.floor(Math.random() * Math.min(4, list.length))]); }
  // Fewer than three kinds about: fill up with more of the nearest.
  for (const c of CITY.filter(c => HOME_MODELS.has(c.b.model) && c.b.model !== "spaza" && !c.dt).sort((a, b) => near(a) - near(b))) { if (out.length >= 3) break; if (!out.includes(c)) out.push(c); }
  houseOffer = out.slice(0, 3).map(c => ({ c, kind: c.dt ? "dt" : c.b.model, place: (S.quadrants.find(q => c.b.x >= q.x0 && c.b.x <= q.x0 + q.w && c.b.z >= q.z0 && c.b.z <= q.z0 + q.d) || {}).name || "the city" }));
  return houseOffer;
}
function openHouses() { housesOpen = true; openPack(); }
function housesHTML() {
  const opts = houseOptions();
  return `<h3>HOUSES FOR SALE \u00b7 YOU HAVE ${money(wallet())}</h3><div class="pack-row">${opts.map((o, i) => { const p = HOUSE_PRICE[o.kind] || 1500, dist = Math.round(Math.hypot(o.c.b.x - koda.pos.x, o.c.b.z - koda.pos.z));
    return `<span class="it"><b>${HOUSE_NAME[o.kind] || "House"}</b> in ${o.place} \u00b7 ${dist} m away \u00b7 ${money(p)}</span><button data-see="${i}">See it</button><button data-buy="${i}" ${wallet() >= p ? "" : "disabled"}>Buy for ${money(p)}</button>`; }).join("")}</div>
    <p style="opacity:.7;font-size:12px;margin:4px 0 0">Work jobs from the BAG to earn more credits. ${life.home ? "Buying a new house moves you out of your old one." : ""}</p>`;
}
async function buyHouse(i) {
  const o = houseOptions()[i]; if (!o) return; const p = HOUSE_PRICE[o.kind] || 1500;
  if (wallet() < p) { toast("Not enough credits yet. Take a job from the BAG.", 3); return; }
  if (online()) {
    const { data, error } = await ONLINE.rpc("gill_buy_home", { p_home: o.c.id, p_kind: o.kind });
    if (error || !data) { toast(error && /Not enough/.test(error.message) ? "Not enough credits yet." : "Couldn't buy it just now. Try again.", 3); return; }
    credits = data.credits; drawInventory();
  } else life.coins -= p;
  // Moving out: the old house goes back to being a closed city house.
  const old = homeMade(); if (old && old.rec.interior && old.city === undefined) { const rec = Object.assign({}, old.rec, { interior: false }); unmakePiece(old); placed.splice(placed.indexOf(old), 1); makePiece(rec).then(m => placed.push(m)); }
  life.home = o.c.id; const d = homeDoor(); if (d) life.spawn = { x: d.x, z: d.z }; lifeSave(); houseOffer = null; housesOpen = false;
  closePack(); sfxUnlock();
  pushMsg("note", `It's yours: a ${(HOUSE_NAME[o.kind] || "house").toLowerCase()} in ${o.place}. Walk in through the door. BAG, then Go home, brings you back any time.`, 9);
  settleHome(); homeShowUntil = performance.now() + 60000;
}
function homeDoor(id = life.home) {
  const c = CITY.find(q => q.id === id); if (!c) return null;
  const b = c.b, r = (b.d || b.foot || 10) / 2 + 2;
  return { x: b.x + Math.sin(b.yaw) * r, z: b.z + Math.cos(b.yaw) * r };
}
function goHome() {
  const d = homeDoor(); if (!d || !koda) return;
  if (koda.riding) dismount();
  const s = freeSpot(d.x, d.z, 0.5); koda.pos.set(s.x, groundAt(s.x, s.z), s.z); lastSafe.copy(koda.pos); updateCamera(0, true); closePack();
  pushMsg("note", "Home.", 2);
}
// What's yours, for the map: your house, the horse you ride, the pet you tamed.
function ownedMarks() {
  const out = [];
  const d = typeof homeDoor === "function" && life.home ? homeDoor() : null;
  if (d) out.push({ x: d.x, z: d.z, col: "#7fe39a", label: "HOME", r: 5 });
  // No home yet: the houses for sale near him are on the map, so it's clear how to get one.
  else if (koda && typeof CITY !== "undefined" && CITY.length) { try { for (const o of houseOptions()) { const c = o.c || o; if (c && c.b) out.push({ x: c.b.x, z: c.b.z, col: "#ffd27a", label: "HOUSE FOR SALE", r: 4 }); } } catch (e) { /* not ready */ } }
  const mine = life.ownedHorse ? horses.find(h => h.key === life.ownedHorse) : null;
  if (mine) out.push({ x: mine.pos.x, z: mine.pos.z, col: "#c98a4a", label: "YOUR HORSE" });
  if (typeof coop !== "undefined" && coop.bounties) for (const [id] of coop.bounties) { const o = coop.others.get(id); if (o) out.push({ x: o.root.position.x, z: o.root.position.z, col: "#ff3b30", label: "BOUNTY", r: 5 }); }
  if (typeof HQ !== "undefined" && HQ.x) out.push({ x: HQ.x, z: HQ.z, col: "#6a32c9", label: "GHOST HOUSE", r: 6 });
  if (LIFE.pet && LIFE.pet.root) out.push({ x: LIFE.pet.root.position.x, z: LIFE.pet.root.position.z, col: "#ffb3d1", label: "PET", r: 3 });
  if (typeof WILD !== "undefined") for (const w of WILD.spots) if (w.kind === "forest") out.push({ x: w.x, z: w.z, col: "#4caf50", label: "FOREST", r: 4 });
  if (typeof MARKETS !== "undefined") for (const m of MARKETS) out.push({ x: m.x, z: m.z, col: "#6a32c9", label: "MARKET", r: 4 });
  if (job && job.kind === "taxi" && taxiMesh) out.push({ x: taxiMesh.position.x, z: taxiMesh.position.z, col: "#7fe3ff", label: "TAXI" });
  for (const c of (typeof PARKED_CARS !== "undefined" ? PARKED_CARS : [])) if (c.mine) out.push({ x: c.x, z: c.z, col: "#7fe3ff", label: "YOUR CAR" });
  return out;
}
function lifeHomeHint() { if (!life.home) { openHouses(); return; } seeHouse = null; const d = homeDoor(); if (d) pushMsg("task", "Your house is marked HOME on the way. Follow the gold marker.", 6); if (d) homeShowUntil = performance.now() + 60000; }
/* ---------- clean water in the well-off places ----------
   The Tuscan estates, the suburbs, Hatfield and the mall get swimming pools behind the houses
   and a fountain on the square. The townships make do with the river. */
const RICH = ["tuscan", "suburb", "hatfield", "mall"];
const poolWater = new THREE.MeshStandardMaterial({ color: 0x39b6d8, roughness: 0.05, metalness: 0.25, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0x0a3a48, emissiveIntensity: 0.35 });
const poolRim = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.8 });
function addCleanWater() {
  const REALS = window.GILL_REAL || {};
  for (const q of S.quadrants) {
    const real = REALS[q.id]; if (!real || !RICH.includes(real.style)) continue;
    const cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2;
    placeThing("fountain", cx, cz, 0, 7, { walk: true }).catch(() => null);
    let n = 0;
    for (const c of CITY) {
      if (n >= 6 || c.b.x < q.x0 || c.b.x > q.x0 + q.w || c.b.z < q.z0 || c.b.z > q.z0 + q.d) continue;
      const b = c.b, back = (b.d || b.foot || 12) / 2 + 3.4, px = b.x - Math.sin(b.yaw) * back, pz = b.z - Math.cos(b.yaw) * back;
      if (onRoad(px, pz, 4) || onRiver(px, pz, 4) || blocked(px, pz, 2.6)) continue;
      const y = terrainAt(px, pz), g = new THREE.Group(); g.position.set(px, y, pz); g.rotation.y = b.yaw;
      // A low coping round the edge and water at knee height: he wades in, he doesn't stand on it.
      for (const [w, d, x, z] of [[7, 0.4, 0, -2], [7, 0.4, 0, 2], [0.4, 4.4, -3.3, 0], [0.4, 4.4, 3.3, 0]]) {
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, d), poolRim); rim.position.set(x, 0.175, z); rim.receiveShadow = true; g.add(rim);
      }
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 3.6), new THREE.MeshStandardMaterial({ color: 0x7fd3e6, roughness: 0.6 })); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.03;
      const water = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 3.6), poolWater); water.rotation.x = -Math.PI / 2; water.position.y = 0.5;
      g.add(floor, water); scene.add(g); FAR_CULL.push(g);
      n++;
    }
  }
}
// Free roam starting: plots, dug ground, the bed you slept in, and your pet.
let lifeStarted = false;
async function lifeStart() {
  drawHotbar();
  if (!lifeStarted) {
    lifeStarted = true;
    restoreDigs();
    addCleanWater();
    for (const p of life.plots) drawPlot(p);
    await placeAnimals();
  }
  // Signed in: your house, credits and record come from your account.
  if (ONLINE && !invOnline) { try { await refreshInv(); } catch (e) { /* signed out */ } }
  if (online()) {
    try { const { data, error } = await ONLINE.rpc("gill_home"); if (missingFn(error)) serverHomes = false; if (data) { credits = data.credits; myUid = data.uid; life.demerits = data.demerits || 0; if (data.home) { life.home = data.home; houseOffer = null; } drawInventory(); drawHotbar(); } } catch (e) { /* plays on with what's on this device */ }
  }
  await settleHome();
  if (life.spawn && koda) { koda.pos.set(life.spawn.x, groundAt(life.spawn.x, life.spawn.z), life.spawn.z); updateCamera(0, true); }
  if (life.pet && !LIFE.pet && koda) {
    const a = await spawnAnimal(life.pet, koda.pos.x - 1.5, koda.pos.z - 1.5, { pet: true, speed: 3 });
    if (a) LIFE.pet = a;
  }
}

/* ---------- people on the pavements: the streets between places are never empty ----------
   A handful of townsfolk walk the pavements near Koda wherever he is; anyone left far behind
   steps out and comes back on a pavement ahead of him. */
const WALKERS = [], WALKER_N = phone ? 3 : BUSY ? 8 : 5;   // kept low until faraway people become flat pictures (Corridor Key)
let walkersBusy = false;
function pavementNear(x, z, rMin, rMax) {
  for (let t = 0; t < 30; t++) {
    const road = WD.roads[Math.floor(Math.random() * WD.roads.length)], k = Math.floor(Math.random() * (road.points.length - 1));
    const [ax, az] = road.points[k], [bx, bz] = road.points[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 4) continue;
    const s = Math.random(), side = Math.random() < 0.5 ? -1 : 1, nx = -(bz - az) / L, nz = (bx - ax) / L, off = road.width / 2 + 1.6;
    const px = ax + (bx - ax) * s + nx * off * side, pz = az + (bz - az) * s + nz * off * side, d = Math.hypot(px - x, pz - z);
    const sg = Math.random() < 0.5 ? 1 : -1;
    if (d > rMin && d < rMax && !blocked(px, pz, 0.5) && !onRoad(px, pz, 0.4) && (!road.cls || road.cls !== "highway" || road.town)) return { x: px, z: pz, dir: [(bx - ax) / L * sg, (bz - az) / L * sg], nx: nx * side, nz: nz * side, road, k };
  }
  return null;
}
async function updateWalkers(dt) {
  if (!koda || !(state === "play")) return;
  if (WALKERS.length < walkerCap() && !walkersBusy) {
    walkersBusy = true;
    const s = pavementNear(koda.pos.x, koda.pos.z, 15, 70);
    if (s) {
      const a = await makeActor("townsfolk/" + TOWNSFOLK[Math.floor(Math.random() * TOWNSFOLK.length)] + ".glb", 1.6 + Math.random() * 0.15).catch(() => null);
      if (a) { scene.add(a.root); a.play("walk"); const w = { a, speed: 1.1 + Math.random() * 0.4, wait: 0 }; seatWalker(w, s); WALKERS.push(w); }
    }
    walkersBusy = false;
  }
  const cap = walkerCap(), pace = routineNow().pace;
  for (let wi = 0; wi < WALKERS.length; wi++) {
    const w = WALKERS[wi];
    if (wi >= cap) { w.a.root.visible = false; continue; }
    const a = w.a, d = Math.hypot(a.pos.x - koda.pos.x, a.pos.z - koda.pos.z);
    if (d > 95) { const s = pavementNear(koda.pos.x, koda.pos.z, 30, 70); if (s) seatWalker(w, s); continue; }
    a.root.visible = d < 80;
    if (w.wait > 0) { w.wait -= dt; a.play("idle"); a.update(dt); continue; }
    // Along the pavement beside the road, round its bends; at the end of the road, turn back.
    w.s += w.dir * w.speed * pace * dt;
    let seg = walkerSeg(w);
    if (w.s > seg.L) { if (w.k + 2 < w.road.points.length) { w.k++; w.s -= seg.L; } else { w.s = seg.L; w.dir = -1; w.wait = 1 + Math.random() * 2; } }
    else if (w.s < 0) { if (w.k > 0) { w.k--; w.s += walkerSeg(w).L; } else { w.s = 0; w.dir = 1; w.wait = 1 + Math.random() * 2; } }
    seg = walkerSeg(w);
    const off = w.road.width / 2 + 1.6, px = seg.ax + seg.ux * w.s + seg.nx * off * w.side, pz = seg.az + seg.uz * w.s + seg.nz * off * w.side;
    // Something in the way (a stall, a crate, a wall) or another street crossing here: turn round.
    // ...or the pavement runs out onto another road's tar: people keep off the street and turn back at the kerb
    if (blocked(px, pz, 0.35) || onRoad(px, pz, 0.2)) { w.dir = -w.dir; w.wait = 0.8 + Math.random() * 2; a.update(dt); continue; }
    a.pos.set(px, floorAt(px, pz), pz);
    a.face(Math.atan2(seg.ux * w.dir, seg.uz * w.dir), Math.min(1, dt * 4)); a.play("walk");
    if (Math.random() < dt * 0.04) w.wait = 2 + Math.random() * 4;   // stop for a moment, look about
    a.update(dt);
  }
}
function walkerSeg(w) {
  const [ax, az] = w.road.points[w.k], [bx, bz] = w.road.points[w.k + 1], L = Math.max(0.01, Math.hypot(bx - ax, bz - az)), ux = (bx - ax) / L, uz = (bz - az) / L;
  return { ax, az, L, ux, uz, nx: -uz, nz: ux };
}
function seatWalker(w, s) {
  w.road = s.road; w.k = s.k; const seg = walkerSeg(w);
  w.side = (s.nx * seg.nx + s.nz * seg.nz) > 0 ? 1 : -1;
  w.s = (s.x - s.nx * (w.road.width / 2 + 1.6) - seg.ax) * seg.ux + (s.z - s.nz * (w.road.width / 2 + 1.6) - seg.az) * seg.uz;
  w.s = Math.max(0, Math.min(seg.L, w.s)); w.dir = (s.dir[0] * seg.ux + s.dir[1] * seg.uz) > 0 ? 1 : -1; w.wait = 0;
  w.a.pos.set(s.x, floorAt(s.x, s.z), s.z);
}

/* ---------- volume: two sliders in the pause menu, music and sounds ---------- */
(function volumeUI() {
  const host = $("pauseBtns"); if (!host) return;
  const box = document.createElement("div");
  box.className = "vol";
  box.innerHTML = `<label>Music <input type="range" min="0" max="100" id="volMusic"></label><label>Sounds <input type="range" min="0" max="100" id="volSfx"></label><label title="How fast the right stick turns the camera">Camera speed <input type="range" min="20" max="250" id="camSpeed"></label>`;
  host.parentNode.insertBefore(box, host.nextSibling);
  const css = document.createElement("style");
  css.textContent = `.vol { display: flex; gap: 14px; flex-wrap: wrap; justify-content: center; margin: 8px 0; font-size: 12px; font-weight: 700; color: #ece8f4; pointer-events: auto; }
  .vol label { display: flex; align-items: center; gap: 8px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12); padding: 6px 12px; border-radius: 999px; }
  .vol input { accent-color: #6a32c9; width: 120px; }`;
  document.head.appendChild(css);
  const vm = $("volMusic"), vs = $("volSfx");
  vm.value = Math.round(musicLevel() * 100); vs.value = Math.round((save.vol && save.vol.sfx != null ? save.vol.sfx : 1) * 100);
  const apply = () => {
    save.vol = { music: vm.value / 100, sfx: vs.value / 100 }; writeSave();
    if (music.master && !music.muted) music.master.gain.value = musicGain();
    if (music.sfx) music.sfx.gain.value = save.vol.sfx;
  };
  vm.addEventListener("input", apply); vs.addEventListener("input", () => { apply(); if (music.ac) sfxHit(false); });
  // The right stick's turning speed, dialled to taste: 20% to 250% of the standard.
  const cs = $("camSpeed"); cs.value = Math.round((save.camSpeed || 1) * 100);
  cs.addEventListener("input", () => { save.camSpeed = cs.value / 100; writeSave(); });
})();
/* ---------- Koda's jobs: work in the city for rand ----------
   Pick a job from the backpack. A gold marker shows where to go; finish it and you're paid.
   Spaza till, hover-taxi, food delivery, building for a neighbour, farming, and pet sitting. */
life.coins = life.coins || 0;
const JOBS = {
  till:    { name: "Spaza shop till", icon: "🛒", pay: 30, about: "Serve 6 customers at a spaza shop." },
  taxi:    { name: "Hover-taxi driver", icon: "🚐", pay: 45, about: "Pick up a passenger and get them across town." },
  food:    { name: "Food delivery", icon: "🍔", pay: 35, about: "Collect an order from a stall, deliver it hot." },
  build:   { name: "Builder for neighbours", icon: "🧱", pay: 40, about: "Build 4 pieces by a neighbour's house." },
  farm:    { name: "Farmer", icon: "🌽", pay: 35, about: "Grow and bring 3 crops to the market." },
  petsit:  { name: "Pet sitter", icon: "🐕", pay: 25, about: "Walk a neighbour's dog to 3 spots and back." },
  haul:    { name: "Bakkie deliveries", icon: "📦", pay: 45, about: "Fetch furniture or groceries from a store in a bakkie or van and drop them at a customer's door. Further pays more." }
};
// What a bakkie or van can carry, and the stores that sell it.
const HAUL_LOADS = [["a couch set", ["mall", "shopstrip", "warehouse"]], ["a fridge", ["mall", "shopstrip", "warehouse"]], ["a double bed", ["mall", "warehouse"]], ["a wardrobe", ["mall", "warehouse"]],
  ["a week of groceries", ["spaza", "tuckshop", "shopstrip", "mall"]], ["crates of cool drinks", ["spaza", "tuckshop", "shebeen"]], ["bags of mealie meal", ["spaza", "tuckshop", "shopstrip"]]];
const HAULERS = new Set(["v-bakkie", "v-quantum", "v-kombi", "v-bus"]);
const hauling = () => { const c = typeof GILL_CARS !== "undefined" && GILL_CARS.driving; return !!(c && HAULERS.has(c.kind.m)); };
function haulCargo(on) {
  const c = typeof GILL_CARS !== "undefined" && GILL_CARS.driving; if (!c) return;
  if (c.cargo) { c.body.remove(c.cargo); c.cargo = null; } if (!on) return;
  // a couple of strapped boxes in the back
  const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: 0xa57a4a, roughness: 0.9 }), D = c.cab && c.cab.D, y = D ? D.belt - 0.1 : 0.8, z = D ? D.backZ - 0.7 : -c.kind.len * 0.3;
  for (const [x, w, h] of [[-0.3, 0.6, 0.55], [0.3, 0.55, 0.7]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.7), mat); b.position.set(x, y + h / 2, z); b.castShadow = true; g.add(b); }
  c.body.add(g); c.cargo = g;
}
let job = null;   // { kind, step, at: {x, z}, ... }
function pickSpot(filter, near = 9999) {
  const c = koda.pos, list = filter();
  list.sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
  const ok = list.filter(p => Math.hypot(p.x - c.x, p.z - c.z) < near);
  return (ok.length ? ok : list)[Math.floor(Math.random() * Math.min(3, (ok.length ? ok : list).length))] || null;
}
const placeSpot = q => ({ x: q.x0 + q.w / 2, z: q.z0 + q.d / 2 + 8, name: q.name });
function doorOf(b) { return { x: b.x + Math.sin(b.yaw) * ((b.d || b.foot || 10) / 2 + 2), z: b.z + Math.cos(b.yaw) * ((b.d || b.foot || 10) / 2 + 2) }; }
function startJob(kind) {
  endJob(true);
  if (kind === "till") {
    const sp = pickSpot(() => CITY.filter(c => c.b.model === "spaza").map(c => Object.assign(doorOf(c.b), { b: c.b })), 200);
    if (!sp) { toast("No spaza shops near. Try Vilakazi Street or Cosmos City.", 3); return; }
    job = { kind, step: "go", at: sp, served: 0, say: "Get to the spaza shop and take over the till." };
  } else if (kind === "taxi") {
    const from = pickSpot(() => S.quadrants.map(placeSpot), 150), to = pickSpot(() => S.quadrants.filter(q => Math.hypot(placeSpot(q).x - from.x, placeSpot(q).z - from.z) > 150).map(placeSpot));
    job = { kind, step: "go", at: from, to, say: `Your hover-taxi is waiting. Pick up a passenger in ${from.name}.`, left: 0 };
    driveOn();
  } else if (kind === "food") {
    const st = pickSpot(() => stalls.map(s => ({ x: s.x + Math.sin(s.yaw) * 2.6, z: s.z + Math.cos(s.yaw) * 2.6, q: s.q })), 160);
    const homes = CITY.filter(c => ["matchbox", "rdp"].includes(c.b.model)).map(c => Object.assign(doorOf(c.b), { b: c.b }));
    const to = homes.length ? homes[Math.floor(Math.random() * homes.length)] : placeSpot(S.quadrants[0]);
    job = { kind, step: "go", at: st, to, say: "An order's ready at the food stall. Collect it." };
  } else if (kind === "build") {
    const homes = CITY.filter(c => ["matchbox", "rdp"].includes(c.b.model)).map(c => Object.assign(doorOf(c.b), { b: c.b }));
    const h = pickSpot(() => homes, 200) || placeSpot(S.quadrants[0]);
    job = { kind, step: "go", at: h, base: placed.length, say: "A neighbour wants a wall, a bench, anything solid: build 4 pieces by their house (press BUILD there)." };
  } else if (kind === "farm") {
    const st = pickSpot(() => stalls.map(s => ({ x: s.x + Math.sin(s.yaw) * 2.6, z: s.z + Math.cos(s.yaw) * 2.6 })), 9999);
    job = { kind, step: "grow", at: st, say: "Grow 3 crops (hoe a plot, plant, wait, pick), then bring them to the market stall." };
  } else if (kind === "haul") {
    // a store that sells the load, and a customer's door some way off
    const [what, shops] = HAUL_LOADS[Math.floor(Math.random() * HAUL_LOADS.length)];
    const door = h => ({ x: h.x + Math.sin(h.yaw ?? 0) * (h.d / 2 + 4), z: h.z + Math.cos(h.yaw ?? 0) * (h.d / 2 + 4), name: h.address });
    const stores = typeof GG !== "undefined" && GG ? GG_HOUSES.filter(h => shops.includes(h.type)).map(door) : CITY.filter(c => shops.includes(c.b.model)).map(c => Object.assign(doorOf(c.b), { name: "the store" }));
    const from = pickSpot(() => stores, 600); if (!from) { toast("No store selling that near here. Try another town.", 3); return; }
    const homes = typeof GG !== "undefined" && GG ? GG_HOUSES.filter(h => ["rdp", "rdp2", "matchbox", "townhouse", "tuscan", "flats", "apartments"].includes(h.type) && Math.hypot(h.x - from.x, h.z - from.z) > 250 && Math.hypot(h.x - from.x, h.z - from.z) < 1800).map(door)
      : CITY.filter(c => ["matchbox", "rdp"].includes(c.b.model)).map(c => Object.assign(doorOf(c.b), { name: "a customer" }));
    const to = homes[Math.floor(Math.random() * homes.length)]; if (!to) { toast("No customers out that way right now.", 3); return; }
    const far = Math.hypot(to.x - from.x, to.z - from.z);
    job = { kind, step: "go", at: from, to, what, extra: Math.round(far / 25), say: `Fetch ${what} from ${from.name} in a bakkie or van, and deliver it to ${to.name}. About ${Math.round(far / 100) / 10} km: ${JOBS.haul.pay + Math.round(far / 25)} cr.` };
  } else if (kind === "petsit") {
    const h = pickSpot(() => CITY.filter(c => ["matchbox", "rdp"].includes(c.b.model)).map(c => Object.assign(doorOf(c.b), { b: c.b })), 200) || placeSpot(S.quadrants[0]);
    job = { kind, step: "go", at: h, home: h, n: 0, say: "A neighbour needs their dog walked. Collect it from their door." };
  }
  if (job) { pushMsg("task", JOBS[kind].icon + " " + job.say, 9); closePack(); }
}
function endJob(quiet) {
  if (!job) return;
  if (job.dog) { scene.remove(job.dog.root); LIFE.animals.splice(LIFE.animals.indexOf(job.dog), 1); }
  if (job.kind === "taxi") driveOff();
  if (job.kind === "haul") haulCargo(false);
  if (job.walkers) for (const a of job.walkers) scene.remove(a.root);
  if (!quiet) toast("Job dropped.", 2);
  job = null; closeTill();
}
async function pay(kind, extra = 0) {
  let n = JOBS[kind].pay;   // the same pay the server gives
  if (online()) {
    const { data, error } = await ONLINE.rpc("gill_job_pay", { p_job: kind });
    if (error || !data) { pushMsg("note", error && /enough work/.test(error.message) ? "That's enough work for today. Come back tomorrow." : "The job's done, but the pay didn't go through. Try the next one.", 5); return; }
    n = data.pay; credits = data.credits; drawInventory();
  } else { n += extra; life.coins += n; lifeSave(); }   // on this device the distance bonus counts too
  drawHotbar(); sfxUnlock();
  pushMsg("note", `Paid ${money(n)} for ${JOBS[kind].name.toLowerCase()}. You have ${money(wallet())}.`, 5);
}
function lifeTarget() {
  if (!job && homeShowUntil && performance.now() < homeShowUntil) { const d = homeDoor(seeHouse || life.home); if (d && Math.hypot(d.x - koda.pos.x, d.z - koda.pos.z) > 4) return { x: d.x, z: d.z, label: seeHouse ? "FOR SALE" : "HOME" }; homeShowUntil = 0; seeHouse = null; }
  if (!job || !job.at) return null;
  const labels = { haul: job.step === "deliver" ? "DELIVER" : "STORE", till: "SPAZA", taxi: job.step === "drop" ? "DROP OFF" : "PASSENGER", food: job.step === "deliver" ? "DELIVER" : "PICK UP ORDER", build: "BUILD HERE", farm: "MARKET", petsit: job.step === "back" ? "HOME" : job.step === "walk" ? "WALK HERE" : "COLLECT DOG" };
  return { x: job.at.x, z: job.at.z, label: labels[job.kind] || "JOB" };
}
function updateJob(dt) {
  if (!job || !koda) return;
  const d = Math.hypot(job.at.x - koda.pos.x, job.at.z - koda.pos.z), here = d < 3.2;
  if (job.kind === "till" && job.step === "go" && here) { job.step = "serve"; openTill(); }
  if (job.kind === "taxi") {
    if (job.step === "go" && here) { job.step = "drop"; job.at = job.to; job.left = 90; pushMsg("task", `Passenger in. Get them to ${job.to.name} in 90 seconds.`, 8); }
    else if (job.step === "drop") {
      job.left -= dt; setTimerText(Math.ceil(job.left));
      if (here) { pay("taxi", Math.max(0, Math.round(job.left / 3))); endJob(true); }
      else if (job.left <= 0) { toast("The passenger got out and walked. No fare.", 3); endJob(true); }
    }
  }
  if (job.kind === "haul") {
    const near = d < 9;   // from the driver's seat: pull up at the door
    if (job.step === "go" && near) { if (!hauling()) { if (!job.warned) { job.warned = true; pushMsg("task", "That won't fit in your arms. Come back in a bakkie or a van.", 6); } }
      else { job.step = "deliver"; job.at = job.to; haulCargo(true); pushMsg("task", `Loaded: ${job.what}. Take it to ${job.to.name}.`, 7); } }
    else if (job.step === "deliver" && near) { if (!hauling()) { if (!job.warned2) { job.warned2 = true; pushMsg("task", "Bring the bakkie to the door to unload.", 5); } }
      else { haulCargo(false); pay("haul", job.extra); pushMsg("note", "Delivered. The customer's happy.", 4); endJob(true); } }
  }
  if (job.kind === "food") {
    if (job.step === "go" && here) { job.step = "deliver"; job.at = job.to; job.left = 75; pushMsg("task", "Order collected. Deliver it while it's hot: 75 seconds.", 7); }
    else if (job.step === "deliver") { job.left -= dt; setTimerText(Math.ceil(job.left)); if (here) { pay("food", Math.max(0, Math.round(job.left / 5))); endJob(true); } else if (job.left <= 0) { toast("It went cold. They cancelled.", 3); endJob(true); } }
  }
  if (job.kind === "build") {
    const n = placed.slice(job.base).filter(m => Math.hypot(m.rec.x - job.at.x, m.rec.z - job.at.z) < 12).length;
    if (n !== job.n) { job.n = n; if (n < 4) popText(`${n}/4 BUILT`); }
    if (n >= 4) { pay("build"); pushMsg("note", "The neighbour loves it.", 4); endJob(true); }
  }
  if (job.kind === "farm") {
    const have3 = ["maize", "pumpkin", "carrot"].reduce((s, k) => s + (life.items[k] || 0), 0) >= 3;
    if (job.step === "grow" && have3) { job.step = "sell"; pushMsg("task", "You've got 3 crops. Take them to the market stall.", 6); }
    if (job.step === "sell" && here) { let left = 3; for (const k of ["maize", "pumpkin", "carrot"]) while (left > 0 && (life.items[k] || 0) > 0) { life.items[k]--; left--; } pay("farm"); endJob(true); }
  }
  if (job.kind === "petsit") {
    if (job.step === "go" && here && !job.busy) {
      job.busy = true;
      spawnAnimal(Math.random() < 0.5 ? "husky" : "shibainu", koda.pos.x + 1, koda.pos.z + 1, { pet: true, speed: 3 }).then(a => {
        if (!job) { if (a) scene.remove(a.root); return; }
        job.dog = a; job.step = "walk"; job.n = 0; job.at = pickSpot(() => S.quadrants.map(placeSpot), 140); pushMsg("task", "Walk the dog. 3 spots, then home.", 6);
      });
    } else if (job.step === "walk" && here) {
      job.n++; if (job.n >= 3) { job.step = "back"; job.at = job.home; pushMsg("task", "Good walk. Take the dog home.", 5); }
      else { job.at = pickSpot(() => S.quadrants.map(placeSpot).filter(p => Math.hypot(p.x - koda.pos.x, p.z - koda.pos.z) > 40), 160); popText(`SPOT ${job.n}/3`); }
    } else if (job.step === "back" && here) { pay("petsit"); endJob(true); }
  }
}
function setTimerText(s) { const t = $("timer"); if (t) { t.style.display = "inline-block"; t.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); } }
// The spaza till: a customer asks, you hand over the right thing.
const TILL_GOODS = [["Bread", "🍞"], ["Milk", "🥛"], ["Airtime", "📱"], ["Sweets", "🍬"], ["Cooldrink", "🥤"], ["Eggs", "🥚"], ["Maize meal", "🌾"], ["Candles", "🕯️"]];
function openTill() {
  let p = $("till");
  if (!p) {
    p = document.createElement("div"); p.id = "till";
    p.style.cssText = "position:absolute;left:50%;top:18%;transform:translateX(-50%);z-index:44;background:rgba(10,10,12,.92);border:1px solid rgba(242,181,68,.45);border-radius:18px;padding:16px 18px;color:#ece8f4;min-width:300px;text-align:center;pointer-events:auto";
    document.body.appendChild(p);
    p.addEventListener("click", e => { const b = e.target.closest("button"); if (b) tillAnswer(+b.dataset.g); });
    addEventListener("keydown", e => { if ($("till") && $("till").style.display !== "none" && /^Digit[1-4]$/.test(e.code)) tillAnswer(+(($("till").querySelectorAll("button")[+e.code.slice(5) - 1] || {}).dataset || {}).g); });
  }
  p.style.display = "block"; nextCustomer();
}
function closeTill() { const p = $("till"); if (p) p.style.display = "none"; }
function nextCustomer() {
  const want = Math.floor(Math.random() * TILL_GOODS.length), opts = new Set([want]);
  while (opts.size < 4) opts.add(Math.floor(Math.random() * TILL_GOODS.length));
  job.want = want;
  $("till").innerHTML = `<div style="font-size:11px;letter-spacing:.18em;color:#f2b544;font-weight:800">SPAZA TILL · CUSTOMER ${job.served + 1}/6</div>
    <p style="font-size:17px;margin:10px 0 12px">“${["Eish, I need", "Can I get", "Just", "Sharp, give me"][Math.floor(Math.random() * 4)]} ${TILL_GOODS[want][0].toLowerCase()}, please.”</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${[...opts].sort(() => Math.random() - 0.5).map((g, i) => `<button data-g="${g}" style="padding:12px;border-radius:12px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);color:#fff;font-weight:700;font-size:15px">${i + 1}. ${TILL_GOODS[g][1]} ${TILL_GOODS[g][0]}</button>`).join("")}</div>`;
}
function tillAnswer(g) {
  if (!job || job.kind !== "till" || isNaN(g)) return;
  if (g === job.want) { job.served++; sfxUnlock(); popText("SERVED"); }
  else { sfxHit(false); popText("WRONG ITEM"); }
  if (job.served >= 6) { closeTill(); job = null; pay("till"); return; }
  nextCustomer();
}
// The hover-taxi: Koda drives it, hovering a little over the road.
let taxiMesh = null;
let taxiCar = null;
function driveOn() {
  makeCar(CAR_KINDS[0]).then(c => {
    if (!c || !job || job.kind !== "taxi") { if (c) scene.remove(c.g); return; }
    taxiCar = c; taxiMesh = c.g; c.yaw = koda.yaw;
  });
}
function driveOff() { if (taxiMesh) scene.remove(taxiMesh); taxiMesh = null; taxiCar = null; if (koda) koda.root.visible = true; }
const lifeDriving = () => !!(job && job.kind === "taxi" && taxiMesh) || carDriving();
function updateTaxi(dt) {
  if (!(job && job.kind === "taxi" && taxiCar)) return;
  koda.root.visible = false;
  const sp = taxiCar.lx == null ? 0 : Math.hypot(koda.pos.x - taxiCar.lx, koda.pos.z - taxiCar.lz) / Math.max(dt, 1e-3);
  taxiCar.lx = koda.pos.x; taxiCar.lz = koda.pos.z;
  hoverPose(taxiCar, dt, koda.pos.x, koda.pos.z, koda.yaw, sp);
}

/* ---------- what's yours, theft and bounties (playing together) ----------
   The horse you ride and leave is yours: everyone in the room knows it (it travels with you).
   Ride off on another player's horse and that's theft: a bounty goes on you, bigger each time
   you've stolen before, and anyone in the room can take you down for it. A thief takes 12 hits
   before they're caught, so it's a proper fight; the thief can hit back. Caught, the thief pays
   the bounty from their own credits to whoever caught them, and goes home on foot. */
let myBounty = life.bounty || null;   // { id, reward, owner, ownerName, hp }
const BOUNTY_HP = 12;
function lifeMounted(h) {
  if (!coop.ch) { life.ownedHorse = h.key; lifeSave(); return; }
  let ownerId = null, owner = null;
  try { for (const [id, v] of Object.entries(coop.ch.presenceState())) if (id !== coop.id && v[0] && v[0].horse === h.key) { ownerId = id; owner = v[0]; } } catch (e) {}
  if (!owner) { life.ownedHorse = h.key; lifeSave(); coop.ch.track(coopMeta()); return; }
  startTheft(ownerId, owner);
}
async function startTheft(ownerId, owner, what = "horse") {
  let reward = 500 + 250 * Math.min(10, life.demerits || 0), id = null;
  if (online() && owner.uid) {
    try { const { data } = await ONLINE.rpc("gill_bounty_open", { p_owner: owner.uid, p_what: what }); if (data) { reward = data.reward; id = data.id; life.demerits = data.demerits; } } catch (e) {}
  } else life.demerits = (life.demerits || 0) + 1;
  myBounty = { id, reward, owner: ownerId, ownerName: owner.name || "someone", hp: BOUNTY_HP, what };
  life.bounty = myBounty; lifeSave();
  pushMsg("task", `You took ${myBounty.ownerName}'s ${what}. There's a ${money(reward)} bounty on you now. Anyone can come for it.`, 8);
  bountyAnnounce();
}
function bountyAnnounce() {
  if (!myBounty || !coop.ch) return;
  coop.ch.send({ type: "broadcast", event: "bounty", payload: { thief: coop.id, name: coopName(), reward: myBounty.reward, ownerName: myBounty.ownerName, what: myBounty.what || "horse" } });
}
function bountyHeard(m) {
  const fresh = !coop.bounties.has(m.thief);
  coop.bounties.set(m.thief, m);
  const o = coop.others.get(m.thief); if (o && o.ring) o.ring.material.color.set(0xff3b30);
  if (fresh) pushMsg("task", `BOUNTY: ${m.name} stole ${m.ownerName === coopName() ? "your" : m.ownerName + "'s"} ${m.what || "horse"}. Take them down for ${money(m.reward)}. They're red on the map.`, 9);
}
// Swinging at another player: only a thief, or, if you're the thief, anyone coming for you.
function pvpStrike() {
  if (!coop.ch || !koda) return false;
  const f = forward(koda); let best = null, bd = 2.4;
  for (const [id, o] of coop.others) {
    if (!coop.bounties.has(id) && !myBounty) continue;
    const dx = o.root.position.x - koda.pos.x, dz = o.root.position.z - koda.pos.z, d = Math.hypot(dx, dz);
    if (d < bd && (dx * f.x + dz * f.y) / (d || 1) > 0.3) { bd = d; best = id; }
  }
  if (!best) return false;
  koda.play(koda.has("punch") ? "punch" : "kick", { once: true, speed: 1.3 }); attackLock = 0.45; sfxHit(false);
  coop.ch.send({ type: "broadcast", event: "pvp", payload: { to: best, from: coop.id } });
  popText(coop.bounties.has(best) ? "HIT" : "BACK OFF");
  return true;
}
let pvpCool = 0;
function pvpHit(from) {
  if (performance.now() < pvpCool) return;
  pvpCool = performance.now() + 450;
  if (myBounty) {
    myBounty.hp--; life.bounty = myBounty; lifeSave(); sfxHit(true); shake = Math.max(shake || 0, 0.25);
    if (koda.riding && myBounty.hp <= BOUNTY_HP - 4) dismount(true); else koda.play("hurt", { once: true });
    popText(myBounty.hp > 0 ? `${myBounty.hp} LEFT` : "CAUGHT");
    if (myBounty.hp <= 0) caught(from);
  } else if (coop.bounties.has(from)) hurtKoda(1);   // the thief hits back
}
async function caught(by) {
  const b = myBounty; myBounty = null; life.bounty = null; lifeSave();
  let paid = Math.min(b.reward, wallet());
  const who = coopWho(by);
  if (online() && b.id && who && who.uid) {
    try { const { data } = await ONLINE.rpc("gill_bounty_settle", { p_id: b.id, p_by: who.uid }); paid = data ? data.paid : 0; await refreshInv(); } catch (e) { paid = 0; }
  } else { life.coins = Math.max(0, (life.coins || 0) - paid); lifeSave(); }
  // A stolen dog goes back to its owner.
  let ret = null;
  if (b.what === "car") dropStolenCar();
  if ((b.what === "dog" || b.what === "husky") && LIFE.pet) { ret = { to: b.owner, kind: LIFE.pet.kind }; scene.remove(LIFE.pet.root); const i = LIFE.animals.indexOf(LIFE.pet); if (i >= 0) LIFE.animals.splice(i, 1); LIFE.pet = null; life.pet = null; lifeSave(); }
  coop.ch && coop.ch.send({ type: "broadcast", event: "caught", payload: { thief: coop.id, by, paid, online: !!(online() && b.id), ret } });
  if (koda.riding) dismount(true);
  pushMsg("note", `Caught. You paid ${money(paid)} to ${(who && who.name) || "the one who caught you"}. Back home on foot.`, 7);
  setTimeout(goHome, 1500);
  drawHotbar();
}
function caughtHeard(m) {
  if (m.ret && m.ret.to === coop.id && !LIFE.pet && koda) spawnAnimal(m.ret.kind, koda.pos.x - 1.5, koda.pos.z - 1.5, { pet: true, speed: 3 }).then(a => { if (a) { LIFE.pet = a; life.pet = a.kind; lifeSave(); pushMsg("note", "Your dog's back.", 4); } });
  coop.bounties.delete(m.thief);
  const o = coop.others.get(m.thief); if (o && o.ring) o.ring.material.color.set(o.colour || 0xf2b544);
  const thief = coopWho(m.thief);
  if (m.by === coop.id) {
    if (m.online) refreshInv().then(drawHotbar); else { life.coins = (life.coins || 0) + m.paid; lifeSave(); drawHotbar(); }
    pushMsg("note", `Bounty claimed: ${money(m.paid)} from ${(thief && thief.name) || "the thief"}.`, 7); sfxUnlock();
  } else pushMsg("note", `${(thief && thief.name) || "The thief"} was caught.`, 4);
}
// Other players' pets walk with them on your screen.
function coopPet(id, o) {
  if (o.pet && (!o.pk || o.pet.kind !== o.pk)) { dropRemotePet(o); }
  if (!o.pk || o.pet || o.petLoading || !o.a) return;
  o.petLoading = true;
  spawnAnimal(o.pk, o.root.position.x - 1.5, o.root.position.z - 1.5, { follow: o, ownerId: id, speed: 3 }).then(a => {
    o.petLoading = false; if (!a) return;
    if (!coop.others.has(id) || o.pk !== a.kind) { scene.remove(a.root); LIFE.animals.splice(LIFE.animals.indexOf(a), 1); return; }
    o.pet = a;
  });
}
function dropRemotePet(o) { if (!o.pet) return; scene.remove(o.pet.root); const i = LIFE.animals.indexOf(o.pet); if (i >= 0) LIFE.animals.splice(i, 1); o.pet = null; }
async function stealPet(rp, who) {
  const kind = rp.kind, ownerId = rp.ownerId;
  const o = coop.others.get(ownerId); if (o) { dropRemotePet(o); o.stolenPet = kind; }
  coop.ch.send({ type: "broadcast", event: "petsteal", payload: { to: ownerId, from: coop.id, kind } });
  if (typeof gillLog === "function") gillLog("pet", "took a " + kind, { victim: ownerId });
  if (LIFE.pet) { LIFE.pet.pet = false; LIFE.pet.stray = true; }
  const a = await spawnAnimal(kind, koda.pos.x - 1.2, koda.pos.z - 1.2, { pet: true, speed: 3 });
  if (a) { LIFE.pet = a; life.pet = kind; lifeSave(); }
  startTheft(ownerId, who || {}, kind === "husky" ? "husky" : "dog");
}
function petStolenHeard(m) {
  if (m.to !== coop.id || !LIFE.pet) return;
  scene.remove(LIFE.pet.root); const i = LIFE.animals.indexOf(LIFE.pet); if (i >= 0) LIFE.animals.splice(i, 1);
  LIFE.pet = null; life.pet = null; lifeSave();
  const who = coopWho(m.from);
  pushMsg("task", `${(who && who.name) || "Someone"} lured your dog away with a treat. There's a bounty on them: take them down.`, 8);
}
// Someone else riding: their horse moves with them on your screen, and nobody else can get on it.
function coopRide(id, o) {
  const h = o.rh ? horses.find(q => q.key === o.rh) : null;
  if (o.horse && o.horse !== h) { o.horse.remoteBy = null; o.horse.v = 0; o.horse = null; if (o.a) seat(o.a, false); }
  if (!h || !o.a) return;
  if (!o.horse) { o.horse = h; h.remoteBy = id; h.hitched = false; seat(o.a, true); }
  if (koda && koda.riding === h) dismount(true);   // they took it from under you
  h.pos.set(o.root.position.x, groundAt(o.root.position.x, o.root.position.z), o.root.position.z); h.yaw = o.yaw;
}

// test hooks
window.GILL_LIFE = { get life() { return life; }, LIFE, lifeAction, openPack, closePack, dig, giveItem, drawHotbar, packClick, WALKERS, startJob, endJob, get job() { return job; }, tillAnswer, lifeDriving };

/* ---------- sky, clouds, weather, grass, water and air traffic ----------
   The sky is a dome that follows the clock: blue by day, gold and pink at dusk, deep blue
   with stars and the moon by night, the sun and moon crossing it. Clouds drift with the wind
   and catch the light. The weather turns over on its own: clear, cloudy, rain. The haze in the
   distance is the sky's own colour, far enough out that the city reads as a city. Grass sways,
   water ripples, drones and craft cross overhead. A light grade keeps colours rich on every screen. */
const SKY = { wind: new THREE.Vector2(1.6, 0.6), w: { state: "clear", t: 0, next: 300, cover: 0.35, wet: 0, rain: 0, dark: 0 } };
const skyUni = { zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, night: { value: 0 }, time: { value: 0 } };
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyUni, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform vec3 zen; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; uniform float night; uniform float time;
    varying vec3 vDir;
    float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    void main() {
      vec3 d = normalize(vDir); float h = clamp(d.y, -0.2, 1.0);
      vec3 c = mix(hor, zen, pow(max(h, 0.0), 0.55));
      float s = max(dot(d, sunDir), 0.0);
      c += sunCol * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.35) * (1.0 - night * 0.6);     // the sun and its glow
      float m = max(dot(d, -sunDir), 0.0);
      c += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9993, 0.9996, m) * 1.4 + pow(m, 60.0) * 0.08) * night;   // the moon
      if (night > 0.01 && h > 0.05) {                                                       // stars, twinkling
        vec3 g = floor(d * 260.0); float st = hash(g);
        if (st > 0.9965) c += vec3(1.0) * night * (0.6 + 0.4 * sin(time * 2.0 + st * 80.0)) * smoothstep(0.05, 0.3, h);
      }
      gl_FragColor = vec4(c, 1.0);
    }`
}));
skyDome.renderOrder = -10; skyDome.frustumCulled = false; scene.add(skyDome);

// Clouds: each one a heap of soft, fluffy-edged puffs that always face you, flat underneath and
// piled up on top, sunlit above and grey in the belly, like real cumulus. One draw for the lot.
const CLOUD_N = phone ? 16 : 30, PUFFS = phone ? 12 : 18;
const cloudTex = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  const r = rng(77);
  for (let i = 0; i < 26; i++) {   // a soft heap of overlapping blobs: a ragged, fluffy edge
    const a = r() * 6.28, d = r() * 30, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d * 0.8, rad = 18 + r() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, "rgba(255,255,255,0.55)"); gr.addColorStop(0.6, "rgba(255,255,255,0.22)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const cloudMat = new THREE.MeshBasicMaterial({ map: cloudTex, color: 0xffffff, transparent: true, opacity: 0.9, fog: false, depthWrite: false });
const cloudMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), cloudMat, CLOUD_N * PUFFS);
cloudMesh.frustumCulled = false; cloudMesh.renderOrder = -5; scene.add(cloudMesh);
const clouds = [];
{
  const r = rng(5150), col = new THREE.Color();
  let n = 0;
  for (let i = 0; i < CLOUD_N; i++) {
    const puffs = [];
    for (let k = 0; k < PUFFS; k++) {
      // big puffs low and wide in the middle, smaller ones heaped on top
      const e = r(), y = Math.pow(r(), 1.6) * 16 * (1 - e * 0.5);
      puffs.push({ x: (r() - 0.5) * 60 * (0.35 + e), y, z: (r() - 0.5) * 34 * (0.35 + e), s: 16 + (1 - e) * 22 + r() * 6 });
      // sunlit on top, grey underneath
      const lit = 0.66 + 0.34 * Math.min(1, y / 12);
      cloudMesh.setColorAt(n++, col.setRGB(lit * 0.97, lit * 0.98, lit));
    }
    puffs.sort((p, q) => p.y - q.y);
    clouds.push({ x: r() * (WORLD_W + 600) - 300, z: r() * (WORLD_H + 600) - 300, y: 115 + r() * 45, k: 0.7 + r() * 0.8, show: r(), puffs });
  }
  if (cloudMesh.instanceColor) cloudMesh.instanceColor.needsUpdate = true;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function drawClouds(dt) {
  let n = 0;
  _q.copy(camera.quaternion);   // every puff faces the camera
  for (const c of clouds) {
    c.x += SKY.wind.x * dt; c.z += SKY.wind.y * dt;
    if (c.x > WORLD_W + 300) c.x -= WORLD_W + 600; if (c.z > WORLD_H + 300) c.z -= WORLD_H + 600;
    if (c.x < -300) c.x += WORLD_W + 600; if (c.z < -300) c.z += WORLD_H + 600;
    const on = c.show < SKY.w.cover;
    for (const p of c.puffs) {
      const s = on ? p.s * c.k : 0.001;
      _v.set(c.x + p.x * c.k, c.y + p.y * c.k, c.z + p.z * c.k); _s.set(s, s * 0.8, 1);
      _m4.compose(_v, _q, _s); cloudMesh.setMatrixAt(n++, _m4);
    }
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
}

// Rain: streaks falling round the camera.
const RAIN_N = phone ? 700 : 2200;
const rainGeo = new THREE.BufferGeometry(), rainPos = new Float32Array(RAIN_N * 6);
rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0.6, fog: false }));
rain.frustumCulled = false; rain.visible = false; scene.add(rain);
const drops = Array.from({ length: RAIN_N }, () => ({ x: (Math.random() - 0.5) * 60, y: Math.random() * 30, z: (Math.random() - 0.5) * 60, v: 18 + Math.random() * 8 }));
function drawRain(dt) {
  rain.visible = SKY.w.rain > 0.05;
  if (!rain.visible) return;
  const c = camera.position, use = Math.floor(RAIN_N * SKY.w.rain);
  for (let i = 0; i < RAIN_N; i++) {
    const d = drops[i], o = i * 6;
    if (i >= use) { rainPos[o + 1] = rainPos[o + 4] = -999; continue; }
    d.y -= d.v * dt; if (d.y < -4) { d.y = 26; d.x = (Math.random() - 0.5) * 60; d.z = (Math.random() - 0.5) * 60; }
    const x = c.x + d.x, y = c.y + d.y - 8, z = c.z + d.z;
    rainPos[o] = x; rainPos[o + 1] = y; rainPos[o + 2] = z; rainPos[o + 3] = x + SKY.wind.x * 0.02; rainPos[o + 4] = y + 1.1; rainPos[o + 5] = z + SKY.wind.y * 0.02;
  }
  rainGeo.attributes.position.needsUpdate = true;
}

// Live weather: the real sky over Johannesburg (Open-Meteo, no account needed), checked every 15 minutes.
// If it can't be reached, the city's own weather takes over.
const LIVE = { ok: false, cover: 0.3, rain: 0, wind: null, code: 0, at: 0 };
async function liveWeather() {
  try {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=-26.2041&longitude=28.0473&current=cloud_cover,precipitation,weather_code,wind_speed_10m,wind_direction_10m&timezone=Africa%2FJohannesburg");
    const j = await r.json(), c = j && j.current; if (!c) return;
    const wet = c.precipitation > 0.05 || (c.weather_code >= 51 && c.weather_code <= 67) || (c.weather_code >= 80 && c.weather_code <= 99);
    LIVE.ok = true; LIVE.cover = 0.15 + (c.cloud_cover || 0) / 100 * 0.85; LIVE.rain = wet ? Math.min(1, 0.4 + (c.precipitation || 0) / 4) : 0; LIVE.code = c.weather_code;
    const a = (c.wind_direction_10m || 0) * Math.PI / 180, sp = Math.max(0.4, (c.wind_speed_10m || 5) / 3.6) * 0.8;
    LIVE.wind = [-Math.sin(a) * sp, -Math.cos(a) * sp]; LIVE.dark = Math.max(0, (c.cloud_cover - 60) / 40) * 0.35 + (wet ? 0.3 : 0);
  } catch (e) { /* offline: the city's own weather */ }
}
liveWeather(); setInterval(liveWeather, 15 * 60 * 1000);
// The weather turns over every few minutes: mostly fine, sometimes cloudy, now and then rain.
function weatherTick(dt) {
  const W = SKY.w;
  W.t += dt;
  if (W.t > W.next) {
    W.t = 0; W.next = 240 + Math.random() * 360;
    const r = Math.random(); W.state = r < 0.55 ? "clear" : r < 0.82 ? "cloudy" : "rain";
  }
  const want = LIVE.ok ? [LIVE.cover, LIVE.rain, LIVE.dark] : { clear: [0.3, 0, 0], cloudy: [0.85, 0, 0.25], rain: [1, 1, 0.55] }[W.state];
  if (LIVE.ok && LIVE.wind) { SKY.wind.x += (LIVE.wind[0] - SKY.wind.x) * Math.min(1, dt * 0.05); SKY.wind.y += (LIVE.wind[1] - SKY.wind.y) * Math.min(1, dt * 0.05); }
  const k = Math.min(1, dt * 0.08);
  W.cover += (want[0] - W.cover) * k; W.rain += (want[1] - W.rain) * Math.min(1, dt * 0.15); W.dark += (want[2] - W.dark) * k;
  W.wet += ((W.rain > 0.3 ? 1 : 0) - W.wet) * Math.min(1, dt * (W.rain > 0.3 ? 0.05 : 0.01));
}

// Grass that sways: tufts of blades bending in the wind, on the green places and on grass you lay.
const grassTime = { value: 0 };
const tuftGeo = (() => {
  const pos = [], idx = [];
  for (let b = 0; b < 5; b++) {
    const a = b / 5 * Math.PI + 0.3, cx = Math.cos(a) * 0.05, cz = Math.sin(a) * 0.05, wx = Math.cos(a + 1.57) * 0.035, wz = Math.sin(a + 1.57) * 0.035;
    const lean = (b % 2 ? 1 : -1) * 0.12, base = pos.length / 3;
    pos.push(cx - wx, 0, cz - wz, cx + wx, 0, cz + wz, cx * 2 - wx * 0.5 + lean, 0.5, cz * 2 - wz * 0.5, cx * 2 + wx * 0.5 + lean, 0.5, cz * 2 + wz * 0.5, cx * 3 + lean * 2, 1, cz * 3);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  // Normals point straight up, so the blades take the same light as the ground they grow from (never black from behind).
  g.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(0).flatMap(() => [0, 1, 0]), 3)); return g;
})();
const grassMat = new THREE.MeshLambertMaterial({ color: 0x8fb552, side: THREE.DoubleSide });
grassMat.onBeforeCompile = sh => {
  sh.uniforms.gTime = grassTime;
  sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float gTime;\nvarying float vTip;")
    .replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float sway = sin(gTime * 1.7 + wp.x * 0.35 + wp.z * 0.27) * 0.5 + sin(gTime * 3.1 + wp.x * 0.9) * 0.18;
      transformed.x += sway * position.y * position.y * 0.32; transformed.z += sway * position.y * position.y * 0.14; vTip = position.y;`);
  sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vTip;")
    .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(0.72, 1.18, vTip);");
};
const GRASS_WILD = phone ? 9000 : 40000, GRASS_TILE = phone ? 1500 : 4000;
const grassWild = new THREE.InstancedMesh(tuftGeo, grassMat, GRASS_WILD), grassTiles = new THREE.InstancedMesh(tuftGeo, grassMat, GRASS_TILE);
grassWild.count = 0; grassTiles.count = 0; grassWild.frustumCulled = grassTiles.frustumCulled = false;
scene.add(grassWild, grassTiles);
let grassTileKey = "", grassAt = null, GREENS = null;
// A dense meadow round wherever you are, on the green places only: the tufts are laid out on a
// fixed grid with a little jitter, so they stay put as you walk and the field moves with you.
function plantGrass() {
  const REALS = window.GILL_REAL || {};
  if (!GREENS) {
    GREENS = S.quadrants.filter(q => districtOf(q) === "rc" || (REALS[q.id] && ["tuscan", "suburb", "hatfield"].includes(REALS[q.id].style)));
    // The green places are lawn underneath, not paving, so the grass grows out of grass.
    const lawn = BLOCK_MATS.grass.map && BLOCK_MATS.grass.map.clone();
    if (lawn && typeof pads !== "undefined") for (const q of GREENS) { const pd = pads[q.id]; if (!pd) continue; const t = lawn.clone(); t.needsUpdate = true; t.repeat.set(q.w / 3, q.d / 3); pd.mat.map = t; pd.mat.normalMap = null; pd.mat.color.set(0xb8c99a); pd.base = pd.mat.color.clone(); pd.mat.needsUpdate = true; }
  }
  const c = koda ? koda.pos : camera.position;
  if (grassAt && Math.hypot(c.x - grassAt.x, c.z - grassAt.z) < 5) return;
  grassAt = { x: c.x, z: c.z };
  const R = phone ? 24 : 36, step = phone ? 0.5 : 0.36, near = GREENS.filter(q => c.x > q.x0 - R && c.x < q.x0 + q.w + R && c.z > q.z0 - R && c.z < q.z0 + q.d + R);
  // Only the road pieces near here, so laying the meadow is quick.
  const segs = [];
  for (const rd of WD.roads) for (let k = 0; k + 1 < rd.points.length; k++) {
    const [ax, az] = rd.points[k], [bx, bz] = rd.points[k + 1];
    if (Math.max(ax, bx) < c.x - R - 10 || Math.min(ax, bx) > c.x + R + 10 || Math.max(az, bz) < c.z - R - 10 || Math.min(az, bz) > c.z + R + 10) continue;
    segs.push([ax, az, bx - ax, bz - az, rd.width / 2 + 0.5]);
  }
  const onRd = (x, z) => segs.some(([ax, az, vx, vz, hw]) => { const L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)); return Math.hypot(x - ax - vx * t, z - az - vz * t) < hw; });
  let n = 0;
  if (near.length) for (let gz = Math.floor((c.z - R) / step); gz <= (c.z + R) / step && n < GRASS_WILD; gz++) for (let gx = Math.floor((c.x - R) / step); gx <= (c.x + R) / step && n < GRASS_WILD; gx++) {
    const hsh = Math.sin(gx * 127.1 + gz * 311.7) * 43758.5453, f = hsh - Math.floor(hsh), f2 = (f * 7.13) % 1, f3 = (f * 13.7) % 1;
    const x = gx * step + (f - 0.5) * step, z = gz * step + (f2 - 0.5) * step;
    if (Math.hypot(x - c.x, z - c.z) > R || !near.some(q => x > q.x0 && x < q.x0 + q.w && z > q.z0 && z < q.z0 + q.d)) continue;
    if (onRd(x, z) || blocked(x, z, 0.3) || onRiver(x, z, 1.5)) continue;
    const s = 0.3 + f3 * 0.38;
    _v.set(x, terrainAt(x, z) + 0.02, z); _q.setFromAxisAngle(_s.set(0, 1, 0), f * 6.28); _s.set(s * 1.3, s * (0.8 + f2 * 0.6), s * 1.3);
    _m4.compose(_v, _q, _s); grassWild.setMatrixAt(n++, _m4);
  }
  _q.identity();
  grassWild.count = n; grassWild.instanceMatrix.needsUpdate = true;
}
function grassOnTiles() {
  const tiles = placed.filter(m => !m.gone && m.rec.kind === "tile" && /grass/i.test(m.rec.label || ""));
  const key = tiles.length + ":" + tiles.map(m => m.rec.x + "," + m.rec.z).join("|").length;
  if (key === grassTileKey) return; grassTileKey = key;
  let n = 0; const r = rng(99);
  for (const m of tiles) for (let k = 0; k < 14 && n < GRASS_TILE; k++) {
    const x = m.rec.x + (r() - 0.5) * 1.9, z = m.rec.z + (r() - 0.5) * 1.9, y = (m.rec.y != null ? m.rec.y : terrainAt(m.rec.x, m.rec.z)) + (m.rec.h || 0.12);
    const s = 0.3 + r() * 0.3; _v.set(x, y, z); _q.setFromAxisAngle(_s.set(0, 1, 0), r() * 6.28); _s.set(s, s * (0.8 + r() * 0.5), s);
    _m4.compose(_v, _q, _s); grassTiles.setMatrixAt(n++, _m4);
  }
  _q.identity();
  grassTiles.count = n; grassTiles.instanceMatrix.needsUpdate = true;
}
// The laid grass tiles themselves: a grass texture instead of flat green.
{
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  g.fillStyle = "#5f8a36"; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) { const v = Math.random(); g.strokeStyle = `rgba(${60 + v * 70},${110 + v * 70},${30 + v * 30},.7)`; g.lineWidth = 1; const x = Math.random() * 128, y = Math.random() * 128; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 3, y - 3 - Math.random() * 5); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  BLOCK_MATS.grass.map = t; BLOCK_MATS.grass.color.set(0xffffff); BLOCK_MATS.grass.needsUpdate = true;
}

// Water that moves: a rippling surface on water tiles and pools.
const rippleTex = (() => {
  const S2 = 128, c = document.createElement("canvas"); c.width = c.height = S2; const g = c.getContext("2d"), img = g.createImageData(S2, S2);
  for (let y = 0; y < S2; y++) for (let x = 0; x < S2; x++) {
    const a = Math.sin(x / S2 * 6.283 * 3 + Math.sin(y / S2 * 6.283 * 2) * 1.5), b = Math.sin(y / S2 * 6.283 * 4 + Math.cos(x / S2 * 6.283 * 2) * 1.2);
    const i = (y * S2 + x) * 4; img.data[i] = 128 + a * 50; img.data[i + 1] = 128 + b * 50; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
})();
const rippleTex2 = rippleTex.clone(); rippleTex2.needsUpdate = true;
for (const m of [BLOCK_MATS.water, typeof poolWater !== "undefined" ? poolWater : null]) if (m) { m.normalMap = rippleTex; m.normalScale = new THREE.Vector2(0.6, 0.6); m.roughness = 0.08; m.metalness = 0.2; m.needsUpdate = true; }
function flowWater(t) { rippleTex.offset.set(t * 0.035, t * 0.02); }

// Drones: small quadcopters on patrol over the places, lights blinking.
const drones2 = [];
{
  const bodyM = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.4 }), armM = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.6 });
  const r = rng(777), N = phone ? 4 : 8;
  for (let i = 0; i < N; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.7), bodyM); g.add(body);
    const rotors = [];
    for (const [ax, az] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.9), armM); arm.position.set(ax * 0.3, 0.05, az * 0.3); arm.rotation.y = Math.atan2(ax, az); g.add(arm);
      const rot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 12), new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.35 })); rot.position.set(ax * 0.55, 0.12, az * 0.55); g.add(rot); rotors.push(rot);
    }
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff3b30 : 0x30d0ff })); light.position.y = -0.14; g.add(light);
    const q = S.quadrants[Math.floor(r() * S.quadrants.length)];
    g.scale.setScalar(1.6); scene.add(g);
    drones2.push({ g, light, q, a: r() * 6.28, r: 18 + r() * 25, y: 16 + r() * 10, w: (0.12 + r() * 0.1) * (r() < 0.5 ? -1 : 1), ph: r() * 10 });
  }
}
function flyDrones(dt, t) {
  for (const d of drones2) {
    d.a += d.w * dt;
    const cx = d.q.x0 + d.q.w / 2, cz = d.q.z0 + d.q.d / 2;
    d.g.position.set(cx + Math.cos(d.a) * d.r, terrainAt(cx, cz) + d.y + Math.sin(t * 0.8 + d.ph) * 1.2, cz + Math.sin(d.a) * d.r);
    d.g.rotation.set(0.12, -d.a, 0);
    d.light.visible = Math.sin(t * 6 + d.ph) > 0.6;
  }
}

// Every frame: sky colours from the clock, weather on top, then the haze, clouds, rain, grass, water.
let skyT = 0;
const _hor = new THREE.Color(), _zen = new THREE.Color(), _grey = new THREE.Color(0x707a86);
function skyTick(dt) {
  skyT += dt;
  if (CITY.length && (skyTick.n = (skyTick.n || 0) + 1) % 20 === 0) { plantGrass(); if (skyTick.n % 60 === 0) grassOnTiles(); }
  const themed = mission && mission.def && mission.def.theme;
  if (state === "play" || state === "build") weatherTick(dt);
  const W = SKY.w, h = DAY.hour, up = Math.sin((h - 6) / 12 * Math.PI), day = clamp(up * 1.8 + 0.25, 0, 1), dusk = clamp(1 - Math.abs(up) * 3, 0, 1), night = clamp(-up * 3, 0, 1);
  // Sky colours: blue day, warm dusk, deep night; greyed when it's overcast.
  _zen.setRGB(0.16, 0.36, 0.72).lerp(new THREE.Color(0.18, 0.12, 0.3), dusk * 0.7).lerp(new THREE.Color(0.01, 0.02, 0.06), night);
  _hor.setRGB(0.62, 0.74, 0.86).lerp(new THREE.Color(0.98, 0.56, 0.36), dusk).lerp(new THREE.Color(0.04, 0.05, 0.1), night);
  _zen.lerp(_grey.clone().multiplyScalar(0.6 + 0.4 * day), Math.min(1, W.dark * 1.5)); _hor.lerp(_grey.clone().multiplyScalar(0.5 + 0.5 * day), Math.min(1, W.dark * 1.4));
  skyUni.zen.value.copy(_zen); skyUni.hor.value.copy(_hor); skyUni.night.value = night * (1 - W.dark); skyUni.time.value = skyT;
  skyUni.sunDir.value.copy(DAY.dir).normalize(); skyUni.sunCol.value.copy(sun.color).multiplyScalar(1 - W.dark * 0.9);
  skyDome.position.copy(camera.position);
  // Cloud colour follows the light.
  cloudMat.color.setRGB(1, 1, 1).lerp(new THREE.Color(1, 0.72, 0.6), dusk * 0.8).lerp(new THREE.Color(0.18, 0.2, 0.28), night).lerp(new THREE.Color(0.45, 0.48, 0.52), W.dark * 0.8);
  cloudMat.opacity = 0.82 + W.dark * 0.15;
  drawClouds(dt); drawRain(dt); flyDrones(dt, skyT);
  grassTime.value = skyT * (1 + W.rain * 0.8); flowWater(skyT);
  if (themed) { skyDome.visible = false; cloudMesh.visible = false; return; }
  skyDome.visible = true; cloudMesh.visible = true;
  // The haze is the sky's own horizon colour, far out: the city reads all the way across.
  if (cam.view !== 2) {
    scene.fog.color.copy(_hor); scene.background.copy(_hor);
    const far = (GG ? (phone ? 420 : 1100) : phone ? 150 : 240) * (1 - W.rain * 0.35), near = (GG ? (phone ? 120 : 260) : phone ? 45 : 70) * (1 - W.rain * 0.4);   // on the big map you see the mountains across the valley
    scene.fog.near = near; scene.fog.far = far;
  }
  // Clouds and rain take the edge off the sun (the clock sets the light fresh each frame while playing).
  if (state === "play" || state === "build") { sun.intensity *= 1 - W.dark * 0.55; hemi.intensity *= 1 - W.dark * 0.2; }
  // Wet streets shine after rain.
  if (window.GILL_GROUND) window.GILL_GROUND.roadMat.roughness = 0.8 - W.wet * 0.5;
  // A light colour grade so the picture stays rich, on phones especially.
  const cv = renderer.domElement, grade = phone ? "saturate(1.22) contrast(1.1)" : "saturate(1.12) contrast(1.06)";
  if (cv.style.filter !== grade) cv.style.filter = grade;
}
window.GILL_SKY = { SKY, LIVE, grassWild, clouds };

/* ---------- hover cars ----------
   The city's cars are the ones people know, rebuilt to fly: the minibus taxi, the kombi, the
   hot hatches, the old sedan, the classic hatch, the family sedan. They ride about a metre over
   the road on glowing thrusters, bobbing gently, leaning into bends and dipping their noses as
   they slow. Traffic drives the roads round wherever you are; parked ones stand by the kerbs,
   and you can take one: walk up and press ACTION, ACTION again to get out where you are.
   The last car you drove is yours, and it shows on the map. */
const CAR_KINDS = [
  { m: "v-quantum", len: 5.4, name: "minibus taxi" }, { m: "v-kombi", len: 4.7, name: "kombi" },
  { m: "v-polo", len: 4.1, name: "hot hatch" }, { m: "v-golf", len: 4.3, name: "hatchback" },
  { m: "v-jetta", len: 4.4, name: "classic sedan" }, { m: "v-citi", len: 3.8, name: "classic hatch" },
  { m: "v-corolla", len: 4.3, name: "family sedan" }, { m: "v-bakkie", len: 5.3, name: "bakkie" },
  { m: "v-bus", len: 10.5, name: "city bus", eye: 1.9, seat: 3.6 }, { m: "v-scooter", len: 2.1, name: "scooter", ride: true, eye: 1.45, seat: -0.1 }
];
const HOVER = 0.85;
// Every car its own paint: light bodies take a colour, coloured ones turn round the wheel.
// Taxis are mostly the white you know.
// No plain greys: a grey car reads as an unfinished model, so silver is the palest it gets.
const CAR_PAINTS = ["#f4f4f2", "#e9e9e6", "#b9c4d0", "#2a2f3a", "#141518", "#b3121c", "#e0452b", "#1e3a8a", "#2f6fd6",
  "#0f5132", "#2e7d32", "#f2b544", "#ffd84d", "#6b2b7a", "#d1c3a1", "#7d1d2c", "#38bdf8", "#ff7a1a", "#5c3d2e", "#ff5d8f", "#14b8a6"];
function paintCar(m, kind, paint) {
  const taxiWhite = !paint && kind.m === "v-quantum" && Math.random() < 0.6;
  const tint = paint || (taxiWhite ? "#f4f4f2" : CAR_PAINTS[Math.floor(Math.random() * CAR_PAINTS.length)]);
  const hue = paint || taxiWhite ? 0 : (Math.random() * 2 - 1) * Math.PI;
  // Paint has a shine: polished, not the raw scan's matte finish.
  // Real car paint on PC: a metallic base under a glossy clear coat that mirrors the sky. Phones keep it simpler.
  const base = mt => mt;   // the car's own material, maps and all (tintMaterial makes the copy)
  // The remade cars keep Meshy's own finish (its shine and roughness maps, as in its viewer): only the colour
  // is turned for variety, with no extra clear coat or chrome that makes the panels look like moulded plastic.
  // The remade cars: Meshy's own paint, shine and bumps. A colour you choose goes on the painted body only (the
  // seats, trim and glass-less frames stay as made), and the lamps Meshy painted on light up after dark: white at
  // the front, red at the back.
  const U = { uRel: { value: new THREE.Matrix4() }, uHalf: { value: kind.len / 2 }, uOn: { value: 0 }, uBrake: { value: 0 }, uPaint: { value: new THREE.Color(paint || "#ffffff") }, uPaintOn: { value: paint ? 1 : 0 }, uH: { value: 1.4 }, uW: { value: 0.9 }, uY0: { value: 0 } };
  m.userData.lampU = U;
  const natural = mt => { const t = mt.clone(); t.envMapIntensity = 1;
    t.onBeforeCompile = sh => { Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform mat4 uRel;\nvarying vec3 vBody;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBody = (uRel * vec4(position, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uHalf, uOn, uBrake, uPaintOn, uH, uW, uY0; uniform vec3 uPaint; varying vec3 vBody;")
        .replace("#include <map_fragment>", `#include <map_fragment>
          float cMx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), cMn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)), cSat = (cMx - cMn) / max(cMx, 0.001), cL = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          if (uPaintOn > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * (0.35 + 1.1 * cL), smoothstep(0.28, 0.45, cSat) * 0.9);
          float cFront = smoothstep(uHalf - 0.45, uHalf - 0.15, vBody.z), cRear = smoothstep(-uHalf + 0.45, -uHalf + 0.15, vBody.z);
          float cHy = (vBody.y - uY0) / max(0.1, uH - uY0), cBand = smoothstep(0.3, 0.38, cHy) * (1.0 - smoothstep(0.58, 0.66, cHy)) * smoothstep(0.35, 0.55, abs(vBody.x) / uW);
          vec3 lampGlow = vec3(1.0, 0.93, 0.78) * cFront * cBand * max(smoothstep(0.62, 0.85, cL), 1.0 - smoothstep(0.12, 0.3, cL)) * (1.0 - smoothstep(0.25, 0.5, cSat)) * uOn * 3.0
            + vec3(1.0, 0.08, 0.05) * cRear * step(0.25, cSat) * step(diffuseColor.g * 1.8, diffuseColor.r) * (uOn * 1.2 + uBrake * 2.5);`)
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampGlow;");
    };
    t.customProgramCacheKey = () => "carlamps"; return t; };
  if (OPEN_CARS.has(kind.m)) { m.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(natural) : natural(o.material); }); return; }
  const gloss = (mt, floor, glass) => { const t = tintMaterial(base(mt), { tint, hue, lo: 0.42, hi: 0.72, under: 1, floor, glass }); t.envMapIntensity = 1; return t; };   // its own shine and roughness, no clear coat
  m.traverse(o => {
    if (!o.isMesh) return;
    const floor = null;
    // the window band, in the model's own units: from the waist of the body to just under the roof
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const yb = o.geometry.boundingBox, hgt = yb.max.y - yb.min.y, glass = kind.ride || OPEN_CARS.has(kind.m) ? null : [yb.min.y + hgt * 0.57, yb.min.y + hgt * 0.92];
    o.material = Array.isArray(o.material) ? o.material.map(x => gloss(x, floor, glass)) : gloss(o.material, floor, glass);
  });
}
// The thruster glow on the road: a soft round pool of light, not a sheet.
const glowTex = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.35, "rgba(255,255,255,0.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const glowMat = new THREE.MeshBasicMaterial({ color: 0x5fe8ff, map: glowTex, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
// Cars remade in Meshy with real open windows and their own interior: no painted-glass guessing, no added cabin.
const OPEN_CARS = new Set(["v-golf", "v-polo", "v-jetta", "v-corolla", "v-citi", "v-bus", "v-bakkie", "v-quantum", "v-kombi", "v-scooter"]);
/* ---------- the inside of every car ----------
   Meshy's cars are shells: nothing inside, and from the driver's seat you saw straight out through
   the far side. Each kind of car is measured once (rays from inside find the windscreen, the roof,
   the doors and the back), and a cabin is built to fit it: floor, door cards, a dashboard with a
   lit instrument hood and a centre screen, the steering wheel on the right (as here), front seats,
   rear rows down the length, the headliner and a mirror. It's merged into three meshes per car so a
   street full of cars stays quick, and it shows through the glass from outside too. */
const CAB_DIMS = new Map();
const CAB_MAT = {
  dark: new THREE.MeshStandardMaterial({ color: 0x3a3941, roughness: 0.8 }),
  mid: new THREE.MeshStandardMaterial({ color: 0xa3a1ab, roughness: 0.6 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x6a6774, roughness: 0.95 }),
  bolster: new THREE.MeshStandardMaterial({ color: 0x4a4753, roughness: 0.9 }),
  vent: new THREE.MeshStandardMaterial({ color: 0x0c0b10, roughness: 0.9 }),
  carpet: (() => { const cv = document.createElement("canvas"); cv.width = cv.height = 64; const g = cv.getContext("2d"); const im = g.createImageData(64, 64);
    for (let i = 0; i < im.data.length; i += 4) { const v = 38 + Math.random() * 22; im.data[i] = v; im.data[i + 1] = v * 0.97; im.data[i + 2] = v * 1.05; im.data[i + 3] = 255; } g.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 10); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 1 }); })(),
  trim: new THREE.MeshStandardMaterial({ color: 0x8e86a8, roughness: 0.35, metalness: 0.6 }),
  head: new THREE.MeshStandardMaterial({ color: 0x5a5662, roughness: 0.95 })
};
const CAB_GLOW = (() => {
  // the instrument faces and the centre screen, drawn once
  const c = document.createElement("canvas"); c.width = 256; c.height = 64; const g = c.getContext("2d");
  g.fillStyle = "#07060c"; g.fillRect(0, 0, 256, 64);
  for (const cx of [48, 128]) { g.strokeStyle = "#3a3348"; g.lineWidth = 3; g.beginPath(); g.arc(cx, 34, 24, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = "#a98ae0"; g.lineWidth = 2; for (let a = -2.4; a <= 2.4; a += 0.4) { g.beginPath(); g.moveTo(cx + Math.sin(a) * 18, 34 - Math.cos(a) * 18); g.lineTo(cx + Math.sin(a) * 22, 34 - Math.cos(a) * 22); g.stroke(); }
    g.strokeStyle = "#ff7a3a"; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx, 34); g.lineTo(cx + 15, 22); g.stroke(); }
  g.fillStyle = "#3fd0ff"; g.font = "bold 14px Arial"; g.fillText("88", 190, 30); g.fillStyle = "#a98ae0"; g.fillRect(186, 38, 50, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
})();
const CAB_SCREEN = (() => {
  // the centre screen shows a little map: streets, a park, the route and you
  const c = document.createElement("canvas"); c.width = 128; c.height = 72; const g = c.getContext("2d");
  g.fillStyle = "#dfe7d6"; g.fillRect(0, 0, 128, 72); g.fillStyle = "#b9d9a4"; g.fillRect(70, 8, 40, 26);
  g.strokeStyle = "#ffffff"; g.lineWidth = 6; for (const y of [20, 50]) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); } for (const x of [30, 92]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 72); g.stroke(); }
  g.strokeStyle = "#7b42d9"; g.lineWidth = 3; g.beginPath(); g.moveTo(30, 72); g.lineTo(30, 50); g.lineTo(92, 50); g.lineTo(92, 0); g.stroke();
  g.fillStyle = "#e0452b"; g.beginPath(); g.moveTo(30, 58); g.lineTo(25, 68); g.lineTo(35, 68); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
})();
// Where the camera sits for the inside view: just behind and above the front seats, a little to the driver's side,
// so the whole dashboard, the wheel, the console and the seat tops are in view.
function cockpitEye(D) { const x = D.seatX * 0.15, z = Math.max(D.backZ + 0.08, D.eyeZ - 0.95); return { eye: [x, Math.min(D.roofY - 0.1, D.eyeY + 0.2), z], look: [x, D.eyeY - 0.72, D.eyeZ + 10] }; }   // far enough back to see over the front seats' headrests, as in the photos
// Measure the inside of this kind of car once, in the body's own frame (+z ahead, y up, -x the driver's side).
function cabinDims(c) {
  if (CAB_DIMS.has(c.kind.m)) return CAB_DIMS.get(c.kind.m);
  const shell = c.body.children[0]; c.g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(c.body.matrixWorld).invert();
  const box = new THREE.Box3().setFromObject(shell).applyMatrix4(inv);
  const L = box.max.z - box.min.z, W = box.max.x - box.min.x, H = box.max.y - box.min.y, y0 = box.min.y, cz = (box.min.z + box.max.z) / 2;
  const meshes = []; shell.traverse(o => { if (o.isMesh) meshes.push(o); });
  const sides = meshes.map(o => [].concat(o.material).map(m => { const s = m.side; m.side = THREE.DoubleSide; return [m, s]; }));
  const rc = new THREE.Raycaster();
  const cast = (o, d, far = 20) => { rc.set(o.clone().applyMatrix4(c.body.matrixWorld), d.clone().transformDirection(c.body.matrixWorld)); rc.far = far; const h = rc.intersectObjects(meshes, false)[0]; return h ? h.distance : null; };
  // where the windows start and how high the eyes are, as parts of the height (aircraft have wheels, wings
  // and rotors that make them taller than their cabins, so they say their own)
  const fr = c.kind.cab || {}, belt = y0 + H * (fr.belt || 0.5), roofGuess = y0 + H * (fr.roof || 0.93);
  let eyeY = fr.eye ? y0 + H * fr.eye : belt + (roofGuess - belt) * 0.55;
  // the windscreen, straight ahead from the middle of the car at eye height
  const ws = fr.ws != null ? L * fr.ws : cast(new THREE.Vector3(0, eyeY - 0.05, cz), new THREE.Vector3(0, 0, 1)) ?? L * 0.3;
  const wsZ = cz + ws;
  const eyeZ = fr.eyeZ != null ? cz + L * fr.eyeZ : Math.max(cz - L * 0.3, wsZ - 0.85);
  // the windscreen leans forward as it goes down: its foot, where the dash meets it, is further ahead than at eye height
  const wsLow = Math.min(box.max.z - 0.5, wsZ + (eyeY - belt) * 1.2);
  const up = cast(new THREE.Vector3(0, eyeY, eyeZ), new THREE.Vector3(0, 1, 0), 3); const roofY = up != null ? eyeY + up : roofGuess;
  eyeY = Math.min(eyeY, roofY - 0.22);
  const rgt = cast(new THREE.Vector3(0, belt - 0.05, eyeZ), new THREE.Vector3(-1, 0, 0), 3), lft = cast(new THREE.Vector3(0, belt - 0.05, eyeZ), new THREE.Vector3(1, 0, 0), 3);
  const half = fr.half || Math.min(rgt ?? W * 0.42, lft ?? W * 0.42, W * 0.46) - 0.06;
  const back = cast(new THREE.Vector3(0, eyeY, eyeZ), new THREE.Vector3(0, 0, -1), 20); const backZ = Math.max(box.min.z + 0.3, back != null ? eyeZ - back + 0.12 : box.min.z + L * 0.12);
  sides.flat().forEach(([m, s]) => { m.side = s; });
  const seatX = -half * 0.5, floorY = Math.max(y0 + H * 0.16, belt - 0.75), seatTop = Math.max(floorY + 0.3, eyeY - 0.78);
  const d = { L, W, H, y0, belt, eyeY, eyeZ, wsZ, wsLow, roofY, half, backZ, seatX, floorY, seatTop };
  CAB_DIMS.set(c.kind.m, d); return d;
}
function mergeParts(parts) {
  // parts: [geometry, matrix]; one geometry out, so a whole cabin is a handful of draw calls
  let n = 0; const gs = parts.map(([g, m]) => { const q = (g.index ? g.toNonIndexed() : g.clone()); q.applyMatrix4(m); n += q.attributes.position.count; return q; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  for (const q of gs) { pos.set(q.attributes.position.array, o * 3); nor.set(q.attributes.normal.array, o * 3); if (q.attributes.uv) uv.set(q.attributes.uv.array, o * 2); o += q.attributes.position.count; q.dispose(); }
  const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere(); return out;
}
const CAB_GEO = new Map();
function cabinGeometry(c) {
  if (CAB_GEO.has(c.kind.m)) return CAB_GEO.get(c.kind.m);
  // Laid out like a real car's front: a two-tone dashboard right across, the driver's binnacle and wheel on the right,
  // a centre stack with vents, screen and knobs, a console running back with the gear lever and handbrake,
  // round vents at both ends, a glovebox, front seats with headrests, rear seats behind, and the mirror up top.
  // parts are grouped: "b" the shell's lining (floor, doors, mirror), "d" the dashboard and console, "s" the seats,
  // so a detailed dashboard and seats can stand in for the simple ones close up
  const D = cabinDims(c), P = {}; let grp = "b";
  const put = (key, part) => (P[grp + ":" + key] = P[grp + ":" + key] || []).push(part);
  const M = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  const box = (key, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => put(key, [new THREE.BoxGeometry(w, h, d), M(x, y, z, rx, ry, rz)]);
  const cyl = (key, r, len, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0, seg = 20) => put(key, [new THREE.CylinderGeometry(r, r, len, seg), M(x, y, z, rx, ry, rz)]);
  const iw = (D.half - 0.04) * 2, len = D.wsZ - D.backZ, mid = (D.wsZ + D.backZ) / 2, dx = D.seatX;   // dx < 0: the driver's side
  // floor, door cards with an armrest and a trim line
  box("carpet", iw, 0.05, len, 0, D.floorY, mid);
  grp = "w";
  for (const s of [-1, 1]) { box("mid", 0.04, D.belt - D.floorY, len * 0.9, s * (D.half - 0.04), (D.belt + D.floorY) / 2, mid); box("dark", 0.09, 0.05, len * 0.5, s * (D.half - 0.08), D.belt - 0.2, D.eyeZ - 0.1); box("trim", 0.02, 0.02, len * 0.7, s * (D.half - 0.07), D.belt - 0.08, mid); }
  grp = "d";
  // the dashboard: a dark top under the windscreen, a light middle band facing you, a dark lower face
  const dz0 = D.eyeZ + 0.6, dz1 = Math.max(dz0 + 0.25, D.wsLow - 0.04), dTop = D.belt + 0.06, face = dz0;
  box("dark", iw, 0.06, dz1 - dz0 + 0.06, 0, dTop - 0.03, (dz0 + dz1) / 2 - 0.03);
  box("mid", iw, 0.13, 0.08, 0, dTop - 0.12, face + 0.02);
  box("dark", iw, 0.26, 0.12, 0, dTop - 0.32, face + 0.08);
  put("dark", [new THREE.CylinderGeometry(0.05, 0.05, iw, 12, 1, false, 0, Math.PI), M(0, dTop - 0.05, face - 0.01, 0, 0, Math.PI / 2)]);
  // round vents at both ends, a glovebox line on the passenger's side
  for (const s of [-1, 1]) { cyl("vent", 0.05, 0.03, s * (D.half - 0.16), dTop - 0.12, face - 0.025); cyl("trim", 0.056, 0.01, s * (D.half - 0.16), dTop - 0.12, face - 0.02); }
  box("vent", 0.34, 0.008, 0.01, -dx * 1.05, dTop - 0.24, face + 0.015); box("trim", 0.06, 0.012, 0.01, -dx * 1.05, dTop - 0.2, face + 0.012);
  // the driver's binnacle: a hood over two lit dials, right in front of the wheel
  put("dark", [new THREE.CylinderGeometry(0.16, 0.16, 0.26, 18, 1, true, -Math.PI / 2, Math.PI), M(dx, dTop - 0.01, face + 0.1, Math.PI / 2, 0, 0)]);
  put("glow", [new THREE.PlaneGeometry(0.3, 0.09), M(dx, dTop - 0.06, face + 0.0, -0.15, Math.PI, 0)]);
  // the centre stack: two slatted vents, the screen, three knobs and a row of buttons
  const sx = 0, sw = Math.min(0.34, iw * 0.24);
  box("mid", sw + 0.04, 0.36, 0.06, sx, dTop - 0.25, face - 0.01);
  for (const vx of [-sw * 0.25, sw * 0.25]) { box("vent", sw * 0.38, 0.06, 0.01, sx + vx, dTop - 0.06, face - 0.045); for (let k = 0; k < 3; k++) box("trim", sw * 0.38, 0.006, 0.012, sx + vx, dTop - 0.08 + k * 0.02, face - 0.05); }
  put("screen", [new THREE.PlaneGeometry(sw * 0.8, 0.09), M(sx, dTop - 0.15, face - 0.045, 0, Math.PI, 0)]);
  for (const k of [-1, 0, 1]) { cyl("dark", 0.022, 0.03, sx + k * sw * 0.3, dTop - 0.26, face - 0.05); cyl("trim", 0.012, 0.035, sx + k * sw * 0.3, dTop - 0.26, face - 0.055); }
  for (let k = 0; k < 5; k++) box("dark", 0.035, 0.018, 0.01, sx - sw * 0.36 + k * sw * 0.18, dTop - 0.33, face - 0.045);
  // the console from the stack back between the seats: gear lever with its knob and boot, the handbrake, a cup holder
  const cy = D.floorY + 0.24, cz0 = face - 0.05, cz1 = D.eyeZ - 0.25;
  box("dark", 0.22, cy - D.floorY, cz0 - cz1, sx, (cy + D.floorY) / 2, (cz0 + cz1) / 2);
  box("mid", 0.2, 0.012, cz0 - cz1, sx, cy + 0.005, (cz0 + cz1) / 2);
  const gz = cz0 - 0.18; cyl("vent", 0.05, 0.02, sx, cy + 0.015, gz, 0); cyl("dark", 0.012, 0.16, sx, cy + 0.09, gz, 0.15); put("trim", [new THREE.SphereGeometry(0.03, 12, 8), M(sx, cy + 0.17, gz - 0.012)]);
  box("dark", 0.035, 0.03, 0.22, sx, cy + 0.03, gz - 0.28, 0.25); box("trim", 0.03, 0.03, 0.04, sx, cy + 0.06, gz - 0.38, 0.25);
  cyl("vent", 0.035, 0.012, sx + 0.06, cy + 0.012, gz - 0.12, 0);
  // pedals in the driver's footwell
  for (const k of [-1, 0, 1]) box("trim", 0.06, 0.09, 0.02, dx + k * 0.12, D.floorY + 0.12, face - 0.05, -0.5);
  // the steering column into the binnacle (the wheel itself turns, so it's its own mesh)
  const wz = D.eyeZ + 0.45, wy = D.eyeY - 0.3;
  put("dark", [new THREE.CylinderGeometry(0.035, 0.05, 0.32, 10), M(dx, wy + 0.06, wz + 0.15, Math.PI / 2 - 0.5, 0, 0)]);
  grp = "s";
  // seats: shaped cushions and backs with side bolsters and headrests, two in front, rows behind
  const seat = (x, z, w2, front) => {
    const back = Math.max(0.5, D.eyeY - 0.3 - D.seatTop), by = D.seatTop + back / 2;
    box("seat", w2, 0.1, 0.48, x, D.seatTop - 0.05, z); box("bolster", w2 * 0.15, 0.06, 0.48, x - w2 * 0.43, D.seatTop + 0.02, z); box("bolster", w2 * 0.15, 0.06, 0.48, x + w2 * 0.43, D.seatTop + 0.02, z);
    box("seat", w2 * 0.72, back, 0.1, x, by, z - 0.27, -0.16); for (const s of [-1, 1]) box("bolster", w2 * 0.15, back * 0.95, 0.14, x + s * w2 * 0.43, by, z - 0.26, -0.16);
    if (front) { box("bolster", w2 * 0.42, 0.12, 0.09, x, D.seatTop + back + 0.08, z - 0.31, -0.16); cyl("trim", 0.008, 0.08, x - w2 * 0.12, D.seatTop + back + 0.02, z - 0.32, 0); cyl("trim", 0.008, 0.08, x + w2 * 0.12, D.seatTop + back + 0.02, z - 0.32, 0); }
    box("dark", w2 * 0.7, Math.max(0.05, D.seatTop - D.floorY - 0.1), 0.35, x, (D.seatTop + D.floorY) / 2 - 0.05, z);
  };
  const fz = D.eyeZ + 0.05, fw = Math.min(0.55, D.half * 0.82);
  seat(dx, fz, fw, true); seat(-dx, fz, fw, true);
  for (let z = fz - 0.95; z > D.backZ + 0.45; z -= 0.9) seat(0, z, iw * 0.9, false);
  grp = "b";
  // the rear-view mirror on its stalk, hanging from the top of the windscreen
  box("dark", 0.025, 0.06, 0.025, 0, D.roofY - 0.07, D.wsZ - 0.26); box("dark", 0.24, 0.065, 0.03, 0, D.roofY - 0.13, D.wsZ - 0.28); box("trim", 0.22, 0.05, 0.005, 0, D.roofY - 0.13, D.wsZ - 0.297);
  const out = {}; for (const k in P) if (P[k].length) out[k] = mergeParts(P[k]);
  const seats = [[dx, fz, fw, true], [-dx, fz, fw, true]]; for (let z = fz - 0.95; z > D.backZ + 0.45; z -= 0.9) seats.push([0, z, iw * 0.9, false]);
  const rim = new THREE.TorusGeometry(0.19, 0.026, 10, 36), spokes = mergeParts([[new THREE.BoxGeometry(0.32, 0.045, 0.025), M(0, -0.015, 0)], [new THREE.BoxGeometry(0.05, 0.15, 0.025), M(0, -0.1, 0)], [new THREE.CylinderGeometry(0.065, 0.07, 0.06, 20), M(0, 0, 0, Math.PI / 2, 0, 0)]]);
  const res = { out, rim, spokes, wheelAt: [dx, wy, wz], D, seats, dashAt: { face, wsLow: D.wsLow, top: dTop, iw } };
  CAB_GEO.set(c.kind.m, res); return res;
}
function fitCabin(c) {
  if (c.kind.ride || c.cab || !c.body) return;
  const G = cabinGeometry(c), g = new THREE.Group(), parts = { b: [], d: [], s: [], w: [] };
  for (const k in G.out) { const [grp, key] = k.split(":"); const m = new THREE.Mesh(G.out[k], key === "glow" ? CAB_GLOW : key === "screen" ? CAB_SCREEN : CAB_MAT[key]); m.castShadow = false; m.receiveShadow = !phone; g.add(m); parts[grp].push(m); }
  const wheel = new THREE.Group(); wheel.position.set(...G.wheelAt); wheel.rotation.x = -0.5;   // tilted back toward the driver
  wheel.add(new THREE.Mesh(G.rim, CAB_MAT.dark)); wheel.add(new THREE.Mesh(G.spokes, CAB_MAT.mid)); g.add(wheel); parts.d.push(wheel);
  c.body.add(g); c.cab = { g, wheel, D: G.D, G, parts, rich: null };
  // the shell is seen from inside now: both sides of it draw, so the pillars and roof frame the view
  c.body.children[0].traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) m.side = THREE.DoubleSide; });
}
// Close up (the car you drive, and the ones right beside you) the dashboard and seats are Meshy's detailed ones,
// a different dashboard for each sort of vehicle; further off the simple ones stand in, so a street of cars stays quick.
const CAB_DASH = { "v-polo": "x-dash-modern", "v-golf": "x-dash-modern", "v-corolla": "x-dash-modern", "v-jetta": "x-dash-classic", "v-citi": "x-dash-classic", "v-quantum": "x-dash-van", "v-kombi": "x-dash-van", "v-bus": "x-dash-van", "v-bakkie": "x-dash-bakkie" };
function fitModel(src, width, rotY) {
  const m = src.clone(true); m.rotation.y = rotY;
  const b0 = new THREE.Box3().setFromObject(m), s0 = b0.getSize(new THREE.Vector3()); m.scale.setScalar(width / Math.max(0.01, s0.x));
  const b = new THREE.Box3().setFromObject(m); m.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = !phone; } });
  const holder = new THREE.Group(); holder.add(m); return { holder, m, b };
}
// front doors from the dashboard back to the front seats' backs; rear doors on cars long enough for a rear row
function doorSpans(D) { const f1 = D.wsLow - 0.25, f0 = Math.max(D.backZ + 0.2, D.eyeZ - 0.55), out = [[f0, f1]]; if (f0 - D.backZ > 0.7) out.push([Math.max(D.backZ + 0.1, f0 - 0.95), f0 - 0.03]); return out; }
async function richCabin(c) {
  if (!c.cab || c.cab.rich || c.cab.loading || OPEN_CARS.has(c.kind.m)) return; c.cab.loading = true;
  try {
    const name = CAB_DASH[c.kind.m] || "x-dash-modern", G = c.cab.G, D = G.D, A = G.dashAt;
    const [dsrc, fsrc, bsrc, dosrc] = await Promise.all([staticModel(name), staticModel("x-seat-front"), staticModel("x-seat-bench"), staticModel("x-door")]);
    const rich = new THREE.Group();
    if (dsrc) {
      // the dashboard spans the cabin; its far edge meets the foot of the windscreen, its top a little over the glass line
      const { holder, m, b } = fitModel(dsrc, A.iw * 0.98, Math.PI);
      m.position.set(-(b.min.x + b.max.x) / 2, A.top + 0.1 - b.max.y, A.wsLow - 0.02 - b.max.z); rich.add(holder);
    }
    // small cars: the back is blacked out behind the front seats; vans and buses get every row of seats
    const bus = ["v-quantum", "v-kombi", "v-bus"].includes(c.kind.m);
    if (!bus) { const zb = cockpitEye(D).eye[2] - 0.15, p = new THREE.Mesh(new THREE.BoxGeometry(D.half * 2 - 0.06, D.roofY - D.floorY, 0.04), new THREE.MeshBasicMaterial({ color: 0x050507 })); p.position.set(0, (D.roofY + D.floorY) / 2, zb); rich.add(p); }
    c.cab.rows = [];
    for (const [x, z, w, front] of G.seats.filter(s2 => bus || s2[3])) {
      if (!front) c.cab.rows.push([x, z, w]);
      const src = front ? fsrc : bsrc; if (!src) continue;
      const f = fitModel(src, w * (front ? 1.0 : 0.98), 0); let { holder, m, b } = f;   // facing forward, toward the dashboard
      // no taller than the shoulders: from behind them you see over the headrests to the dashboard
      const top = (front ? D.eyeY - 0.04 : D.eyeY - 0.12) - D.floorY, hh = b.max.y - b.min.y;
      if (hh > top) { m.scale.multiplyScalar(top / hh); b = new THREE.Box3().setFromObject(m); }
      // sitting on the floor, its back toward the rear
      m.position.set(x - (b.min.x + b.max.x) / 2, D.floorY + 0.02 - b.min.y, z - 0.05 - (b.min.z + b.max.z) / 2); rich.add(holder);
    }
    // door cards both sides, front and rear: padded, with the armrest, handle and switches, facing into the cabin
    if (dosrc) for (const s of [-1, 1]) for (const [z0, z1] of doorSpans(D)) {
      // the door's length runs along its own x; turned a quarter it runs front to back, its face toward the cabin
      const m = dosrc.clone(true), sz = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()), k = (z1 - z0) / Math.max(0.01, sz.x);
      m.scale.set(k * (s < 0 ? -1 : 1), (D.belt + 0.04 - D.floorY) / Math.max(0.01, sz.y), k); m.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      const b = new THREE.Box3().setFromObject(m);
      m.position.set(s * (D.half - 0.02) - (s < 0 ? b.min.x : b.max.x), D.floorY - b.min.y, (z0 + z1) / 2 - (b.min.z + b.max.z) / 2);
      m.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = !phone; if (s < 0) for (const q of [].concat(o.material)) q.side = THREE.DoubleSide; } });
      rich.add(m);
    }
    // the driver's hands on the wheel, at ten to two, his arms in their black sleeves running back to his shoulders
    { const [wx, wy, wz] = G.wheelAt;
      // where his own hands take hold (Koda's arms reach them: see kodaAtWheel)
      const hands = new THREE.Group();
      for (const s of [-1, 1]) { const H = new THREE.Object3D(); H.position.set(wx - Math.sign(wx) * 0.06 + s * 0.15, wy + 0.1, wz - 0.06); H.userData.side = s; hands.add(H); }
      rich.add(hands); c.cab.hands = hands; }
    // a soft light in the cabin, so the dashboard and seats read at night
    { const lamp = new THREE.PointLight(0xfff0dc, 0, 3.2, 1.5); lamp.position.set(0, D.roofY - 0.15, D.eyeZ + 0.2); rich.add(lamp); c.cab.lamp = lamp; }
    c.body.add(rich); c.cab.rich = rich;
    for (const p of c.cab.parts.d.concat(c.cab.parts.s, dosrc ? c.cab.parts.w : [])) p.visible = false;
  } catch (e) { c.cab.err = e && e.message; /* keep the simple cabin */ }
  c.cab.loading = false;
}
function plainCabin(c) {
  if (!c.cab || !c.cab.rich) return;
  c.body.remove(c.cab.rich); c.cab.rich = null;
  for (const p of c.cab.parts.d.concat(c.cab.parts.s, c.cab.parts.w)) p.visible = true;
}
let richT = 0;
function cabinsTick(dt) {
  if ((richT -= dt) > 0) return; richT = 0.5;
  const cars = [driving].concat(PARKED_CARS, TRAFFIC).filter(c => c && c.cab && c.g.visible !== false);
  const cx = camera.position.x, cz = camera.position.z, d = c => Math.hypot(c.g.position.x - cx, c.g.position.z - cz);
  const near = cars.filter(c => c === driving || (!phone && d(c) < 28)).sort((a, b) => (a === driving ? -1 : b === driving ? 1 : d(a) - d(b))).slice(0, phone ? 1 : 6);
  for (const c of cars) { if (near.includes(c)) richCabin(c); else if (c.cab.rich && d(c) > 40) plainCabin(c); }
  cabinDriver();
}

// The glass by position: once a car's cabin is measured, each shell mesh learns where the windows are.
function glassBoxes(c) {
  const D = cabinDims(c), shell = c.body.children[0]; c.g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(c.body.matrixWorld).invert();
  shell.traverse(o => { if (!o.isMesh) return; const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (const m of [].concat(o.material)) { const u = m.userData.tint; if (!u || !u.uGD2) continue; u.uGM.value.copy(M); u.uGD1.value.set(D.belt, D.roofY, D.wsZ, D.wsLow); u.uGD2.value.set(D.backZ, D.half, 1, 0); } });
}
// Only the car you drive has your hands on its wheel, and its cabin light on after dark.
function cabinDriver() {
  for (const c of [driving].concat(PARKED_CARS, TRAFFIC)) { if (!c || !c.cab || !c.cab.hands) continue; const mine = c === driving; if (c.cab.lamp) c.cab.lamp.intensity = mine && typeof DAY !== "undefined" ? 2.2 * (1 - DAY.light) + 0.3 : 0; }
}

async function makeCar(kind, paint) {
  const src = await staticModel(kind.m); if (!src) return null;
  const m = src.clone(true), box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
  // Meshy made them nose towards -x; turned so the nose points along +z, the way Koda faces.
  const alongX = size.x > size.z, k = kind.len / Math.max(size.x, size.z);
  m.scale.setScalar(k); if (alongX) m.rotation.y = Math.PI / 2;
  const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3());
  m.position.set(-c.x, -b2.min.y, -c.z);
  paintCar(m, kind, paint);
  m.traverse(o => { if (o.isMesh) { o.castShadow = !phone; } });
  const body = new THREE.Group(); body.add(m);
  const g = new THREE.Group(); g.add(body);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(kind.len * 0.42, kind.len * 0.95), glowMat); glow.rotation.x = -Math.PI / 2; glow.position.y = -HOVER + 0.05; g.add(glow);
  scene.add(g);
  const car = { g, body, glow, kind, t: Math.random() * 10, v: 0, yaw: 0, roll: 0, pitch: 0 };
  if (!phone) { try { fitCabin(car); } catch (e) { /* no cabin, still a car */ } }
  if (!car.kind.ride && !OPEN_CARS.has(car.kind.m)) { try { glassBoxes(car); } catch (e) { /* the old window guess stays */ } }
  if (OPEN_CARS.has(car.kind.m) && car.cab) for (const k in car.cab.parts) for (const p of car.cab.parts[k]) p.visible = false;   // the remade cars have their whole cabin already
  return car;
}
// Hover feel: bob, lean into turns, nose down when slowing.
function hoverPose(car, dt, x, z, yaw, v) {
  car.t += dt;
  const dyaw = Math.atan2(Math.sin(yaw - car.yaw), Math.cos(yaw - car.yaw));
  car.yaw += dyaw * Math.min(1, dt * 5);
  // speed changes and the ground under it are smoothed first, so the body leans and rides gently, never jitters
  const accel = (v - car.v) / Math.max(dt, 1e-3); car.v = v;
  car.acc = (car.acc || 0) + (clamp(accel, -30, 30) - (car.acc || 0)) * Math.min(1, dt * 2);
  car.roll += (clamp(-dyaw * 1.2 * Math.min(1, v / 8), -0.08, 0.08) - car.roll) * Math.min(1, dt * 3);
  car.pitch += (clamp(-car.acc * 0.004, -0.05, 0.05) - car.pitch) * Math.min(1, dt * 2.5);
  const gy = groundAt(x, z); car.gy = car.gy === undefined || Math.abs(gy - car.gy) > 3 ? gy : car.gy + (gy - car.gy) * Math.min(1, dt * 10);
  const y = car.gy + HOVER + Math.sin(car.t * 2.2) * 0.025;
  car.g.position.set(x, y, z); car.g.rotation.set(0, car.yaw, 0);
  car.body.rotation.set(car.pitch, 0, car.roll);
  car.glow.material.opacity = 0.22 + Math.min(0.25, v * 0.015);
}

/* ---------- the road network ----------
   The streets as a graph: every place two roads meet (a crossing, or one road ending on another)
   is a junction, and the road between two junctions is one stretch. Cars drive stretch to stretch
   and choose a way at each junction, so they go all over the city, not up and down one street.
   Built from whatever roads exist when traffic starts, so roads laid later are part of it too
   (it rebuilds itself when the road count changes). */
const NET = { nodes: [], edges: [], sig: "" };
function buildTrafficNet() {
  const roads = WD.roads, sig = roads.length + ":" + roads.reduce((n, r) => n + r.points.length, 0);
  if (sig === NET.sig) return; NET.sig = sig;
  const segs = [];
  roads.forEach((r, ri) => { for (let k = 0; k + 1 < r.points.length; k++) segs.push({ ri, k, a: r.points[k], b: r.points[k + 1] }); });
  const cuts = roads.map(r => r.points.map(() => new Set()));   // cuts[road][seg] = fractions along it
  const addCut = (sg, t) => cuts[sg.ri][sg.k].add(Math.round(Math.min(1, Math.max(0, t)) * 1000) / 1000);
  // Crossings between roads.
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const A = segs[i], B = segs[j]; if (A.ri === B.ri) continue;
    const [ax, az] = A.a, [bx, bz] = A.b, [cx, cz] = B.a, [dx, dz] = B.b;
    const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(den) < 1e-6) continue;
    const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
    if (t >= -0.02 && t <= 1.02 && u >= -0.02 && u <= 1.02) { addCut(A, t); addCut(B, u); }
  }
  // A road that ends on (or just short of) another road joins it there.
  roads.forEach((r, ri) => [0, r.points.length - 1].forEach(k => {
    const [px, pz] = r.points[k];
    for (const B of segs) {
      if (B.ri === ri) continue;
      const [ax, az] = B.a, [bx, bz] = B.b, vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / L2));
      if (Math.hypot(ax + vx * t - px, az + vz * t - pz) < Math.max(4, roads[B.ri].width / 2 + 2)) addCut(B, t);
    }
  }));
  const nodes = [], edges = [];
  const nodeAt = (x, z) => { for (const n of nodes) if (Math.hypot(n.x - x, n.z - z) < 4) return n; const n = { x, z, ends: [], id: nodes.length }; nodes.push(n); return n; };
  roads.forEach((r, ri) => {
    // Walk the road, cutting it into stretches at each junction.
    const P = r.points; let cur = [P[0].slice()], start = nodeAt(P[0][0], P[0][1]);
    for (let k = 0; k + 1 < P.length; k++) {
      const [ax, az] = P[k], [bx, bz] = P[k + 1];
      for (const t of [...cuts[ri][k]].sort((a, b) => a - b)) {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (t < 0.001 && k === 0) { start = nodeAt(x, z); cur = [[x, z]]; continue; }
        cur.push([x, z]);
        const end = nodeAt(x, z);
        if (cur.length > 1 && (end !== start || cur.length > 2)) edges.push({ pts: cur, n0: start, n1: end, width: r.width, limit: r.limit });
        start = end; cur = [[x, z]];
      }
      cur.push([bx, bz]);
    }
    const end = nodeAt(P[P.length - 1][0], P[P.length - 1][1]);
    if (cur.length > 1) edges.push({ pts: cur, n0: start, n1: end, width: r.width, limit: r.limit });
  });
  for (const e of edges) {
    e.cum = [0]; for (let i = 1; i < e.pts.length; i++) e.cum.push(e.cum[i - 1] + Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]));
    e.len = e.cum[e.cum.length - 1];
    if (e.len < 2) continue;
    e.n0.ends.push({ e, at: 0 }); e.n1.ends.push({ e, at: 1 });
  }
  NET.nodes = nodes; NET.edges = edges.filter(e => e.len >= 2);
  // Junctions where three or more ways meet get traffic lights. Each light has two groups of
  // directions: the road one way, and the road across it.
  for (const n of nodes) {
    n.lit = n.ends.length >= 3;
    if (!n.lit) continue;
    const ang = n.ends.map(en => { const [px, pz] = en.at === 0 ? en.e.pts[1] : en.e.pts[en.e.pts.length - 2]; return Math.atan2(px - n.x, pz - n.z); });
    n.axis = ang[0]; n.phase = (n.id * 7.3) % 40;
  }
}
// Where on a stretch: position and heading at distance s, driving in direction dir.
function edgeAt(e, s) {
  s = Math.max(0, Math.min(e.len, s));
  let i = 1; while (i < e.cum.length - 1 && e.cum[i] < s) i++;
  const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], L = e.cum[i] - e.cum[i - 1] || 1, t = (s - e.cum[i - 1]) / L;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, ux: (bx - ax) / L, uz: (bz - az) / L };
}
/* ---------- traffic lights ----------
   Green one way, then amber, a moment of red both ways, then green the other way. Longer greens
   for the main way in the morning and evening rush, shorter cycles late at night. */
function lightCycle() {
  const h = typeof DAY !== "undefined" ? DAY.hour : 12;
  const rush = (h >= 6.5 && h < 9) || (h >= 16 && h < 18.5), night = h >= 22 || h < 5;
  const g0 = rush ? 26 : night ? 9 : 16, g1 = rush ? 12 : night ? 9 : 14;
  return { g0, g1, amber: 3, clear: 2, total: g0 + g1 + 2 * (3 + 2) };
}
// The colour a driver arriving along angle `a` sees at junction n: "g", "a" or "r".
function lightFor(n, a) {
  const C = lightCycle(), t = (performance.now() / 1000 + n.phase) % C.total;
  const d = Math.abs(((a - n.axis) % Math.PI + Math.PI * 1.5) % Math.PI - Math.PI / 2);   // 0 = same road as axis
  const mine = d > Math.PI / 4 ? 0 : 1;
  const start = mine === 0 ? 0 : C.g0 + C.amber + C.clear, g = mine === 0 ? C.g0 : C.g1;
  const u = (t - start + C.total) % C.total;
  return u < g ? "g" : u < g + C.amber ? "a" : "r";
}
// The lights themselves, on a pole at each corner, built near you and kept lit to match.
const LIGHTS = [];
const lampMats = { r: [0x3a0b0b, 0xff2a1a], a: [0x3a2a08, 0xffb21a], g: [0x0b2a12, 0x2aff6a] };
function makeLightHead() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.4, 8), new THREE.MeshStandardMaterial({ color: 0x202226, metalness: 0.6, roughness: 0.4 }));
  pole.position.y = 1.7; g.add(pole);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.95, 0.28), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5 }));
  box.position.y = 3.2; g.add(box);
  g.userData.lamps = {};
  ["r", "a", "g"].forEach((c, i) => {
    const m = new THREE.MeshStandardMaterial({ color: lampMats[c][0], emissive: lampMats[c][1], emissiveIntensity: 0 });
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), m); l.position.set(0, 3.5 - i * 0.29, 0.15); g.add(l);
    g.userData.lamps[c] = m;
  });
  return g;
}
function updateLights() {
  if (!koda) return;
  for (const n of NET.nodes) {
    if (!n.lit) continue;
    const near = Math.hypot(n.x - koda.pos.x, n.z - koda.pos.z) < 130;
    if (near && !n.heads) {
      n.heads = n.ends.map(en => {
        const [px, pz] = en.at === 0 ? en.e.pts[1] : en.e.pts[en.e.pts.length - 2];
        const a = Math.atan2(px - n.x, pz - n.z), w = en.e.width / 2 + 1.2;
        // On the driver's left as they arrive (cars keep left), a few metres back from the junction.
        const ix = n.x + Math.sin(a) * 6 - Math.cos(a) * w, iz = n.z + Math.cos(a) * 6 + Math.sin(a) * w;
        const h = makeLightHead(); h.position.set(ix, terrainAt(ix, iz), iz); h.rotation.y = a;
        scene.add(h); LIGHTS.push(h);
        return { h, a: a + Math.PI };   // drivers come towards the junction, against a
      });
    }
    if (!n.heads) continue;
    for (const hd of n.heads) {
      hd.h.visible = near; if (!near) continue;
      const c = lightFor(n, hd.a);
      for (const k of ["r", "a", "g"]) hd.h.userData.lamps[k].emissiveIntensity = k === c ? 2.2 : 0;
    }
  }
}

// Traffic: cars driving the network near you, on the left as in South Africa.
const TRAFFIC = [], TRAFFIC_N = phone ? 3 : BUSY ? 8 : 5;   // kept low until faraway cars become flat pictures (Corridor Key)
let trafficBusy = false;
function spotOnNet(x, z, rMin, rMax) {
  // only the stretches that come within reach: across a whole city, a random pick would almost never land near him
  const near = NET.edges.filter(e => e.len >= 20 && Math.hypot((e.n0.x + e.n1.x) / 2 - x, (e.n0.z + e.n1.z) / 2 - z) < rMax + e.len / 2);
  if (!near.length) return null;
  for (let t = 0; t < 50; t++) {
    const e = near[Math.floor(Math.random() * near.length)];
    const s = 8 + Math.random() * (e.len - 16), p = edgeAt(e, s), d = Math.hypot(p.x - x, p.z - z);
    if (d < rMin || d > rMax) continue;
    // never on top of another car: at least 30 m from any on the same stretch, 12 m from any at all
    if (TRAFFIC.some(c => c.e && Math.hypot(c.g.position.x - p.x, c.g.position.z - p.z) < (c.e === e ? 30 : 12))) continue;
    return { e, s, dir: Math.random() < 0.5 ? 1 : -1 };
  }
  return null;
}
function placeOnNet(c, sp) { c.e = sp.e; c.s = sp.s; c.dir = sp.dir; c.speed = 8 + Math.random() * 5; c.v = 0; c.wait = 0; }
// At the end of a stretch: choose the next one, mostly straight on, sometimes a turn.
function nextEdge(c) {
  const node = c.dir > 0 ? c.e.n1 : c.e.n0, inA = Math.atan2(...(() => { const p = edgeAt(c.e, c.dir > 0 ? c.e.len : 0); return [p.ux * c.dir, p.uz * c.dir]; })());
  const opts = node.ends.filter(en => en.e !== c.e).map(en => {
    const dir = en.at === 0 ? 1 : -1, p = edgeAt(en.e, en.at === 0 ? 0.5 : en.e.len - 0.5), a = Math.atan2(p.ux * dir, p.uz * dir);
    const turn = Math.abs(Math.atan2(Math.sin(a - inA), Math.cos(a - inA)));
    return { en, dir, w: turn < 0.5 ? 3 : turn < 2.2 ? 1.2 : 0.2 };
  });
  if (!opts.length) { c.dir = -c.dir; return; }   // a dead end: turn round
  let r = Math.random() * opts.reduce((n, o) => n + o.w, 0), pick = opts[0];
  for (const o of opts) { r -= o.w; if (r <= 0) { pick = o; break; } }
  c.e = pick.en.e; c.dir = pick.dir; c.s = pick.dir > 0 ? 0 : c.e.len;
}
async function updateTraffic(dt) {
  if (!koda || !(state === "play" && mission && mission.def.free)) { for (const c of TRAFFIC) c.g.visible = false; return; }
  buildTrafficNet();
  if (!NET.edges.length) return;
  if (TRAFFIC.length < (GG ? ggCars() : TRAFFIC_N) && !trafficBusy) {
    trafficBusy = true;
    const sp = spotOnNet(koda.pos.x, koda.pos.z, 35, 120);
    if (sp) { const c = await makeCar(CAR_KINDS[Math.floor(Math.random() * CAR_KINDS.length)]); if (c) { placeOnNet(c, sp); TRAFFIC.push(c); } }
    trafficBusy = false;
  }
  for (const c of TRAFFIC) {
    if (!c.e) continue;
    c.g.visible = true;
    const p = edgeAt(c.e, c.s), fx = p.ux * c.dir, fz = p.uz * c.dir;
    // keep left: the left of the way it's going; a taxi stopping for someone pulls right in to the kerb
    c.kerb = c.kerb || 0;
    const lane = c.e.width / 4 + c.kerb * Math.max(0, c.e.width / 4 - 1.2);
    const lx = fz * lane, lz = -fx * lane;
    const cx = p.x + lx, cz = p.z + lz;
    if (Math.hypot(cx - koda.pos.x, cz - koda.pos.z) > 160) { const sp = spotOnNet(koda.pos.x, koda.pos.z, 50, 120); if (sp) placeOnNet(c, sp); continue; }
    let want = GG ? c.speed * ggLimit(c.e, cx, cz) / 11 : c.speed;   // each road's own limit: fast on the N roads, slow in the townships and past schools
    // Stop for Koda, or anyone, standing or walking in front. Someone just standing in the road
    // gets a few seconds, then the car eases round them rather than waiting all night.
    c.waitW = c.waitW || 0;
    let walker = null;
    for (const q of walkersNear(cx, cz, 10)) {
      if (q === koda && lifeDriving()) continue;
      if (q !== koda && c.waitW > 3.5) continue;
      const ahead = (q.pos.x - cx) * fx + (q.pos.z - cz) * fz, side = Math.abs((q.pos.x - cx) * fz - (q.pos.z - cz) * fx);
      if (ahead > 0 && ahead < 8 && side < 1.8) { want = 0; walker = q; break; }
    }
    if (walker && walker !== koda) c.waitW += dt; else if (!walker) c.waitW = Math.max(0, c.waitW - dt * 0.5);
    // A gap to the car in front in the same lane: ease off from 24 m, stop at 8 m.
    let gap = Infinity, frontV = 0;
    for (const o of TRAFFIC) {
      if (o === c || !o.g.visible) continue;
      const ox = o.g.position.x - cx, oz = o.g.position.z - cz, a = ox * fx + oz * fz, sd = Math.abs(ox * fz - oz * fx);
      const same = Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz > 0.3;   // going the same way
      // anything in its lane ahead, whichever way it's going (crossing a junction too): never drive into it
      if (a > 0 && a < 24 && sd < 2.2 && (same || (a < 10 && !(c.goT > 0))) && a < gap) { gap = a; frontV = same ? (o.v || 0) : 0; }
    }
    if (driving) { const ox = koda.pos.x - cx, oz = koda.pos.z - cz, a = ox * fx + oz * fz; if (a > 0 && a < 24 && Math.abs(ox * fz - oz * fx) < 2.2 && a < gap) { gap = a; frontV = 0; } }
    for (const o of PARKED_CARS) { const ox = o.x - cx, oz = o.z - cz, a = ox * fx + oz * fz; if (a > 0 && a < 12 && Math.abs(ox * fz - oz * fx) < 1.8 && a < gap) { gap = a; frontV = 0; } }
    // Two cars nose to nose at a junction would wait for each other forever: after a few seconds the
    // one that has waited goes first.
    c.jam = (c.v || 0) < 0.3 && gap < 10 ? (c.jam || 0) + dt : 0;
    if (c.jam > 4) { c.goT = 3; c.jam = 0; } if (c.goT > 0) c.goT -= dt;
    if (gap < 8) want = 0; else if (gap < 24) want = Math.min(want, frontV + (gap - 8) * 0.6);
    // A minibus taxi pulls in for anyone waiting at the kerb ahead, waits while they get in, then goes.
    let pulling = false;
    if (c.kind.m === "v-quantum" && typeof HAILERS !== "undefined") {
      if (c.dwell > 0) { c.dwell -= dt; want = 0; pulling = true; }
      else for (const hp of HAILERS) {
        const ox = hp.a.pos.x - cx, oz = hp.a.pos.z - cz, a = ox * fx + oz * fz, sd = Math.abs(ox * fz - oz * fx);
        if (a > -1 && a < 22 && sd < c.e.width / 2 + 3) {
          want = Math.min(want, a <= 1.5 ? 0 : Math.sqrt(2 * 3 * a)); pulling = true;
          if (a <= 2 && c.v < 0.6) { boardTaxi(hp, c); c.dwell = 2.5; }
          break;
        }
      }
    }
    c.kerb += ((pulling ? 1 : 0) - c.kerb) * Math.min(1, dt * 1.5);
    // The lights at the junction ahead.
    const node = c.dir > 0 ? c.e.n1 : c.e.n0, left = c.dir > 0 ? c.e.len - c.s : c.s;
    if (node.lit && left < 40) {
      const col = lightFor(node, Math.atan2(fx, fz)), stopAt = left - 7;
      if ((col === "r" || (col === "a" && stopAt > 3)) && stopAt > -1) want = Math.min(want, stopAt <= 0.4 ? 0 : Math.sqrt(2 * 3.5 * stopAt));
      else if (left < 14) want = Math.min(want, 7);   // slow for the turn
    }
    const v = c.v + (want - c.v) * Math.min(1, dt * (want < c.v ? 3.5 : 0.9));
    c.s += v * dt * c.dir;
    if (c.s > c.e.len || c.s < 0) { const over = c.s > c.e.len ? c.s - c.e.len : -c.s; nextEdge(c); c.s += over * c.dir; }
    hoverPose(c, dt, cx, cz, Math.atan2(fx, fz), v);
  }
  updateLights();
}

// Everyone on foot near a point: Koda, townsfolk, people walking the streets, the story's people.
function walkersNear(x, z, r) {
  const out = [];
  const add = a => { if (a && a.pos && Math.abs(a.pos.x - x) < r && Math.abs(a.pos.z - z) < r) out.push(a); };
  add(koda);
  for (const p of (typeof ambient !== "undefined" ? ambient : [])) add(p.a);
  for (const w of (typeof WALKERS !== "undefined" ? WALKERS : [])) add(w.a);
  for (const n of npcs) add(n.a);
  return out;
}
/* Cars are solid. Nobody walks through one and no car goes through anybody: whoever is inside a
   car's footprint is moved out to its nearest side. Driving, the car you drive nudges people
   aside and stops against other cars. */
function carsSolid() {
  const cars = TRAFFIC.filter(c => c.g.visible).concat(PARKED_CARS);
  const me = driving ? { x: koda.pos.x, z: koda.pos.z, yaw: driving.yaw, L: driving.kind.len / 2, W: driving.kind.len * 0.22 } : null;
  for (const c of cars) {
    const x = c.g.position.x, z = c.g.position.z, yaw = c.g.rotation.y, L = c.kind.len / 2 + 0.3, W = c.kind.len * 0.22 + 0.3;
    if (Math.abs(x - koda.pos.x) > 30 || Math.abs(z - koda.pos.z) > 30) continue;
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const out = (pos, pad = 0) => {
      const dx = pos.x - x, dz = pos.z - z, a = dx * sy + dz * cy, b = dx * cy - dz * sy;
      const pa = L + pad - Math.abs(a), pb = W + pad - Math.abs(b);
      if (pa <= 0 || pb <= 0) return false;
      if (pa < pb) { const k = Math.sign(a || 1) * pa; pos.x += sy * k; pos.z += cy * k; }
      else { const k = Math.sign(b || 1) * pb; pos.x += cy * k; pos.z -= sy * k; }
      return true;
    };
    for (const p of walkersNear(x, z, L + 2)) {
      if (p === koda && driving) continue;
      if (out(p.pos) && p === koda) koda.pos.y = Math.max(koda.pos.y, groundAt(koda.pos.x, koda.pos.z));
    }
    if (me) out(koda.pos, me.W);   // the car you drive against this one
  }
  if (me) {
    // People in the way of the car you're driving step aside.
    const sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
    for (const p of walkersNear(koda.pos.x, koda.pos.z, me.L + 2)) {
      if (p === koda) continue;
      const dx = p.pos.x - koda.pos.x, dz = p.pos.z - koda.pos.z, a = dx * sy + dz * cy, b = dx * cy - dz * sy;
      const pa = me.L + 0.3 - Math.abs(a), pb = me.W + 0.3 - Math.abs(b);
      if (pa > 0 && pb > 0) { const k = Math.sign(b || 1) * pb; p.pos.x += cy * k; p.pos.z -= sy * k; }
    }
  }
}

/* ---------- parking ----------
   Cars park in marked bays beside the road, off the lanes, never in a fence, a garden or the
   middle of the veld. Taxis wait at the rank. The car you left stays where you left it. */
const PARKED_CARS = [];
let parkedMade = false, driving = null;
const bayTex = (() => {
  const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d");
  g.fillStyle = "#2b2c30"; g.fillRect(0, 0, 64, 128); g.strokeStyle = "#e9e6dc"; g.lineWidth = 4; g.strokeRect(3, 3, 58, 122);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const bayMat = new THREE.MeshStandardMaterial({ map: bayTex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
function parkingBays(max) {
  const out = [], r = rng(777);
  for (const e of NET.edges) {
    if (e.width < 7 || e.len < 40) continue;
    for (let s = 18; s < e.len - 18 && out.length < max; s += 32 + r() * 30) {
      if (r() < 0.45) continue;
      const p = edgeAt(e, s), side = r() < 0.5 ? 1 : -1, off = e.width / 2 + 1.7;
      const x = p.x - p.uz * off * side, z = p.z + p.ux * off * side;
      if (onRiver(x, z, 3) || blocked(x, z, 2.3) || NET.nodes.some(n => n.ends.length >= 3 && Math.hypot(n.x - x, n.z - z) < 16) || out.some(b => Math.hypot(b.x - x, b.z - z) < 7)) continue;
      out.push({ x, z, yaw: Math.atan2(p.ux, p.uz) + (side > 0 ? 0 : Math.PI) });
    }
  }
  return out;
}
async function makeParked() {
  if (parkedMade) return; parkedMade = true;
  buildTrafficNet();
  let i = 0;
  // Taxis at the rank: only the ones that really stand by a road.
  for (const p of PARKED) {
    const nearRoad = NET.edges.some(e => { for (let s = 0; s < e.len; s += 4) { const q = edgeAt(e, s); if (Math.hypot(q.x - p.x, q.z - p.z) < e.width / 2 + 6) return true; } return false; });
    if (!nearRoad || blocked(p.x, p.z, 2)) continue;
    const c = await makeCar(CAR_KINDS[0]); if (!c) continue;   // the rank is for minibus taxis
    c.home = p; c.x = p.x; c.z = p.z; c.yaw = p.yaw; hoverPose(c, 0.016, p.x, p.z, p.yaw, 0); PARKED_CARS.push(c);
  }
  // Bays along the streets, each with its marked pad.
  for (const b of parkingBays(phone ? 10 : BUSY ? 44 : 26)) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.4), bayMat); pad.rotation.set(-Math.PI / 2, 0, b.yaw); pad.position.set(b.x, terrainAt(b.x, b.z) + 0.04, b.z);
    pad.receiveShadow = true; scene.add(pad); FAR_CULL.push(pad);
    if (Math.random() < 0.3) continue;   // some bays stand empty
    const c = await makeCar(CAR_KINDS[1 + (i++ % (CAR_KINDS.length - 1))]); if (!c) continue;
    c.x = b.x; c.z = b.z; c.yaw = b.yaw; hoverPose(c, 0.016, b.x, b.z, b.yaw, 0); PARKED_CARS.push(c);
  }
  if (life.myCar) {   // the car you left last time is where you left it
    const k = CAR_KINDS.find(q => q.m === life.myCar.m);
    if (k) { const c = await makeCar(k, life.myCar.paint); if (c) { c.paint = life.myCar.paint; if (life.myCar.fuel !== undefined) c.fuel = life.myCar.fuel; c.x = life.myCar.x; c.z = life.myCar.z; c.yaw = life.myCar.yaw || 0; c.mine = true; hoverPose(c, 0.016, c.x, c.z, c.yaw, 0); PARKED_CARS.push(c); } }
  }
}
function carNear(r = 3.2) {
  let best = null, bd = r;
  for (const c of PARKED_CARS) { const d = Math.hypot(c.x - koda.pos.x, c.z - koda.pos.z); if (d < bd) { bd = d; best = c; } }
  // A car on the road that has stopped (for him, at the lights, in a queue) can be taken too.
  for (const c of TRAFFIC) { if (!c.g.visible || (c.v || 0) > 2.5) continue; const d = Math.hypot(c.g.position.x - koda.pos.x, c.g.position.z - koda.pos.z); if (d < bd + 0.6) { bd = d; best = c; } }
  return best;
}
function carAction() {
  if (driving) { leaveCar(); return true; }
  // only a car right beside him that he's turned toward: a stray press near traffic doesn't put him in one
  const c = carNear(3.2); if (!c || koda.riding) return false;
  if (c.ownerId && !carTheftOk(c)) return true;
  const ti = TRAFFIC.indexOf(c);
  if (ti >= 0) { TRAFFIC.splice(ti, 1); c.x = c.g.position.x; c.z = c.g.position.z; c.yaw = c.yaw || 0; c.e = null; pushMsg("note", "A government car, free for anyone since the Veil broke. It drives itself safely. Park it at your house once and it's registered to you.", 5); }
  else PARKED_CARS.splice(PARKED_CARS.indexOf(c), 1);
  driving = c; if (c.mine || !c.stolenFrom) setTimeout(coopRetrack, 0); if (typeof warpFx === "function") warpFx(c.x, groundAt(c.x, c.z), c.z);
  // In the car the camera comes in close behind it (or stays first person); you can still change it.
  carView.was = cam.view; if (cam.view !== 1 && cam.view !== 4) setView(1, true);
  for (const o of PARKED_CARS) if (o.mine) o.mine = false;
  koda.pos.set(c.x, groundAt(c.x, c.z), c.z); koda.face(c.yaw, 1);
  pushMsg("note", `Driving the ${c.kind.name}. ${pad.live && performance.now() - pad.live < 2000 ? "RT to go, LT to brake (hold it to reverse), the stick steers." : "Full stick or Shift to go fast."} ACTION to get out.`, 4);
  return true;
}
const carView = { was: null };
function leaveCar() {
  const c = driving; if (!c) return; driving = null; if (typeof warpFx === "function") warpFx(koda.pos.x, koda.pos.y, koda.pos.z); if (typeof CAR !== "undefined") CAR.on = false;
  if (koda.seated && (koda.seated.kind === "scooter" || koda.seated.kind === "car")) { koda.seated = null; koda.model.position.y = koda.baseY; koda.model.position.z = 0; koda.model.position.x = 0; }
  if (c.stolenFrom) return stolenPark(c);
  if (carView.was != null) { const w = carView.was; carView.was = null; if (cam.view === 1 && w !== 1) setView(w, true); } if (typeof saveMyFuel === "function") { c.mine = true; saveMyFuel(c); }
  c.x = koda.pos.x; c.z = koda.pos.z; c.mine = true; PARKED_CARS.push(c); setTimeout(coopRetrack, 0);
  life.myCar = { m: c.kind.m, paint: c.paint || null, x: +c.x.toFixed(1), z: +c.z.toFixed(1), yaw: +c.yaw.toFixed(2), fuel: c.fuel }; lifeSave();
  const side = { x: koda.pos.x + Math.cos(c.yaw) * 2.2, z: koda.pos.z - Math.sin(c.yaw) * 2.2 }, s = freeSpot(side.x, side.z, 0.5);
  koda.pos.set(s.x, groundAt(s.x, s.z), s.z); koda.root.visible = true;
  // Parked at his own house: the car is registered to him and joins his garage.
  const door = typeof homeDoor === "function" && life.home ? homeDoor() : null;
  if (door && Math.hypot(c.x - door.x, c.z - door.z) < 18 && !c.registered) {
    c.registered = true;
    if (!garage().some(g => g.m === c.kind.m && g.paint === (c.paint || null))) { garage().push({ m: c.kind.m, paint: c.paint || null, fuel: c.fuel, free: true }); lifeSave(); }
    pushMsg("note", `Registered to you: this ${c.kind.name} is yours now and waits in your garage.`, 5);
  } else pushMsg("note", door ? "Parked. Leave it at your house once to register it to you." : "Parked. It's on your map. Get a house and park there to keep a car.", 4);
}
function updateDriving(dt) {
  if (!driving) return;
  // On a scooter he sits on it, in view; in a car he's inside.
  if (driving.kind.ride) {
    if (!koda.seated) koda.seated = { kind: "scooter", lift: 1.5 - (koda.hipsH || 0.95) };
    // measured on the scooter: the saddle top is 0.92 m up and runs back from the middle; feet on the footboard ahead
    if (driving.kind.m === "v-scooter") { koda.seated.lift = driving.g.position.y + 1.0 - koda.pos.y - (koda.hipsH || 0.95); koda.model.position.z = -0.25; koda.model.position.x = 0; }
    koda.root.visible = cam.view !== 4;
  } else {
    // In a car he sits in the driver's seat (on the right, as here), seen through the glass.
    if (!driving.cab) { try { fitCabin(driving); } catch (e) { /* none */ } }
    if (!koda.seated || koda.seated.kind !== "car") koda.seated = { kind: "car", lift: 0 };
    koda.root.visible = cam.view !== 4;
    const D = driving.cab && driving.cab.D;
    if (D) { koda.seated.lift = (driving.g.position.y + D.seatTop + 0.06 - koda.pos.y) - (koda.hipsH || 0.95); koda.model.position.x = D.seatX; koda.model.position.z = D.eyeZ - 0.05; }
    else koda.model.position.x = -driving.kind.len * 0.07;
    { const inside = cam.view === 4 ? 1 : 0; if (driving.insideU !== inside) { driving.insideU = inside; driving.body.children[0].traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.userData.tint && m.userData.tint.uInside) m.userData.tint.uInside.value = inside; }); } }
    if (driving.cab) driving.cab.wheel.rotation.z = (typeof DASH !== "undefined" ? -(DASH.wheel || 0) * Math.PI / 180 : 0);
  }
  const sp = Math.hypot(koda.pos.x - (driving.lx ?? koda.pos.x), koda.pos.z - (driving.lz ?? koda.pos.z)) / Math.max(dt, 1e-3);
  driving.lx = koda.pos.x; driving.lz = koda.pos.z;
  hoverPose(driving, dt, koda.pos.x, koda.pos.z, koda.yaw, sp);
}
const carDriving = () => !!driving;
// The camera right up against (or inside) a car: that car goes see-through instead of showing
// the empty shell inside it.
function carFade() {
  const cp = camera.position;
  for (const c of TRAFFIC.concat(PARKED_CARS, driving ? [driving] : [])) {
    if (!c.g || (c.g.visible === false)) continue;
    const dx = cp.x - c.g.position.x, dz = cp.z - c.g.position.z;
    if (Math.abs(dx) > 8 || Math.abs(dz) > 8) { if (c.faded) setCarFade(c, false); continue; }
    const fx = Math.sin(c.yaw || 0), fz = Math.cos(c.yaw || 0), a = dx * fx + dz * fz, sd = dx * fz - dz * fx;
    const inside = Math.abs(a) < c.kind.len / 2 + 0.4 && Math.abs(sd) < c.kind.len * 0.24 + 0.4 && cp.y < c.g.position.y + 2.2 && !(cam.view === 4 && c === driving);
    if (c === driving && c.faded) { setCarFade(c, false); continue; }   // the car you drive never goes see-through: the camera stays behind it
    if (c === driving) continue;
    if (inside !== !!c.faded) setCarFade(c, inside);
  }
}
function setCarFade(c, on) {
  c.faded = on;
  c.g.traverse(o => { if (!o.isMesh || o === c.glow) return; for (const m of [].concat(o.material)) { if (m.userData.op0 === undefined) m.userData.op0 = m.opacity; m.transparent = on || m.userData.op0 < 1; m.opacity = on ? 0.22 : m.userData.op0; m.depthWrite = !on; m.needsUpdate = true; } });
}
function carsTick(dt) {
  if (!koda) return;
  carFade();
  if (state === "play" && mission && mission.def.free) makeParked();
  updateTraffic(dt); updateDriving(dt); carsSolid(); try { kodaAtWheel(); } catch (e) { } try { lampsTick(); } catch (e) { }
  // parked ones idle on their thrusters
  for (const c of PARKED_CARS) if (Math.hypot(c.x - koda.pos.x, c.z - koda.pos.z) < 90) hoverPose(c, dt, c.x, c.z, c.yaw, 0);
}
window.GILL_CARS = { TRAFFIC, PARKED_CARS, NET, carAction, lightFor, get driving() { return driving; } };

/* ---------- the vehicle store ----------
   Buy a car of your own with credits, in the paint you pick. Bought cars live in your garage
   (your Feelz Machine account when signed in, this device otherwise): call one to wherever you
   stand from the BAG. The prices are the server's; these only show them. */
const CAR_PRICE = { "v-scooter": 1500, "v-bakkie": 4500, "v-citi": 2500, "v-jetta": 3000, "v-polo": 3500, "v-corolla": 3500, "v-golf": 4000, "v-kombi": 5000, "v-quantum": 6000 };
const STORE_PAINTS = ["#f4f4f2", "#c0c3c8", "#141518", "#b3121c", "#e0452b", "#ff7a1a", "#ffd84d", "#2e7d32", "#14b8a6", "#38bdf8", "#1e3a8a", "#6b2b7a", "#ff5d8f", "#d1c3a1"];
let storeOpen = false;
function garage() { return life.garage || (life.garage = []); }
function carStoreHTML() {
  const paint = life.carPaint || STORE_PAINTS[0];
  const mine = garage().map((g, i) => { const k = CAR_KINDS.find(q => q.m === g.m); return k ? `<span class="it"><img data-thumb="m:${k.m}" alt="" style="width:40px;height:40px;object-fit:contain;vertical-align:middle"> <i style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${g.paint};vertical-align:-1px"></i> ${k.name}</span><button data-callcar="${i}">Call it here</button>` : ""; }).join("");
  return `<h3>MY GARAGE</h3><div class="pack-row">${mine || `<span class="it">No car of your own yet.</span>`}<button data-carstore="1">${storeOpen ? "Close the vehicle store" : "Vehicle store"}</button></div>
    ${storeOpen ? `<h3>VEHICLE STORE \u00b7 YOU HAVE ${money(wallet())}</h3>
    <div class="pack-row">${STORE_PAINTS.map(c => `<button class="sw ${paint === c ? "on" : ""}" data-carpaint="${c}" style="background:${c}" aria-label="paint"></button>`).join("")}</div>
    <div class="pack-row">${CAR_KINDS.filter(k => CAR_PRICE[k.m]).map(k => `<button data-buycar="${k.m}" ${wallet() >= CAR_PRICE[k.m] ? "" : "disabled"}><img data-thumb="m:${k.m}" alt="" style="width:64px;height:64px;display:block;margin:0 auto;object-fit:contain">${k.name} <small>${money(CAR_PRICE[k.m])}</small></button>`).join("")}</div>
    <p style="opacity:.7;font-size:12px;margin:4px 0 0">Pick a paint, then a car. It arrives next to you.</p>` : ""}`;
}
async function loadGarage() {
  if (!online()) return;
  try { const { data, error } = await ONLINE.from("gill_cars").select("kind, paint").order("bought_at"); if (!error && data) { const old = life.garage || []; life.garage = data.map(r => { const o = old.find(g => g.m === r.kind && g.paint === r.paint); return { m: r.kind, paint: r.paint, fuel: o ? o.fuel : undefined }; }); lifeSave(); } } catch (e) { /* the device copy stands */ }
}
async function buyCar(m) {
  const k = CAR_KINDS.find(q => q.m === m), price = CAR_PRICE[m], paint = life.carPaint || STORE_PAINTS[0]; if (!k) return;
  if (wallet() < price) { toast("Not enough credits yet. Take a job from the BAG.", 3); return; }
  if (online()) {
    const { data, error } = await ONLINE.rpc("gill_buy_car", { p_kind: m, p_paint: paint });
    if (error || !data) { toast(error && /Not enough/.test(error.message) ? "Not enough credits yet." : missingFn(error) ? "The vehicle store opens soon." : "Couldn't buy it just now. Try again.", 3); return; }
    credits = data.credits; drawInventory();
  } else life.coins -= price;
  garage().push({ m, paint }); lifeSave(); storeOpen = false;
  sfxUnlock(); await callCar(garage().length - 1);
  pushMsg("note", `Your ${k.name} is here. Walk up and press ACTION to drive.`, 6);
}
async function callCar(i) {
  const g = garage()[i], k = g && CAR_KINDS.find(q => q.m === g.m); if (!k || !koda) return;
  // one of your cars out at a time: the last one goes back to the garage
  for (let j = PARKED_CARS.length - 1; j >= 0; j--) if (PARKED_CARS[j].mine) { scene.remove(PARKED_CARS[j].g); PARKED_CARS.splice(j, 1); }
  const c = await makeCar(k, g.paint); if (!c) return;
  const f = forward(koda), s = freeSpot(koda.pos.x + f.y * 3.2, koda.pos.z - f.x * 3.2, 1.5);
  c.paint = g.paint; c.x = s.x; c.z = s.z; c.yaw = koda.yaw; c.mine = true; hoverPose(c, 0.016, c.x, c.z, c.yaw, 0); PARKED_CARS.push(c); setTimeout(coopRetrack, 0);
  life.myCar = { m: k.m, paint: g.paint, x: +c.x.toFixed(1), z: +c.z.toFixed(1), yaw: +c.yaw.toFixed(2) }; lifeSave();
  closePack();
}
// The BAG's clicks for the store (called from packClick).
function carPackClick(d) {
  if (d.carstore) { storeOpen = !storeOpen; if (storeOpen) loadGarage().then(() => drawPack()); return true; }
  if (d.carpaint) { life.carPaint = d.carpaint; lifeSave(); drawPack(); return true; }
  if (d.buycar) { buyCar(d.buycar); return true; }
  if (d.callcar) { callCar(+d.callcar); return true; }
  return false;
}

/* ---------- Koda at the wheel ----------
   It's Koda himself in the driver's seat, in every view: his own arms reach the wheel at ten to two (each
   arm bent at the elbow, down and out, as a driver holds it), he leans with the car, and from his own eyes
   you see his sleeves and hands on the wheel, not his head. */
const _ik = { S: new THREE.Vector3(), E: new THREE.Vector3(), H: new THREE.Vector3(), T: new THREE.Vector3(), d: new THREE.Vector3(), p: new THREE.Vector3(), q: new THREE.Quaternion(), wq: new THREE.Quaternion(), pq: new THREE.Quaternion(), a: new THREE.Vector3(), b: new THREE.Vector3() };
function ikAim(bone, child, target) {
  bone.getWorldPosition(_ik.a); child.getWorldPosition(_ik.b);
  const cur = _ik.b.sub(_ik.a).normalize(), want = _ik.p.copy(target).sub(_ik.a).normalize();
  _ik.q.setFromUnitVectors(cur, want); bone.getWorldQuaternion(_ik.wq); bone.parent.getWorldQuaternion(_ik.pq);
  bone.quaternion.copy(_ik.pq.invert().multiply(_ik.q.multiply(_ik.wq))); bone.updateMatrixWorld(true);
}
function ikArm(arm, fore, hand, target, pole) {
  arm.getWorldPosition(_ik.S); fore.getWorldPosition(_ik.E); hand.getWorldPosition(_ik.H);
  const a = _ik.S.distanceTo(_ik.E), b = _ik.E.distanceTo(_ik.H);
  _ik.d.copy(target).sub(_ik.S); const d = Math.min(_ik.d.length(), a + b - 0.002); _ik.d.normalize();
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  const pp = pole.clone().addScaledVector(_ik.d, -pole.dot(_ik.d)).normalize();
  const elbow = _ik.S.clone().addScaledVector(_ik.d, x).addScaledVector(pp, h);
  ikAim(arm, fore, elbow);
  ikAim(fore, hand, _ik.T.copy(_ik.S).addScaledVector(_ik.d, d));
}
// measured from each car's own model: where the driver's hips sit (y, z) and the middle of its steering wheel
// measured from each car's own model (tools: rs7/seats.mjs casts rays through it): his hips just above the seat
// cushion, in front of the backrest, and the middle of its steering wheel. Polo, Corolla and Kombi go by the Golf's
// proportions until their cabins measure cleanly.
const SEAT_FIT = {
  "v-golf": { floor: 0.4, y: 0.77, z: -0.14, wheel: [-0.36, 1.09, 0.35] }, "v-jetta": { floor: 0.35, y: 0.76, z: 0.03, wheel: [-0.36, 1.08, 0.52] },
  "v-citi": { floor: 0.42, y: 0.72, z: -0.15, wheel: [-0.36, 1.04, 0.6] }, "v-bakkie": { floor: 0.38, y: 0.74, z: 0, wheel: [-0.45, 1.06, 0.6] },
  "v-quantum": { floor: 0.64, y: 1.33, z: 1.6, wheel: [-0.37, 1.65, 2.2] }, "v-bus": { floor: 0.96, y: 1.28, z: 3.76, wheel: [-0.65, 1.6, 4.45] },
  // these three didn't measure cleanly: each takes the measured car most like it (Polo from the Golf, Corolla from the
  // Jetta, Kombi from the Quantum), scaled to its own length and height
  "v-polo": { floor: 0.43, y: 0.83, z: -0.13, wheel: [-0.39, 1.17, 0.36] }, "v-corolla": { floor: 0.35, y: 0.77, z: -0.02, wheel: [-0.34, 1.09, 0.47] },
  "v-kombi": { floor: 0.59, y: 1.22, z: 1.39, wheel: [-0.38, 1.52, 1.92] },
};
// the other remade cars, until each is measured: the Golf's seat and wheel, in proportion to the car's own cabin
function seatFit(c) {
  if (SEAT_FIT[c.kind.m]) return SEAT_FIT[c.kind.m];
  if (!OPEN_CARS.has(c.kind.m) || !c.cab || !c.cab.D) return {};
  // measured back from the nose: vans and buses sit their driver right up front, over the front axle
  const D = c.cab.D, half = c.kind.len / 2, back = { "v-quantum": 1.45, "v-kombi": 1.3, "v-bus": 1.6, "v-bakkie": 2.05 }[c.kind.m] || 2.37, z = half - back;
  return (SEAT_FIT[c.kind.m] = { y: D.seatTop - 0.015, z, wheel: [D.seatX, D.floorY + 0.65, z + 0.58] });
}
function kodaAtWheel() {
  const m = koda && koda.model; if (!m) return;
  if (!m.userData.drv) { const f = re => { let r = null; m.traverse(o => { if (!r && o.isBone && re.test(o.name)) r = o; }); return r; };
    m.userData.drv = { hips: f(/mixamorig:?Hips$/), LL: ["UpLeg", "Leg", "Foot"].map(p => f(new RegExp("mixamorig:?Left" + p + "$"))), RL: ["UpLeg", "Leg", "Foot"].map(p => f(new RegExp("mixamorig:?Right" + p + "$"))), head: f(/mixamorig:?Head$/), L: ["Arm", "ForeArm", "Hand"].map(p => f(new RegExp("mixamorig:?Left" + p + "$"))), R: ["Arm", "ForeArm", "Hand"].map(p => f(new RegExp("mixamorig:?Right" + p + "$"))) }; }
  const B = m.userData.drv, c = driving, inCar = c && !c.kind.ride && c.cab && c.cab.D;
  if (B.head) { const s = inCar && cam.view === 4 ? 0.001 : 1; if (B.head.scale.x !== s) B.head.scale.setScalar(s); }   // from his own eyes, no head in the way
  if (!inCar) { m.rotation.z = m.rotation.z || 0; return; }
  koda.root.visible = true;   // seen from outside or from his own seat: he's there
  // he turns, leans and rides with the car itself (its heading eases after the stick), so he stays in his seat
  koda.root.rotation.y = c.yaw; koda.root.position.x = c.g.position.x; koda.root.position.z = c.g.position.z;
  m.rotation.x = c.pitch || 0; m.rotation.z = c.roll || 0;
  m.updateMatrixWorld(true); c.body.updateMatrixWorld(true);
  // once settled in, his arms and legs hold the pose: the same hold on the wheel every frame, never a flutter
  const limbs = [].concat(B.L || [], B.R || [], B.LL || [], B.RL || []).filter(Boolean);
  if (B.hold && B.hold.car === c && B.hold.n > 8) { for (let i = 0; i < limbs.length; i++) limbs[i].quaternion.copy(B.hold.q[i]); m.updateMatrixWorld(true);
    const F2 = seatFit(c), D2 = c.cab.D, hp = B.hips && B.hips.getWorldPosition(new THREE.Vector3()), want = c.body.localToWorld(new THREE.Vector3(D2.seatX, F2.y ?? D2.seatTop + 0.02, F2.z ?? D2.eyeZ - 0.12));
    if (hp) { const dx = want.x - hp.x, dz = want.z - hp.z, cy = Math.cos(-koda.root.rotation.y), sy = Math.sin(-koda.root.rotation.y); m.position.x += dx * cy + dz * sy; m.position.z += -dx * sy + dz * cy; m.position.y += want.y - hp.y; }
    if (cam.view === 4 && B.head) { const dir = camera.getWorldDirection(new THREE.Vector3()), eye = B.head.getWorldPosition(new THREE.Vector3()); eye.addScaledVector(new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw)), 0.1).y += 0.06; camera.position.copy(eye); camera.lookAt(eye.clone().add(dir)); }
    return; }
  if (!B.hold || B.hold.car !== c) B.hold = { car: c, n: 0, q: [] };
  // sat on the seat cushion, measured for this car: his hips on it, thighs along it, feet down on the pedals
  const D = c.cab.D, fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(c.g.quaternion), side = new THREE.Vector3(1, 0, 0).applyQuaternion(c.g.quaternion);
  if (B.hips && D) {
    const F = seatFit(c), want = c.body.localToWorld(new THREE.Vector3(D.seatX, F.y ?? D.seatTop + 0.02, F.z ?? D.eyeZ - 0.12)), hp = B.hips.getWorldPosition(new THREE.Vector3());
    { const dx = want.x - hp.x, dz = want.z - hp.z, cy = Math.cos(-koda.root.rotation.y), sy = Math.sin(-koda.root.rotation.y);
      m.position.x += dx * cy + dz * sy; m.position.z += -dx * sy + dz * cy; m.position.y += want.y - hp.y; m.updateMatrixWorld(true); }
    const hips = B.hips.getWorldPosition(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0);
    for (const [leg, sd] of [[B.LL, 1], [B.RL, -1]]) {
      if (!leg || leg.some(x => !x)) continue;
      const hipJ = leg[0].getWorldPosition(new THREE.Vector3());
      const foot = hipJ.clone().addScaledVector(fwd, 0.78).addScaledVector(side, sd * 0.05);
      foot.y = c.body.localToWorld(new THREE.Vector3(0, (F.floor ?? D.floorY) + 0.08, 0)).y;   // on the footwell floor as measured
      ikArm(leg[0], leg[1], leg[2], foot, up.clone().add(fwd));
    }
  }
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(c.g.quaternion), down = new THREE.Vector3(0, -1, 0);
  // the wheel: the cabin's own grip points, or (in the cars Meshy made whole) in front of the driver's seat
  if (!c.cab.grips) { const G = c.cab.G, F = seatFit(c), w = F.wheel || (G && G.wheelAt ? G.wheelAt : [D.seatX, D.eyeY - 0.3, D.eyeZ + 0.42]);
    c.cab.grips = [-1, 1].map(sd => { const o = new THREE.Object3D(); o.position.set(w[0] - Math.sign(w[0] || 1) * 0.06 + sd * 0.15, w[1] + 0.1, w[2] - 0.06); o.userData.side = sd; c.body.add(o); return o; }); }
  for (const H of c.cab.grips) {
    const t = H.getWorldPosition(new THREE.Vector3()), s = H.userData.side, arm = s < 0 ? B.R : B.L;   // facing ahead, the car's +x is his left
    if (!arm || arm.some(x => !x)) continue;
    ikArm(arm[0], arm[1], arm[2], t, down.clone().multiplyScalar(1).addScaledVector(right, s * 0.6));
  }
  B.hold.n++; B.hold.q = limbs.map(b => b.quaternion.clone());
  // first person is from his own eyes: just in front of where his head is, looking where the camera looks
  if (cam.view === 4 && B.head) {
    const dir = camera.getWorldDirection(new THREE.Vector3()), eye = B.head.getWorldPosition(new THREE.Vector3());
    eye.addScaledVector(fwd, 0.1).y += 0.06;
    camera.position.copy(eye); camera.lookAt(eye.clone().add(dir));
  }
}

/* ---------- lamps ----------
   After dark every remade car's own painted lamps glow (white ahead, red behind, brighter when it brakes). The car
   you drive also throws real light down the road ahead. */
let HEADLAMP = null;
function lampsTick() {
  const night = typeof DAY !== "undefined" ? clamp((0.5 - DAY.light) * 4, 0, 1) : 0;
  for (const c of TRAFFIC.concat(PARKED_CARS, driving ? [driving] : [])) {
    const shell = c.body && c.body.children[0], U = shell && shell.userData.lampU; if (!U) continue;
    if (!c.lampRel) { let mesh = null; shell.traverse(o => { if (!mesh && o.isMesh) mesh = o; }); if (!mesh) continue;
      c.body.updateMatrixWorld(true); U.uRel.value.copy(c.body.matrixWorld).invert().multiply(mesh.matrixWorld); c.lampRel = true;
      // its size in its own frame: how high the lamps sit and how far out to the sides
      const bx = new THREE.Box3().setFromObject(shell).applyMatrix4(new THREE.Matrix4().copy(c.body.matrixWorld).invert()); U.uH.value = bx.max.y; U.uY0.value = bx.min.y; U.uW.value = Math.max(0.4, (bx.max.x - bx.min.x) / 2); U.uHalf.value = Math.max(bx.max.z, 0.5); }
    const parked = PARKED_CARS.includes(c) && c !== driving;
    U.uOn.value = parked ? 0 : night; U.uBrake.value = !parked && (c.acc || 0) < -2.5 ? 1 : 0;
  }
  if (phone) return;
  if (!HEADLAMP) { HEADLAMP = new THREE.SpotLight(0xfff1d6, 0, 70, 0.55, 0.5, 1.2); HEADLAMP.castShadow = false; scene.add(HEADLAMP); scene.add(HEADLAMP.target); }
  const d = driving && !driving.kind.ride ? driving : null;
  HEADLAMP.intensity = d ? night * 60 : 0;
  if (d) { const f = new THREE.Vector3(Math.sin(d.yaw), 0, Math.cos(d.yaw)), p = d.g.position, L = d.kind.len / 2;
    HEADLAMP.position.set(p.x + f.x * L, p.y + 0.8, p.z + f.z * L); HEADLAMP.target.position.set(p.x + f.x * (L + 25), p.y - 1.5, p.z + f.z * (L + 25)); }
}

/* ---------- ads: billboards and bus shelters carry Feelz Machine ads, as in Feelz Run ----------
   A billboard's two faces are tri-vision boards: the slats turn one after another to the next ad.
   A bus shelter's end panel is a lit poster box, outside and in. Every board starts on its own ad,
   worked out from where it stands, so a street of them never flips in step. One shared material
   per kind does all of it in the shader, so a city full of boards costs next to nothing. */
const ADS = [
  { label: "", big: "FEELZ MACHINE", small: "MUSIC FROM INDEPENDENT ARTISTS", logo: true },
  { label: "ARTISTS", big: "0% COMMISSION", small: "UPLOAD YOUR MUSIC AT FEELZMACHINE.COM" },
  { label: "LISTENERS", big: "STREAM G.I.L.L.", small: "BIG FEELZ, THE FULL ALBUM AT FEELZMACHINE.COM" },
  { label: "FEELZ GAMES", big: "PLAY FEELZ RUN", small: "FREE AT FEELZMACHINE.COM" }
];
const adLogo = new Image(); adLogo.src = "../run/assets/feelz-machine-logo.png";
function paintAd(g, X, Y, W, H, ad, i, tall) {
  const bg = g.createLinearGradient(0, Y, 0, Y + H);
  bg.addColorStop(0, i === 1 ? "#1d1606" : i === 3 ? "#0f1420" : "#15171b"); bg.addColorStop(1, "#08090b");
  g.fillStyle = bg; g.fillRect(X, Y, W, H);
  g.strokeStyle = "#c79a4d"; g.lineWidth = Math.max(4, W * 0.008); g.strokeRect(X + 8, Y + 8, W - 16, H - 16);
  const room = W * 0.84, x = X + W / 2;
  const fit = (text, weight, size, family) => {
    let fs = size; g.font = `${weight} ${fs}px ${family}`;
    while (fs > 6 && g.measureText(text).width > room) { fs -= 1; g.font = `${weight} ${fs}px ${family}`; }
    return fs;
  };
  const BIG = "Impact, 'Arial Narrow', 'Arial Black', sans-serif", SMALL = "Inter, Arial, sans-serif";
  let top = Y;
  if (ad.logo && adLogo.complete && adLogo.naturalWidth) {
    const sz = H * (tall ? 0.3 : 0.42);
    g.drawImage(adLogo, x - sz / 2, Y + H * (tall ? 0.14 : 0.08), sz, sz);
    top = Y + H * (tall ? 0.32 : 0.25);
  }
  g.textBaseline = "middle"; g.textAlign = "center";
  const labelSize = ad.label ? fit(ad.label, 800, H * (tall ? 0.08 : 0.15), BIG) : 0;
  const bigSize = fit(ad.big, 900, H * (tall ? 0.2 : ad.logo ? 0.26 : 0.36), BIG);
  const small = tall ? ad.small.replace(" AT ", "\n") : ad.small, lines = small.split("\n");
  const smallSize = Math.min(...lines.map(l => fit(l, 700, H * (tall ? 0.06 : 0.12), SMALL)));
  const total = labelSize + bigSize + smallSize * lines.length * 1.25;
  let y = top + (Y + H - top) / 2 - total / 2;
  if (ad.label) { g.font = `800 ${labelSize}px ${BIG}`; g.fillStyle = "#f1ca78"; g.fillText(ad.label, x, y + labelSize / 2); y += labelSize; }
  g.font = `900 ${bigSize}px ${BIG}`;
  const gold = g.createLinearGradient(0, y, 0, y + bigSize);
  gold.addColorStop(0, "#fff3c8"); gold.addColorStop(0.5, "#f5b942"); gold.addColorStop(1, "#b8741a");
  g.fillStyle = i === 0 ? "#ffffff" : gold; g.fillText(ad.big, x, y + bigSize / 2); y += bigSize;
  g.font = `700 ${smallSize}px ${SMALL}`; g.fillStyle = "#d8d4cc";
  for (const l of lines) { g.fillText(l, x, y + smallSize * 0.7); y += smallSize * 1.25; }
}
// All the ads stacked in one picture; the shader picks the one it wants.
function adAtlas(W, H, tall) {
  const c = document.createElement("canvas"); c.width = W; c.height = H * ADS.length;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(phone ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
  const paint = () => { const g = c.getContext("2d"); ADS.forEach((ad, i) => paintAd(g, 0, i * H, W, H, ad, i, tall)); tex.needsUpdate = true; };
  paint(); adLogo.addEventListener("load", paint);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  return tex;
}
const ADS_U = { uTime: { value: 0 } };
function adMaterial(tex, slats, hold) {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { atlas: { value: null }, N: { value: ADS.length }, S: { value: slats }, HOLD: { value: hold }, glow: { value: 1.25 } }]),
    vertexShader: `
      varying vec2 vUv; varying float vSeed;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 o = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vSeed = fract(sin(dot(floor(o.xz * 0.5), vec2(12.9898, 78.233))) * 43758.5453);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D atlas; uniform float uTime, N, S, HOLD, glow;
      varying vec2 vUv; varying float vSeed;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float FLIP = 0.55, STAG = 0.05, cyc = HOLD + FLIP + STAG * S;
        float t = uTime + vSeed * cyc * N;
        float idx = mod(floor(t / cyc), N), nxt = mod(idx + 1.0, N), lt = mod(t, cyc);
        float si = floor(vUv.x * S), p = clamp((lt - HOLD - si * STAG) / FLIP, 0.0, 1.0);
        float c = cos(p * PI), k = c >= 0.0 ? idx : nxt, sc = max(abs(c), 0.001);
        float gx = (fract(vUv.x * S) - 0.5) / sc + 0.5;
        vec3 col = vec3(0.015);
        if (gx >= 0.0 && gx <= 1.0) {
          vec2 auv = vec2((si + gx) / S, (N - k - 1.0 + clamp(vUv.y, 0.004, 0.996)) / N);
          col = texture2D(atlas, auv).rgb * (1.0 - 0.55 * (1.0 - sc));
        }
        // lit from below, as in Feelz Run
        col += vec3(0.95, 0.79, 0.47) * 0.06 * (1.0 - vUv.y);
        gl_FragColor = vec4(col * glow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
}
let boardMat = null, posterMat = null;
function adMats() {
  if (boardMat) return;
  boardMat = adMaterial(null, phone ? 8 : 14, 4.2); boardMat.uniforms.atlas.value = adAtlas(1024, 466, false); boardMat.uniforms.uTime = ADS_U.uTime;
  posterMat = adMaterial(null, 1, 6.5); posterMat.uniforms.atlas.value = adAtlas(512, 624, true); posterMat.uniforms.uTime = ADS_U.uTime;
}
// Where the faces are on each model, in the model's own units (measured off the models).
const AD_FACES = {
  billboard: [
    { w: 0.78, h: 0.355, x: 0, y: 0.1025, z: -0.1245, ry: Math.PI, mat: "board" },
    { w: 0.78, h: 0.355, x: 0, y: 0.1025, z: 0.1145, ry: 0, mat: "board" }
  ],
  busstop: [
    { w: 0.64, h: 0.78, x: -0.873, y: -0.01, z: 0.015, ry: -Math.PI / 2, mat: "poster" },
    { w: 0.64, h: 0.78, x: -0.827, y: -0.01, z: 0.015, ry: Math.PI / 2, mat: "poster" }
  ]
};
// Called once on each model as it loads, so every copy of it carries the ads.
function dressAds(name, root) {
  const faces = AD_FACES[name]; if (!faces || root.userData.ads) return;
  adMats(); root.userData.ads = true;
  for (const f of faces) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(f.w, f.h), f.mat === "board" ? boardMat : posterMat);
    m.position.set(f.x, f.y, f.z); m.rotation.y = f.ry; m.userData.ad = true;
    root.add(m);
  }
}
function adsTick() { ADS_U.uTime.value = performance.now() / 1000; }
window.GILL_ADS = { ADS, AD_FACES, get boardMat() { return boardMat; } };

/* ---------- Koda's style: gear the player puts on him ----------
   Everyone plays Koda; what makes him theirs is what he wears. Each piece is a model fitted to
   his own head or back from where his skin actually sits, and hangs off that bone, so it moves
   with him. Every piece comes in any colour and four finishes, so no two Kodas look the same.
   The jetpack is earned: every mission done and every prayer point lit. Kept with the save, and
   friends in the same room see what you wear (and see you fly). */
const GEAR = {
  cap:        { name: "Cap",        bone: "Head",   region: ["Head"], slot: "top" },
  headphones: { name: "Headphones", bone: "Head",   region: ["Head"], slot: "top" },
  shades:     { name: "Shades",     bone: "Head",   region: ["Head"] },
  scarf:      { name: "Scarf",      bone: "Spine2", region: ["Neck", "Spine2"], all: true },
  chain:      { name: "Chain",      bone: "Spine2", region: ["Spine1", "Spine2"], metal: true },
  backpack:   { name: "Backpack",   bone: "Spine2", region: ["Spine1", "Spine2"] },
  jetpack:    { name: "Jetpack",    bone: "Spine2", region: ["Spine1", "Spine2"], earned: true },
  // A pair: the model holds both, one goes on each side.
  wristbands: { name: "Wristbands", bone: "ForeArm", region: ["ForeArm"], toward: "Hand", pair: true, slot: "wrist" },
  kneepads:   { name: "Kneepads",   bone: "Leg",     region: ["Leg"],     toward: "Foot", pair: true },
  // Made here rather than modelled: simple shapes that take any colour cleanly.
  beanie:     { name: "Beanie",     bone: "Head",    region: ["Head"], slot: "top", proc: true },
  bucket:     { name: "Bucket hat", bone: "Head",    region: ["Head"], slot: "top", proc: true },
  headband:   { name: "Headband",   bone: "Head",    region: ["Head"], proc: true },
  specs:      { name: "Round specs", bone: "Head",   region: ["Head"], slot: "eyes", proc: true },
  watch:      { name: "Watch",      bone: "ForeArm", region: ["ForeArm"], toward: "Hand", pair: true, sides: ["Left"], slot: "wrist", proc: true },
  beads:      { name: "Beads",      bone: "ForeArm", region: ["ForeArm"], toward: "Hand", pair: true, sides: ["Right"], proc: true },
  earrings:   { name: "Earrings",   bone: "Head",    region: ["Head"], proc: true, metal: true }
};
GEAR.shades.slot = "eyes";
const GEAR_COLOURS = [
  "#ffffff", "#e9e4da", "#b9bcc2", "#6b6f78", "#2b2d33", "#111111",
  "#f2b544", "#ffd84d", "#ff9f1c", "#ff6b35", "#ff3b30", "#c1121f",
  "#ff5d8f", "#ff9ad5", "#d58cff", "#8b5cf6", "#5b2a86", "#3a0ca3",
  "#1d4ed8", "#3b82f6", "#38bdf8", "#22d3ee", "#14b8a6", "#0f766e",
  "#7fe39a", "#22c55e", "#4d7c0f", "#a3e635", "#8d6e4f", "#5c3d2e"
];
const GEAR_METALS = ["#f5c04a", "#ffe08a", "#d9dde3", "#e8a08a", "#7a7f88", "#2a2a2e", "#bfe9ff"];
const GEAR_FINISH = { matte: "Matte", gloss: "Gloss", metal: "Metal", glow: "Glow" };
// "#rrggbb" or "#rrggbb|finish"
const gearParse = v => { if (!v) return null; const [c, f] = String(v).split("|"); return { c, f: GEAR_FINISH[f] ? f : "gloss" }; };

/* Tinting: light, unsaturated parts of a texture take the colour (keeping the texture's shading);
   dark parts, straps and soles stay as they are. "all" retints everything by its brightness,
   for metal. Hue turns the saturated parts round the colour wheel (cars). One shader for all. */
function tintMaterial(mat, { tint = "#ffffff", amt = 1, all = false, hue = 0, glow = 0, lo = 0.25, hi = 0.6, under = 0, floor = null, glass = null } = {}) {
  const m = mat.clone();
  const u = { uTint: { value: new THREE.Color(tint) }, uAmt: { value: amt }, uAll: { value: all ? 1 : 0 }, uHue: { value: hue }, uGlow: { value: glow }, uLo: { value: lo }, uHi: { value: hi }, uUnder: { value: under }, uFloor: { value: floor === null ? -1e9 : floor }, uInside: { value: 0 }, uGM: { value: new THREE.Matrix4() }, uGD1: { value: new THREE.Vector4() }, uGD2: { value: new THREE.Vector4() }, uGlass: { value: new THREE.Vector3(glass ? glass[0] : 0, glass ? glass[1] : 0, glass ? (glass[1] - glass[0]) * 0.08 : 0) } };
  if (glass) { m.transparent = true; m.depthWrite = true; }
  m.userData.tint = u;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = "varying float vTintY; varying vec3 vGB; uniform mat4 uGM;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvTintY = position.y; vGB = (uGM * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = "uniform vec3 uTint; uniform float uAmt, uAll, uHue, uGlow, uLo, uHi, uUnder, uFloor; uniform vec3 uGlass; uniform float uInside; uniform vec4 uGD1, uGD2;\nvarying float vTintY; varying vec3 vGB;\n" + sh.fragmentShader
      .replace("#include <map_fragment>", `#include <map_fragment>
        float tL = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float tMx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), tMn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float tSat = (tMx - tMn) / max(tMx, 0.001);
        if (uHue != 0.0) {   // turn the saturated colours round the wheel
          vec3 yiq = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * diffuseColor.rgb;
          float h = atan(yiq.z, yiq.y) + uHue, ch = length(yiq.yz);
          vec3 rot = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * vec3(yiq.x, ch * cos(h), ch * sin(h));
          diffuseColor.rgb = mix(diffuseColor.rgb, max(rot, 0.0), smoothstep(0.2, 0.45, tSat));
        }
        float tW = uAll > 0.5 ? 1.0 : smoothstep(uLo, uHi, tL) * (1.0 - smoothstep(0.18, 0.4, tSat));
        float tLow = 1.0 - step(uFloor, vTintY);   // cars: the thrusters below the body keep their own look
        tW *= 1.0 - tLow;
        vec3 tC = uAll > 0.5 ? uTint * (0.25 + 1.1 * tL) : uTint * (0.3 + 0.85 * tL);
        diffuseColor.rgb = mix(diffuseColor.rgb, tC, tW * uAmt);
        float gW = 0.0;
        if (uGlass.y > uGlass.x) {   // cars: the dark panes in the window band are glass you can see through
          gW = (1.0 - smoothstep(0.14, 0.26, tL)) * (1.0 - smoothstep(0.22, 0.4, tSat)) * smoothstep(uGlass.x, uGlass.x + uGlass.z, vTintY) * (1.0 - smoothstep(uGlass.y - uGlass.z, uGlass.y, vTintY));
          gW = smoothstep(0.3, 0.6, gW);   // a pane is glass or it isn't: no half-clear patches
          if (uGD2.z > 0.5) {
            // where the windows are, measured on the car itself: the windscreen, the side windows and the back
            // window are glass all over, whatever the paint picture shows there, with a frame of pillar round each
            float belt = uGD1.x, roof = uGD1.y, wsZ = uGD1.z, wsLow = uGD1.w, backZ = uGD2.x, hw = uGD2.y;
            float band = smoothstep(belt + 0.03, belt + 0.07, vGB.y) * (1.0 - smoothstep(roof - 0.22, roof - 0.16, vGB.y));   // stops well short of the roof, so its edges and rails stay solid
            float ax = abs(vGB.x);
            float front = step(wsZ - 0.25, vGB.z) * step(vGB.z, wsLow + 0.15) * (1.0 - smoothstep(hw - 0.2, hw - 0.12, ax));
            float side = smoothstep(hw - 0.3, hw - 0.22, ax) * step(backZ + 0.3, vGB.z) * step(vGB.z, wsZ - 0.18);
            float rear = step(vGB.z, backZ + 0.2) * (1.0 - smoothstep(hw - 0.2, hw - 0.12, ax));
            gW = band * max(front, max(side, rear));
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.03, 0.04), gW);
          diffuseColor.a *= 1.0 - 0.65 * gW;
          // sitting inside: the shell right round you (pillars, door tops, roof edge) is dark trim, not paint;
          // the bonnet out past the windscreen keeps its colour
          if (!gl_FrontFacing || (uInside > 0.5 && length(vViewPosition) < 1.3)) { diffuseColor.rgb = mix(vec3(0.075, 0.07, 0.085), diffuseColor.rgb, gW); }
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.12, gW);   // glass is smooth: a soft sheen of sky, not mirror streaks`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
        material.clearcoat *= 1.0 - gW;   // the paint's clear coat stops at the glass
        #endif`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        #ifndef FLAT_SHADED
        normal = normalize(mix(normal, normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), gW));   // glass is flat: none of the bodywork's dents and creases
        #endif
        if (uUnder > 0.0) {   // cars: whatever faces the road (wheel arches, the underside) is black
          float uY = normalize((vec4(normal, 0.0) * viewMatrix).xyz).y;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025), uUnder * (1.0 - smoothstep(-0.45, -0.1, uY)) * (1.0 - smoothstep(0.35, 0.6, tSat)));
        }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += uTint * tW * uGlow;
        totalEmissiveRadiance += vec3(0.25, 0.85, 1.0) * tLow * smoothstep(0.45, 0.8, tL) * 0.55;`);
  };
  m.customProgramCacheKey = () => "gill-tint";
  return m;
}
function finishMaterial(mat, f) {
  if (!mat.isMeshStandardMaterial) return;
  if (f === "matte") { mat.roughness = 1; mat.metalness = 0; }
  if (f === "gloss") { mat.roughness = 0.45; mat.metalness = 0.05; }
  if (f === "metal") { mat.roughness = 0.3; mat.metalness = 1; mat.roughnessMap = null; }
  if (f === "glow") { mat.roughness = 0.5; mat.metalness = 0.1; mat.userData.tint.uGlow.value = 0.9; }
}

const gearSrc = {};
const gearModel = k => gearSrc[k] || (gearSrc[k] = GEAR[k] && GEAR[k].proc ? Promise.resolve(procGear(k)) : loadGLB("models/gear/" + k + ".glb").then(g => g.scene).catch(() => null));
// The pieces built from shapes. Sizes are rough: each is fitted to his head or wrist when worn.
function procGear(k) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const hard = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.1 });
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
  if (k === "beanie") {
    add(new THREE.SphereGeometry(0.5, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), cloth).scale.set(1.08, 1.6, 1.34);
    add(new THREE.TorusGeometry(0.5, 0.075, 10, 32), cloth, 0, 0.03, 0, Math.PI / 2).scale.set(1, 1.08, 1);
    add(new THREE.SphereGeometry(0.11, 12, 8), cloth, 0, 0.82, 0);
  }
  if (k === "bucket") {
    add(new THREE.CylinderGeometry(0.4, 0.5, 0.4, 32, 1, true), cloth, 0, 0.2, 0);
    add(new THREE.CircleGeometry(0.4, 32), cloth, 0, 0.4, 0, -Math.PI / 2);
    add(new THREE.CylinderGeometry(0.5, 0.78, 0.16, 32, 1, true), cloth, 0, -0.06, 0);
    for (const m of g.children) m.material = cloth.clone(), m.material.side = THREE.DoubleSide;
  }
  if (k === "headband") add(new THREE.TorusGeometry(0.5, 0.04, 8, 36), cloth, 0, 0, 0, Math.PI / 2).scale.set(1, 1.12, 2.4);
  if (k === "specs") {
    for (const sd of [-1, 1]) {
      add(new THREE.TorusGeometry(0.2, 0.02, 8, 28), hard, sd * 0.25, 0, 0);
      const lens = add(new THREE.CircleGeometry(0.19, 24), new THREE.MeshStandardMaterial({ color: 0x9fc6e8, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.25, depthWrite: false }), sd * 0.25, 0, -0.005);
      lens.userData.keep = true;
      add(new THREE.BoxGeometry(0.03, 0.03, 0.8), hard, sd * 0.46, 0.02, -0.4);
    }
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 6), hard, 0, 0.05, 0, 0, 0, Math.PI / 2);
  }
  if (k === "watch") {
    add(new THREE.TorusGeometry(0.5, 0.09, 8, 32), cloth, 0, 0, 0, Math.PI / 2).scale.set(1, 1, 2.2);
    add(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 24), hard, 0, 0, 0.56, Math.PI / 2);
    const face = add(new THREE.CircleGeometry(0.17, 24), new THREE.MeshStandardMaterial({ color: 0x101418, roughness: 0.2, metalness: 0.5 }), 0, 0, 0.625);
    face.userData.keep = true;
  }
  if (k === "beads") {
    const n = 16;
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; add(new THREE.SphereGeometry(0.11, 10, 8), cloth, Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5); }
  }
  if (k === "earrings") {
    for (const sd of [-1, 1]) add(new THREE.TorusGeometry(0.09, 0.018, 8, 20), hard, sd * 0.5, 0, 0, 0, Math.PI / 2);
  }
  return g;
}

// Where his skin sits around a set of bones, in the space the skeleton was bound in.
function boneRegion(actor, names) {
  const box = new THREE.Box3(), v = new THREE.Vector3(), want = new Set(names);
  actor.root.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const sk = o.skeleton, idx = new Set(sk.bones.map((b, i) => want.has(boneKey(b.name)) ? i : -1).filter(i => i >= 0));
    if (!idx.size) return;
    const P = o.geometry.attributes.position, SI = o.geometry.attributes.skinIndex, SW = o.geometry.attributes.skinWeight;
    for (let i = 0; i < P.count; i++) {
      let best = -1, bw = 0;
      for (let j = 0; j < 4; j++) { const w = SW.getComponent(i, j); if (w > bw) { bw = w; best = SI.getComponent(i, j); } }
      if (!idx.has(best)) continue;
      v.fromBufferAttribute(P, i).applyMatrix4(o.bindMatrix); box.expandByPoint(v);
    }
  });
  return box.isEmpty() ? null : box;
}
// The bone itself and how to get from bind space into it.
function boneBind(actor, name) {
  let out = null;
  actor.root.traverse(o => { if (out || !o.isSkinnedMesh) return; const i = o.skeleton.bones.findIndex(b => boneKey(b.name) === name); if (i >= 0) out = { bone: o.skeleton.bones[i], inv: o.skeleton.boneInverses[i] }; });
  return out;
}
// Each piece's place, worked out from the region it sits on (bind space: up is +y, he faces +z).
const HEAD_FIT = { cap: 0.82, headphones: 0.74, shades: 0.78, beanie: 0.84, bucket: 0.82, headband: 0.84, specs: 0.8, earrings: 0.8 };
function gearPlace(kind, R, M) {
  const r = R.getSize(new THREE.Vector3()), c = R.getCenter(new THREE.Vector3()), m = M.getSize(new THREE.Vector3());
  let s = 1, rx = 0, ry = 0, x = c.x, y = c.y, z = c.z;
  if (kind === "cap") { s = r.x * 1.07 / m.x; y = R.max.y - m.y * s * 0.4; z = c.z + r.z * 0.1; }
  if (kind === "headphones") { s = r.x * 1.24 / m.x; y = R.max.y - m.y * s * 0.47; z = c.z - r.z * 0.04; }
  if (kind === "shades") { s = r.x * 1.06 / m.x; y = R.min.y + r.y * 0.5; z = R.max.z - m.z * s * 0.46; }
  if (kind === "scarf") { s = r.x * 0.62 / m.x; y = R.max.y - m.y * s * 0.42; z = c.z + r.z * 0.12; }
  if (kind === "chain") { s = r.x * 0.55 / m.x; rx = 0.95; y = R.max.y - r.y * 0.1; z = c.z + r.z * 0.12; }
  if (kind === "backpack") { s = r.x * 0.78 / m.x; ry = Math.PI; y = c.y - r.y * 0.04; z = R.min.z - m.z * s * 0.3; }
  if (kind === "jetpack") { s = r.x * 1.22 / m.x; y = c.y - r.y * 0.02; z = R.min.z - m.z * s * 0.32; }
  if (kind === "beanie") { s = r.x * 1.16 / m.x; y = R.min.y + r.y * 0.52 + m.y * s * 0.5; z = c.z + r.z * 0.02; }
  if (kind === "bucket") { s = r.x * 1.12 / (m.x * 0.64); y = R.max.y + r.y * 0.02 - m.y * s * 0.5; z = c.z - r.z * 0.02; }
  if (kind === "headband") { s = r.x * 1.07 / m.x; y = R.max.y - r.y * 0.4; z = c.z - r.z * 0.02; }
  if (kind === "specs") { s = r.x * 0.68 / m.x; y = R.min.y + r.y * 0.52; z = R.max.z - m.z * s * 0.5; }
  if (kind === "earrings") { s = r.x * 1.08 / m.x; y = R.min.y + r.y * 0.42; z = c.z + r.z * 0.02; }
  // His head's region takes in the hood round it, so head pieces measured off it came out a size
  // too big: brought down to fit his actual head, keeping each one where it sits.
  if (GEAR[kind] && GEAR[kind].bone === "Head") {
    const k = HEAD_FIT[kind] || 0.8, s0 = s; s *= k;
    if (kind === "cap" || kind === "headphones" || kind === "bucket") y -= m.y * (s0 - s) * 0.45;   // still sitting on top of his head
    if (kind === "shades" || kind === "specs") z -= m.z * (s0 - s) * 0.5;                          // still on his face
  }
  return { s, rx, ry, x, y, z };
}
// One of a pair: the triangles on one side of the model, as a model of its own.
function gearHalf(src, side) {
  src.updateMatrixWorld(true);
  const all = new THREE.Box3().setFromObject(src), mid = (all.min.x + all.max.x) / 2;
  const out = src.clone(true), v = new THREE.Vector3();
  const meshes = []; out.traverse(o => { if (o.isMesh) meshes.push(o); });
  out.updateMatrixWorld(true);
  for (const o of meshes) {
    const g = o.geometry, P = g.attributes.position, I = g.index, n = I ? I.count : P.count, keep = [];
    for (let t = 0; t + 2 < n; t += 3) {
      let x = 0;
      for (let k = 0; k < 3; k++) { v.fromBufferAttribute(P, I ? I.getX(t + k) : t + k).applyMatrix4(o.matrixWorld); x += v.x; }
      if ((x / 3 < mid) === (side < 0)) for (let k = 0; k < 3; k++) keep.push(I ? I.getX(t + k) : t + k);
    }
    const ng = g.clone(); ng.setIndex(keep); o.geometry = ng;
  }
  return out;
}
// A pair piece: fitted to the bone on each side, along the limb toward the next bone down.
function gearPair(actor, kind, src, g) {
  const def = GEAR[kind], holds = [];
  for (const [side, sd] of [[-1, "Left"], [1, "Right"]].filter(([, n]) => !def.sides || def.sides.includes(n))) {
    const bb = boneBind(actor, sd + def.bone), R = boneRegion(actor, def.region.map(n => sd + n)), T = boneRegion(actor, [sd + def.toward]);
    if (!bb || !R || !T) continue;
    // The knee pads in the model stand one face on and one side on: both knees get the face-on one.
    const half = def.proc ? src.clone(true) : gearHalf(src, kind === "kneepads" ? 1 : side);
    half.traverse(o => { if (o.isMesh && !o.userData.keep) { o.material = tintMaterial(o.material, { tint: g.c, all: kind === "kneepads" || !!def.proc, glow: 0 }); finishMaterial(o.material, g.f); o.castShadow = true; } });
    const M = new THREE.Box3().setFromObject(half), m = M.getSize(new THREE.Vector3()), mc = M.getCenter(new THREE.Vector3());
    const c = R.getCenter(new THREE.Vector3()), r = R.getSize(new THREE.Vector3());
    const dir = T.getCenter(new THREE.Vector3()).sub(c).normalize();   // down the limb
    const along = Math.abs(dir.x) * r.x + Math.abs(dir.y) * r.y + Math.abs(dir.z) * r.z;   // the limb's length
    const thick = Math.max(r.x * (1 - Math.abs(dir.x)), r.y * (1 - Math.abs(dir.y)), r.z * (1 - Math.abs(dir.z)));
    const inner = new THREE.Group(); half.position.copy(mc).multiplyScalar(-1); inner.add(half);
    if (kind === "wristbands" || def.proc) {
      // round the wrist, its hole along the arm
      inner.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      inner.scale.setScalar(thick * (kind === "wristbands" ? 1.55 : kind === "beads" ? 1.35 : 1.3) / Math.max(m.x, m.z));
      inner.position.copy(c).addScaledVector(dir, along * 0.42);
    } else {
      // on the front of the knee, at the top of the shin
      inner.scale.setScalar(thick * 1.05 / m.x);
      inner.position.copy(c).addScaledVector(dir, -along * 0.36);
      inner.position.z += thick * 0.32;
    }
    const hold = new THREE.Group(); hold.matrixAutoUpdate = false; hold.matrix.copy(bb.inv); hold.add(inner);
    hold.userData.kind = kind;
    bb.bone.add(hold); hold.updateMatrixWorld(true);
    holds.push(hold);
  }
  return holds;
}
async function gearPiece(actor, kind, val) {
  const src = await gearModel(kind), g = gearParse(val); if (!src || !g) return null;
  if (GEAR[kind].pair) return gearPair(actor, kind, src, g);
  const def = GEAR[kind], bb = boneBind(actor, def.bone), R = boneRegion(actor, def.region); if (!bb || !R) return null;
  const m = src.clone(true);
  m.traverse(o => { if (o.isMesh && !o.userData.keep) { o.material = tintMaterial(o.material, { tint: g.c, all: !!(def.metal || def.all || def.proc), glow: 0 }); finishMaterial(o.material, def.metal && g.f === "gloss" ? "metal" : g.f); o.castShadow = true; } });
  const M = new THREE.Box3().setFromObject(src), mc = M.getCenter(new THREE.Vector3());
  const p = gearPlace(kind, R, M);
  // model centred, turned, scaled, moved into place in bind space, then into the bone's own space
  const inner = new THREE.Group(); m.position.copy(mc).multiplyScalar(-1); inner.add(m);
  inner.rotation.set(p.rx, p.ry, 0); inner.scale.setScalar(p.s); inner.position.set(p.x, p.y, p.z);
  const hold = new THREE.Group(); hold.matrixAutoUpdate = false; hold.matrix.copy(bb.inv); hold.add(inner);
  hold.userData.kind = kind;
  if (kind === "jetpack") {   // two flames under the nozzles, sized by how hard it's pushing
    const box = new THREE.Box3().setFromObject(src), sz = box.getSize(new THREE.Vector3());
    hold.userData.flames = [-1, 1].map(sd => {
      const f = new THREE.Group();
      const outer = new THREE.Mesh(new THREE.ConeGeometry(sz.x * 0.11, sz.y * 0.5, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      const core = new THREE.Mesh(new THREE.ConeGeometry(sz.x * 0.055, sz.y * 0.32, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
      outer.rotation.x = core.rotation.x = Math.PI; outer.position.y = -sz.y * 0.25; core.position.y = -sz.y * 0.16;
      f.add(outer, core); f.position.set(mc.x + sd * sz.x * 0.3, box.min.y, mc.z); f.scale.setScalar(0.001);
      m.add(f); return f;
    });
  }
  bb.bone.add(hold); hold.updateMatrixWorld(true);
  return hold;
}
async function applyGear(actor, gear) {
  if (!actor) return;
  const token = (actor.gearToken = (actor.gearToken || 0) + 1);
  const made = [];
  const usedSlot = {};
  for (const kind in gear || {}) { if (!GEAR[kind] || !gear[kind]) continue; if (GEAR[kind].slot) { if (usedSlot[GEAR[kind].slot]) continue; usedSlot[GEAR[kind].slot] = true; } if (GEAR[kind].earned && actor === koda && !jetUnlocked()) continue; const h = await gearPiece(actor, kind, gear[kind]); if (Array.isArray(h)) made.push(...h); else if (h) made.push(h); }
  if (token !== actor.gearToken) { for (const h of made) h.parent && h.parent.remove(h); return; }   // a newer change won
  for (const o of actor.gearMeshes || []) if (o.parent) o.parent.remove(o);
  actor.gearMeshes = made;
}
const gearSig = () => JSON.stringify(save.gear || {});

/* ---------- the jetpack ---------- */
function jetProgress() {
  const all = (S.missions || []).length, done = (S.missions || []).filter((_, i) => save.best && save.best[i]).length;
  const sh = typeof shrines !== "undefined" ? shrines.length : 0, lit = sh ? shrines.filter(s => save.shrines && save.shrines[s.q.id]).length : 0;
  return { all, done, sh, lit };
}
function jetUnlocked() {
  if (canBuild || save.jetpack) return true;
  const p = jetProgress();
  if (save.finished && p.all && p.done >= p.all && p.sh && p.lit >= p.sh) { save.jetpack = true; writeSave(); toast("Every mission done, every prayer point lit. The jetpack is yours: Koda's style.", 5); return true; }
  return false;
}
const jet = { on: false, power: 0, fuel: 1 };
const wearingJet = () => !!(save.gear && save.gear.jetpack && jetUnlocked());
const jumpHeld = () => keys.has("Space") || !!pad.jumpHeld || !!input.jumpHeld;
// In the air with it on: hold jump to climb, let go to drift down slowly. Free roam only.
function jetAir(dt) {
  jet.on = false;
  if (!wearingJet() || !(mission && mission.def.free) || koda.riding || carDriving()) return;
  const h = koda.pos.y - groundAt(koda.pos.x, koda.pos.z);
  if (jumpHeld() && jet.fuel > 0 && h < 60) {
    jet.on = true; air.vy = Math.min(8, air.vy + 34 * dt); jet.fuel = Math.max(0, jet.fuel - dt / 9);
    air.speed = Math.max(air.speed, boost.on ? 16 : 10); air.t = Math.max(air.t || 0, 0.2);
  } else if (air.vy < -5) air.vy += (-5 - air.vy) * Math.min(1, dt * 3);   // hover-glide down
}
function jetFlames(actor, on, dt) {
  for (const h of actor.gearMeshes || []) for (const f of h.userData.flames || []) {
    const want = on ? 1 + Math.sin(performance.now() / 40 + f.position.x * 50) * 0.15 : 0.001;
    f.scale.setScalar(f.scale.x + (want - f.scale.x) * Math.min(1, dt * 14));
  }
}
function jetTick(dt) {
  if (!koda) return;
  if (!air || !jet.on) jet.on = false;
  if (!air) jet.fuel = Math.min(1, jet.fuel + dt / 3);
  jetFlames(koda, jet.on, dt);
  if (typeof coop !== "undefined") for (const [, o] of coop.others) if (o.a) jetFlames(o.a, !!o.jf, dt);
}
// A friend's gear and flame, from what they send.
function coopGear(o, m) {
  o.jf = m.jf || 0;
  if (!o.a || !m.gr || m.gr === o.gr) return;
  o.gr = m.gr; let g = {}; try { g = JSON.parse(m.gr); } catch (e) { return; }
  applyGear(o.a, g);
}

/* ---------- the style panel ---------- */
if ($("style")) (() => {
  let pick = "cap";
  const draw = () => {
    const gear = save.gear || {}, cur = gearParse(gear[pick]);
    $("styleGrid").innerHTML = Object.entries(GEAR).map(([k, v]) => {
      const locked = v.earned && !jetUnlocked();
      return `<button data-k="${k}" class="${gear[k] ? "on" : ""} ${k === pick ? "sel" : ""} ${locked ? "locked" : ""}"><img data-thumb="g:${k}" alt="" style="width:44px;height:44px;display:block;margin:0 auto 2px;object-fit:contain">${locked ? "🔒 " : ""}${v.name}</button>`;
    }).join("");
    if (typeof thumbFill === "function") setTimeout(() => thumbFill($("styleGrid")), 0);
    const def = GEAR[pick], locked = def.earned && !jetUnlocked();
    if (locked) {
      const p = jetProgress();
      $("styleColours").innerHTML = `<p class="style-lock">Earned, not bought. Finish every mission (${p.done}/${p.all || "?"}) and light every prayer point (${p.lit}/${p.sh || "?"}) to fly.</p>`;
      $("styleFinish").innerHTML = ""; return;
    }
    const list = def.metal ? GEAR_METALS.concat(GEAR_COLOURS) : GEAR_COLOURS;
    $("styleColours").innerHTML = list.map(c => `<button data-c="${c}" style="background:${c}" class="${cur && cur.c === c ? "on" : ""}" aria-label="colour ${c}"></button>`).join("")
      + `<label class="style-pick" title="Any colour"><input type="color" id="stylePick" value="${cur ? cur.c : "#ffffff"}"><span>+</span></label>`
      + `<button data-c="" class="off" aria-label="take it off">×</button>`;
    $("styleFinish").innerHTML = cur ? Object.entries(GEAR_FINISH).map(([f, n]) => `<button data-f="${f}" class="${cur.f === f ? "on" : ""}">${n}</button>`).join("") : "";
  };
  // One thing on top of his head at a time: a cap or headphones, never both inside each other.
  const set = (k, v) => {
    const g = Object.assign({}, save.gear || {}, { [k]: v || null });
    if (v && GEAR[k].slot) for (const o in GEAR) if (o !== k && GEAR[o].slot === GEAR[k].slot) g[o] = null;
    save.gear = g; writeSave(); applyGear(koda, save.gear); draw();
  };
  const firstColour = k => GEAR[k].metal ? GEAR_METALS[0] : GEAR_COLOURS[Math.floor(Math.random() * GEAR_COLOURS.length)];
  $("styleGrid").addEventListener("click", e => {
    const b = e.target.closest("button"), k = b && b.dataset.k; if (!k) return; const g = save.gear || {};
    if (GEAR[k].earned && !jetUnlocked()) { pick = k; draw(); return; }
    if (pick === k) set(k, g[k] ? null : firstColour(k)); else { pick = k; if (!g[k]) set(k, firstColour(k)); else draw(); }
  });
  $("styleColours").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b || b.dataset.c === undefined) return;
    const cur = gearParse((save.gear || {})[pick]); set(pick, b.dataset.c ? b.dataset.c + "|" + (cur ? cur.f : "gloss") : null);
  });
  $("styleColours").addEventListener("input", e => { if (e.target.id !== "stylePick") return; const cur = gearParse((save.gear || {})[pick]); save.gear = Object.assign({}, save.gear || {}, { [pick]: e.target.value + "|" + (cur ? cur.f : "gloss") }); writeSave(); clearTimeout(draw.t); draw.t = setTimeout(() => applyGear(koda, save.gear), 120); });
  $("styleColours").addEventListener("change", e => { if (e.target.id === "stylePick") draw(); });
  $("styleFinish").addEventListener("click", e => { const b = e.target.closest("button"), f = b && b.dataset.f; if (!f) return; const cur = gearParse((save.gear || {})[pick]); if (cur) set(pick, cur.c + "|" + f); });
  $("styleBtn").addEventListener("click", () => {
    $("style").classList.remove("hidden"); $("title").classList.add("hidden"); draw();
    // He stands up straight while you dress him, so every piece shows.
    if (koda) { input.sneak = false; koda.sinking = null; koda.play("idle", { fade: 0.25 }); }
    // a close look at him while you dress him
    if (koda) { const f = forward(koda); window.GILL_NOCAM = true; camera.position.set(koda.pos.x + f.x * 2.6 - f.y * 1.2, koda.pos.y + 1.4, koda.pos.z + f.y * 2.6 + f.x * 1.2); camera.lookAt(koda.pos.x, koda.pos.y + 1.0, koda.pos.z); }
  });
  $("styleDone").addEventListener("click", () => { $("style").classList.add("hidden"); if (state === "title") $("title").classList.remove("hidden"); window.GILL_NOCAM = false; if (koda) updateCamera(0, true); });
})();
window.GILL_GEAR = { GEAR, applyGear, jet, jetUnlocked, gearPiece, boneRegion, tintMaterial };

/* ---------- cutscenes ----------
   Short scenes played in the city itself, with the game's own people, cars and light, before the
   story card. Each scene is a few shots: what's in the frame, where the camera goes, and the lines
   that are said, shown as captions under widescreen bars. A tap, Space, Enter or A skips it.

     opening    the sky falls on Koda's street; everyone looks up. Then a hot, still day: Koda
                face down in the dust, gets up, the camera turning round him as he looks about.
     prayer     a prayer point lit: seen from his back, light runs out from him in a growing ring.
     skyway     the Quantums lift off the rank, and above them the skyway is full of traffic.
     emitters   the street together: people pushing blocks into place while others build.
     jetpack    night: Koda flies past Fifty Tower on his jetpack.
     neighbours friends round a table of food, eating and laughing.
     ending     sunset behind the yard, the Golf Mk1 in the driveway, quiet. */
const CINE = { on: false, t: 0, shots: [], i: 0, st: 0, done: null, made: [], actors: [], prev: null, hour: null, lines: [], lineI: -1, gear: null };
const cineEl = (() => {
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;inset:0;z-index:40;pointer-events:auto;display:none;";
  el.innerHTML = `<div id="cineFade" style="position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;transition:none"></div>
    <div style="position:absolute;left:0;right:0;top:0;height:11vh;background:#000"></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:11vh;background:#000"></div>
    <div id="cineLine" style="position:absolute;left:6vw;right:6vw;bottom:13vh;text-align:center;font:700 clamp(15px,2.3vw,22px)/1.35 Inter,Arial,sans-serif;color:#fff;text-shadow:0 2px 6px #000,0 0 2px #000"></div>
    <div style="position:absolute;right:max(14px,env(safe-area-inset-right));bottom:3.5vh;font:800 11px Inter,Arial,sans-serif;letter-spacing:.14em;color:rgba(255,255,255,.65)">TAP TO SKIP</div>`;
  document.body.appendChild(el);
  el.addEventListener("click", () => cineSkip());
  return el;
})();
const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function cineFade(a, col = "#fff") { const f = $("cineFade"); f.style.background = col; f.style.opacity = String(clamp(a, 0, 1)); }
function cineAdd(o) { scene.add(o); CINE.made.push(o); return o; }
async function cineFolk(n, x, z, rMin, rMax, seed = 1) {
  const r = rng(seed), out = [];
  await Promise.all(Array.from({ length: n }, (_, i) => makeActor("townsfolk/" + TOWNSFOLK[i % TOWNSFOLK.length] + ".glb", 1.65).then(a => {
    if (!a) return;
    const ang = r() * Math.PI * 2, d = rMin + r() * (rMax - rMin), s = freeSpot(x + Math.cos(ang) * d, z + Math.sin(ang) * d, 0.6);
    a.pos.set(s.x, groundAt(s.x, s.z), s.z); a.play("idle"); scene.add(a.root); CINE.actors.push(a); out.push(a);
  }).catch(() => null)));
  return out;
}
// Point the camera: from p, at q.
function shoot(p, q) { camera.position.copy(p); camera.lookAt(q); }
function setHour(h) { DAY.hour = h; updateDayNight(0); }

const CINES = {
  async opening(A) {
    const folk = await cineFolk(phone ? 5 : 9, A.x, A.z, 4, 13, 11);
    // The Veil comes down: bright shards falling out of a torn sky.
    const shardMat = new THREE.MeshBasicMaterial({ color: 0xd9b8ff, fog: false });
    const shards = Array.from({ length: phone ? 28 : 60 }, (_, i) => {
      const m = cineAdd(new THREE.Mesh(new THREE.BoxGeometry(0.25, 6 + Math.random() * 8, 0.25), shardMat));
      m.userData = { x: A.x + (Math.random() - 0.5) * 160, z: A.z + (Math.random() - 0.5) * 160, y0: 140 + Math.random() * 80, v: 25 + Math.random() * 25, d: Math.random() * 4 };
      m.rotation.z = 0.3; return m;
    });
    const glow = cineAdd(new THREE.PointLight(0xb07cff, 0, 200)); glow.position.set(A.x, 40, A.z);
    return [
      { d: 6.5, start() { setHour(17.5); for (const a of folk) { a.faceTo(A.x + (Math.random() - 0.5) * 6, A.z + (Math.random() - 0.5) * 6); a.play(Math.random() < 0.4 ? "hurt" : "idle"); } koda.face(Math.PI, 1); },
        tick(t, dt) {
          for (const s of shards) { const u = s.userData, tt = Math.max(0, t - u.d); s.position.set(u.x, Math.max(-20, u.y0 - u.v * tt), u.z); }
          glow.intensity = 3 + Math.sin(t * 9) * 1.5;
          scene.background.lerp(new THREE.Color(0x5a2a6e), Math.min(1, dt * 0.8)); scene.fog.color.copy(scene.background);
          // low among the people, tilting up as the sky comes down
          const a = 0.6 + t * 0.06;
          shoot(V3(A.x + Math.cos(a) * 7, groundAt(A.x, A.z) + 1.3, A.z + Math.sin(a) * 7), V3(A.x, groundAt(A.x, A.z) + 4 + ease(Math.min(1, t / 5)) * 30, A.z));
          if (t > 3.5) shake = Math.max(shake, 0.25);
          cineFade(t > 5.3 ? (t - 5.3) / 1.2 : 0);
        } },
      { d: 8.5, start() {
          for (const a of folk) a.root.visible = false; for (const s of shards) s.visible = false; glow.intensity = 0;
          setHour(13.2);
          koda.play("idle"); koda.root.rotation.x = -Math.PI / 2; koda.root.position.y = groundAt(A.x, A.z) + 0.25;
        },
        tick(t, dt) {
          cineFade(Math.max(0, 1 - t / 1.4));
          // face down in the dust; then up, slowly, looking round
          const up = ease(clamp((t - 2.2) / 1.6, 0, 1));
          koda.root.rotation.x = -Math.PI / 2 * (1 - up); koda.pos.y = groundAt(A.x, A.z); koda.root.position.y = koda.pos.y + 0.25 * (1 - up);
          if (t > 4) koda.face(Math.PI + Math.sin((t - 4) * 1.3) * 1.1, Math.min(1, dt * 3));
          const ang = Math.PI * 0.2 + ease(Math.min(1, t / 8.5)) * Math.PI * 1.25, rad = 4.6 - up * 0.8;
          shoot(V3(A.x + Math.sin(ang) * rad, koda.pos.y + 1.1 + up * 0.5, A.z + Math.cos(ang) * rad), V3(A.x, koda.pos.y + 0.5 + up * 0.9, A.z));
          // heat: the picture wavers a little
          camera.rotation.z += Math.sin(t * 2.3) * 0.004;
        } }
    ];
  },
  async prayer(A) {
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const ring = cineAdd(new THREE.Mesh(new THREE.RingGeometry(0.96, 1.04, 96), ringMat)); ring.rotation.x = -Math.PI / 2;
    // the beam: a soft-edged shaft of light that always turns to face the camera, brightest at the ground
    const bc = document.createElement("canvas"); bc.width = 64; bc.height = 256; const bg = bc.getContext("2d");
    const gx = bg.createLinearGradient(0, 0, 64, 0); gx.addColorStop(0, "rgba(255,255,255,0)"); gx.addColorStop(0.5, "rgba(255,255,255,1)"); gx.addColorStop(1, "rgba(255,255,255,0)");
    bg.fillStyle = gx; bg.fillRect(0, 0, 64, 256); bg.globalCompositeOperation = "destination-in";
    const gy = bg.createLinearGradient(0, 0, 0, 256); gy.addColorStop(0, "rgba(0,0,0,0)"); gy.addColorStop(0.7, "rgba(0,0,0,.6)"); gy.addColorStop(1, "rgba(0,0,0,1)"); bg.fillStyle = gy; bg.fillRect(0, 0, 64, 256);
    const beamTex = new THREE.CanvasTexture(bc);
    const pillar = cineAdd(new THREE.Mesh(new THREE.PlaneGeometry(1.1, 30), new THREE.MeshBasicMaterial({ color: 0xffe3a0, map: beamTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
    const lamp = cineAdd(new THREE.PointLight(0xffc46b, 0, 60));
    return [{ d: 5.5, start() { koda.play("idle"); },
      tick(t) {
        const y = groundAt(A.x, A.z), g = ease(Math.min(1, t / 4.5));
        ring.position.set(A.x, y + 0.08, A.z); ring.scale.setScalar(1 + g * 38); ringMat.opacity = 0.7 * (1 - g);
        pillar.position.set(A.x, y + 15, A.z); pillar.rotation.y = Math.atan2(camera.position.x - A.x, camera.position.z - A.z); pillar.material.opacity = Math.min(0.55, t * 0.3) * (1 - Math.max(0, t - 4) / 1.5);
        lamp.position.set(A.x, y + 2, A.z); lamp.intensity = 6 * Math.min(1, t) * (1 - g * 0.6);
        // from his back, rising
        const f = koda.yaw; shoot(V3(A.x - Math.sin(f) * 3.2, y + 1.6 + g * 3.5, A.z - Math.cos(f) * 3.2), V3(A.x + Math.sin(f) * 6, y + 0.6, A.z + Math.cos(f) * 6));
      } }];
  },
  async skyway(A) {
    const lift = [], stream = [];
    for (let i = 0; i < 3; i++) { const c = await makeCar(CAR_KINDS[0]); if (c) { const x = A.x + 6 + i * 3.2, z = A.z + 4; hoverPose(c, 0.016, x, z, 0, 0); c.base = { x, z }; lift.push(c); CINE.made.push(c.g); } }
    if (!phone) for (let i = 0; i < 12; i++) { const c = await makeCar(CAR_KINDS[i % CAR_KINDS.length]); if (c) { c.lane = i % 2; c.off = i * 14; stream.push(c); CINE.made.push(c.g); } }
    return [{ d: 9, start() { setHour(10.5); },
      tick(t, dt) {
        const y0 = groundAt(A.x, A.z);
        lift.forEach((c, i) => { const k = ease(clamp((t - 0.8 - i * 0.5) / 3.2, 0, 1)); c.g.position.set(c.base.x, y0 + 0.85 + k * 34, c.base.z + k * 6); c.g.rotation.set(-k * 0.25, 0, 0); c.glow.material.opacity = 0.5; });
        stream.forEach(c => { const s = ((t * 22 + c.off) % 200) - 100, z = A.z + 24 + c.lane * 7; c.g.position.set(A.x + (c.lane ? -s : s), y0 + 40 + c.lane * 4, z); c.g.rotation.set(0, c.lane ? -Math.PI / 2 : Math.PI / 2, 0); });
        // low by the rank, then tilting up to the traffic overhead
        const tilt = ease(clamp((t - 2) / 5, 0, 1));
        shoot(V3(A.x + 2, y0 + 1.4 + tilt * 6, A.z - 8), V3(A.x + 9, y0 + 2 + tilt * 40, A.z + 8 + tilt * 14));
      } }];
  },
  async emitters(A) {
    const folk = await cineFolk(phone ? 6 : 10, A.x, A.z, 3, 10, 23);
    const blockMat = new THREE.MeshStandardMaterial({ color: 0xc7a27a, roughness: 0.9 });
    const blocks = [];
    for (let i = 0; i < 10; i++) { const b = cineAdd(new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 0.9), blockMat)); b.castShadow = true; blocks.push(b); }
    return [{ d: 9, start() {
        setHour(9.5);
        folk.forEach((a, i) => { a.play(i % 3 === 0 ? "push" : i % 3 === 1 ? "pickup" : "interact"); a.faceTo(A.x + 6, A.z); });
      },
      tick(t, dt) {
        const y0 = groundAt(A.x, A.z);
        // a wall going up, block by block, while the pushers bring more
        blocks.forEach((b, i) => {
          const at = i * 0.7, k = ease(clamp((t - at) / 0.9, 0, 1)), row = Math.floor(i / 5), col = i % 5;
          b.position.set(A.x + 6 + (1 - k) * -3, y0 + 0.45 + row * 0.9 + (1 - k) * 1.5, A.z - 3 + col * 1.45);
          b.visible = t > at;
        });
        folk.forEach((a, i) => { if (i % 3 === 0) { a.pos.x += dt * 0.6; a.pos.y = groundAt(a.pos.x, a.pos.z); } });
        const s = t / 9; shoot(V3(A.x - 4 + s * 10, y0 + 2.4, A.z + 9 - s * 2), V3(A.x + 4, y0 + 1, A.z));
      } }];
  },
  async jetpack(A) {
    // Fifty Tower: the tallest building in its place, or the middle of town.
    const q = typeof Q === "function" && Q("q10"); let tw = null;
    for (const b of blockers) if (b.building && q && b.minX > q.x0 - 5 && b.maxX < q.x0 + q.w + 5 && b.minZ > q.z0 - 5 && b.maxZ < q.z0 + q.d + 5 && (!tw || b.top > tw.top)) tw = b;
    const T = tw ? V3((tw.minX + tw.maxX) / 2, tw.top, (tw.minZ + tw.maxZ) / 2) : V3(480, 60, 485);
    CINE.gear = save.gear; await applyGear(koda, Object.assign({}, save.gear || {}, { jetpack: (save.gear && save.gear.jetpack) || "#22d3ee|glow" }));
    return [{ d: 9, start() { setHour(22.5); koda.play("idle"); },
      tick(t, dt) {
        // a wide arc past the tower, high over the lights
        const a = -1.2 + t * 0.32, r = 26, h = Math.max(T.y * 0.85, 34) + Math.sin(t * 0.8) * 3;
        koda.pos.set(T.x + Math.cos(a) * r, h, T.z + Math.sin(a) * r);
        koda.face(Math.atan2(-Math.sin(a), Math.cos(a)), 1); koda.root.rotation.x = 0.35;
        jetFlames(koda, true, dt);
        const b = a - 0.32; shoot(V3(T.x + Math.cos(b) * (r + 9), h + 2.5, T.z + Math.sin(b) * (r + 9)), V3(koda.pos.x, koda.pos.y + 0.8, koda.pos.z));
      } }];
  },
  async neighbours(A) {
    const folk = await cineFolk(phone ? 5 : 8, A.x + 4, A.z, 1.6, 2.6, 37);
    const C = V3(A.x + 4, groundAt(A.x + 4, A.z), A.z);
    const table = cineAdd(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 1.4), new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.7 }))); table.position.set(C.x, C.y + 0.8, C.z);
    const cloth = cineAdd(new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.02, 1.5), new THREE.MeshStandardMaterial({ color: 0xf2e6c9, roughness: 0.9 }))); cloth.position.set(C.x, C.y + 0.85, C.z);
    const foodCols = [0xe0452b, 0xf2b544, 0x57c26a, 0xf4efe6, 0x8a5a3c, 0xff9a3c];
    for (let i = 0; i < 12; i++) { const f = cineAdd(new THREE.Mesh(i % 3 ? new THREE.CylinderGeometry(0.16, 0.12, 0.1, 14) : new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ color: foodCols[i % foodCols.length], roughness: 0.5 }))); f.position.set(C.x - 1.3 + (i % 6) * 0.52, C.y + 0.93, C.z - 0.35 + Math.floor(i / 6) * 0.7); }
    // fairy lights on a line over the table
    for (let i = 0; i < 14; i++) { const l = cineAdd(new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicMaterial({ color: [0xffd27a, 0xff8a5a, 0x9fe8ff][i % 3] }))); l.position.set(C.x - 3 + i * 0.46, C.y + 2.6 + Math.sin(i / 13 * Math.PI) * -0.4, C.z); }
    const warm = cineAdd(new THREE.PointLight(0xffc27a, 4, 14)); warm.position.set(C.x, C.y + 2.4, C.z);
    return [{ d: 9, start() {
        setHour(18.6);
        folk.forEach((a, i) => { a.faceTo(C.x, C.z); a.play(["talk", "dance", "interact", "talk", "sit"][i % 5]); });
        koda.pos.set(C.x - 2.2, C.y, C.z + 0.4); koda.faceTo(C.x, C.z); koda.play("idle");
      },
      tick(t) { const a = 0.4 + t * 0.12; shoot(V3(C.x + Math.cos(a) * 6.5, C.y + 2.1, C.z + Math.sin(a) * 6.5), V3(C.x, C.y + 1.1, C.z)); } }];
  },
  async ending(A) {
    const car = await makeCar(CAR_KINDS.find(k => k.m === "v-citi") || CAR_KINDS[0], "#d1c3a1");
    if (car) CINE.made.push(car.g);
    return [{ d: 10, start() { setHour(18.15); koda.play("idle"); },
      tick(t, dt) {
        const y0 = groundAt(A.x, A.z), sx = DAY.dir.x, sz = DAY.dir.z, sl = Math.hypot(sx, sz) || 1, ux = sx / sl, uz = sz / sl;
        if (car) { car.t = 0; hoverPose(car, dt, A.x + uz * 5, A.z - ux * 5, Math.atan2(ux, uz), 0); car.g.position.y = y0 + 0.45; }
        koda.faceTo(A.x + ux * 10, A.z + uz * 10);
        // looking into the low sun, past the yard; a slow push in
        const k = ease(t / 10), back = 16 - k * 5;
        shoot(V3(A.x - ux * back - uz * 3, y0 + 2.6 - k * 0.6, A.z - uz * back + ux * 3), V3(A.x + ux * 20, y0 + 3.5, A.z + uz * 20));
        cineFade(t > 8.6 ? (t - 8.6) / 1.4 : 0, "#000");
      } }];
  }
};
// Which scene a story moment plays, by its cutscene name or the song.
const CINE_FOR = { opening: "opening", emitters: "emitters", neighbours: "neighbours", ending: "ending", "Free ride": "skyway" };
async function playCine(key) {
  const make = CINES[key]; if (!make || !koda || CINE.on) return;
  CINE.on = true; CINE.prev = state; state = "cine"; CINE.hour = DAY.hour; window.GILL_NOCAM = true;
  const A = koda.pos.clone(), yaw = koda.yaw;
  CINE.lines = (S.cutscenes[key] || []).slice(); CINE.lineI = -1;
  $("touch") && $("touch").classList.add("hidden");
  cineEl.style.display = "block"; cineFade(0); $("cineLine").innerHTML = "";
  let shots = [];
  try { shots = await make(A); } catch (e) { console.warn("[cine]", key, e); }
  const total = shots.reduce((n, s) => n + s.d, 0) || 1;
  CINE.shots = shots; CINE.i = 0; CINE.st = 0; CINE.t = 0; CINE.total = total;
  if (shots[0] && shots[0].start) shots[0].start();
  await new Promise(res => { CINE.done = res; if (!shots.length) cineSkip(true); });
  // put everything back as it was
  for (const o of CINE.made) if (o.parent) o.parent.remove(o);
  for (const a of CINE.actors) if (a.root.parent) a.root.parent.remove(a.root);
  CINE.made = []; CINE.actors = [];
  koda.root.rotation.x = 0; koda.pos.copy(A); koda.pos.y = groundAt(A.x, A.z); koda.face(yaw, 1);
  if (CINE.gear !== null) { await applyGear(koda, CINE.gear || {}); CINE.gear = null; }
  setHour(CINE.hour); scene.background.set(0x15121c);
  cineEl.style.display = "none"; cineFade(0);
  window.GILL_NOCAM = false; state = CINE.prev; CINE.on = false;
  cam.pull = undefined; cam.py = undefined; updateCamera(0, true);
  if (phone && state === "play") $("touch").classList.remove("hidden");
}
function cineSkip(force) { if (!CINE.on || !CINE.done || (FILM && !force)) return; const d = CINE.done; CINE.done = null; d(); }
function cineTick(dt) {
  if (!CINE.on || !CINE.shots.length || !CINE.done) return;
  CINE.t += dt; CINE.st += dt;
  let s = CINE.shots[CINE.i];
  if (CINE.st >= s.d) {
    CINE.i++; CINE.st = 0;
    if (CINE.i >= CINE.shots.length) return cineSkip(true);
    s = CINE.shots[CINE.i]; s.start && s.start();
  }
  koda.update(dt); if (zora) zora.update(dt);
  for (const a of CINE.actors) a.update(dt);
  s.tick(CINE.st, dt);
  // captions: the scene's lines, spread across it
  const n = CINE.lines.length;
  if (n) {
    const li = Math.min(n - 1, Math.floor(CINE.t / CINE.total * n));
    if (li !== CINE.lineI) {
      CINE.lineI = li; const l = CINE.lines[li], sp = S.speakers[l.who] || S.speakers[""] || { colour: "#fff" };
      $("cineLine").innerHTML = (l.who ? `<b style="color:${sp.colour}">${l.who}</b>&nbsp; ` : "") + l.say;
    }
  }
}
window.GILL_CINE = { playCine, cineSkip, CINES, CINE };

/* ---------- enforcers' health ----------
   A short bar over each enforcer once a fight with him starts: red over dark, shrinking with
   every hit, gone when he's down. It always faces the camera. */
const foeBarGeo = new THREE.PlaneGeometry(1, 1);
const foeBarBack = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75, depthTest: false, fog: false });
const foeBarFill = new THREE.MeshBasicMaterial({ color: 0xff4a3a, depthTest: false, fog: false });
const foeBarTough = new THREE.MeshBasicMaterial({ color: 0xf2b544, depthTest: false, fog: false });
function updateFoeBars() {
  for (const e of enemies) {
    if (e.maxHp === undefined) e.maxHp = e.hp;
    const show = koda && e.state !== "ko" && e.hp > 0 && (e.state === "alert" || e.hp < e.maxHp) && dist2(e.a.pos, koda.pos) < 30;
    if (!show) { if (e.bar) e.bar.visible = false; continue; }
    if (!e.bar) {
      const g = new THREE.Group(), back = new THREE.Mesh(foeBarGeo, foeBarBack), fill = new THREE.Mesh(foeBarGeo, e.kind === "gilded" ? foeBarTough : foeBarFill);
      back.scale.set(1.04, 0.15, 1); fill.scale.set(1, 0.1, 1); fill.position.z = 0.001; back.renderOrder = 30; fill.renderOrder = 31;
      g.add(back, fill); g.userData.fill = fill; scene.add(g); e.bar = g;
    }
    const k = clamp(e.hp / e.maxHp, 0, 1), f = e.bar.userData.fill;
    f.scale.x = Math.max(0.001, k); f.position.x = -(1 - k) / 2;
    e.bar.visible = true; e.bar.position.set(e.a.pos.x, e.a.pos.y + 2.35, e.a.pos.z); e.bar.quaternion.copy(camera.quaternion);
  }
}

/* ---------- film mode ----------
   Open the game with ?film=all (or one scene: ?film=opening) and add &tall=1 for a 9:16 video.
   Press ROLL: it sets the street, then plays each cutscene and saves it as a video file, picture,
   bars, captions and sound, at 1920x1080 (or 1080x1920). What's on screen is what's recorded. */
const FILM_ORDER = ["opening", "prayer", "skyway", "emitters", "jetpack", "neighbours", "ending"];
const FILMV = { out: null, ctx: null, w: 1920, h: 1080, tall: false, rec: null, audio: null, black: true };
function filmTick() {
  const F = FILMV; if (!F.ctx) return;
  const g = F.ctx, W = F.w, H = F.h;
  const live = CINE.on && CINE.done && CINE.shots.length;
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  if (!live || F.black) return;
  g.drawImage(renderer.domElement, 0, 0, W, H);
  const fade = $("cineFade"), fa = +fade.style.opacity || 0;
  if (fa > 0) { g.globalAlpha = fa; g.fillStyle = fade.style.background || "#fff"; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  const bar = Math.round(H * (F.tall ? 0.07 : 0.11));
  g.fillStyle = "#000"; g.fillRect(0, 0, W, bar); g.fillRect(0, H - bar, W, bar);
  // the caption: the speaker's name in their colour, then the line, wrapped to fit
  const el = $("cineLine"), b = el.querySelector("b"), who = b ? b.textContent : "", col = b ? b.style.color : "#fff";
  const say = el.textContent.slice(who.length).replace(/^\s+/, "");
  if (!say && !who) return;
  const fs = Math.round(F.tall ? W * 0.046 : H * 0.036), maxW = W * (F.tall ? 0.86 : 0.8);
  g.font = `700 ${fs}px Inter, Arial, sans-serif`; g.textBaseline = "alphabetic";
  const words = ((who ? who + "  " : "") + say).split(" "), lines = [];
  let cur = ""; for (const w of words) { const t = cur ? cur + " " + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur);
  const lh = fs * 1.35, y0 = H - bar - fs * 0.9 - (lines.length - 1) * lh;
  g.shadowColor = "rgba(0,0,0,.9)"; g.shadowBlur = fs * 0.35; g.shadowOffsetY = 2;
  lines.forEach((ln, i) => {
    const y = y0 + i * lh, full = g.measureText(ln).width; let x = (W - full) / 2;
    if (i === 0 && who && ln.startsWith(who)) { g.fillStyle = col; g.fillText(who, x, y); x += g.measureText(who + "  ").width; ln = ln.slice(who.length).replace(/^\s+/, ""); }
    g.fillStyle = "#fff"; g.fillText(ln, x, y);
  });
  g.shadowBlur = 0; g.shadowOffsetY = 0;
}
function filmSize() {
  const F = FILMV, cssH = innerHeight, cssW = F.tall ? Math.round(cssH * 9 / 16) : innerWidth;
  renderer.setPixelRatio(F.h / cssH); renderer.setSize(cssW, cssH);
  camera.aspect = F.w / F.h; camera.updateProjectionMatrix();
}
function filmRecord(name) {
  const F = FILMV, types = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];
  const type = types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
  const stream = F.out.captureStream(30);
  if (F.audio) for (const t of F.audio.stream.getAudioTracks()) stream.addTrack(t);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16e6, audioBitsPerSecond: 192e3 }), parts = [];
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  rec.start(1000);
  return () => new Promise(res => { rec.onstop = () => {
    const blob = new Blob(parts, { type: type || "video/webm" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `GILL-${name}-${F.tall ? "9x16" : "16x9"}.${/mp4/.test(type) ? "mp4" : "webm"}`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); res();
  }; rec.stop(); });
}
const filmWait = ms => new Promise(r => setTimeout(r, ms));
if (FILM) (async function film() {
  const F = FILMV; F.tall = /[?&]tall=1/.test(location.search); if (F.tall) { F.w = 1080; F.h = 1920; }
  const list = FILM === "all" ? FILM_ORDER : FILM.split(",").filter(k => CINES[k]);
  F.out = document.createElement("canvas"); F.out.width = F.w; F.out.height = F.h; F.ctx = F.out.getContext("2d");
  F.out.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;background:#000;z-index:60";
  const card = document.createElement("div");
  card.style.cssText = "position:fixed;inset:0;z-index:61;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#fff;font:700 16px Inter,Arial,sans-serif;text-align:center;background:#000";
  card.innerHTML = `<div style="font:900 34px Impact,Arial Black,sans-serif;letter-spacing:.06em">GHOST-HOUSE FILM</div><div id="filmNote" style="opacity:.8;max-width:560px">Loading the city…</div><button id="filmGo" disabled style="padding:14px 34px;border-radius:999px;border:0;background:#f2b544;color:#111;font:900 18px Inter,Arial,sans-serif;cursor:pointer;opacity:.4">ROLL</button>`;
  document.body.appendChild(F.out); document.body.appendChild(card);
  while ($("playBtn").disabled) await filmWait(500);
  $("filmNote").textContent = `${list.length} scene${list.length > 1 ? "s" : ""}, ${F.w}x${F.h}. Each one saves as its own video. If Chrome asks about downloading several files, choose Allow.`;
  const go = $("filmGo"); go.disabled = false; go.style.opacity = 1;
  await new Promise(r => go.addEventListener("click", r, { once: true }));
  $("filmNote").textContent = "Setting the scene…"; go.remove();
  startFreeRoam(); try { closePack(); } catch (e) { /* not open */ }
  filmSize(); addEventListener("resize", () => setTimeout(filmSize, 50));
  const ac = audioCtx(); if (ac) { F.audio = ac.createMediaStreamDestination(); music.master.connect(F.audio); sfxOut().connect(F.audio); }
  await filmWait(20000);   // the street fills in, people come out
  card.remove();
  for (const k of list) {
    F.black = true; const stop = filmRecord(k);
    const done = playCine(k);
    while (!(CINE.on && CINE.done && CINE.shots.length) && CINE.on) await filmWait(50);
    await filmWait(400); F.black = false;
    await done; F.black = true; await filmWait(600);
    await stop(); await filmWait(1500);
  }
  const end = document.createElement("div"); end.style.cssText = card.style.cssText; end.innerHTML = `<div style="font:900 30px Impact,Arial Black,sans-serif">THAT'S A WRAP</div><div style="opacity:.8">The videos are in your Downloads folder.</div>`;
  document.body.appendChild(end);
})();

/* ---------- street life: paying, fuel, stalls, the dealership, engine sound ----------
   Small things bought on the street (food at a stall, fuel at the pumps) come out of the same
   money as everything else: Feelz credits when signed in, the cash on this device otherwise.
   The server sets every price (supabase/gill_street.sql); these only show them. */
const STREET_PRICE = { fuel: 12, vetkoek: 15, mango: 10, cooldrink: 12, treat: 25, seeds: 20, bus: 25, taxi: 60, train: 35 };   // fares as the server charges them (supabase gill_fares_jobs.sql)
async function streetBuy(item, qty = 1) {
  const cost = (STREET_PRICE[item] || 0) * qty;
  if (wallet() < cost) { toast("Not enough credits. Take a job from the BAG.", 2.5); return false; }
  if (online()) {
    try {
      const { data, error } = await ONLINE.rpc("gill_street_buy", { p_item: item, p_qty: qty });
      if (error || !data) { if (!missingFn(error)) { toast(error && /Not enough/.test(error.message) ? "Not enough credits." : "Couldn't pay just now. Try again.", 2.5); return false; } }
      else { credits = data.credits; drawInventory(); drawHotbar(); return true; }
    } catch (e) { toast("Couldn't pay just now. Try again.", 2.5); return false; }
  }
  life.coins = Math.max(0, (life.coins || 0) - cost); lifeSave(); drawHotbar();
  return true;
}

/* A small panel for choosing what to buy: a title, a line, and up to four choices. Works with a
   tap, the number keys, or a controller (A, X, Y for the choices, B to close). */
const streetEl = (() => {
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:35;display:none;min-width:min(420px,92vw);max-width:92vw;background:rgba(20,15,36,.94);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:14px 16px;color:#ece8f4;font:600 14px Inter,Arial,sans-serif;text-align:center;pointer-events:auto";
  document.body.appendChild(el);
  return el;
})();
const STREET = { open: false, choices: [], prev: null };
function streetPanel(title, line, choices) {
  STREET.open = true; STREET.choices = choices;
  if (state === "play") { STREET.prev = "play"; state = "paused"; }
  const keys = ["A", "X", "Y", "1"];
  streetEl.innerHTML = `<div style="font:800 12px Inter,Arial,sans-serif;letter-spacing:.16em;color:#f2b544;margin-bottom:6px">${title}</div>
    <div style="opacity:.85;margin-bottom:12px">${line}</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center">${choices.map((c, i) => `<button data-sc="${i}" ${c.off ? "disabled" : ""} style="padding:9px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:${i ? "rgba(255,255,255,.08)" : "#f2b544"};color:${i ? "#fff" : "#111"};font:800 13px Inter,Arial,sans-serif;cursor:pointer;opacity:${c.off ? 0.45 : 1}">${c.label} <small style="opacity:.7">(${keys[i]})</small></button>`).join("")}
      <button data-close="1" style="padding:9px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:none;color:#ccc;font:800 13px Inter,Arial,sans-serif;cursor:pointer">Done <small style="opacity:.7">(B)</small></button></div>`;
  streetEl.style.display = "block";
}
function streetClose() {
  if (!STREET.open) return;
  STREET.open = false; streetEl.style.display = "none";
  if (STREET.prev === "play" && state === "paused") { state = "play"; lastT = performance.now(); }
  STREET.prev = null;
}
async function streetPick(i) {
  const c = STREET.choices[i]; if (!c || c.off) return;
  const keep = await c.go(); if (!keep) streetClose();
}
streetEl.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.close) streetClose(); else streetPick(+b.dataset.sc); });
addEventListener("keydown", e => {
  if (!STREET.open) return;
  if (e.code === "Escape" || e.code === "KeyB") { e.stopImmediatePropagation(); streetClose(); }
  const n = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Enter: 0 }[e.code]; if (n !== undefined) { e.stopImmediatePropagation(); streetPick(n); }
}, true);
function streetPad(press) {
  if (!STREET.open) return false;
  if (press(0)) streetPick(0); else if (press(2)) streetPick(1); else if (press(3)) streetPick(2); else if (press(1) || press(9)) streetClose();
  return true;
}

/* ---------- fuel ----------
   Every car has a tank. Driving uses it (a full tank goes about three kilometres); an empty one
   still limps along slowly. At a filling station, stop in the lit circle by the pumps and press
   ACTION to fill up. Your own cars keep what's in their tank. */
const FUEL_RANGE = GG ? 12000 : 3000;   // a full tank crosses the whole Gauteng map twice
const fuelHud = (() => {
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;right:max(14px,env(safe-area-inset-right));top:calc(max(10px,env(safe-area-inset-top)) + 64px);z-index:20;display:none;background:rgba(20,15,36,.86);border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:6px 9px;color:#fff;font:800 11px Inter,Arial,sans-serif;letter-spacing:.1em";
  el.innerHTML = `FUEL <span style="display:inline-block;vertical-align:middle;width:80px;height:8px;border-radius:4px;background:rgba(255,255,255,.15);overflow:hidden;margin-left:6px"><i id="fuelBar" style="display:block;height:100%;width:100%;background:#7fe39a"></i></span>`;
  document.body.appendChild(el); return el;
})();
const PUMPS = [];   // { x, z, ring }
const pumpRingMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6 });
function makePumpRing(x, z) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.75, 48), pumpRingMat);
  ring.rotation.x = -Math.PI / 2; ring.position.set(x, groundAt(x, z) + 0.06, z); scene.add(ring);
  // a sign over it: FUEL
  const c = document.createElement("canvas"); c.width = 256; c.height = 96; const g = c.getContext("2d");
  g.fillStyle = "#111"; g.fillRect(0, 0, 256, 96); g.fillStyle = "#f2b544"; g.font = "900 58px Impact, Arial Black, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("FUEL", 128, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.82), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
  sign.position.set(x, groundAt(x, z) + 3.4, z); scene.add(sign);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3, 8), new THREE.MeshStandardMaterial({ color: 0x333333 }));
  pole.position.set(x, groundAt(x, z) + 1.5, z); scene.add(pole);
  PUMPS.push({ x, z, ring, sign });
  // the forecourt canopy over the circle, pumps and all (you drive in under it)
  staticModel("canopy").then(src => {
    if (!src) return;
    const m = src.clone(true), b = new THREE.Box3().setFromObject(m), sz = b.getSize(new THREE.Vector3());
    m.scale.setScalar(9.5 / Math.max(sz.x, sz.z));
    const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3());
    m.position.set(x - c.x, groundAt(x, z) - b2.min.y, z - c.z);
    m.traverse(o => { if (o.isMesh) { o.castShadow = !phone; o.receiveShadow = true; } });
    scene.add(m); sign.position.y += Math.max(0, b2.max.y - b2.min.y - 3.4) + 0.6;
  });
}
// A pump circle beside every filling station, on the side that faces the road, and one by the
// pumps at the desert fuel stop. Buildings and props load a few at a time, so this looks again
// every few seconds for new ones.
const pumpSeen = new Set();
function placePumps() {
  for (const b of blockers) {
    if (pumpSeen.has(b) || (b.building !== "filling" && b.prop !== "pump")) continue;
    pumpSeen.add(b);
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    if (b.prop === "pump") { const x = cx - 3.2, z = cz; if (!PUMPS.some(p => Math.hypot(p.x - x, p.z - z) < 7)) makePumpRing(x, z); continue; }
    let best = null;
    for (const r of WD.roads) for (let k = 0; k + 1 < r.points.length; k++) {
      const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
      const t = clamp(((cx - ax) * vx + (cz - az) * vz) / L, 0, 1), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(px - cx, pz - cz);
      if (!best || d < best[2]) best = [px, pz, d];
    }
    // The circle stands on the forecourt between the station and the road, never on the road:
    // toward the road if there's room, otherwise beside the station.
    const dx = best ? best[0] - cx : 0, dz = best ? best[1] - cz : 1, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
    const hw = (b.maxX - b.minX) / 2, hd = (b.maxZ - b.minZ) / 2;
    const reach = (vx, vz) => Math.abs(vx) * hw + Math.abs(vz) * hd;
    const tries = [];
    for (const o of [3.5, 3, 4.5]) tries.push([ux, uz, o]);
    for (const o of [3.5, 5]) tries.push([uz, -ux, o], [-uz, ux, o]);
    let spot = null;
    for (const [vx, vz, o] of tries) { const x = cx + vx * (reach(vx, vz) + o), z = cz + vz * (reach(vx, vz) + o); if (!onRoad(x, z, 3) && !blocked(x, z, 2.2)) { spot = [x, z]; break; } }
    if (spot) makePumpRing(spot[0], spot[1]);
  }
}
const pumpNear = () => koda && PUMPS.find(p => Math.hypot(p.x - koda.pos.x, p.z - koda.pos.z) < 2.9);
function carFuel(c) {
  if (c.fuel === undefined) { const g = c.mine && (life.garage || []).find(g => g.m === c.kind.m && g.paint === c.paint); c.fuel = g && g.fuel !== undefined ? g.fuel : c.mine ? 1 : 0.35 + Math.random() * 0.55; }
  return c.fuel;
}
function fuelTick(dt) {
  const c = carDriving() && GILL_CARS.driving;
  fuelHud.style.display = c ? "block" : "none";
  for (const p of PUMPS) { p.ring.material.opacity = 0.5 + Math.sin(performance.now() / 300) * 0.25; p.sign.quaternion.copy(camera.quaternion); }
  if (!c) return;
  carFuel(c);
  const moved = Math.hypot(koda.pos.x - (c.fx ?? koda.pos.x), koda.pos.z - (c.fz ?? koda.pos.z)); c.fx = koda.pos.x; c.fz = koda.pos.z;
  if (moved < 5) c.fuel = Math.max(0, c.fuel - moved / FUEL_RANGE);
  const bar = $("fuelBar"); bar.style.width = Math.round(c.fuel * 100) + "%"; bar.style.background = c.fuel < 0.15 ? "#ff5a46" : c.fuel < 0.35 ? "#f2b544" : "#7fe39a";
  if (c.fuel < 0.15 && !c.warned) { c.warned = true; pushMsg("note", "Fuel's low. Filling stations have a lit FUEL circle: stop in it and press ACTION.", 5); }
  if (c.fuel > 0.2) c.warned = false;
  const p = pumpNear(); if (p && p !== fuelTick.hinted) { fuelTick.hinted = p; popText("ACTION: FILL UP"); } if (!p) fuelTick.hinted = null;
}
// How hard the car can go: an empty tank still limps.
const fuelPower = () => { const c = carDriving() && GILL_CARS.driving; return c && carFuel(c) <= 0 ? 0.18 : 1; };
function openFuel() {
  const c = GILL_CARS.driving; if (!c) return false;
  const need = Math.max(0, 1 - carFuel(c)), tenths = Math.ceil(need * 10);
  const fill = n => async () => { const k = Math.min(n, Math.ceil((1 - c.fuel) * 10)); if (k <= 0) return false; if (!(await streetBuy("fuel", k))) return true; c.fuel = Math.min(1, c.fuel + k / 10); sfxUnlock(); saveMyFuel(c); streetPanel("FILLING STATION", `Tank ${Math.round(c.fuel * 100)}% full.`, fuelChoices(c)); return true; };
  const fuelChoices = c => { const t = Math.ceil((1 - c.fuel) * 10); return [
    { label: `Fill the tank · ${money(t * STREET_PRICE.fuel)}`, off: t <= 0, go: fill(10) },
    { label: `Quarter tank · ${money(Math.min(3, t) * STREET_PRICE.fuel)}`, off: t <= 0, go: fill(3) }]; };
  streetPanel("FILLING STATION", tenths ? `Tank ${Math.round(c.fuel * 100)}% full. ${money(STREET_PRICE.fuel)} for each tenth of a tank.` : "The tank is full.", fuelChoices(c));
  return true;
}
function saveMyFuel(c) { if (!c.mine) return; const g = (life.garage || []).find(g => g.m === c.kind.m && g.paint === c.paint); if (g) { g.fuel = c.fuel; lifeSave(); } }

/* ---------- stalls ----------
   Every stall keeper sells: vetkoek and fruit put hearts back, a cooldrink too, and they keep
   pet treats and seeds for anyone who asks. */
const STALL_GOODS = [
  { k: "vetkoek", label: "Vetkoek", heal: 2 }, { k: "mango", label: "Mango", heal: 1 },
  { k: "cooldrink", label: "Cooldrink", heal: 1 }, { k: "treat", label: "Pet treat", item: "treat" }, { k: "seeds", label: "Seeds", item: "seeds_maize" }
];
function openStall(seller) {
  const pick = STALL_GOODS.slice(0, 2).concat(STALL_GOODS[2 + Math.floor(Math.random() * 3)]);
  const buy = g => async () => {
    if (g.heal && health >= 5) { toast("You're full of beans already.", 2); return true; }
    if (!(await streetBuy(g.k, 1))) return true;
    if (g.heal) { health = Math.min(5, health + g.heal); drawHearts(); popText("+" + g.heal + " ♥"); } else { giveItem(g.item, 1); popText("+1 " + g.label.toUpperCase()); }
    sfxUnlock(); return true;
  };
  streetPanel("STALL", `${seller ? `"${seller}"` : "What can I get you?"} · you have ${money(wallet())}`, pick.map(g => ({ label: `${g.label} · ${money(STREET_PRICE[g.k])}`, go: buy(g) })));
}

/* ---------- the dealership ----------
   Feelz Motors, on the Randburg strip: a forecourt of cars on show under bunting, and a sign.
   Walk onto the forecourt and press ACTION for the vehicle store. */
const DEALER = { x: 0, z: 0, made: false };
async function placeDealer() {
  if (DEALER.made || !CITY.length || typeof Q !== "function") return; DEALER.made = true;
  const q = Q("q04"); if (!q) return;
  let spot = null;
  for (let t = 0; t < 60 && !spot; t++) {
    const x = q.x0 + 14 + Math.random() * (q.w - 28), z = q.z0 + 12 + Math.random() * (q.d - 24);
    if (!blocked(x, z, 9) && !onRoad(x, z, 7) && !onRiver(x, z, 4)) spot = { x, z };
  }
  if (!spot) spot = freeSpot(q.x0 + q.w / 2, q.z0 + q.d / 2, 6);
  DEALER.x = spot.x; DEALER.z = spot.z;
  const y = groundAt(spot.x, spot.z);
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(18, 13), new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 }));
  lot.rotation.x = -Math.PI / 2; lot.position.set(spot.x, y + 0.05, spot.z); lot.receiveShadow = true; scene.add(lot);
  const c = document.createElement("canvas"); c.width = 512; c.height = 128; const g = c.getContext("2d");
  const gr = g.createLinearGradient(0, 0, 512, 0); gr.addColorStop(0, "#f2b544"); gr.addColorStop(1, "#ff7a1a"); g.fillStyle = gr; g.fillRect(0, 0, 512, 128);
  g.fillStyle = "#111"; g.font = "900 64px Impact, Arial Black, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("FEELZ MOTORS", 256, 58);
  g.font = "800 20px Inter, Arial, sans-serif"; g.fillText("HOVER CARS FOR SALE", 256, 106);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  sign.position.set(spot.x, y + 5.2, spot.z - 6.6); scene.add(sign);
  for (const sx of [-4.4, 4.4]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.2, 10), new THREE.MeshStandardMaterial({ color: 0x222222 })); pole.position.set(spot.x + sx, y + 2.6, spot.z - 6.6); pole.castShadow = true; scene.add(pole); }
  // bunting across the forecourt
  const flags = ["#e0452b", "#f2b544", "#2fb7a8", "#3a86ff", "#e94f8b"];
  for (let i = 0; i < 18; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 3), new THREE.MeshBasicMaterial({ color: flags[i % flags.length] })); f.rotation.x = Math.PI; f.position.set(spot.x - 8.5 + i, y + 4.3 - Math.sin(i / 17 * Math.PI) * 0.8, spot.z); scene.add(f); }
  const show = ["v-citi", "v-golf", "v-polo", "v-quantum"], paints = ["#e0452b", "#ffd84d", "#38bdf8", "#f4f4f2"];
  for (let i = 0; i < show.length; i++) {
    const kind = CAR_KINDS.find(k => k.m === show[i]); if (!kind) continue;
    const car = await makeCar(kind, paints[i]); if (!car) continue;
    const x = spot.x - 6 + i * 4, z = spot.z + 1.5;
    hoverPose(car, 0.016, x, z, Math.PI * 0.85, 0); car.dealer = true;
    blockers.push({ minX: x - 1, maxX: x + 1, minZ: z - kind.len / 2, maxZ: z + kind.len / 2, top: y + 1.8, base: y, mats: [] });
    DEALER.cars = (DEALER.cars || []).concat(car);
  }
}
const dealerNear = () => koda && DEALER.made && Math.abs(koda.pos.x - DEALER.x) < 10 && Math.abs(koda.pos.z - DEALER.z) < 8;
function openDealer() { if (typeof storeOpen !== "undefined") storeOpen = true; openPack(); return true; }

/* ---------- engine sound ----------
   Hover cars hum: a low tone that rises with speed, with a breathy whoosh on top. One voice for
   the car you drive, one for the nearest car going past, both fading with distance. */
const ENGINE = { voices: null };
function engineVoice(ac) {
  const out = ac.createGain(); out.gain.value = 0;
  const o1 = ac.createOscillator(), o2 = ac.createOscillator(); o1.type = "sawtooth"; o2.type = "triangle";
  const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 420; lp.Q.value = 3;
  const n = ac.createBufferSource(), buf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  n.buffer = buf; n.loop = true; const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 900; bp.Q.value = 0.8; const ng = ac.createGain(); ng.gain.value = 0.25;
  o1.connect(lp); o2.connect(lp); lp.connect(out); n.connect(bp); bp.connect(ng); ng.connect(out); out.connect(sfxOut());
  o1.start(); o2.start(); n.start();
  return { out, o1, o2, lp, bp, ng };
}
function engineTick(dt) {
  const ac = music.ac; if (!ac || ac.state !== "running") return;
  if (!ENGINE.voices) ENGINE.voices = [engineVoice(ac), engineVoice(ac)];
  const [mine, pass] = ENGINE.voices, now = ac.currentTime;
  // A gearbox: five gears, each taking a band of speed. In each gear the revs climb from low to high, then the
  // next gear drops them back down, so the note rises, dips at the shift and rises again, as a real car does.
  const GEARS = [0, 4, 8, 12.5, 17, 24];
  const set = (v, spd, vol) => {
    const sp = Math.abs(spd); let g = 0; while (g < GEARS.length - 2 && sp > GEARS[g + 1]) g++;
    const rev = clamp((sp - GEARS[g]) / (GEARS[g + 1] - GEARS[g]), 0, 1.15), rpm = 0.22 + rev * 0.78 - g * 0.04;   // idle to redline in each gear, a touch lower in the high gears
    const shift = v.gear !== undefined && v.gear !== g; v.gear = g;
    const tc = shift ? 0.05 : 0.12;   // the revs drop quickly at a shift, then build smoothly
    v.o1.frequency.setTargetAtTime(42 + rpm * 85, now, tc); v.o2.frequency.setTargetAtTime(84 + rpm * 170, now, tc);
    v.lp.frequency.setTargetAtTime(280 + rpm * 700 + g * 60, now, 0.1); v.bp.frequency.setTargetAtTime(600 + rpm * 900, now, 0.1);
    v.out.gain.setTargetAtTime(vol * (0.75 + rpm * 0.3), now, 0.12);
  };
  const c = carDriving() && GILL_CARS.driving;
  if (c && state === "play") { const sp = c.v || 0; set(mine, sp, 0.06 + clamp(sp / 24, 0, 1) * 0.02); }   // louder with the revs, barely with the speed
  else set(mine, 0, 0);   // out of the car (or paused): your engine goes quiet
  // the nearest car on the road
  let best = null, bd = 40;
  if (state === "play" && koda) for (const t of GILL_CARS.TRAFFIC) { if (!t.g.visible) continue; const d = Math.hypot(t.g.position.x - koda.pos.x, t.g.position.z - koda.pos.z); if (d < bd) { bd = d; best = t; } }
  if (best) set(pass, best.v || 0, 0.09 * Math.pow(1 - bd / 40, 2)); else set(pass, 0, 0);
}
function streetTick(dt) {
  // No home yet: once he's been out a little while, say how to get one.
  if (!STREET.homeHint && state === "play" && mission && mission.def.free && !life.home) { STREET.hintT = (STREET.hintT || 0) + dt; if (STREET.hintT > 12) { STREET.homeHint = true; pushMsg("task", "You don't have a house yet. The gold HOUSE FOR SALE pins on your map are homes you can buy. Open the BAG and tap Home.", 9); } }
  streetTick.scan = (streetTick.scan || 0) - dt; if (streetTick.scan <= 0) { streetTick.scan = 3; placePumps(); }
  if (!DEALER.made && CITY.length && mission && mission.def.free) placeDealer();
  fuelTick(dt); engineTick(dt); dashTick(dt); if (typeof radioTick === "function") radioTick(); if (typeof wildTick === "function") wildTick(dt); if (typeof marketTick === "function") marketTick(dt); if (typeof townTick === "function") townTick(dt);
  if (state === "play" && dealerNear() && !streetTick.hinted) { streetTick.hinted = true; popText("ACTION: FEELZ MOTORS"); }
  if (!dealerNear()) streetTick.hinted = false;
}
window.GILL_STREET = { streetBuy, openFuel, openStall, placeDealer, DEALER, PUMPS, STREET };

/* A friend in the room painted a house: paint it here too (it stays theirs, not saved here). */
function coopPaint(key, colour) {
  if (typeof key !== "string" || (colour && !/^#[0-9a-fA-F]{6}$/.test(colour))) return;
  const blk = blockers.find(b => b.paintKey === key && b.mesh);
  if (blk) repaintBuilding(blk, colour || null, false); else FRIEND_PAINT[key] = colour || "";
}

/* ---------- the dashboard ----------
   In a car: a speedometer, the fuel gauge, blinkers, lights and hazards, drawn in code. In the
   first-person view it becomes the cockpit: the dash across the bottom and the wheel turning with
   you. Keys: , and . for the blinkers, L for lights, H for hazards (or tap them). */
const DASH = { blink: 0, lights: false, hazard: false, t: 0, el: null, wheel: 0 };
(function makeDash() {
  const el = document.createElement("div"); el.id = "dash";
  el.innerHTML = `<style>
    #dash { position: fixed; left: max(14px, env(safe-area-inset-left)); top: calc(110px + env(safe-area-inset-top)); z-index: 21; display: none; align-items: center; gap: 8px; flex-wrap: wrap; max-width: 230px; transform: scale(.85); transform-origin: top left;
      padding: 10px 16px; border-radius: 22px; background: rgba(20,15,36,.86); border: 1px solid rgba(106, 50, 201,.35); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
      color: #ece8f4; font: 800 12px Inter, Arial, sans-serif; pointer-events: auto; }
    #dash.cockpit { left: 0; right: 0; bottom: 0; top: auto; max-width: none; flex-wrap: nowrap; transform: none; border-radius: 40% 40% 0 0 / 60px 60px 0 0; justify-content: center; padding: 26px 20px calc(18px + env(safe-area-inset-bottom));
      background: linear-gradient(#1b1430, #0d0a18); border-color: rgba(106, 50, 201,.25); }
    #dash .spd { font: 900 34px/1 Inter, Arial, sans-serif; min-width: 72px; text-align: right; }
    #dash .unit { font-size: 10px; opacity: .6; letter-spacing: .12em; }
    #dash .gauge { width: 90px; }
    #dash .gauge i { display: block; height: 8px; border-radius: 4px; background: #7fe39a; }
    #dash .gauge b { display: block; height: 8px; border-radius: 4px; background: rgba(255,255,255,.12); overflow: hidden; margin-top: 4px; }
    #dash button { width: 40px; height: 40px; border-radius: 12px; border: 1px solid rgba(106, 50, 201,.3); background: rgba(255,255,255,.06); color: #ece8f4; font: 900 16px Inter, Arial, sans-serif; }
    #dash button.on { background: #6a32c9; color: #ffffff; }
    #dash button.blk.on { background: #7fe39a; color: #0b2414; }
    #dash .wheel { display: none; width: 120px; height: 120px; margin: -70px 10px 0; }
    #dash.cockpit .wheel { display: block; }
    #dash.cockpit.has3d .wheel { display: none; }
  </style>
  <button class="blk" data-d="l" aria-label="left blinker">&#9664;</button>
  <div><span class="spd" id="dashSpd">0</span> <span class="unit">KM/H</span><div class="gauge"><span class="unit">FUEL</span><b><i id="dashFuel"></i></b></div></div>
  <svg class="wheel" id="dashWheel" viewBox="-60 -60 120 120"><circle r="52" fill="none" stroke="#2c2340" stroke-width="12"/><circle r="52" fill="none" stroke="#6a32c9" stroke-width="2" opacity=".5"/><path d="M-50 4 L-14 10 L0 22 L14 10 L50 4" fill="none" stroke="#2c2340" stroke-width="12" stroke-linejoin="round"/><circle r="12" fill="#2c2340"/><rect x="-3" y="-58" width="6" height="10" rx="2" fill="#6a32c9"/></svg>
  <button data-d="lights" aria-label="lights">&#128161;</button><button data-d="hazard" aria-label="hazards">&#9888;</button>
  <button class="blk" data-d="r" aria-label="right blinker">&#9654;</button>`;
  document.body.appendChild(el); DASH.el = el;
  el.addEventListener("pointerdown", e => { const b = e.target.closest("button"); if (!b) return; e.preventDefault(); e.stopPropagation(); dashCmd(b.dataset.d); });
  addEventListener("keydown", e => { if (!(typeof carDriving === "function" && carDriving())) return; const m = { Comma: "l", Period: "r", KeyL: "lights", KeyH: "hazard" }[e.code]; if (m) dashCmd(m); });
})();
function dashCmd(d) {
  if (d === "l" || d === "r") { const v = d === "l" ? -1 : 1; DASH.blink = DASH.blink === v ? 0 : v; DASH.turned = 0; }
  if (d === "lights") DASH.lights = !DASH.lights;
  if (d === "hazard") DASH.hazard = !DASH.hazard;
  sfxUnlock && sfxUnlock();
}
// the car's own lamps: blinkers flash amber at its corners, lights glow at the front
const lampMat = { amber: new THREE.MeshBasicMaterial({ color: 0xffb21a }), head: new THREE.MeshBasicMaterial({ color: 0xfff4d6 }) };
function carLamps(c) {
  if (c.lamps) return c.lamps;
  const L = c.kind.len, W = L * 0.22, g = new THREE.SphereGeometry(0.09, 8, 6), mk = (m, x, z) => { const s = new THREE.Mesh(g, m); s.position.set(x, 0.55, z); s.visible = false; c.g.add(s); return s; };
  c.lamps = { fl: mk(lampMat.amber, W, L / 2), fr: mk(lampMat.amber, -W, L / 2), rl: mk(lampMat.amber, W, -L / 2), rr: mk(lampMat.amber, -W, -L / 2), h1: mk(lampMat.head, W * 0.7, L / 2 + 0.02), h2: mk(lampMat.head, -W * 0.7, L / 2 + 0.02) };
  return c.lamps;
}
function dashTick(dt) {
  const c = carDriving() && GILL_CARS.driving, el = DASH.el;
  if (!c || state !== "play") { if (el.style.display !== "none") el.style.display = "none"; return; }
  el.style.display = "flex"; el.classList.toggle("cockpit", false);   // the car has its own wheel: the dash stays small in the corner
  if (fuelHud) fuelHud.style.display = "none";   // the dash has the fuel gauge now
  const kmh = Math.round(Math.abs(CAR.v || 0) * 3.6);
  $("dashSpd").textContent = kmh;
  const f = $("dashFuel"); f.style.width = Math.round((c.fuel ?? 1) * 100) + "%"; f.style.background = (c.fuel ?? 1) < 0.15 ? "#ff5a46" : (c.fuel ?? 1) < 0.35 ? "#f2b544" : "#7fe39a";
  // the wheel turns with the steering; a blinker cancels itself once the turn is done
  const steer = (CAR.lastYaw === undefined ? 0 : angleLerp(0, CAR.yaw - CAR.lastYaw, 1) / Math.max(dt, 1e-3)); CAR.lastYaw = CAR.yaw;
  DASH.wheel += (clamp(-steer * 60, -120, 120) - DASH.wheel) * Math.min(1, dt * 6);
  $("dashWheel").style.transform = `rotate(${DASH.wheel}deg)`;
  if (DASH.blink) { DASH.turned += steer * DASH.blink * -dt; if (Math.abs(DASH.turned) > 1.2 && Math.abs(steer) < 0.05) DASH.blink = 0; }
  DASH.t += dt; const on = Math.floor(DASH.t * 2.6) % 2 === 0;
  const lamps = carLamps(c), left = DASH.hazard || DASH.blink === -1, right = DASH.hazard || DASH.blink === 1;
  lamps.fl.visible = lamps.rl.visible = left && on; lamps.fr.visible = lamps.rr.visible = right && on;
  lamps.h1.visible = lamps.h2.visible = DASH.lights;
  for (const b of el.querySelectorAll("button")) { const d = b.dataset.d; b.classList.toggle("on", (d === "l" && left && on) || (d === "r" && right && on) || (d === "lights" && DASH.lights) || (d === "hazard" && DASH.hazard)); }
}

/* ---------- the Walkman and the phone ----------
   In free roam, music comes from Feelz Machine itself: pick one of your own playlists (or any
   public one you saved) and it plays song after song while you roam, so every artist on the
   platform can be heard in the game. Two ways to carry it, your choice: a phone (the Feelz
   Machine player, cover art up front) or a Walkman (a cassette deck with turning reels). The
   album plays when nothing is chosen. M opens it, or the music button. */
const RADIO = { queue: null, now: null, len: 0, open: false, style: "phone", lists: null, listName: "G.I.L.L. album", paused: false, el: null, draw: null };
try { RADIO.style = localStorage.getItem("gill.player") || "phone"; } catch (e) { /* no storage */ }
(function makePlayer() {
  const el = document.createElement("div"); el.id = "player";
  el.innerHTML = `<style>
    #player { position: fixed; right: max(14px, env(safe-area-inset-right)); bottom: calc(80px + env(safe-area-inset-bottom)); z-index: 46; display: none; font-family: Inter, Arial, sans-serif; color: #f3ecff; pointer-events: auto; }
    #player.show { display: block; }
    #player .ph { width: 280px; border-radius: 38px; padding: 10px; background: #07050d; border: 2px solid #2c2340; box-shadow: 0 24px 60px rgba(0,0,0,.65); }
    #player .scr { position: relative; overflow: hidden; border-radius: 30px; padding: 14px 18px 18px; min-height: 470px; background: #0b0814; isolation: isolate; }
    #player .scr::before { content: ""; position: absolute; inset: -30px; z-index: -2; background: var(--cov) center/cover; filter: blur(34px) saturate(1.3); opacity: .75; }
    #player .scr::after { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(180deg, rgba(0,0,0,.2), rgba(0,0,0,.25) 40%, rgba(0,0,0,.8)); }
    #player .notch { width: 40px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.2); margin: 0 auto 10px; }
    #player .art { width: 100%; aspect-ratio: 1; border-radius: 16px; background: #1f1740 center/cover; box-shadow: 0 18px 40px rgba(0,0,0,.6); }
    #player .t { margin-top: 16px; font-weight: 800; font-size: 19px; line-height: 1.2; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #player .a { font-size: 14px; color: rgba(255,255,255,.5); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #player .bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,.1); margin-top: 16px; overflow: hidden; }
    #player .bar i { display: block; height: 100%; width: 0; background: #fff; border-radius: 3px; }
    #player .tm { display: flex; justify-content: space-between; margin-top: 5px; font-size: 11px; color: rgba(255,255,255,.4); font-variant-numeric: tabular-nums; }
    #player .ctl { display: flex; justify-content: space-between; align-items: center; margin: 10px 8px 0; }
    #player .ctl button { width: 52px; height: 52px; border: 0; background: transparent; color: #fff; cursor: pointer; display: grid; place-items: center; padding: 0; }
    #player .ctl button svg { width: 28px; height: 28px; fill: #fff; }
    #player .ctl button.big { width: 64px; height: 64px; border-radius: 50%; background: #fff; box-shadow: 0 8px 20px rgba(0,0,0,.4); }
    #player .ctl button.big svg { width: 30px; height: 30px; fill: #000; }
    #player .ctl button:active { transform: scale(.95); }
    #player .lists { margin-top: 14px; max-height: 120px; overflow: auto; touch-action: pan-y; display: flex; flex-direction: column; gap: 4px; }
    #player .lists button { text-align: left; padding: 8px 12px; border-radius: 12px; border: 0; background: transparent; color: rgba(255,255,255,.7); font: 600 13px Inter, Arial, sans-serif; cursor: pointer; }
    #player .lists button:hover { background: rgba(255,255,255,.08); color: #fff; }
    #player .lists button.on { background: rgba(255,255,255,.12); color: #fff; }
    #player .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
    #player .mode { display: flex; background: rgba(0,0,0,.6); border: 1px solid rgba(255,255,255,.08); border-radius: 999px; overflow: hidden; }
    #player .mode button, #player .x { border: 0; padding: 6px 12px; background: transparent; color: rgba(255,255,255,.45); font: 700 11px Inter, Arial, sans-serif; letter-spacing: .04em; cursor: pointer; }
    #player .mode button.on { background: #fff; color: #000; }
    #player .apps { display: flex; gap: 4px; margin: -4px 0 10px; }
    #player .apps button { flex: 1; border: 0; border-radius: 10px; padding: 6px 0; background: rgba(0,0,0,.45); color: rgba(255,255,255,.6); font: 700 11px Inter, Arial, sans-serif; cursor: pointer; }
    #player .apps button.on { background: rgba(255,255,255,.92); color: #000; }
    #player .app { min-height: 330px; display: flex; flex-direction: column; gap: 8px; }
    #player .msgs { flex: 1; max-height: 250px; overflow: auto; touch-action: pan-y; display: flex; flex-direction: column; gap: 6px; }
    #player .msg { background: rgba(255,255,255,.1); border-radius: 12px 12px 12px 4px; padding: 6px 9px; font-size: 12px; }
    #player .msg.me { align-self: flex-end; background: #6a32c9; color: #120f1f; border-radius: 12px 12px 4px 12px; }
    #player .msg b { display: block; font-size: 10px; opacity: .75; }
    #player .send { display: flex; gap: 6px; }
    #player .send input { flex: 1; min-width: 0; border-radius: 999px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.4); color: #fff; padding: 8px 12px; font: 600 13px Inter, Arial, sans-serif; }
    #player .send button, #player .vbtn { border: 0; border-radius: 999px; padding: 8px 14px; background: #fff; color: #000; font: 800 12px Inter, Arial, sans-serif; cursor: pointer; }
    #player .vbtn { width: 120px; height: 120px; border-radius: 50%; align-self: center; margin-top: 30px; font-size: 14px; }
    #player .vbtn.on { background: #7fe39a; }
    #player .note2 { font-size: 12px; opacity: .7; text-align: center; }
    #player .x { border-radius: 999px; background: rgba(0,0,0,.5); color: rgba(255,255,255,.7); }
    /* the Walkman: a cassette deck */
    #player .wk { width: 300px; border-radius: 18px; padding: 14px; background: linear-gradient(160deg, #3b2f6e, #1c1536); border: 2px solid #4a3aa0; box-shadow: 0 20px 50px rgba(0,0,0,.6); }
    #player .cas { margin-top: 8px; border-radius: 10px; padding: 10px; background: #0d0a18; border: 2px solid #2c2340; }
    #player .lab { border-radius: 6px; padding: 6px 8px; background: #f3ecff; color: #120f1f; font: 900 12px Inter, Arial, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #player .reels { display: flex; justify-content: space-around; align-items: center; margin-top: 10px; }
    #player .reel { width: 46px; height: 46px; border-radius: 50%; border: 6px solid #6a32c9; border-style: dashed; animation: wkspin 2s linear infinite; }
    #player.paused .reel { animation-play-state: paused; }
    @keyframes wkspin { to { transform: rotate(360deg); } }
    #player .wk .ctl button { border-radius: 8px; background: #2c2340; }
    #player .wk .ctl button.big { border-radius: 8px; background: #e07a5f; color: #120f1f; }
  </style><div id="playerBody"></div>`;
  document.body.appendChild(el); RADIO.el = el;
  el.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; e.stopPropagation(); playerCmd(b.dataset.p, b.dataset.i); });
  // a music button on the HUD, next to the clock
  const btn = document.createElement("button"); btn.id = "btnMusic"; btn.className = "view-btn"; btn.textContent = "♫ MUSIC";
  btn.style.cssText = "position:fixed;top:calc(10px + env(safe-area-inset-top));right:calc(max(14px, env(safe-area-inset-right)) + 60px);z-index:22;display:none";
  btn.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); togglePlayer(); });
  document.body.appendChild(btn); RADIO.btn = btn;
  addEventListener("keydown", e => { if (e.code === "KeyM" && state === "play" && mission && mission.def.free) togglePlayer(); });
})();
function togglePlayer(on = !RADIO.open) { RADIO.open = on; RADIO.el.classList.toggle("show", on); if (on) { loadLists(); albumCovers(); RADIO.draw(); } miniDraw(); }
// The album's own artwork, song by song, from Feelz Machine.
async function albumCovers() {
  if (albumCovers.done || !ONLINE) return; albumCovers.done = true;
  try {
    const ids = S.missions.filter(d => d.trackId).map(d => d.trackId);
    const { data } = await ONLINE.from("tracks").select("id,cover_artwork_url").in("id", ids);
    for (const r of data || []) for (const d of S.missions) if (d.trackId === r.id && r.cover_artwork_url) d.cover = r.cover_artwork_url;
    RADIO.draw(); miniDraw();
  } catch (e) { albumCovers.done = false; }
}
// Put away, the phone keeps playing: a small bar shows what's on, with play and pause.
(function makeMini() {
  const m = document.createElement("div"); m.id = "miniPlayer";
  m.innerHTML = `<style>
    #miniPlayer { position: fixed; right: max(14px, env(safe-area-inset-right)); bottom: calc(80px + env(safe-area-inset-bottom)); z-index: 45; display: none; align-items: center; gap: 8px; padding: 6px 8px 6px 6px; border-radius: 14px; background: rgba(11,8,20,.92); border: 1px solid rgba(106, 50, 201,.35); color: #fff; font: 700 12px Inter, Arial, sans-serif; max-width: 240px; cursor: pointer; }
    #miniPlayer.show { display: flex; }
    #miniPlayer i { width: 34px; height: 34px; border-radius: 8px; background: #1f1740 center/cover; flex: none; }
    #miniPlayer span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #miniPlayer button { width: 30px; height: 30px; border-radius: 50%; border: 0; background: #fff; color: #000; font: 900 12px Inter, Arial, sans-serif; cursor: pointer; flex: none; }
  </style><i></i><span></span><button data-m="play" aria-label="play or pause"></button>`;
  document.body.appendChild(m); RADIO.mini = m;
  m.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); if (e.target.closest("button")) { playerCmd("play"); miniDraw(); } else togglePlayer(true); });
})();
function miniDraw() {
  const m = RADIO.mini; if (!m) return;
  const free = state === "play" && mission && mission.def.free;
  const on = free && !RADIO.open && !!RADIO.now;
  m.classList.toggle("show", on); if (!on) return;
  m.querySelector("i").style.backgroundImage = `url('${String(RADIO.now.cover || "cover.webp").replace(/'/g, "%27")}')`;
  m.querySelector("span").textContent = RADIO.now.song || "";
  m.querySelector("button").textContent = RADIO.paused ? "▶" : "❚❚";
}
async function loadLists() {
  if (RADIO.lists || !ONLINE) return;
  try {
    const { data: u } = await ONLINE.auth.getUser(); const uid = u && u.user && u.user.id; if (!uid) { RADIO.lists = []; RADIO.draw(); return; }
    const { data } = await ONLINE.from("playlists").select("id,name,cover_url,track_count").eq("user_id", uid).order("updated_at", { ascending: false }).limit(30);
    RADIO.lists = (data || []).filter(p => (p.track_count || 0) > 0); RADIO.draw();
  } catch (e) { RADIO.lists = []; RADIO.draw(); }
}
async function playList(id) {
  if (id === "album") { RADIO.queue = null; RADIO.listName = "G.I.L.L. album"; music.radio = 0; roamRadio(); RADIO.draw(); return; }
  const pl = (RADIO.lists || []).find(p => p.id === id); if (!pl) return;
  try {
    const { data } = await ONLINE.from("playlist_tracks").select("position, tracks(id,title,cover_artwork_url,is_published)").eq("playlist_id", id).order("position").limit(200);
    const q = (data || []).map(r => r.tracks).filter(t => t && t.is_published !== false).map(t => ({ trackId: t.id, song: t.title, cover: t.cover_artwork_url }));
    if (!q.length) { toast("That playlist has no songs that can play here.", 2.5); return; }
    RADIO.queue = q; RADIO.listName = pl.name; music.radio = 0; RADIO.paused = false;
    if (music.ac && music.ac.state === "suspended") music.ac.resume();
    roamRadio(); RADIO.draw();
  } catch (e) { toast("Couldn't load that playlist. Try again.", 2.5); }
}
function playerCmd(p, i) {
  if (p === "close") return togglePlayer(false);
  if (p === "app") { RADIO.app = i; return RADIO.draw(); }
  if (p === "chatsend") { const box = $("phoneChat"); if (box && box.value.trim()) { if (!coop.ch) { toast("Join or make a room in Play together, then chat here.", 3); return; } $("chatInput").value = box.value; box.value = ""; chatSend(); } return RADIO.draw(); }
  if (p === "report") { safetyReport(i); return; }
  if (p === "mute") { safetyMute(i); return RADIO.draw(); }
  if (p === "zap") { prankZap(i); return RADIO.draw(); }
  if (p === "voice") { voiceToggle().then(() => RADIO.draw()); return; }
  if (p === "style") { RADIO.style = i === "walkman" || i === "phone" ? i : RADIO.style === "phone" ? "walkman" : "phone"; try { localStorage.setItem("gill.player", RADIO.style); } catch (e) { /* no storage */ } return RADIO.draw(); }
  if (p === "list") return playList(i);
  if (!(mission && mission.def.free)) return;
  if (p === "next") { RADIO.paused = false; roamRadio(); }
  if (p === "prev") { music.radio = Math.max(0, (music.radio || 1) - 2); RADIO.paused = false; roamRadio(); }
  if (p === "play") { const ac = music.ac; if (!ac) return; RADIO.paused = !RADIO.paused; RADIO.paused ? ac.suspend() : ac.resume(); }
  RADIO.draw();
}
// The phone's other apps: chat with the room, and voice for adults.
const PHONE_CHAT = [];
function phoneApp() {
  const esc2 = s => String(s).replace(/[<>&"]/g, "");
  const inRoom = typeof coop !== "undefined" && !!coop.ch;
  if (RADIO.app === "drone") return prankApp();
  if (RADIO.app === "chat") {
    if (!inRoom) return `<div class="app"><p class="note2" style="margin-top:60px">Chat is with friends in your room. Open Play together, make a room or join one, and chat here.</p></div>`;
    return `<div class="app"><div class="msgs" id="phoneMsgs">${PHONE_CHAT.map((m, i) => [m, i]).slice(-30).map(([m, i]) => `<div class="msg ${m.me ? "me" : ""}"><b>${esc2(m.name)}</b>${esc2(m.text)}${m.me ? "" : `<span style="display:flex;gap:6px;margin-top:4px"><button data-p="mute" data-i="${i}" style="font:600 10px Inter,Arial;padding:2px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#cbbfe6">Mute</button><button data-p="report" data-i="${i}" style="font:600 10px Inter,Arial;padding:2px 7px;border-radius:6px;border:1px solid rgba(227,166,75,.5);background:transparent;color:#e3a64b">Report</button></span>`}</div>`).join("") || `<p class="note2">No messages yet. Say hi.</p>`}<p class="note2" style="font-size:10px;opacity:.6">Chat is kept and checked to keep everyone safe.</p></div><div class="send"><input id="phoneChat" maxlength="120" placeholder="Message the room" autocomplete="off"><button data-p="chatsend">Send</button></div></div>`;
  }
  if (!inRoom) return `<div class="app"><p class="note2" style="margin-top:60px">Voice is with friends in your room. Open Play together, make a room or join one, then talk here.</p></div>`;
  if (!voice.ok) return `<div class="app"><p class="note2" style="margin-top:60px">Voice is for players 18 and over. Add your birth date to your Feelz Machine account to switch it on.</p></div>`;
  return `<div class="app"><button class="vbtn ${voice.on ? "on" : ""}" data-p="voice">${voice.on ? "Talking<br><small>tap to mute</small>" : "Tap to talk"}</button><p class="note2">${voice.on ? "Everyone in the room with voice on can hear you." : "Your microphone stays off until you tap."}</p></div>`;
}
RADIO.draw = function () {
  if (!RADIO.open) return;
  // Typing a message: keep what's typed and keep the keyboard up while the phone redraws.
  const was = $("phoneChat"), typing = was && document.activeElement === was, draft = was ? was.value : "", caret = was ? was.selectionStart : 0;
  const d = RADIO.now || {}, title = d.song || "Nothing playing", cover = d.cover || "cover.webp";
  const lists = `<div class="lists"><button data-p="list" data-i="album" class="${RADIO.queue ? "" : "on"}">♫ G.I.L.L. album</button>${RADIO.lists === null ? `<span style="font-size:11px;opacity:.6">Loading your playlists…</span>` : RADIO.lists.length ? RADIO.lists.map(p => `<button data-p="list" data-i="${p.id}" class="${RADIO.listName === p.name && RADIO.queue ? "on" : ""}">▶ ${p.name.replace(/[<>&"]/g, "")} <small style="opacity:.6">(${p.track_count})</small></button>`).join("") : `<span style="font-size:11px;opacity:.6">Sign in to Feelz Machine and make a playlist to play it here.</span>`}</div>`;
  const I = { prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>', next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>', play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>' };
  const ctl = `<div class="ctl"><button data-p="prev" aria-label="previous">${I.prev}</button><button class="big" data-p="play" aria-label="play or pause">${RADIO.paused ? I.play : I.pause}</button><button data-p="next" aria-label="next">${I.next}</button></div>`;
  const top = `<div class="top"><div class="mode"><button data-p="style" data-i="phone" class="${RADIO.style === "phone" ? "on" : ""}">Phone</button><button data-p="style" data-i="walkman" class="${RADIO.style === "walkman" ? "on" : ""}">Walkman</button></div><button class="x" data-p="close">Close</button></div>`;
  const apps = `<div class="apps">${[["music", "♫ Music"], ["chat", "💬 Chat"], ["voice", "🎙 Voice"], ["drone", "⚡ Drone"]].map(([k, t]) => `<button data-p="app" data-i="${k}" class="${(RADIO.app || "music") === k ? "on" : ""}">${t}</button>`).join("")}</div>`;
  const tm = `<div class="tm"><span id="plCur">0:00</span><span id="plDur">${RADIO.len ? fmtT(RADIO.len) : "0:00"}</span></div>`;
  $("playerBody").innerHTML = RADIO.style === "phone"
    ? (RADIO.app && RADIO.app !== "music" ? `<div class="ph"><div class="scr" style="--cov:url('${String(cover).replace(/'/g, "%27")}')"><div class="notch"></div>${top}${apps}${phoneApp()}</div></div>` : `<div class="ph"><div class="scr" style="--cov:url('${String(cover).replace(/'/g, "%27")}')"><div class="notch"></div>${top}${apps}<div class="art" style="background-image:url('${String(cover).replace(/'/g, "%27")}')"></div><div class="t">${title.replace(/[<>&"]/g, "")}</div><div class="a">${RADIO.listName.replace(/[<>&"]/g, "")} · Feelz Machine</div><div class="bar"><i id="plBar"></i></div>${tm}${ctl}${lists}</div></div>`)
    : `<div class="wk">${top}<div class="cas"><div class="lab">${title.replace(/[<>&"]/g, "")}</div><div class="reels"><div class="reel"></div><div class="reel"></div></div></div><div class="a" style="margin-top:8px">${RADIO.listName.replace(/[<>&"]/g, "")}</div>${ctl}${lists}</div>`;
  RADIO.el.classList.toggle("paused", RADIO.paused);
  const pc = $("phoneChat"); if (pc && draft) pc.value = draft; if (pc && typing) { pc.focus({ preventScroll: true }); try { pc.setSelectionRange(caret, caret); } catch (e) { /* fine */ } }
  if (pc) { pc.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") playerCmd("chatsend"); }); const ms = $("phoneMsgs"); if (ms) ms.scrollTop = ms.scrollHeight; }
  miniDraw();
  // On a short screen (a phone on its side) the whole player shrinks to fit, never cut off.
  if (typing) return;   // the phone keyboard is up: don't shrink the phone under the thumb
  requestAnimationFrame(() => { const b = $("playerBody").firstElementChild; if (!b) return; const k = Math.min(1, (innerHeight - 96) / Math.max(1, b.offsetHeight)); RADIO.el.style.transformOrigin = "bottom right"; RADIO.el.style.transform = k < 1 ? `scale(${k.toFixed(3)})` : ""; });
};
addEventListener("resize", () => { if (RADIO.open && !(document.activeElement && document.activeElement.id === "phoneChat")) RADIO.draw(); });
// The music button only shows in free roam; on the title screen and in missions it's away.
setInterval(() => { if (RADIO.btn && !(state === "play" && mission && mission.def.free)) RADIO.btn.style.display = "none"; }, 400);
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
function radioTick() {
  if (!albumCovers.done && ONLINE && S.missions) albumCovers();   // the real artwork, before the phone is ever opened
  const free = state === "play" && mission && mission.def.free;
  if (RADIO.btn) RADIO.btn.style.display = free ? "block" : "none";
  { const mp = $("miniPlayer"); if (mp) mp.style.visibility = free ? "" : "hidden"; }   // the map and menus stay clear; the song plays on
  // The phone stays open in build mode too (T opens chat there); a mission or a menu puts it away.
  if (!free && !(state === "build" && mission && mission.def.free) && RADIO.open && !(typeof isBag === "function" && isBag(RADIO.app) && state !== "title")) togglePlayer(false);
  if ((radioTick.mt = (radioTick.mt || 0) + 1) % 30 === 0) miniDraw();
  if (RADIO.open && music.ac && RADIO.len) { const bar = $("plBar"); const el = music.ac.currentTime - (music.t0 || 0); if (bar) bar.style.width = Math.min(100, (el / RADIO.len) * 100) + "%"; const cu = $("plCur"); if (cu) cu.textContent = fmtT(Math.min(el, RADIO.len)); const du = $("plDur"); if (du) du.textContent = fmtT(RADIO.len); }
}

/* ---------- the wild: forests to forage in, and animals that give ----------
   Out past the places, on the open land, there are forests: trees, berry bushes, mushrooms
   and beehives to forage, chickens to chase for eggs, cows to milk and alpacas to shear. What
   you gather you keep, eat, or sell to other players at the market. Nothing here is hurt.
   (Stand-ins drawn in code for now; the Meshy versions swap in later.) */
Object.assign(ITEMS, {
  egg: ["Eggs", "\u{1F95A}"], milk: ["Milk", "\u{1F95B}"], wool: ["Wool", "\u{1F9F6}"],
  berries: ["Berries", "\u{1FAD0}"], mushroom: ["Mushrooms", "\u{1F344}"], honey: ["Honey", "\u{1F36F}"]
});
const WILD = { spots: [], chickens: [], made: false };
const wildMat = {
  cap: new THREE.MeshStandardMaterial({ color: 0xd94b3a, roughness: 0.6 }), stem: new THREE.MeshStandardMaterial({ color: 0xf1e8d6, roughness: 0.8 }),
  hive: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.7 }), wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9 }),
  hen: new THREE.MeshStandardMaterial({ color: 0xf6f1e6, roughness: 0.8 }), comb: new THREE.MeshStandardMaterial({ color: 0xd8262a, roughness: 0.6 }),
  beak: new THREE.MeshStandardMaterial({ color: 0xf2a52b, roughness: 0.6 }), berry: new THREE.MeshStandardMaterial({ color: 0x5b2a86, roughness: 0.5 })
};
function wildMushroom(x, z) {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6), wildMat.stem), c = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), wildMat.cap);
    const ox = (i - 1) * 0.16, oz = (i % 2) * 0.1; s.position.set(ox, 0.09, oz); c.position.set(ox, 0.17, oz); g.add(s, c);
  }
  g.position.set(x, terrainAt(x, z), z); scene.add(g); FAR_CULL.push(g); return g;
}
function wildHive(x, z) {
  const g = new THREE.Group(), post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1, 0.12), wildMat.wood); post.position.y = 0.5;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.45), wildMat.hive); box.position.y = 1.25;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.06, 0.55), wildMat.wood); roof.position.y = 1.53;
  g.add(post, box, roof); g.position.set(x, terrainAt(x, z), z); g.traverse(o => { if (o.isMesh) o.castShadow = !phone; }); scene.add(g); FAR_CULL.push(g); return g;
}
function wildHen(x, z) {
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), wildMat.hen); body.scale.set(1, 0.85, 1.25); body.position.y = 0.26;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), wildMat.hen); head.position.set(0, 0.46, 0.2);
  const comb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.1), wildMat.comb); comb.position.set(0, 0.56, 0.2);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.08, 6), wildMat.beak); beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.45, 0.31);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 6), wildMat.hen); tail.rotation.x = -0.9; tail.position.set(0, 0.36, -0.24);
  g.add(body, head, comb, beak, tail); g.position.set(x, terrainAt(x, z), z); scene.add(g); FAR_CULL.push(g);
  const h = { g, home: { x, z }, tx: x, tz: z, wait: Math.random() * 3, run: 0, egg: 0 }; WILD.chickens.push(h); return h;
}
async function wildTree(name, x, z, h) {
  const src = await staticNature(name); if (!src) return;
  const m = src.clone(true), b = new THREE.Box3().setFromObject(m), sz = b.getSize(new THREE.Vector3());
  m.scale.setScalar(h / Math.max(0.01, sz.y)); m.rotation.y = Math.random() * 6.28;
  const b2 = new THREE.Box3().setFromObject(m); m.position.set(x - (b2.min.x + b2.max.x) / 2, terrainAt(x, z) - b2.min.y, z - (b2.min.z + b2.max.z) / 2);
  m.traverse(o => { if (o.isMesh) { o.castShadow = !phone; o.receiveShadow = true; } }); scene.add(m); FAR_CULL.push(m);
  return m;
}
const natureCache = {};
function staticNature(name) { return natureCache[name] || (natureCache[name] = loadGLB("models/nature/" + name + ".glb").then(g => g.scene).catch(() => null)); }
// The forests: on open land outside the places, a few big stands of trees with clearings in them.
async function makeWild() {
  if (WILD.made || !CITY.length) return; WILD.made = true;
  const r = rng(4242), open = (x, z, pad = 2) => !inPlace(x, z) && !onRoad(x, z, pad) && !onRiver(x, z, pad) && ridgeAt(x, z) < 0.3 && !blocked(x, z, 1);
  const trees = ["commontree_1", "commontree_2", "commontree_3", "commontree_4", "commontree_5", "twistedtree_1", "twistedtree_3"];
  const centres = [];
  for (let t = 0; t < 400 && centres.length < (phone ? 4 : BUSY ? 10 : 7); t++) {
    const x = 30 + r() * (WORLD_W - 60), z = 30 + r() * (WORLD_H - 60);
    if (open(x, z, 18) && (!GG || GGR.at(x, z) === "f") && !centres.some(c => Math.hypot(c.x - x, c.z - z) < 70)) centres.push({ x, z });
  }
  const jobs = [];
  for (const c of centres) {
    WILD.spots.push({ kind: "forest", x: c.x, z: c.z, label: "FOREST" });
    for (let i = 0; i < (GG ? 0 : phone ? 18 : 34); i++) { const a = r() * 6.28, d = 6 + r() * 30, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; if (open(x, z)) jobs.push(wildTree(trees[Math.floor(r() * trees.length)], x, z, 6 + r() * 6)); }
    for (let i = 0; i < 5; i++) { const a = r() * 6.28, d = 4 + r() * 24, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; if (open(x, z)) { jobs.push(placeThing("w-berrybush", x, z, r() * 6.28, 1.4, { h: 1.3, pad: 0 }).then(m => m || wildTree("bush_common_flowers", x, z, 1.3))); WILD.spots.push({ kind: "berries", x, z, t: 0 }); } }
    for (let i = 0; i < 4; i++) { const a = r() * 6.28, d = 3 + r() * 22, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; if (open(x, z)) { wildMushroom(x, z); WILD.spots.push({ kind: "mushroom", x, z, t: 0 }); } }
    { const x = c.x + 8, z = c.z - 6; if (open(x, z)) { wildHive(x, z); WILD.spots.push({ kind: "honey", x, z, t: 0 }); } }
  }
  // chickens by the townships, out on the open ground at their edges
  for (const q of S.quadrants.filter(q => districtOf(q) === "lc").slice(0, 4)) {
    for (let t = 0; t < 30; t++) { const x = q.x0 - 14 + r() * (q.w + 28), z = q.z0 - 14 + r() * 12; if (open(x, z)) { for (let i = 0; i < 4; i++) wildHen(x + (r() - 0.5) * 6, z + (r() - 0.5) * 6); break; } }
  }
  await Promise.all(jobs);
}
// ACTION by something that gives: pick, gather, collect an egg (if you've caught the hen), milk, shear.
function wildAction() {
  if (!koda || !(mission && mission.def.free)) return false;
  const near = (x, z, r) => Math.hypot(x - koda.pos.x, z - koda.pos.z) < r;
  const now = performance.now() / 1000;
  for (const s of WILD.spots) {
    if (s.kind === "forest" || !near(s.x, s.z, 2)) continue;
    if (s.t > now) { toast("Nothing more here yet. Come back in a while.", 2); return true; }
    s.t = now + 90; const n = s.kind === "honey" ? 1 : 2 + Math.floor(Math.random() * 2);
    giveItem(s.kind, n); popText(`+${n} ${ITEMS[s.kind][0].toUpperCase()}`); sfxUnlock(); return true;
  }
  for (const h of WILD.chickens) {
    if (!near(h.g.position.x, h.g.position.z, 1.3)) continue;
    if (h.egg > now) { toast("She's got no egg for you right now.", 2); return true; }
    h.egg = now + 120; giveItem("egg", 1); popText("+1 EGGS"); sfxUnlock(); return true;
  }
  for (const a of LIFE.animals) {
    const p = a.root.position; if (!near(p.x, p.z, 2.4)) continue;
    const give = { cow: "milk", alpaca: "wool" }[a.kind]; if (!give) continue;
    if ((a.gave || 0) > now) { toast("Leave her be for a while.", 2); return true; }
    a.gave = now + 120; giveItem(give, 1); popText("+1 " + ITEMS[give][0].toUpperCase()); sfxUnlock(); return true;
  }
  return false;
}
// Hens peck about and run from him; caught (he gets right up to one) she'll give an egg.
function wildTick(dt) {
  if (!WILD.made && state === "play" && mission && mission.def.free) makeWild();
  if (!koda) return;
  const t = performance.now() / 1000;
  for (const h of WILD.chickens) {
    const p = h.g.position; if (Math.abs(p.x - koda.pos.x) > 60 || Math.abs(p.z - koda.pos.z) > 60) continue;
    const kd = Math.hypot(koda.pos.x - p.x, koda.pos.z - p.z);
    if (kd < 4 && kd > 1.1) { h.tx = p.x - (koda.pos.x - p.x) / kd * 6; h.tz = p.z - (koda.pos.z - p.z) / kd * 6; h.run = 1; }
    const dx = h.tx - p.x, dz = h.tz - p.z, d = Math.hypot(dx, dz);
    if (d < 0.2) { h.wait -= dt; h.run = 0; h.g.children[1].position.y = 0.46 - (Math.sin(t * 9 + p.x) > 0.6 ? 0.12 : 0); if (h.wait < 0) { const a = Math.random() * 6.28, r = Math.random() * 5; h.tx = h.home.x + Math.cos(a) * r; h.tz = h.home.z + Math.sin(a) * r; h.wait = 1 + Math.random() * 4; } continue; }
    const sp = h.run ? 4.2 : 0.9, step = Math.min(d, sp * dt), nx = p.x + dx / d * step, nz = p.z + dz / d * step;
    if (onRoad(nx, nz, 0.3) || blocked(nx, nz, 0.2)) { h.tx = h.home.x; h.tz = h.home.z; continue; }
    p.set(nx, terrainAt(nx, nz) + Math.abs(Math.sin(t * (h.run ? 16 : 8))) * 0.04, nz);
    h.g.rotation.y = angleLerp(h.g.rotation.y, Math.atan2(dx, dz), Math.min(1, dt * 8));
  }
}

/* ---------- the player market ----------
   A board in each town where players trade with each other: someone who likes chasing hens
   sells eggs, someone who'd rather not forage buys them. The game sells none of this itself.
   Prices are the seller's; the buyer's Feelz credits go to the seller (supabase/gill_market.sql).
   (The board is drawn in code for now; the Meshy version swaps in later.) */
const MARKETS = [];
const MKT = { open: false, tab: "buy", lots: [], mine: [], el: null, busy: false };
const SELLABLE = ["egg", "milk", "wool", "berries", "mushroom", "honey", "fish", "maize", "pumpkin", "carrot", "treat", "seeds_maize", "seeds_pumpkin", "seeds_carrot"];
function marketBoard(x, z, yaw) {
  const g = new THREE.Group(), wood = new THREE.MeshStandardMaterial({ color: 0x3b2f6e, roughness: 0.7 });
  for (const s of [-1.3, 1.3]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.6, 0.14), wood); p.position.set(s, 1.3, 0); g.add(p); }
  const c = document.createElement("canvas"); c.width = 512; c.height = 256; const k = c.getContext("2d");
  const gr = k.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, "#2a1f4a"); gr.addColorStop(1, "#120f1f"); k.fillStyle = gr; k.fillRect(0, 0, 512, 256);
  k.strokeStyle = "#6a32c9"; k.lineWidth = 8; k.strokeRect(8, 8, 496, 240);
  k.fillStyle = "#f3ecff"; k.font = "900 84px Impact, Arial Black, sans-serif"; k.textAlign = "center"; k.fillText("MARKET", 256, 120);
  k.fillStyle = "#6a32c9"; k.font = "800 30px Inter, Arial, sans-serif"; k.fillText("BUY & SELL WITH PLAYERS", 256, 190);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.4, 0.1), [wood, wood, wood, wood, new THREE.MeshBasicMaterial({ map: t }), new THREE.MeshBasicMaterial({ map: t })]);
  board.position.y = 2.0; g.add(board);
  const table = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.9), wood); table.position.set(0, 0.85, 0.9); g.add(table);
  for (const [sx, sz] of [[-1.1, 0.55], [1.1, 0.55], [-1.1, 1.25], [1.1, 1.25]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.85, 0.07), wood); l.position.set(sx, 0.42, sz); g.add(l); }
  g.position.set(x, terrainAt(x, z), z); g.rotation.y = yaw; g.traverse(o => { if (o.isMesh) o.castShadow = !phone; }); scene.add(g); FAR_CULL.push(g);
  blockers.push({ minX: x - 1.4, maxX: x + 1.4, minZ: z - 0.4, maxZ: z + 0.4, top: terrainAt(x, z) + 2.7, base: terrainAt(x, z), mats: [], prop: "market" });
  MARKETS.push({ x, z, g });
}
function placeMarkets() {
  if (placeMarkets.done || !CITY.length) return; placeMarkets.done = true;
  for (const q of S.quadrants) {
    const cx = q.x0 + q.w / 2, cz = q.z0 + q.d / 2;
    for (let t = 0; t < 40; t++) {
      const a = t * 0.7, d = 10 + t * 0.8, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!onRoad(x, z, 2.5) && !blocked(x, z, 2) && !onRiver(x, z, 2)) { marketBoard(x, z, Math.atan2(cx - x, cz - z)); break; }
    }
  }
}
const marketNear = () => koda && MARKETS.some(m => Math.hypot(m.x - koda.pos.x, m.z - koda.pos.z) < 3.2);
(function makeMarketUI() {
  const el = document.createElement("div"); el.id = "market";
  el.innerHTML = `<style>
    #market { position: fixed; inset: 0; z-index: 47; display: none; align-items: center; justify-content: center; background: rgba(20,15,36,.55); font-family: Inter, Arial, sans-serif; }
    #market.show { display: flex; }
    #market .mk { width: min(640px, 94vw); max-height: 86vh; overflow: auto; touch-action: pan-y; overscroll-behavior: contain; background: rgba(20,15,36,.96); border: 1px solid rgba(106, 50, 201,.35); border-radius: 18px; padding: 16px; color: #f3ecff; }
    #market h2 { margin: 0; font: 900 20px Inter, Arial, sans-serif; letter-spacing: .06em; }
    #market .tabs { display: flex; gap: 8px; margin: 12px 0; }
    #market button { font: 800 13px Inter, Arial, sans-serif; color: #f3ecff; background: rgba(255,255,255,.07); border: 1px solid rgba(106, 50, 201,.28); border-radius: 10px; padding: 8px 12px; cursor: pointer; }
    #market button.on, #market button.go { background: #6a32c9; color: #ffffff; border-color: #6a32c9; }
    #market button:disabled { opacity: .4; }
    #market .row { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 12px; background: rgba(255,255,255,.05); margin-bottom: 6px; }
    #market .row .n { flex: 1; min-width: 0; }
    #market .row small { opacity: .65; }
    #market input { width: 70px; font: 800 14px Inter, Arial, sans-serif; padding: 7px; border-radius: 8px; border: 1px solid rgba(106, 50, 201,.35); background: #0d0a18; color: #fff; }
    #market .note { font-size: 12px; opacity: .7; margin: 6px 0 10px; }
  </style><div class="mk" id="mkCard"></div>`;
  document.body.appendChild(el); MKT.el = el;
  el.addEventListener("click", e => { if (e.target === el) return closeMarket(); const b = e.target.closest("button"); if (!b || b.disabled) return; marketCmd(b.dataset); });
  addEventListener("keydown", e => { if (MKT.open && e.code === "Escape") { e.stopImmediatePropagation(); closeMarket(); } }, true);
})();
async function openMarket() {
  MKT.open = true; MKT.el.classList.add("show");
  if (state === "play") { MKT.paused = true; state = "paused"; }
  drawMarket(); await loadMarket(); drawMarket();
}
function closeMarket() { MKT.open = false; MKT.el.classList.remove("show"); if (MKT.paused && state === "paused") { state = "play"; lastT = performance.now(); } MKT.paused = false; }
async function loadMarket() {
  if (!online()) return;
  try {
    const { data: u } = await ONLINE.auth.getUser(); MKT.me = u && u.user && u.user.id;
    const { data } = await ONLINE.from("gill_market").select("id,seller,seller_name,item,qty,price,buyer,sold_at").order("created_at", { ascending: false }).limit(120);
    MKT.lots = (data || []).filter(l => !l.buyer && l.seller !== MKT.me);
    MKT.mine = (data || []).filter(l => l.seller === MKT.me);
  } catch (e) { MKT.err = true; }
}
const esc = s => String(s == null ? "" : s).replace(/[<>&"]/g, "");
function drawMarket() {
  const name = k => ITEMS[k] ? `${ITEMS[k][1]} ${ITEMS[k][0]}` : esc(k);
  let body;
  if (!online()) body = `<p class="note">Sign in to Feelz Machine to trade with other players. What you sell is paid in Feelz credits.</p>`;
  else if (MKT.tab === "buy") body = MKT.lots.length ? MKT.lots.map(l => `<div class="row"><div class="n"><b>${name(l.item)} ×${l.qty}</b><br><small>from ${esc(l.seller_name) || "a player"}</small></div><b>${money(l.price)}</b><button class="go" data-buy="${l.id}" ${wallet() >= l.price ? "" : "disabled"}>Buy</button></div>`).join("") : `<p class="note">Nothing for sale right now. Gather something and be the first to sell.</p>`;
  else if (MKT.tab === "sell") {
    const have = SELLABLE.filter(k => (life.items[k] || 0) > 0);
    body = `<p class="note">Set your price for the whole lot. It's paid to you as soon as someone buys, even if you're not playing.</p>` + (have.length ? have.map(k => `<div class="row"><div class="n"><b>${name(k)}</b><br><small>you have ${life.items[k]}</small></div><input type="number" min="1" max="${Math.min(99, life.items[k])}" value="${Math.min(6, life.items[k])}" id="q_${k}" aria-label="how many"><input type="number" min="1" max="5000" value="30" id="p_${k}" aria-label="price"><button class="go" data-sell="${k}">Sell</button></div>`).join("") : `<p class="note">You've nothing to sell yet. Eggs, milk, wool, berries, mushrooms, honey, fish and crops all sell here.</p>`);
  } else body = MKT.mine.length ? MKT.mine.map(l => `<div class="row"><div class="n"><b>${name(l.item)} ×${l.qty}</b><br><small>${l.buyer ? "Sold" : "On sale"}</small></div><b>${money(l.price)}</b>${l.buyer ? "" : `<button data-cancel="${l.id}">Take back</button>`}</div>`).join("") : `<p class="note">You've nothing on sale.</p>`;
  $("mkCard").innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><h2>MARKET</h2><button data-close="1">Done</button></div>
    <div class="tabs"><button data-tab="buy" class="${MKT.tab === "buy" ? "on" : ""}">Buy</button><button data-tab="sell" class="${MKT.tab === "sell" ? "on" : ""}">Sell</button><button data-tab="mine" class="${MKT.tab === "mine" ? "on" : ""}">My lots</button><span style="margin-left:auto;align-self:center;font-weight:800">${money(wallet())}</span></div>${body}`;
}
async function marketCmd(d) {
  if (d.close) return closeMarket();
  if (d.tab) { MKT.tab = d.tab; return drawMarket(); }
  if (MKT.busy) return; MKT.busy = true;
  try {
    if (d.buy) {
      const { data, error } = await ONLINE.rpc("gill_market_buy", { p_id: +d.buy });
      if (error) toast(/Not enough/.test(error.message) ? "Not enough credits." : /first/.test(error.message) ? "Someone got there first." : "Couldn't buy that. Try again.", 2.5);
      else { credits = data.credits; giveItem(data.item, data.qty); if (typeof gillLog === "function") gillLog("market", "bought " + data.qty + " " + data.item, { id: +d.buy }); popText(`+${data.qty} ${(ITEMS[data.item] || [data.item])[0].toUpperCase()}`); sfxUnlock(); }
    }
    if (d.sell) {
      const k = d.sell, q = Math.max(1, Math.min(+$("q_" + k).value || 1, life.items[k] || 0, 99)), p = Math.max(1, Math.min(+$("p_" + k).value || 1, 5000));
      if ((life.items[k] || 0) < q) { toast("You don't have that many.", 2); }
      else {
        const nm = (window.GILL_ME && window.GILL_ME.name) || (typeof coop !== "undefined" && coop.name) || "A player";
        const { error } = await ONLINE.rpc("gill_market_list", { p_item: k, p_qty: q, p_price: p, p_name: nm });
        if (error) toast(/20 lots/.test(error.message) ? "You have 20 lots up already." : "Couldn't put that up for sale. Try again.", 2.5);
        else { if (typeof gillLog === "function") gillLog("market", `listed ${q} ${k} for ${p}`, { item: k, qty: q, price: p }); life.items[k] -= q; lifeSave(); drawHotbar(); toast(`On sale: ${q} ${ITEMS[k][0].toLowerCase()} for ${money(p)}.`, 2.5); MKT.tab = "mine"; }
      }
    }
    if (d.cancel) {
      const { data, error } = await ONLINE.rpc("gill_market_cancel", { p_id: +d.cancel });
      if (error) toast("That lot has gone.", 2); else { giveItem(data.item, data.qty); toast("Back in your bag.", 2); }
    }
  } catch (e) { toast("The market didn't answer. Try again.", 2.5); }
  MKT.busy = false; await loadMarket(); drawMarket();
}
function marketTick() {
  if (!placeMarkets.done && state === "play" && mission && mission.def.free) placeMarkets();
  if (state === "play" && marketNear() && !marketTick.hinted) { marketTick.hinted = true; popText("ACTION: MARKET"); }
  if (!marketNear()) marketTick.hinted = false;
}

// Who's playing: every open game joins one presence channel; the Games page counts it.
(function playingBeacon() {
  if (!ONLINE) return;
  try {
    const id = Math.random().toString(36).slice(2, 12);
    const ch = ONLINE.channel("ghosthouse-online", { config: { presence: { key: id } } });
    ch.subscribe(s => { if (s === "SUBSCRIBED") ch.track({ at: Date.now() }); });
  } catch (e) { /* offline is fine */ }
})();

/* ---------- the town keeps time ----------
   People live by the clock: the pavements fill for the morning and evening rush and thin out late
   at night; mornings they're off to the taxis, middays at the stalls, evenings the taxis bring them
   home. They get in and out of the minibus taxis themselves, pets find their way round things and
   wait at the kerb for cars, and people say what they think when Koda comes by. */
function routineNow() {
  const h = DAY.hour;
  if (h < 5) return { cap: 0.25, shop: 0.08, hail: 0.12, pace: 1, drop: 0.3 };
  if (h < 7) return { cap: 0.6, shop: 0.12, hail: 0.45, pace: 1.15, drop: 0.2 };
  if (h < 9) return { cap: 1, shop: 0.15, hail: 0.55, pace: 1.3, drop: 0.25 };
  if (h < 16) return { cap: 0.8, shop: 0.45, hail: 0.2, pace: 1, drop: 0.45 };
  if (h < 19) return { cap: 1, shop: 0.3, hail: 0.25, pace: 1.25, drop: 0.85 };
  if (h < 22) return { cap: 0.6, shop: 0.3, hail: 0.15, pace: 1, drop: 0.6 };
  return { cap: 0.35, shop: 0.1, hail: 0.12, pace: 1, drop: 0.4 };
}
const walkerCap = () => Math.max(2, Math.round(WALKER_N * routineNow().cap * (GG ? ggPeople() : 1)));   // busier in the city centres, quiet in the villages

/* Into the taxi: the one who hailed it walks to the sliding door and climbs in; sometimes someone
   climbs out first, home from wherever they were. */
function taxiDoor(c, from) {
  const P = c.g.position, y = c.g.rotation.y, sx = Math.cos(y), sz = -Math.sin(y), fx = Math.sin(y), fz = Math.cos(y);
  const sign = ((from.x - P.x) * sx + (from.z - P.z) * sz) >= 0 ? 1 : -1;
  return { x: P.x + sx * sign * 1.3 - fx * 0.6, z: P.z + sz * sign * 1.3 - fz * 0.6, fx: sx * sign, fz: sz * sign };
}
function taxiBoard(p, c) {
  p.board = { c, t: 0, at: { x: c.g.position.x, z: c.g.position.z } };
  if (Math.random() < routineNow().drop) {
    const o = ambient.find(o => o !== p && o.job === "walk" && o.gone > 0 && o.q === p.q && !o.board);
    if (o) {
      const d = taxiDoor(c, p.a.pos);
      o.gone = 0; o.mode = null; o.to = null; o.wait = 0.6; o.a.root.visible = true;
      o.a.pos.set(d.x, floorAt(d.x, d.z), d.z); o.a.face(Math.atan2(d.fx, d.fz), 1);
    }
  }
}
function taxiBoardStep(p, dt) {
  const b = p.board, a = p.a, c = b.c; b.t += dt;
  const P = c.g.position;
  if (!c.g.visible || Math.hypot(P.x - b.at.x, P.z - b.at.z) > 5 || b.t > 7) { p.board = null; p.wait = 1; a.play("idle"); a.update(dt); return; }
  c.dwell = Math.max(c.dwell || 0, 0.6);
  const d = taxiDoor(c, a.pos), dx = d.x - a.pos.x, dz = d.z - a.pos.z, L = Math.hypot(dx, dz);
  if (L < 0.35) { a.root.visible = false; p.board = null; p.gone = 40 + Math.random() * 60; return; }
  const st = Math.min(L, 1.5 * dt);
  a.pos.set(a.pos.x + dx / L * st, 0, a.pos.z + dz / L * st); a.pos.y = floorAt(a.pos.x, a.pos.z);
  a.face(Math.atan2(dx, dz), Math.min(1, dt * 6)); a.play("walk"); a.update(dt);
}

/* Pets find their way: round a wall or a stall rather than through it, and they wait on the
   pavement while a car goes by. Stuck too long, the pet comes round to him. */
function carComing(x, z) {
  for (const c of TRAFFIC) if (c.g.visible && (c.v || 0) > 1 && Math.abs(c.g.position.x - x) < 9 && Math.abs(c.g.position.z - z) < 9) return true;
  return !!(driving && Math.abs(CAR.v || 0) > 1 && Math.hypot(koda.pos.x - x, koda.pos.z - z) < 9);
}
function petStep(a, p, ux, uz, step) {
  if (onRoad(p.x + ux * 2, p.z + uz * 2, 0.3) && !onRoad(p.x, p.z, 0.3) && carComing(p.x + ux * 3, p.z + uz * 3)) { a.stuckT = 0; return null; }
  const tries = a.lastTurn ? [a.lastTurn, 0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8] : [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8];
  for (const t of tries) {
    const c = Math.cos(t), s = Math.sin(t), rx = ux * c + uz * s, rz = -ux * s + uz * c;
    const nx = p.x + rx * step, nz = p.z + rz * step;
    if (blocked(nx, nz, 0.3) || blocked(p.x + rx * 0.8, p.z + rz * 0.8, 0.3)) continue;
    a.lastTurn = t === 0 ? 0 : t; a.stuckT = 0;
    return [nx, nz];
  }
  a.stuckT = (a.stuckT || 0) + 1 / 60;
  if (a.stuckT > 3 && koda) { const b = freeSpot(koda.pos.x - Math.sin(koda.yaw) * 1.6, koda.pos.z - Math.cos(koda.yaw) * 1.6, 0.5); a.stuckT = 0; return [b.x, b.z]; }
  return null;
}
// Where a pet waits: at his heel, just behind and to one side, not underfoot.
function petHeel() { const y = koda.yaw; return { x: koda.pos.x - Math.sin(y) * 1.3 + Math.cos(y) * 0.7, z: koda.pos.z - Math.cos(y) * 1.3 - Math.sin(y) * 0.7 }; }

/* What people think, out loud: a few words over their head when Koda comes by. */
const THOUGHTS = {
  hi: ["Heita!", "Sharp sharp.", "Howzit, Koda.", "Eita, my bra.", "Ayeye!", "Molo!", "Hola, neighbour."],
  run: ["Eish, slow down!", "Where's the fire?", "Hayi, careful!", "Running like the taxi's leaving."],
  car: ["Watch the road, bra!", "Nice ride!", "Ai, the speed!", "Mind the kids!", "Where'd you get that car?"],
  pet: ["Cute dog!", "Is he friendly?", "Look at that one, so good.", "Can I pet him?"],
  night: ["Late to be out, hey.", "Go home, it's late.", "Stay safe out here.", "Quiet tonight."],
  rain: ["This rain, neh.", "Should've brought an umbrella.", "Rain's good for the gardens."],
  rush: ["Can't miss my taxi.", "Late for work again.", "Haai, the queues today."],
  music: ["What's that song? It's hot.", "Turn that up!", "Who's this artist?", "That's a vibe."],
  thief: ["That's the one with the bounty!", "Thief! Somebody catch him!", "Don't look at me, I saw nothing."],
  stare: ["Can I help you?", "You're staring, bra.", "Something on my face?"]
};
const THINK = { el: null, live: [], gap: 0, v: new THREE.Vector3(), stareT: 0 };
(function makeThink() {
  const el = document.createElement("div"); el.id = "think";
  el.innerHTML = `<style>
    #think { position: fixed; inset: 0; pointer-events: none; z-index: 21; }
    #think .b { position: absolute; transform: translate(-50%, -100%); max-width: 200px; padding: 6px 10px; border-radius: 12px; background: rgba(20,15,36,.9); border: 1px solid rgba(106, 50, 201,.45); color: #f3ecff; font: 800 12px 'Arial Narrow', Arial, sans-serif; letter-spacing: .02em; white-space: nowrap; opacity: 0; transition: opacity .25s; }
    #think .b.on { opacity: 1; }
    #think .b::after { content: ""; position: absolute; left: 50%; bottom: -6px; margin-left: -6px; border: 6px solid transparent; border-bottom: 0; border-top-color: rgba(106, 50, 201,.45); }
  </style>`;
  document.body.appendChild(el); THINK.el = el;
})();
function thinkPick(kd, carNear) {
  const R = THOUGHTS, h = DAY.hour, pick = l => l[Math.floor(Math.random() * l.length)];
  if (typeof myBounty !== "undefined" && myBounty && Math.random() < 0.7) return pick(R.thief);
  if (carNear) return pick(R.car);
  if (koda.sprinting && kd < 3) return pick(R.run);
  if (THINK.stareT > 4) { THINK.stareT = 0; return pick(R.stare); }
  const roll = Math.random();
  if (LIFE.pet && roll < 0.3) return pick(R.pet);
  if (typeof RADIO !== "undefined" && RADIO.queue && !RADIO.paused && roll < 0.45) return pick(R.music);
  if (SKY.w.rain > 0.3 && roll < 0.6) return pick(R.rain);
  if ((h > 21.5 || h < 5) && roll < 0.6) return pick(R.night);
  if (((h > 6 && h < 9) || (h > 16 && h < 18.5)) && roll < 0.5) return pick(R.rush);
  return pick(R.hi);
}
function thinkTick(dt) {
  if (!koda || state !== "play") { for (const t of THINK.live) t.el.remove(); THINK.live = []; return; }
  THINK.gap -= dt;
  const moving = driving ? Math.abs(CAR.v || 0) > 5 : koda.moving;
  THINK.stareT = moving ? 0 : THINK.stareT + dt;
  if (THINK.gap <= 0 && THINK.live.length < 3) {
    const people = [];
    for (const w of WALKERS) if (w.a.root.visible) people.push(w);
    for (const p of ambient) if (p.a.root.visible) people.push(p);
    const r = driving ? 9 : 3.5, now = performance.now() / 1000;
    let best = null, bd = r;
    for (const p of people) { const d = Math.hypot(p.a.pos.x - koda.pos.x, p.a.pos.z - koda.pos.z); if (d < bd && !(p.saidAt > now - 25)) { bd = d; best = p; } }
    if (best && (!driving || Math.abs(CAR.v || 0) > 6)) {
      best.saidAt = now; THINK.gap = 3.5;
      const el = document.createElement("div"); el.className = "b"; el.textContent = thinkPick(bd, !!driving); THINK.el.appendChild(el);
      requestAnimationFrame(() => el.classList.add("on"));
      THINK.live.push({ p: best, el, t: 3.2 });
      if (best.a.faceTo) best.a.faceTo(koda.pos.x, koda.pos.z, 1);
    }
  }
  for (let i = THINK.live.length - 1; i >= 0; i--) {
    const t = THINK.live[i]; t.t -= dt;
    const v = THINK.v.set(t.p.a.pos.x, t.p.a.pos.y + 2.05, t.p.a.pos.z).project(camera);
    const off = v.z > 1 || !t.p.a.root.visible;
    if (t.t <= 0 || off) { t.el.remove(); THINK.live.splice(i, 1); continue; }
    t.el.style.left = ((v.x + 1) / 2 * innerWidth) + "px"; t.el.style.top = ((1 - v.y) / 2 * innerHeight) + "px";
    if (t.t < 0.3) t.el.classList.remove("on");
  }
}

/* Your car in a shared room: friends see it where you parked it. Drive off in someone else's and
   that's theft, with a bounty on you like a stolen dog or horse. Caught, the car goes back. */
const REMOTE_CARS = new Map(), CAR_IGNORE = {};
function coopCarMeta() {
  const c = PARKED_CARS.find(o => o.mine && !o.stolenFrom);
  return c ? { m: c.kind.m, paint: c.paint || null, x: +c.x.toFixed(1), z: +c.z.toFixed(1), yaw: +(c.yaw || 0).toFixed(2) } : null;
}
function coopRetrack() { try { if (coop.ch) coop.ch.track(coopMeta()); } catch (e) { /* offline */ } }
function dropRemoteCar(id) {
  const c = REMOTE_CARS.get(id); if (!c) return; REMOTE_CARS.delete(id);
  const i = PARKED_CARS.indexOf(c); if (i >= 0) PARKED_CARS.splice(i, 1); if (driving !== c) scene.remove(c.g);
}
async function coopCarsSync() {
  if (!coop.ch) return;
  let st = {}; try { st = coop.ch.presenceState(); } catch (e) { return; }
  for (const id of [...REMOTE_CARS.keys()]) if (!st[id] || !st[id][0] || !st[id][0].car) dropRemoteCar(id);
  for (const [id, v] of Object.entries(st)) {
    const m = v && v[0] && v[0].car; if (id === coop.id || !m) continue;
    const key = `${m.m}|${m.paint}|${m.x}|${m.z}`;
    if (CAR_IGNORE[id] === key) continue;
    const have = REMOTE_CARS.get(id); if (have && have.key === key) continue;
    if (have) dropRemoteCar(id);
    const k = CAR_KINDS.find(q => q.m === m.m); if (!k) continue;
    REMOTE_CARS.set(id, { key, loading: true });
    const c = await makeCar(k, m.paint).catch(() => null);
    if (!c || !REMOTE_CARS.has(id) || REMOTE_CARS.get(id).key !== key) { if (c) scene.remove(c.g); continue; }
    c.paint = m.paint; c.x = m.x; c.z = m.z; c.yaw = m.yaw || 0; c.ownerId = id; c.key = key;
    hoverPose(c, 0.016, c.x, c.z, c.yaw, 0); PARKED_CARS.push(c); REMOTE_CARS.set(id, c);
  }
}
// ACTION at a friend's car: the first press says whose it is, a second press takes it.
function carTheftOk(c) {
  const who = coopWho(c.ownerId) || {}, nm = who.name || "someone", now = performance.now();
  if (!(c.warnAt > now - 4000)) { c.warnAt = now; toast(`That's ${nm}'s car. Press ACTION again to take it, but that's stealing.`, 3.5); return false; }
  const id = c.ownerId; c.stolenFrom = id; c.ownerId = null; c.mine = false;
  REMOTE_CARS.delete(id); CAR_IGNORE[id] = c.key;
  try { coop.ch.send({ type: "broadcast", event: "carsteal", payload: { to: id, from: coop.id, m: c.kind.m } }); } catch (e) { /* offline */ }
  startTheft(id, who, "car"); gillLog("theft", "took " + nm + "'s " + c.kind.name, { victim: id });
  return true;
}
// The owner's side: their parked car drives off with someone else.
function carStolenHeard(m) {
  if (!m || m.to !== coop.id) return;
  for (let i = PARKED_CARS.length - 1; i >= 0; i--) { const c = PARKED_CARS[i]; if (c.mine && !c.stolenFrom) { scene.remove(c.g); PARKED_CARS.splice(i, 1); } }
  life.myCar = null; lifeSave(); coopRetrack();
  const who = coopWho(m.from), nm = (who && who.name) || "Someone";
  pushMsg("task", `${nm} drove off in your car. There's a bounty on them now. Your car's still in your garage: call it from the BAG any time.`, 7);
}
// Leaving a stolen car: it's parked where you left it, but it never joins your garage.
function stolenPark(c) {
  if (carView.was != null) { const w = carView.was; carView.was = null; if (cam.view === 1 && w !== 1) setView(w, true); }
  c.x = koda.pos.x; c.z = koda.pos.z; c.mine = false; PARKED_CARS.push(c);
  const s = freeSpot(koda.pos.x + Math.cos(c.yaw) * 2.2, koda.pos.z - Math.sin(c.yaw) * 2.2, 0.5);
  koda.pos.set(s.x, groundAt(s.x, s.z), s.z); koda.root.visible = true;
  pushMsg("note", "Parked. It isn't yours, so it won't go in your garage.", 3.5);
}
function dropStolenCar() {
  if (driving && driving.stolenFrom) leaveCar();
  for (let i = PARKED_CARS.length - 1; i >= 0; i--) if (PARKED_CARS[i].stolenFrom) { scene.remove(PARKED_CARS[i].g); PARKED_CARS.splice(i, 1); }
}
function townTick(dt) {
  try { driversTick(dt); paxTick(dt); } catch (e) {}
  if (GG) try { ggStreamTick(dt); ggTrainTick(dt); ggLampTick(); } catch (e) {}
  try { cabinsTick(dt); } catch (e) {}
  warpTick(dt); actionTick(dt); prankTick(dt); popTick(); if (typeof flyTick === "function") flyTick(dt);
  if (typeof garageTick === "function") garageTick(dt);
  if (typeof houseDoorsTick === "function") houseDoorsTick(dt);
  if (typeof kitTick === "function") kitTick(dt);
  thinkTick(dt); doorsTick(dt);
  townTick.sync = (townTick.sync || 0) - dt;
  if (townTick.sync <= 0) { townTick.sync = 2; if (coop.ch) coopCarsSync(); }
}

/* ---------- inside the car, and its door ----------
   In the cockpit view there's a cabin round you: the dash, the wheel on its column turning as you
   steer, the pillars either side of the windscreen and a mirror. Drivers sit on the right, as at
   home. Getting in or out, the driver's door swings open and shut. */
const CABIN_MAT = new THREE.MeshStandardMaterial({ color: 0x1c1826, roughness: 0.8 }), TRIM_MAT = new THREE.MeshStandardMaterial({ color: 0x3b2f6e, roughness: 0.5 });
const carWidth = c => Math.min(2.4, c.kind.len * 0.42);
function makeCabin(c) {
  const k = c.kind, w = carWidth(c), eye = k.eye || 1.0, seat = k.seat || 0.2, g = new THREE.Group();
  const dash = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.32, 0.55), CABIN_MAT); dash.position.set(0, eye - 0.5, seat + 0.78); g.add(dash);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.04, 0.6), TRIM_MAT); lip.position.set(0, eye - 0.33, seat + 0.76); g.add(lip);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.22), CABIN_MAT); hood.position.set(-0.38, eye - 0.3, seat + 0.62); g.add(hood);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.4, 8), CABIN_MAT); col.rotation.x = Math.PI / 2 - 0.45; col.position.set(-0.38, eye - 0.42, seat + 0.55); g.add(col);
  const wheel = new THREE.Group(); wheel.position.set(-0.38, eye - 0.36, seat + 0.4); wheel.rotation.x = -0.45;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 8, 28), CABIN_MAT); wheel.add(rim);
  for (const a of [0, 2.1, 4.2]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.02), TRIM_MAT); sp.position.set(Math.sin(a) * 0.085, Math.cos(a) * 0.085, 0); sp.rotation.z = -a; wheel.add(sp); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), TRIM_MAT); hub.rotation.x = Math.PI / 2; wheel.add(hub);
  g.add(wheel);
  for (const s of [-1, 1]) { const pil = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.75, 0.08), CABIN_MAT); pil.position.set(s * w * 0.46, eye - 0.02, seat + 0.9); pil.rotation.x = -0.5; g.add(pil); }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.95, 0.05, 0.5), CABIN_MAT); roof.position.set(0, eye + 0.34, seat + 0.55); g.add(roof);
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.03), TRIM_MAT); mirror.position.set(0, eye + 0.22, seat + 0.7); g.add(mirror);
  g.visible = false; c.body.add(g); c.cabin = { g, wheel };
}
function cabinTick() {
  const c = driving, on = !!(c && cam.view === 4 && !c.kind.ride);
  if (c && on && !c.cabin) makeCabin(c);
  for (const o of [c, cabinTick.last]) if (o && o.cabin) o.cabin.g.visible = on && o === c;
  if (on) c.cabin.wheel.rotation.z = -(DASH.wheel || 0) * Math.PI / 180;
  cabinTick.last = c;
  if (DASH.el) DASH.el.classList.toggle("has3d", on);
}
// The driver's door: a panel in the car's paint, hinged at its front edge, opens and closes.
function carDoor(c) {
  if (!c || c.kind.ride || !c.body) return;
  if (!c.door) {
    const w = carWidth(c), L = Math.min(1.25, c.kind.len * 0.24), H = Math.min(0.95, (c.kind.eye || 1) * 0.75);
    let col = 0xf4f4f2; c.body.traverse(o => { if (o.isMesh && o.material && o.material.color && col === 0xf4f4f2) col = o.material.color.getHex(); });
    const hinge = new THREE.Group(); hinge.position.set(-w / 2, (c.kind.eye || 1) - 0.55, (c.kind.seat || 0.2) + 0.55);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.06, H, L), new THREE.MeshStandardMaterial({ color: c.paint || col, roughness: 0.35, metalness: 0.3 }));
    panel.position.set(0, 0, -L / 2); hinge.add(panel);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.07, H * 0.4, L * 0.8), new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.7 }));
    glass.position.set(0, H * 0.45, -L / 2); hinge.add(glass);
    hinge.visible = false; c.body.add(hinge); c.door = { hinge, t: 0 };
  }
  c.door.t = 1.1; c.door.hinge.visible = true;
  DOORS.add(c);
}
const DOORS = new Set();
function doorsTick(dt) {
  for (const c of DOORS) {
    const d = c.door; d.t -= dt;
    const k = d.t > 0.8 ? (1.1 - d.t) / 0.3 : d.t > 0.3 ? 1 : Math.max(0, d.t / 0.3);
    d.hinge.rotation.y = 1.1 * Math.min(1, k) * (k < 1 ? k * (2 - k) : 1);
    if (d.t <= 0) { d.hinge.visible = false; DOORS.delete(c); }
  }
}

/* ---------- the warp ----------
   Getting into or out of a car, and going into or out of a building, he warps: a violet ring
   opens on the ground and sparks rise, in and gone in half a second. */
const WARPS = [];
const warpMat = new THREE.MeshBasicMaterial({ color: 0x8a52ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
function warpFx(x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y + 0.05, z);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 40), warpMat.clone()); ring.rotation.x = -Math.PI / 2; g.add(ring);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.2, 24, 1, true), warpMat.clone()); col.position.y = 1.1; col.material.opacity = 0.35; g.add(col);
  const sparks = [];
  for (let i = 0; i < 18; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), warpMat.clone()); const a = Math.random() * 6.28, r = 0.2 + Math.random() * 0.5; s.position.set(Math.cos(a) * r, Math.random() * 0.4, Math.sin(a) * r); s.userData.v = 1.5 + Math.random() * 2.5; g.add(s); sparks.push(s); }
  scene.add(g); WARPS.push({ g, ring, col, sparks, t: 0 });
}
function warpTick(dt) {
  for (let i = WARPS.length - 1; i >= 0; i--) {
    const w = WARPS[i]; w.t += dt; const k = w.t / 0.6;
    w.ring.scale.setScalar(1 + k * 3); w.ring.material.opacity = 0.9 * (1 - k);
    w.col.scale.set(1 - k * 0.6, 1 + k * 0.4, 1 - k * 0.6); w.col.material.opacity = 0.35 * (1 - k);
    for (const s of w.sparks) { s.position.y += s.userData.v * dt; s.material.opacity = 1 - k; }
    if (k >= 1) { scene.remove(w.g); w.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); WARPS.splice(i, 1); }
  }
}

/* ---------- what ACTION does here ----------
   The action button says what it will do: Get in, Get out, Go in, Pick, Milk, Market... */
function actionLabel() {
  if (!koda || !(state === "play")) return "ACTION";
  const near = (x, z, r) => Math.hypot(x - koda.pos.x, z - koda.pos.z) < r;
  if (typeof FLY !== "undefined" && FLY.on) return FLY.on.ground ? "GET OUT" : "LAND FIRST";
  if (typeof craftNear === "function" && craftNear()) return "FLY";
  if (driving) return "GET OUT";
  if (koda.riding) return "GET OFF";
  if (typeof marketNear === "function" && marketNear()) return "MARKET";
  if (typeof dealerNear === "function" && dealerNear()) return "MOTORS";
  if (typeof pumpNear === "function" && pumpNear()) return "FUEL UP";
  for (const s of WILD.spots) if (s.kind !== "forest" && near(s.x, s.z, 2)) return s.kind === "honey" ? "TAKE HONEY" : "PICK";
  for (const h of WILD.chickens) if (near(h.g.position.x, h.g.position.z, 1.3)) return "TAKE EGG";
  for (const a of LIFE.animals) { if (!near(a.root.position.x, a.root.position.z, 2.4)) continue; if (a.kind === "cow") return "MILK"; if (a.kind === "alpaca") return "SHEAR"; if (a.stray) return "PET"; }
  if (typeof nearHorse === "function" && nearHorse()) return "RIDE";
  if (typeof carNear === "function" && carNear()) return "GET IN";
  if (typeof slideNear === "function" && slideNear()) return "SLIDE";
  if (typeof placed !== "undefined") {
    const p = placed.find(m => LIFE_USE.has(m.rec.kind) && near(m.rec.x, m.rec.z, Math.max(m.rec.w, m.rec.d) / 2 + 1.6));
    if (p) return { chest: "OPEN", bed: "SLEEP", sign: "READ", door: "OPEN", switch: "SWITCH", bench: "SIT" }[p.rec.kind] || "USE";
  }
  return "ACTION";
}
function actionTick(dt) {
  actionTick.t = (actionTick.t || 0) - dt; if (actionTick.t > 0) return; actionTick.t = 0.2;
  const b = $("btnAction"); if (!b) return;
  const l = actionLabel(); if (b.textContent !== l) b.textContent = l;
}

/* The screen stays on while you play (where the browser allows it). */
const WAKE = { lock: null, busy: false };
async function wakeTick() {
  const want = state === "play" && document.visibilityState === "visible";
  if (want && !WAKE.lock && !WAKE.busy && navigator.wakeLock) {
    WAKE.busy = true;
    try { WAKE.lock = await navigator.wakeLock.request("screen"); WAKE.lock.addEventListener("release", () => { WAKE.lock = null; }); } catch (e) { /* not allowed here */ }
    WAKE.busy = false;
  } else if (!want && WAKE.lock) { try { WAKE.lock.release(); } catch (e) { /* gone already */ } WAKE.lock = null; }
}
setInterval(wakeTick, 3000);

/* ---------- hacked drones: a prank ----------
   The phone's Drone app hacks a passing drone and sends it to zap someone: a friend in your room
   or a passer-by. It drops out of the sky, zaps, and flies off. Whoever got zapped jolts and sees
   only "a rogue drone": not who sent it. A minute's cool-down so nobody's zapped all day. */
const PRANK = { next: 0, flights: [], mat: null };
const PRANK_WAIT = 60000;
function prankTargets() {
  const out = [];
  if (typeof coop !== "undefined" && coop.ch) for (const [id, o] of coop.others) { if (!o.root) continue; const d = Math.hypot(o.root.position.x - koda.pos.x, o.root.position.z - koda.pos.z); if (d < 160) out.push({ id, name: ((typeof coopWho === "function" && coopWho(id)) || {}).name || "Friend", d }); }
  const p = ambient.filter(p => p.a && p.a.root.parent).sort((a, b) => dist2(a.a.pos, koda.pos) - dist2(b.a.pos, koda.pos))[0];
  if (p && dist2(p.a.pos, koda.pos) < 40) out.push({ id: "npc", name: "A passer-by", d: dist2(p.a.pos, koda.pos), p });
  return out.sort((a, b) => a.d - b.d).slice(0, 5);
}
function prankApp() {
  if (!(mission && mission.def.free)) return `<div class="app"><p class="note2" style="margin-top:60px">Drones can only be hacked in free roam.</p></div>`;
  const wait = Math.max(0, Math.ceil((PRANK.next - Date.now()) / 1000)), list = prankTargets();
  const rows = list.map((t, i) => `<button data-p="zap" data-i="${i}" ${wait ? "disabled" : ""} style="display:flex;justify-content:space-between;width:100%;margin:6px 0;padding:10px 12px;border-radius:10px;border:1px solid rgba(169,138,224,.4);background:rgba(106,50,201,.25);color:#fff;font:700 13px Inter,Arial"><span>${String(t.name).replace(/[<>&"]/g, "")}</span><span>${Math.round(t.d)} m · ZAP</span></button>`).join("");
  return `<div class="app"><p class="note2" style="margin-top:14px">Hack a drone and send it to zap someone. They won't know it was you.</p>${wait ? `<p class="note2"><b>Drone recharging: ${wait} s</b></p>` : ""}${rows || `<p class="note2">Nobody close enough. Friends in your room show up here, and so do people walking by.</p>`}</div>`;
}
function prankZap(i) {
  if (Date.now() < PRANK.next) return;
  const t = prankTargets()[+i]; if (!t) return;
  PRANK.next = Date.now() + PRANK_WAIT; gillLog("zap", t.name, { target: t.id });
  if (t.id === "npc") { prankFly(t.p.a.pos.x, t.p.a.pos.z, () => { try { t.p.a.play(t.p.a.has("hit") ? "hit" : "idle", { once: true }); } catch (e) { /* fine */ } popText("ZAP!"); }); return; }
  const o = coop.others.get(t.id); if (!o) return;
  try { coop.ch.send({ type: "broadcast", event: "dronezap", payload: { to: t.id, x: o.root.position.x, z: o.root.position.z } }); } catch (e) { /* offline */ }
  prankFly(o.root.position.x, o.root.position.z, null, o.root);
  pushMsg("note", `Drone sent. ${t.name} won't know who did it.`, 3);
}
// Heard from the room: a drone is on its way to someone, maybe us.
function prankHeard(m) {
  if (!m || !koda) return;
  if (m.to === coop.id) prankFly(koda.pos.x, koda.pos.z, () => {
    attackLock = Math.max(attackLock, 0.9); koda.play(koda.has("hit") ? "hit" : "idle", { once: true });
    popText("ZAPPED!"); toast("A rogue drone zapped you. No idea who sent it.", 3); sfxHit(true);
  }, koda.root);
  else { const o = coop.others.get(m.to); prankFly(m.x, m.z, null, o && o.root); }
}
async function prankFly(x, z, onZap, follow) {
  const src = await loadDrone();
  const g = new THREE.Group();
  if (src) { const b = src.clone(true), bx = new THREE.Box3().setFromObject(b), s = bx.getSize(new THREE.Vector3()); b.scale.setScalar(1.1 / Math.max(s.x, s.y, s.z)); g.add(b); }
  if (!PRANK.mat) PRANK.mat = new THREE.MeshBasicMaterial({ color: 0xb58cff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 1, 6), PRANK.mat); bolt.visible = false; g.add(bolt);
  const gy = groundAt(x, z); g.position.set(x + 30, gy + 30, z + 30); scene.add(g);
  PRANK.flights.push({ g, bolt, x, z, gy, t: 0, onZap, follow, zapped: false });
}
function prankTick(dt) {
  for (const f of PRANK.flights.slice()) {
    f.t += dt;
    if (f.follow && f.follow.parent) { f.x = f.follow.position.x; f.z = f.follow.position.z; f.gy = groundAt(f.x, f.z); }
    const hx = f.x, hz = f.z, hy = f.gy + 3.2;
    if (f.t < 2) { const k = f.t / 2, e = 1 - (1 - k) * (1 - k); f.g.position.set(hx + 30 * (1 - e), hy + 27 * (1 - e), hz + 30 * (1 - e)); }
    else if (f.t < 2.6) {   // the zap: a flickering bolt down to the target
      f.g.position.set(hx, hy, hz); f.bolt.visible = Math.random() < 0.8; f.bolt.scale.y = 2.4; f.bolt.position.y = -1.3;
      if (!f.zapped) { f.zapped = true; if (f.onZap) f.onZap(); }
    } else if (f.t < 4.5) { f.bolt.visible = false; const k = (f.t - 2.6) / 1.9; f.g.position.set(hx - 25 * k, hy + 30 * k * k, hz + 10 * k); }
    else { scene.remove(f.g); PRANK.flights.splice(PRANK.flights.indexOf(f), 1); }
    f.g.rotation.y += dt * 3;
  }
  if (RADIO.open && RADIO.app === "drone" && (prankTick.t = (prankTick.t || 0) - dt) <= 0) { prankTick.t = 1; RADIO.draw(); }
}

/* ---------- keeping everyone safe online ----------
   Everything said and done with other players goes in the log on our side: chat, reports,
   market sales, thefts, zaps, joining rooms. The server flags chat that asks for contact details,
   meet-ups, pictures or secrets, and threats. Chat needs a Feelz Machine account; muted and
   banned players are held back by the server, not just here. Players who aren't confirmed adults
   can't send phone numbers, emails or social handles at all. */
const SAFETY = { st: null, muted: new Set(), pop: 0, popCh: null, logged: false };
const CONTACT_RE = /(\+?\d[\d\s().-]{7,}\d)|([a-z0-9._%+-]+\s*(@|\(at\)| at )\s*[a-z0-9.-]+\s*(\.|dot)\s*(com|co|net|org|za|io))|\b(insta(gram)?|snap(chat)?|whats ?app|tik ?tok|telegram|discord|kik|facebook|messenger|my number|dm me|add me on)\b/i;
const roomName = () => (typeof coop !== "undefined" && coop.ch) ? coop.code + (coop.shard > 1 ? "-" + coop.shard : "") : null;
async function gillLog(kind, body = null, data = {}) {
  if (!ONLINE) return null;
  try {
    const { data: r, error } = await ONLINE.rpc("gill_log", { p_kind: kind, p_body: body, p_data: data, p_room: roomName(), p_cid: coop.id, p_player: coopName() });
    if (error) return null; return r;
  } catch (e) { return null; }
}
async function safetyStatus() {
  if (!ONLINE) return null;
  try { const { data } = await ONLINE.rpc("gill_my_status"); SAFETY.st = data || null; } catch (e) { SAFETY.st = null; }
  return SAFETY.st;
}
const safetyBanned = () => !!(SAFETY.st && SAFETY.st.banned);
async function safeChatSend(text) {
  if (!text || !coop.ch) return false;
  if (!SAFETY.st) await safetyStatus();
  if (!SAFETY.st || !SAFETY.st.signed_in) { toast("Sign in to Feelz Machine to chat.", 3); return false; }
  if (!SAFETY.st.adult && CONTACT_RE.test(text)) { toast("Phone numbers, emails and social handles can't be shared in chat.", 3.5); gillLog("blocked", text); return false; }
  const r = await gillLog("chat", text, { c: coop.colour });
  if (!r) { toast("Chat isn't available right now. Try again.", 2.5); return false; }
  if (r.ok === false) { toast(r.why === "muted" ? "You're muted in chat for now." : r.why === "banned" ? "Your account can't chat right now." : r.why === "slow" ? "Slow down a little." : "Sign in to Feelz Machine to chat.", 3); return false; }
  return true;
}
async function safetyReport(i) {
  const m = PHONE_CHAT[+i]; if (!m || m.me) return;
  if (!SAFETY.st || !SAFETY.st.signed_in) { toast("Sign in to Feelz Machine to report someone.", 3); return; }
  const evidence = PHONE_CHAT.slice(-25).map(q => ({ name: q.name, text: q.text, me: !!q.me, cid: q.cid || null }));
  try { const { error } = await ONLINE.rpc("gill_report", { p_room: roomName(), p_cid: m.cid || "", p_name: m.name, p_reason: "Reported from chat: " + m.text.slice(0, 200), p_evidence: evidence }); if (error) throw error; toast("Reported. We'll look at it. You can mute them too.", 3.5); }
  catch (e) { toast("Couldn't send the report. Try again.", 2.5); }
}
function safetyMute(i) {
  const m = PHONE_CHAT[+i]; if (!m || m.me || !m.cid) return;
  SAFETY.muted.add(m.cid);
  for (let k = PHONE_CHAT.length - 1; k >= 0; k--) if (PHONE_CHAT[k].cid === m.cid) PHONE_CHAT.splice(k, 1);
  toast(`${m.name} is muted. You won't see their messages.`, 3);
}
// How many people are in the world right now: everyone playing joins one presence channel.
function popTick() {
  if (!ONLINE || SAFETY.popCh || state !== "play" || !(mission && mission.def.free)) return;
  try {
    const ch = ONLINE.channel("gill-world", { config: { presence: { key: coop.id } } });
    const count = () => { SAFETY.pop = Object.keys(ch.presenceState()).length; const el = $("popChip"); if (el) el.textContent = `● ${SAFETY.pop} online`; };
    ch.on("presence", { event: "sync" }, count);
    ch.subscribe(s => { if (s === "SUBSCRIBED") ch.track({ at: Date.now() }); });
    SAFETY.popCh = ch;
    if (!$("popChip")) { const c = document.createElement("div"); c.id = "popChip"; c.textContent = "● online"; c.style.cssText = "font:700 11px Inter,Arial,sans-serif;color:#b9f5c9;background:rgba(11,8,20,.8);border:1px solid rgba(89,196,138,.35);border-radius:999px;padding:5px 10px;white-space:nowrap"; const row = document.querySelector(".hud-row"); if (row) row.insertBefore(c, row.firstChild); else { c.style.position = "fixed"; c.style.top = "10px"; c.style.left = "50%"; c.style.transform = "translateX(-50%)"; c.style.zIndex = 30; document.body.appendChild(c); } }
    if (!SAFETY.logged) { SAFETY.logged = true; safetyStatus(); gillLog("session"); }
  } catch (e) { /* offline */ }
}

/* ---------- the Ghosthouse hub look ----------
   The menus wear the Ghosthouse command hub's skin from the FiveM server: dark violet glass with
   faint cracks, a violet edge, narrow uppercase headings with a rule under them, and square-cut
   violet buttons. On a big screen the backpack docks to the right like the hub, so the city stays
   in view; on a phone it fills the middle. */
(function hubSkin() {
  const css = document.createElement("style");
  css.textContent = `
  :root { --gh-ink: #120f1f; --gh-deep: #1f1740; --gh-violet: #6a32c9; --gh-violet-dim: #7c3fb0; --gh-bone: #f3ecff; --gh-bone-dim: #c6b7e6; --gh-faint: #9086b8; }
  .pack-card, #market .mk, .card, .map-card {
    background:
      repeating-linear-gradient(115deg, transparent 0 40px, rgba(7,5,12,.35) 41px 43px, transparent 44px 90px),
      repeating-linear-gradient(25deg, transparent 0 60px, rgba(7,5,12,.28) 61px 63px, transparent 64px 130px),
      radial-gradient(ellipse 120% 80% at 30% 20%, rgba(124,63,176,.18), transparent 55%),
      radial-gradient(ellipse 100% 70% at 80% 80%, rgba(74,58,160,.16), transparent 55%),
      linear-gradient(160deg, rgba(31,23,64,.95), rgba(9,7,16,.97) 70%) !important;
    border: 1px solid rgba(106, 50, 201,.4) !important; border-radius: 6px !important;
    box-shadow: -24px 0 60px rgba(0,0,0,.55), 0 10px 40px rgba(0,0,0,.4) !important;
    color: var(--gh-bone) !important; font-family: 'Arial Narrow', Arial, 'Segoe UI', sans-serif;
    backdrop-filter: blur(6px) saturate(1.2); -webkit-backdrop-filter: blur(6px) saturate(1.2);
  }
  .pack-card h3, #market h2 { font-size: 13.5px !important; letter-spacing: .1em !important; text-transform: uppercase; font-weight: 800; color: var(--gh-violet) !important; border-bottom: 1px solid rgba(106, 50, 201,.25); padding: 10px 0 7px; margin: 6px 0 8px !important; }
  .pack-row button, #market button, .pack-card button, .street-card button {
    background: rgba(106, 50, 201,.14) !important; border: 1px solid rgba(106, 50, 201,.5) !important; color: var(--gh-violet) !important;
    border-radius: 3px !important; text-transform: uppercase; letter-spacing: .06em; font-weight: 700 !important; font-family: 'Arial Narrow', Arial, sans-serif;
  }
  .pack-row button:hover, #market button:hover { background: rgba(106, 50, 201,.28) !important; }
  .pack-row button.on, #market button.on, #market button.go, .pack-card .pack-close { background: linear-gradient(90deg, rgba(106, 50, 201,.55), rgba(106, 50, 201,.3)) !important; color: var(--gh-bone) !important; border-color: var(--gh-violet) !important; }
  .pack-row .it { border-radius: 3px !important; background: rgba(106, 50, 201,.07) !important; border: 1px solid rgba(106, 50, 201,.15); color: var(--gh-bone-dim); }
  .pack-row .sw { border-radius: 50% !important; }
  .pack-nav { position: sticky; top: -18px; z-index: 2; margin: -18px -18px 10px !important; padding: 12px 18px 10px; background: linear-gradient(180deg, rgba(31,23,64,.98), rgba(18,15,31,.94)); border-bottom: 1px solid rgba(106, 50, 201,.25); }
  .pack-nav button { background: transparent !important; border-color: transparent !important; color: var(--gh-bone-dim) !important; font-size: 14px !important; }
  .pack-nav button:hover { background: rgba(106, 50, 201,.1) !important; color: var(--gh-bone) !important; }
  #pack { background: rgba(9,7,16,.45) !important; }
  @media (min-width: 900px) and (pointer: fine) {
    #pack { justify-content: flex-end !important; align-items: stretch !important; background: transparent !important; }
    .pack-card { width: min(840px, 52vw) !important; max-height: none !important; height: 100vh; border-radius: 0 !important; border-right: 0 !important; padding-top: 18px !important; }
  }`;
  document.head.appendChild(css);
})();

/* ---------- a picture for everything ----------
   Every piece, car and bit of gear shows what it looks like, not just its name. Pieces with a
   picture made ahead of time use it; anything else is photographed in the game itself the first
   time it's shown (a small studio shot of the real model), and kept for the rest of the session. */
const THUMB = { r: null, cache: {}, q: Promise.resolve() };
function thumbStudio(obj) {
  // drawn by the game's own renderer into a small picture of its own (no second graphics context)
  if (!THUMB.rt) { THUMB.rt = new THREE.WebGLRenderTarget(160, 160, { colorSpace: THREE.SRGBColorSpace }); THUMB.px = new Uint8Array(160 * 160 * 4); THUMB.cv = document.createElement("canvas"); THUMB.cv.width = THUMB.cv.height = 160; }
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x3b2f6e, 1.5)); const d = new THREE.DirectionalLight(0xffffff, 2.4); d.position.set(4, 7, 5); sc.add(d);
  sc.add(obj); obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), r = Math.max(0.05, s.length() / 2);
  const cam = new THREE.PerspectiveCamera(32, 1, r / 100, r * 20); cam.position.set(c.x + r * 1.55, c.y + r * 0.95, c.z + r * 1.9); cam.lookAt(c);
  const was = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(), sh = renderer.shadowMap.enabled;
  renderer.setRenderTarget(THUMB.rt); renderer.setClearColor(0x000000, 0); renderer.shadowMap.enabled = false; renderer.clear(); renderer.render(sc, cam);
  renderer.readRenderTargetPixels(THUMB.rt, 0, 0, 160, 160, THUMB.px);
  renderer.setRenderTarget(was); renderer.setClearColor(cc, ca); renderer.shadowMap.enabled = sh;
  const g = THUMB.cv.getContext("2d"), im = g.createImageData(160, 160);
  for (let y = 0; y < 160; y++) im.data.set(THUMB.px.subarray((159 - y) * 640, (160 - y) * 640), y * 640);   // the picture comes out upside down
  g.putImageData(im, 0, 0);
  const url = THUMB.cv.toDataURL("image/webp", 0.85); sc.remove(obj); return url;
}
async function thumbObject(key) {
  const [t, n] = [key.slice(0, 1), key.slice(2)];
  if (t === "m") { const src = await staticModel(n); return src ? src.clone(true) : null; }
  if (t === "g") { const src = await gearModel(n); return src ? src.clone(true) : null; }
  if (t === "b") { const [mat, col] = n.split("|"); let bm = BLOCK_MATS[mat] || BLOCK_MATS.stone; if (bm && col) { bm = bm.clone(); bm.color.set(col); } return new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 1), bm); }
  return null;
}
function thumbFor(key) {
  if (!THUMB.cache[key]) THUMB.cache[key] = (THUMB.q = THUMB.q.then(async () => { try { const o = await thumbObject(key); return o ? thumbStudio(o) : null; } catch (e) { return null; } }));
  return THUMB.cache[key];
}
// Fill every <img data-thumb="kind:name"> under root that has no picture yet.
function thumbFill(root) {
  if (!root) return;
  for (const im of root.querySelectorAll("img[data-thumb]")) {
    if (im.dataset.done) continue; im.dataset.done = 1;
    const k = im.dataset.thumb, fileOk = im.getAttribute("src");
    const shoot = () => thumbFor(k).then(u => { if (u) im.src = u; else im.style.visibility = "hidden"; });
    if (fileOk) im.onerror = () => { im.onerror = null; shoot(); }; else shoot();
  }
}
window.GILL_THUMB = thumbFill;

// Dressing Koda: the picture slides over so he stands clear of the style menu, not behind it.
function styleOffset() {
  const on = typeof shown === "function" && shown("style"), card = on && document.querySelector(".style-card");
  if (on && card) {
    const W = innerWidth, H = innerHeight, cw = card.getBoundingClientRect().width;
    const want = Math.round(Math.min(W * 0.4, (cw + 40) / 2 + W * (W < 900 ? 0.09 : 0.04)));
    if (!camera.view || camera.view.offsetX !== want || camera.view.fullWidth !== W) camera.setViewOffset(W, H, want, 0, W, H);
  } else if (camera.view && camera.view.enabled) camera.clearViewOffset();
}

/* ---------- a tidy HUD ----------
   The middle of the screen is for the game. Everything else sits in blocks at the sides: on the
   right, one column (clock, music, camera, pause; hearts; what's playing; the car's dash); on the
   left, where you are, the map and the messages. Nothing floats over the middle. */
(function tidyHud() {
  const css = document.createElement("style");
  css.textContent = `
  .hud-right { flex-direction: column; align-items: flex-end; gap: 6px; max-width: min(330px, 40vw); }
  .hud-right #miniPlayer { position: static; display: none; max-width: 100%; }
  .hud-right #miniPlayer.show { display: flex; }
  /* Touch screens: the thumbs' corner stays clear. The song plays on; the phone (music button) shows it. */
  @media (pointer: coarse) { #miniPlayer, #miniPlayer.show { display: none !important; } }
  .hud-right #dash:not(.cockpit) { position: static; transform: none; max-width: 100%; flex-wrap: nowrap; gap: 6px; padding: 6px 10px; border-radius: 16px; }
  .hud-right #dash:not(.cockpit) .spd { font-size: 22px; min-width: 44px; }
  .hud-right #dash:not(.cockpit) .gauge { width: 56px; }
  .hud-right #dash:not(.cockpit) button { width: 32px; height: 32px; font-size: 13px; border-radius: 10px; }
  .hud-right #dash.cockpit { position: fixed; }
  .hud-row #btnMusic { position: static !important; }
  #minimap { left: calc(12px + var(--sal)); right: auto; }
  .msgs { left: calc(12px + var(--sal)); right: auto; top: calc(210px + var(--sat)); width: min(250px, 30vw); }
  @media (pointer: coarse) { .msgs { top: calc(170px + var(--sat)); width: min(220px, 30vw); } }
  @media (max-height: 520px) { .msgs { top: calc(165px + var(--sat)); } .msgs > :nth-child(n+3) { display: none; } }`;
  document.head.appendChild(css);
  const place = () => {
    const right = document.querySelector("#hud .hud-right"), row = right && right.querySelector(".hud-row");
    if (!right || !row) return;
    const mb = $("btnMusic"); if (mb && mb.parentNode !== row) { mb.style.cssText = "display:none"; row.insertBefore(mb, $("pauseBtn")); }
    const mini = $("miniPlayer"); if (mini && mini.parentNode !== right) right.appendChild(mini);
    const dash = $("dash"); if (dash && dash.parentNode !== right) right.appendChild(dash);
  };
  place(); setTimeout(place, 0); setTimeout(place, 1500);
})();

// A controller in hand: the on-screen stick and buttons go away; touch the screen again and they're back.
(function padHidesTouch() {
  const css = document.createElement("style"); css.textContent = `body.pad #touch { display: none !important; }`; document.head.appendChild(css);
  let lastPad = 0;
  const check = () => { let on = false; try { on = [...(navigator.getGamepads ? navigator.getGamepads() : [])].some(g => g && g.connected && (g.buttons.some(b => b.pressed) || g.axes.some(a => Math.abs(a) > 0.3))); } catch (e) { /* none */ } if (on) lastPad = performance.now(); document.body.classList.toggle("pad", !!lastPad); };
  setInterval(check, 500);
  addEventListener("gamepadconnected", () => { lastPad = performance.now(); document.body.classList.add("pad"); });
  addEventListener("gamepaddisconnected", () => { lastPad = 0; document.body.classList.remove("pad"); });
  addEventListener("touchstart", () => { lastPad = 0; document.body.classList.remove("pad"); }, { passive: true });
})();

/* ---------- the new Meshy pieces in the world ----------
   The forests' hens, hives, mushrooms and berry bushes, the market board, logs, boulders, cliffs,
   a cave and a hill out in the wild, and the Ghost House itself: the central base, a landmark on
   every map. Each one still has its drawn-in-code stand-in underneath, used if a model can't load. */
async function swapModel(g, name, height, keep = 0) {
  const src = await staticModel(name); if (!src) return false;
  const m = src.clone(true), sz = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
  m.scale.setScalar(height / Math.max(0.01, sz.y));
  const b = new THREE.Box3().setFromObject(m), c = b.getCenter(new THREE.Vector3());
  m.position.set(-c.x, -b.min.y, -c.z);
  m.traverse(o => { if (o.isMesh) { o.castShadow = !phone; o.receiveShadow = true; } });
  g.children.forEach((o, i) => { if (i >= keep) o.visible = false; });
  g.add(m); g.userData.model = m; return true;
}
const _wildHen = wildHen, _wildHive = wildHive, _wildMushroom = wildMushroom, _marketBoard = marketBoard;
wildHen = function (x, z) { const h = _wildHen(x, z); swapModel(h.g, "w-hen", 0.55); return h; };
wildHive = function (x, z) { const g = _wildHive(x, z); swapModel(g, "w-beehive", 1.5); return g; };
wildMushroom = function (x, z) { const g = _wildMushroom(x, z); swapModel(g, "w-mushrooms", 0.45); return g; };
marketBoard = function (x, z, yaw) { _marketBoard(x, z, yaw); const mk = MARKETS[MARKETS.length - 1]; if (mk) swapModel(mk.g, "mk-board", 3.1); };
// More in each forest: fallen logs, boulders, and at the edges a cliff, a cave and a hill.
async function wildExtras() {
  const r = rng(777);
  for (const s of WILD.spots.filter(s => s.kind === "forest")) {
    for (let i = 0; i < 3; i++) { const a = r() * 6.28, d = 5 + r() * 20; placeThing("w-log", s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, r() * 6.28, 3, { h: 0.8, walk: true, pad: 0.3 }); }
    for (let i = 0; i < 2; i++) { const a = r() * 6.28, d = 6 + r() * 22; placeThing("w-boulders", s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, r() * 6.28, 2.6, { h: 1.6, pad: 0.3 }); }
    const a = r() * 6.28, kind = ["x-cliff", "x-cave", "x-hill"][Math.floor(r() * 3)];
    placeThing(kind, s.x + Math.cos(a) * 34, s.z + Math.sin(a) * 34, a + Math.PI, kind === "x-hill" ? 10 : kind === "x-cave" ? 8 : 6, { h: kind === "x-hill" ? 3 : 6, walk: kind !== "x-cave", pad: 0.5 });
  }
  // berry bushes: the Meshy bush beside the stand-in spot
  // (berry bushes are placed with the forest itself, in makeWild)
}
// The Ghost House: the central base, on open ground near the middle of the map.
const HQ = { made: false, x: 0, z: 0 };
async function placeHQ() {
  if (HQ.made || !CITY.length) return; HQ.made = true;
  const cx = WORLD_W / 2, cz = WORLD_H / 2;
  for (let t = 0; t < 80; t++) {
    const a = t * 0.9, d = 20 + t * 4, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (inPlace(x, z) || onRoad(x, z, 12) || onRiver(x, z, 12) || blocked(x, z, 11)) continue;
    let yaw = 0, best = 1e9;
    if (typeof NET !== "undefined") for (const e of NET.edges) { const p = edgeAt(e, e.len / 2), dd = Math.hypot(p.x - x, p.z - z); if (dd < best) { best = dd; yaw = Math.atan2(p.x - x, p.z - z); } }
    const ok = await placeBuilding("ghosthouse", x, z, yaw, 11, 18, true, true);
    if (ok) { HQ.x = x; HQ.z = z; return; }
  }
}
function kitTick(dt = 1 / 60) {
  if (state === "play" && typeof slideTick === "function") slideTick(dt);
  if (state !== "play" || !(mission && mission.def.free)) return;
  if (WILD.made && !kitTick.extras) { kitTick.extras = true; setTimeout(wildExtras, 4000); }
  if (!HQ.made) placeHQ();
}

/* ---------- garage doors ----------
   The buildings with a garage (the fire station, the Ghost House, the boxing gym, the car wash's
   bay) get a roll-up door on the side facing the street. It rolls up when a car or Koda comes to
   it and the bay behind is open to drive into; it rolls down again once they've gone. */
function addGarage(blk, name) {
  const G = garageSpec(name), cx = (blk.minX + blk.maxX) / 2, cz = (blk.minZ + blk.maxZ) / 2;
  // the side facing the nearest road
  let side = "+z", best = 1e9;
  for (const [s, px, pz] of [["+x", blk.maxX + 6, cz], ["-x", blk.minX - 6, cz], ["+z", cx, blk.maxZ + 6], ["-z", cx, blk.minZ - 6]]) {
    for (let k = 1; k <= 6; k++) { const qx = cx + (px - cx) * k / 1.5, qz = cz + (pz - cz) * k / 1.5; if (onRoad(qx, qz, 0.5)) { const d = Math.hypot(qx - cx, qz - cz); if (d < best) { best = d; side = s; } break; } }
  }
  const alongX = side[1] === "z", len = alongX ? blk.maxX - blk.minX : blk.maxZ - blk.minZ, depth = alongX ? blk.maxZ - blk.minZ : blk.maxX - blk.minX;
  const n = Math.min(G.n, Math.max(1, Math.floor(len / (G.w + 1.5)))), dep = Math.min(7, depth * 0.7), H = 3.2;
  const mat = new THREE.MeshStandardMaterial({ color: name === "firestation" ? 0xc0392b : 0x5b5f6a, roughness: 0.55, metalness: 0.35 });
  const ribs = new THREE.CanvasTexture((() => { const c = document.createElement("canvas"); c.width = 8; c.height = 64; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 8, 64); g.fillStyle = "#9a9a9a"; for (let y = 0; y < 64; y += 8) g.fillRect(0, y, 8, 2); return c; })());
  ribs.wrapS = ribs.wrapT = THREE.RepeatWrapping; ribs.repeat.set(1, 4); mat.map = ribs;
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * (G.w + 1.2);
    const fx = side === "+x" ? blk.maxX : side === "-x" ? blk.minX : cx + off, fz = side === "+z" ? blk.maxZ : side === "-z" ? blk.minZ : cz + off;
    const inward = side[0] === "+" ? -1 : 1;
    const bay = alongX ? { minX: fx - G.w / 2, maxX: fx + G.w / 2, minZ: Math.min(fz, fz + inward * dep), maxZ: Math.max(fz, fz + inward * dep), open: false }
      : { minZ: fz - G.w / 2, maxZ: fz + G.w / 2, minX: Math.min(fx, fx + inward * dep), maxX: Math.max(fx, fx + inward * dep), open: false };
    if (!blk.bay) blk.bay = bay; else (blk.bays || (blk.bays = [])).push(bay);
    // the dark inside of the bay, and the door in front of it
    const back = new THREE.Mesh(new THREE.BoxGeometry(alongX ? G.w : dep, H, alongX ? dep : G.w), new THREE.MeshStandardMaterial({ color: 0x15121d, roughness: 1, side: THREE.BackSide }));
    back.position.set((bay.minX + bay.maxX) / 2, blk.base + H / 2, (bay.minZ + bay.maxZ) / 2); back.visible = false; scene.add(back);
    const door = new THREE.Mesh(new THREE.BoxGeometry(alongX ? G.w : 0.12, H, alongX ? 0.12 : G.w), mat);
    const o = side[0] === "+" ? 0.08 : -0.08;
    door.position.set(fx + (alongX ? 0 : o), blk.base + H / 2, fz + (alongX ? o : 0)); door.castShadow = !phone; scene.add(door);
    GARAGE_DOORS.push({ door, back, bay, base: blk.base, H, t: 0 });
  }
}
// blocked() checks blk.bay; a second bay on the same building is checked here too
function garageTick(dt) {
  for (const g of GARAGE_DOORS) {
    const cxb = (g.bay.minX + g.bay.maxX) / 2, czb = (g.bay.minZ + g.bay.maxZ) / 2;
    const who = driving ? { x: koda.pos.x, z: koda.pos.z, r: 11 } : koda ? { x: koda.pos.x, z: koda.pos.z, r: 4 } : null;
    const near = who && Math.hypot(who.x - cxb, who.z - czb) < who.r + Math.max(g.bay.maxX - g.bay.minX, g.bay.maxZ - g.bay.minZ) / 2;
    g.t = Math.max(0, Math.min(1, g.t + (near ? dt : -dt) * 1.2));
    g.door.position.y = g.base + g.H / 2 + g.t * (g.H - 0.3); g.door.scale.y = 1 - g.t * 0.85;
    g.back.visible = g.t > 0.02; g.bay.open = g.t > 0.85;
  }
}

/* ---------- slides you can ride ----------
   Every jungle gym in town (and the ones builders put down) has a slide. Stand by it and press
   ACTION: Koda pops up onto the platform and slides down, sitting, feet first. */
const SLIDES = { list: [], geos: null, t: 0, ride: null };
async function slideScan() {
  if (!SLIDES.geos) { const src = await staticModel("junglegym"); if (!src) return; SLIDES.geos = new Set(); src.traverse(o => { if (o.isMesh) SLIDES.geos.add(o.geometry); }); }
  const found = [];
  scene.traverse(o => { if (o.isMesh && SLIDES.geos.has(o.geometry) && o.visible) found.push(o); });
  SLIDES.list = found.map(mesh => {
    mesh.updateMatrixWorld(true);
    const g = mesh.geometry; if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, w = b.max.x - b.min.x, h = b.max.y - b.min.y, cz = (b.min.z + b.max.z) / 2;
    // Meshy built it with the slide running out along -x: the top at the platform's edge, the foot at the end.
    const top = new THREE.Vector3(b.min.x + w * 0.46, b.min.y + h * 0.46, cz).applyMatrix4(mesh.matrixWorld);
    const foot = new THREE.Vector3(b.min.x + w * 0.03, b.min.y + h * 0.08, cz).applyMatrix4(mesh.matrixWorld);
    const mid = new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, cz).applyMatrix4(mesh.matrixWorld);
    return { top, foot, mid };
  });
}
function slideNear() {
  if (!koda || SLIDES.ride || (typeof carDriving === "function" && carDriving()) || koda.riding) return null;
  let best = null, bd = 2.6;
  for (const s of SLIDES.list) { const d = Math.min(Math.hypot(s.mid.x - koda.pos.x, s.mid.z - koda.pos.z), Math.hypot(s.top.x - koda.pos.x, s.top.z - koda.pos.z) + 0.4); if (d < bd) { bd = d; best = s; } }
  return best;
}
function slideGo() {
  const s = slideNear(); if (!s) return false;
  SLIDES.ride = { s, t: 0, len: 1.25 };
  if (typeof warpFx === "function") warpFx(s.top.x, s.top.y, s.top.z);
  koda.seated = { kind: "slide", lift: 0 };
  attackLock = SLIDES.ride.len + 0.3;   // no walking off mid-slide
  return true;
}
function slideTick(dt) {
  SLIDES.t -= dt; if (SLIDES.t <= 0) { SLIDES.t = 2.5; slideScan(); }
  const r = SLIDES.ride; if (!r) return;
  r.t += dt; const k = Math.min(1, r.t / r.len), e = k * k * (3 - 2 * k), s = r.s;
  const x = s.top.x + (s.foot.x - s.top.x) * e, z = s.top.z + (s.foot.z - s.top.z) * e, y = s.top.y + (s.foot.y - s.top.y) * e;
  const gy = terrainAt(x, z);
  koda.pos.set(x, gy, z); koda.yaw = Math.atan2(s.foot.x - s.top.x, s.foot.z - s.top.z); koda.face(koda.yaw, 1);
  if (koda.seated) koda.seated.lift = y + 0.1 - gy - (koda.hipsH || 0.95);
  if (k >= 1) {
    SLIDES.ride = null; koda.seated = null; koda.model.position.y = koda.baseY; koda.model.position.z = 0;
    const ax = (s.foot.x - s.top.x), az = (s.foot.z - s.top.z), L = Math.hypot(ax, az) || 1, sp = freeSpot(s.foot.x + ax / L * 0.9, s.foot.z + az / L * 0.9, 0.4);
    koda.pos.set(sp.x, groundAt(sp.x, sp.z), sp.z); attackLock = 0; popText("WHEEE");
  }
}
// ACTION by a slide rides it.
{ const _action = action; action = function () { if (state === "play" && slideGo()) return; return _action.apply(this, arguments); }; }

/* ---------- flying: the bush plane and the helicopter ----------
   Both wait by Ghost House HQ. Walk up and press ACTION to get in.
   Plane:  RT (or W / up) is the throttle, LT (S / down) the brakes. Past take-off speed, the
           left stick (or the arrow keys) flies it: left and right bank and turn, up and down
           pitch the nose. Too slow in the air and it sinks. Touch down gently to land.
   Heli:   the left stick (WASD) moves it, RT (Space) climbs, LT (C) comes down, and it turns to
           face where it's going. It can hover anywhere and land anywhere.
   V switches between the chase view and the cockpit. ACTION gets out, on the ground only.
   Buildings are solid: fly into one and you bounce off it and lose a heart. */
const AIR_KINDS = {
  plane: { m: "v-plane", cockpit: "x-cockpit-plane", len: 9, name: "bush plane", top: 62, takeoff: 22, stall: 16, cab: { belt: 0.42, roof: 0.64, eye: 0.55, eyeZ: 0.2, ws: 0.32, half: 0.55 } },
  heli: { m: "v-heli", cockpit: "x-cockpit-heli", len: 10, name: "helicopter", top: 38, cab: { belt: 0.4, roof: 0.7, eye: 0.55 } }
};
const FLY = { on: null, craft: [], cockpit: false, made: false, hud: null, lastHit: 0 };
const AIR_CEIL = 320;
async function makeCraft(kind, x, z, yaw) {
  const K = AIR_KINDS[kind], src = await staticModel(K.m); if (!src) return null;
  const m = src.clone(true), box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
  // Meshy builds them nose to -x, like the cars: turned so the nose points along +z.
  // (the length is along x even when the wings or the rotor are wider, so always turned, and sized by length)
  const k = K.len / size.x;
  m.scale.setScalar(k); m.rotation.y = Math.PI / 2;
  const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3());
  m.position.set(-c.x, -b2.min.y, -c.z);
  m.traverse(o => { if (o.isMesh) { o.castShadow = !phone; o.receiveShadow = true;
    // real glass in the cabin windows, and from inside the shell reads as dark trim (as in the cars)
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const yb = o.geometry.boundingBox, hh = yb.max.y - yb.min.y;
    const band = kind === "plane" ? [0.38, 0.82] : [0.3, 0.9];
    o.material = [].concat(o.material).map(mt => { const t = tintMaterial(mt, { amt: 0, glass: [yb.min.y + hh * band[0], yb.min.y + hh * band[1]] }); t.side = THREE.DoubleSide; return t; })[0]; } });
  const body = new THREE.Group(); body.add(m);
  const g = new THREE.Group(); g.add(body); scene.add(g);
  const cr = { kind, K, g, body, h: b2.max.y - b2.min.y, x, z, y: groundAt(x, z), yaw, pitch: 0, roll: 0, v: 0, vy: 0, vx: 0, vz: 0, rotor: 0, ground: true, home: { x, z, yaw } };
  // the rotor blur: a thin spinning disc over the helicopter
  if (kind === "heli") { const disc = new THREE.Mesh(new THREE.CircleGeometry(K.len * 0.48, 24), new THREE.MeshBasicMaterial({ color: 0x222228, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide })); disc.rotation.x = -Math.PI / 2; disc.position.y = cr.h * 0.98; g.add(disc); cr.disc = disc; }
  placeCraft(cr);
  try { cr.D = cabinDims({ g, body, kind: { m: K.m, cab: K.cab } }); } catch (e) { cr.D = null; }
  return cr;
}
function placeCraft(cr) { cr.g.position.set(cr.x, cr.y, cr.z); cr.g.rotation.set(0, cr.yaw, 0); cr.body.rotation.set(-cr.pitch, 0, cr.roll); }
async function placeAircraft() {
  if (FLY.made || !(typeof HQ !== "undefined" && HQ.x)) return; FLY.made = true;
  // A helipad and an open strip beside HQ: the first clear ground found round it.
  const spot = (r0, need) => { for (let t = 0; t < 120; t++) { const a = t * 0.7, d = r0 + t * 3, x = HQ.x + Math.cos(a) * d, z = HQ.z + Math.sin(a) * d; if (!inPlace(x, z) && !onRoad(x, z, need) && !onRiver(x, z, need) && !blocked(x, z, need) && ridgeAt(x, z) < 0.3) return { x, z }; } return null; };
  const hp = spot(26, 7), pp = spot(40, 9);
  if (hp) { const c = await makeCraft("heli", hp.x, hp.z, 0); if (c) FLY.craft.push(c); }
  if (pp) { const c = await makeCraft("plane", pp.x, pp.z, Math.PI / 2); if (c) FLY.craft.push(c); }
}
function craftNear(r = 6) {
  if (!koda || FLY.on) return null;
  let best = null, bd = r; for (const c of FLY.craft) { const d = Math.hypot(c.x - koda.pos.x, c.z - koda.pos.z); if (d < bd + c.K.len * 0.3) { bd = d; best = c; } }
  return best;
}
function boardCraft(c) {
  FLY.on = c; c.ground = true; koda.root.visible = false; FLY.cockpit = false;
  if (typeof warpFx === "function") warpFx(c.x, c.y, c.z);
  pushMsg("note", c.kind === "plane"
    ? `In the ${c.K.name}. ${padLive() ? "RT is the throttle, LT the brakes; past take-off speed, the stick flies it." : "W for throttle, S for brakes; past take-off speed, the arrow keys fly it."} V for the cockpit. ACTION gets out once you've landed.`
    : `In the ${c.K.name}. ${padLive() ? "RT climbs, LT comes down, the stick moves it." : "Space climbs, C comes down, WASD moves it."} V for the cockpit. ACTION gets out once you've landed.`, 6);
  flyHud(true);
}
function leaveCraft() {
  const c = FLY.on; if (!c) return;
  if (!c.ground) { toast("Land first. Get down to the ground, then get out.", 2.5); return; }
  FLY.on = null; FLY.cockpit = false; c.v = 0; c.vx = c.vz = c.vy = 0;
  const side = freeSpot(c.x + Math.cos(c.yaw) * (c.K.len * 0.4 + 1.5), c.z - Math.sin(c.yaw) * (c.K.len * 0.4 + 1.5), 0.5);
  koda.pos.set(side.x, groundAt(side.x, side.z), side.z); koda.root.visible = true;
  if (typeof warpFx === "function") warpFx(koda.pos.x, koda.pos.y, koda.pos.z);
  if (FLY.dash) FLY.dash.visible = false;
  flyHud(false);
}
const padLive = () => typeof pad !== "undefined" && pad.live && performance.now() - pad.live < 2000;
function flyInput() {
  const k = id => keys.has(id), p = padLive();
  const sx = p ? (Math.abs(pad.sx || 0) > 0.15 ? pad.sx : 0) : 0, sy = p ? (Math.abs(pad.sy || 0) > 0.15 ? pad.sy : 0) : 0;
  const touch = typeof stick !== "undefined" && stick.mag ? stick : null;
  return {
    throttle: Math.max(p ? pad.rt || 0 : 0, k("KeyW") || k("ShiftLeft") ? 1 : 0, touch && touch.z < -0.3 ? -touch.z : 0),
    brake: Math.max(p ? pad.lt || 0 : 0, k("KeyS") ? 1 : 0, touch && touch.z > 0.3 ? touch.z : 0),
    turn: sx || (k("ArrowRight") || k("KeyD") ? 1 : 0) - (k("ArrowLeft") || k("KeyA") ? 1 : 0) || (touch ? touch.x : 0),
    pitch: sy || (k("ArrowDown") ? 1 : 0) - (k("ArrowUp") ? 1 : 0),
    up: Math.max(p ? pad.rt || 0 : 0, k("Space") ? 1 : 0, typeof flyBtn !== "undefined" && flyBtn.up ? 1 : 0),
    down: Math.max(p ? pad.lt || 0 : 0, k("KeyC") || k("ControlLeft") ? 1 : 0, typeof flyBtn !== "undefined" && flyBtn.down ? 1 : 0),
    mx: sx || (k("KeyD") ? 1 : 0) - (k("KeyA") ? 1 : 0) || (touch ? touch.x : 0),
    mz: -(sy || (k("KeyS") ? 1 : 0) - (k("KeyW") ? 1 : 0)) || (touch ? -touch.z : 0)
  };
}
const flyBtn = { up: false, down: false };
// Buildings are solid in the air too: anything under a roof's height stops you.
function airBlocked(x, z, y) {
  for (const b of blockers) { if (x > b.minX - 1 && x < b.maxX + 1 && z > b.minZ - 1 && z < b.maxZ + 1 && y < b.top + 0.5) return b; }
  return null;
}
function flyStep(dt) {
  const c = FLY.on, I = flyInput(), gy = groundAt(c.x, c.z);
  if (c.kind === "plane") {
    const K = c.K;
    c.v += (I.throttle * 14 - I.brake * (c.ground ? 18 : 6) - (c.ground ? 2 : 1.2) - c.v * 0.02) * dt;
    c.v = clamp(c.v, 0, K.top);
    if (c.ground) {
      c.yaw -= I.turn * 0.9 * Math.min(1, c.v / 6) * dt;
      c.pitch += ((c.v > K.takeoff ? Math.max(0, -I.pitch) * 0.25 + 0.05 : 0) - c.pitch) * Math.min(1, dt * 3);
      c.roll *= 0.8;
      if (c.v > K.takeoff && (I.pitch < -0.2 || c.v > K.takeoff + 6)) { c.ground = false; c.vy = 2; }
    } else {
      c.roll += (-I.turn * 0.7 - c.roll) * Math.min(1, dt * 2);
      c.yaw -= Math.sin(c.roll) * 1.3 * dt * Math.min(1, c.v / 20);
      c.pitch = clamp(c.pitch + (-I.pitch * 0.9 - (c.v < K.stall ? 0.5 : 0)) * dt, -0.6, 0.6);
      c.pitch += (0 - c.pitch) * Math.min(1, dt * (I.pitch ? 0 : 0.6));
      const lift = c.v < K.stall ? -(K.stall - c.v) * 0.9 : 0;
      c.vy = Math.sin(c.pitch) * c.v + lift;
      if (c.v < K.stall) c.v = Math.max(c.v, 8);
    }
    c.vx = Math.sin(c.yaw) * c.v * Math.cos(c.pitch); c.vz = Math.cos(c.yaw) * c.v * Math.cos(c.pitch);
  } else {
    // the helicopter: climbs and sinks, moves where the stick points (from the camera's view), turns to face it
    c.rotor = Math.min(1, c.rotor + dt * (FLY.on === c ? 0.8 : -0.5));
    const lift = c.rotor >= 1 ? (I.up - I.down) * 9 : 0;
    c.vy += (lift - c.vy) * Math.min(1, dt * 2.5);
    const ca = cam.heading - Math.PI, cs = Math.cos(ca), sn = Math.sin(ca);
    let wx = I.mx * cs + I.mz * sn, wz = -I.mx * sn + I.mz * cs;
    if (FLY.cockpit) { c.yaw -= I.mx * 1.2 * dt; wx = Math.sin(c.yaw) * I.mz; wz = Math.cos(c.yaw) * I.mz; }   // from the seat: the stick turns and pushes ahead
    if (c.ground) { wx = 0; wz = 0; }
    const want = Math.hypot(wx, wz) > 0.05 ? c.K.top : 0;
    c.vx += (wx * want - c.vx) * Math.min(1, dt * 1.2); c.vz += (wz * want - c.vz) * Math.min(1, dt * 1.2);
    const sp = Math.hypot(c.vx, c.vz);
    if (!FLY.cockpit && sp > 2) c.yaw = angleLerp(c.yaw, Math.atan2(c.vx, c.vz), Math.min(1, dt * 1.5));
    const fwd = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw), side = c.vx * Math.cos(c.yaw) - c.vz * Math.sin(c.yaw);
    c.pitch += (-fwd / c.K.top * 0.25 - c.pitch) * Math.min(1, dt * 2); c.roll += (side / c.K.top * 0.25 - c.roll) * Math.min(1, dt * 2);
    if (c.ground && c.vy > 0.5) c.ground = false;
    if (c.disc) c.disc.rotation.z += dt * 40 * c.rotor;
  }
  let nx = c.x + c.vx * dt, nz = c.z + c.vz * dt, ny = c.y + c.vy * dt;
  const ngy = groundAt(nx, nz);
  // into a building: bounce back, lose a heart (once every couple of seconds at most)
  const hitB = !c.ground && airBlocked(nx, nz, ny);
  if (hitB) {
    nx = c.x - c.vx * dt * 2; nz = c.z - c.vz * dt * 2; c.v *= 0.3; c.vx *= -0.3; c.vz *= -0.3;
    if (performance.now() - FLY.lastHit > 2000) { FLY.lastHit = performance.now(); if (typeof hurtKoda === "function") hurtKoda(1, c.x, c.z); sfxHit(true); popText("CRASH"); }
  }
  // the ground: land gently, or bounce off it hard
  if (ny <= ngy) {
    if (!c.ground) {
      const hard = c.vy < -9 || (c.kind === "plane" && Math.abs(c.roll) > 0.5);
      if (hard && performance.now() - FLY.lastHit > 2000) { FLY.lastHit = performance.now(); if (typeof hurtKoda === "function") hurtKoda(1, c.x, c.z); popText("HARD LANDING"); }
      c.ground = true; c.roll = 0; if (c.kind === "plane") c.pitch = 0;
      if (c.kind === "heli") { c.vx *= 0.2; c.vz *= 0.2; }
    }
    ny = ngy; c.vy = Math.max(0, c.vy);
  }
  ny = Math.min(ny, AIR_CEIL);
  if (c.ground && c.kind === "plane" && blocked(nx, nz, 1.5)) { nx = c.x; nz = c.z; c.v = 0; }
  c.x = clamp(nx, 4, WORLD_W - 4); c.z = clamp(nz, 4, WORLD_H - 4); c.y = ny;
  placeCraft(c);
  // Koda rides along: the world loads round him, friends see him where the craft is
  koda.pos.set(c.x, c.y, c.z); koda.yaw = c.yaw;
}
// The cockpit: a dashboard in front of the seat, and the camera behind it.
async function cockpitDash(c) {
  if (c.dash) return c.dash;
  const src = await staticModel(c.K.cockpit); if (!src) return null;
  const m = src.clone(true), box = new THREE.Box3().setFromObject(m), s = box.getSize(new THREE.Vector3());
  // Meshy built the panels with the controls on the +z side: turned round so they face the seat. Long side across the cockpit.
  m.rotation.y = Math.PI;
  const D = c.D, width = D ? D.half * 1.9 : 1.5;
  m.scale.setScalar(width / s.x);
  const b = new THREE.Box3().setFromObject(m), cc = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
  // the panel's top sits at the bottom of the windscreen, its controls reaching back toward the pilot
  m.position.set(-cc.x, -b.max.y, -b.min.z);
  m.traverse(o => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  const holder = new THREE.Group(); holder.add(m); c.body.add(holder);
  if (D && c.kind === "plane") {
    // the plane's shell has no clear windscreen in its paint, so from the seat it's replaced by a frame:
    // the windscreen pillars, the top bar and the wing root overhead, with the sky between
    const F = new THREE.MeshStandardMaterial({ color: 0x1b1a22, roughness: 0.8 }), fr = new THREE.Group();
    const bar = (w, h, d, x, y, z, rx = 0, rz = 0) => { const b2 = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), F); b2.position.set(x, y, z); b2.rotation.set(rx, 0, rz); fr.add(b2); };
    const top = D.roofY, wl = D.belt;
    for (const s2 of [-1, 1]) { bar(0.06, top - wl + 0.1, 0.06, s2 * D.half, (top + wl) / 2, D.wsZ - 0.15, -0.45, 0); bar(0.05, top - wl, 0.05, s2 * D.half, (top + wl) / 2, D.eyeZ - 0.5); }
    bar(D.half * 2, 0.08, 0.1, 0, top, D.wsZ - 0.35); bar(D.half * 2 + 0.2, 0.06, 1.6, 0, top + 0.08, D.eyeZ - 0.1);   // top bar and the underside of the wing
    bar(D.half * 2, 0.05, 0.05, 0, wl, D.wsZ + 0.05);
    fr.visible = false; c.body.add(fr); c.frame = fr;
  }
  if (D) holder.position.set(c.kind === "plane" ? 0 : D.seatX * 0.6, D.belt + (D.eyeY - D.belt) * 0.78, D.eyeZ + 0.55); else holder.position.set(0, c.h * 0.32 + sz.y, c.K.len * (c.kind === "plane" ? 0.16 : 0.22));
  c.dash = holder; return holder;
}
function flyCamera(dt) {
  const c = FLY.on; if (!c) return;
  const fwd = new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
  if (FLY.cockpit) {
    if (c.dash) c.dash.visible = true;
    if (c.frame) { c.frame.visible = true; c.body.children[0].visible = false; }
    c.body.updateMatrixWorld(true);
    const D = c.D, ex = D ? (c.kind === "plane" ? -D.seatX : D.seatX) : 0,   /* the plane is flown from the left seat */ ey = D ? D.eyeY : c.h * 0.62, ez = D ? D.eyeZ : c.K.len * 0.04;
    const eye = new THREE.Vector3(ex, ey, ez).applyMatrix4(c.body.matrixWorld);
    const look = new THREE.Vector3(ex, ey - 0.7, ez + 10).applyMatrix4(c.body.matrixWorld);
    if (!FLY.inside) { FLY.inside = c; c.body.children[0].traverse(o => { if (o.isMesh && o.material.userData.tint) o.material.userData.tint.uInside.value = 1; }); }
    { const nr = 0.03; if (camera.near !== nr) { camera.near = nr; camera.updateProjectionMatrix(); } }
    camera.position.copy(eye); camera.lookAt(look);
  } else {
    if (c.dash) c.dash.visible = false;
    if (c.frame) { c.frame.visible = false; c.body.children[0].visible = true; }
    if (FLY.inside) { FLY.inside.body.children[0].traverse(o => { if (o.isMesh && o.material.userData.tint) o.material.userData.tint.uInside.value = 0; }); FLY.inside = null; }
    const back = c.K.len * 1.9, up = c.K.len * 0.65 + Math.max(0, -c.pitch) * 6;
    const want = new THREE.Vector3(c.x - fwd.x * back, c.y + up, c.z - fwd.z * back);
    if (want.y < groundAt(want.x, want.z) + 1.5) want.y = groundAt(want.x, want.z) + 1.5;
    if (!FLY.camP) FLY.camP = want.clone();
    FLY.camP.lerp(want, Math.min(1, dt * 3));
    camera.position.copy(FLY.camP); camera.lookAt(c.x + fwd.x * 6, c.y + c.h * 0.6, c.z + fwd.z * 6);
  }
  // you can see a long way from up there
  if (scene.fog) { const hi = clamp((c.y - groundAt(c.x, c.z)) / 120, 0, 1); scene.fog.far *= 1 + hi * 2.5; scene.fog.near *= 1 + hi * 2; }
}
function flyHud(on) {
  if (!FLY.hud) {
    const d = document.createElement("div"); d.id = "flyHud";
    d.style.cssText = "position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:30;display:none;gap:14px;align-items:center;padding:8px 14px;border-radius:12px;background:rgba(11,8,20,.88);border:1px solid rgba(106,50,201,.5);color:#fff;font:700 13px Inter,Arial,sans-serif;font-variant-numeric:tabular-nums";
    d.innerHTML = `<span id="flySpd">0 km/h</span><span id="flyAlt">0 m</span><span id="flyTip" style="font-weight:600;opacity:.7"></span>`;
    document.body.appendChild(d); FLY.hud = d;
    // touch: climb and come down, for the helicopter (and pulling up in the plane)
    const mk = (txt, k, right) => { const b = document.createElement("button"); b.textContent = txt; b.className = "flybtn"; b.style.cssText = `position:fixed;right:${right}px;bottom:calc(170px + env(safe-area-inset-bottom));z-index:31;width:64px;height:64px;border-radius:50%;border:1px solid rgba(169,138,224,.5);background:rgba(11,8,20,.8);color:#fff;font:800 13px Inter,Arial;display:none`;
      b.addEventListener("pointerdown", e => { e.preventDefault(); flyBtn[k] = true; }); for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, () => { flyBtn[k] = false; }); document.body.appendChild(b); return b; };
    FLY.btns = phone ? [mk("UP", "up", 96), mk("DOWN", "down", 22)] : [];
  }
  FLY.hud.style.display = on ? "flex" : "none";
  for (const b of FLY.btns) b.style.display = on ? "block" : "none";
}
function flyTick(dt) {
  if (!(mission && mission.def.free)) return;
  if (!FLY.made && state === "play") placeAircraft();
  for (const c of FLY.craft) if (c !== FLY.on && c.kind === "heli" && c.disc) { c.rotor = Math.max(0, c.rotor - dt * 0.5); c.disc.rotation.z += dt * 40 * c.rotor; }
  if (!FLY.on || state !== "play") return;
  flyStep(Math.min(dt, 0.05));
  if (FLY.cockpit && !FLY.on.dash) cockpitDash(FLY.on);
  flyCamera(dt);
  const c = FLY.on, alt = Math.max(0, Math.round(c.y - groundAt(c.x, c.z)));
  $("flySpd").textContent = Math.round(Math.hypot(c.vx, c.vz) * 3.6) + " km/h"; $("flyAlt").textContent = alt + " m up";
  $("flyTip").textContent = c.kind === "plane" && c.ground ? (Math.hypot(c.vx, c.vz) < c.K.takeoff ? "Full throttle to take off" : "Pull up") : c.kind === "plane" && Math.hypot(c.vx, c.vz) < c.K.stall + 2 ? "Too slow: more throttle" : c.ground ? "On the ground" : "";
}
// ACTION by an aircraft gets in; in one, it gets out (once landed). V swaps the cockpit view.
{ const _a = action; action = function () { if (state === "play" && mission && mission.def.free) { if (FLY.on) { leaveCraft(); return; } const c = craftNear(); if (c) { boardCraft(c); return; } } return _a.apply(this, arguments); }; }
{ const _v = cycleView; cycleView = function () { if (FLY.on) { FLY.cockpit = !FLY.cockpit; FLY.camP = null; toast(FLY.cockpit ? "Cockpit view" : "Chase view", 1.2); return; } return _v.apply(this, arguments); }; }
{ const _j = jump; jump = function () { if (FLY.on) return; return _j.apply(this, arguments); }; }
{ const _t = attack; attack = function () { if (FLY.on) return; return _t.apply(this, arguments); }; }

/* ---------- buying homes and land on the Gauteng map ----------
   Every home on the map maker's sheets has a street address and a price (dearer in the cities, near the main
   roads, stations, water and the town centre), and so does every plot of free land and farmland. A home is
   where you live and wake; plots are yours to build and farm on. Signed in, the server keeps who owns what,
   so a home or plot bought by one player is sold for everyone. */
if (GG) {
  const GG_PLOTS = GG.plots;
  const MARKET = { mine: [], taken: new Set(), loaded: false };
  life.props = life.props || [];   // offline: what you've bought on this device
  const owns = id => MARKET.mine.some(p => p.id === id) || (!online() && life.props.includes(id));
  const sold = id => MARKET.taken.has(id) && !owns(id);
  async function marketLoad() {
    if (!online()) { MARKET.loaded = true; return; }
    const { data, error } = await ONLINE.rpc("gill_my_property");
    if (missingFn(error)) { MARKET.loaded = true; return; }
    if (data) { MARKET.mine = data.mine || []; MARKET.taken = new Set(data.taken || []); if (data.credits != null) credits = data.credits; MARKET.loaded = true;
      const home = MARKET.mine.find(p => p.kind === "home"); if (home && life.home !== home.id) { life.home = home.id; lifeSave(); } }
  }
  const asCity = h => ({ id: h.id, b: { x: h.x, z: h.z, yaw: h.yaw ?? ggFacing(h), model: h.type, d: h.d, foot: Math.max(h.w, h.d) } });
  const NAME = { rdp: "RDP house", rdp2: "Double RDP", matchbox: "Matchbox house", wendy: "Wendy house", townhouse: "Townhouse", tuscan: "Tuscan villa", apartments: "Apartment", flats: "Flat", hostelblock: "Hostel room" };
  // three homes for sale near you, of different kinds where it can, never one already sold
  houseOptions = function () {
    if (houseOffer && houseOffer.every(o => !sold(o.c.id))) return houseOffer;
    const p = koda.pos, list = GG_HOUSES.filter(h => h.forSale && !sold(h.id) && !owns(h.id)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const out = []; for (const h of list) { if (out.length >= 3) break; if (!out.some(o => o.type === h.type) || list.indexOf(h) > 30) out.push(h); }
    houseOffer = out.map(h => ({ c: asCity(h), kind: h.type, place: h.address, price: h.price, gg: h }));
    return houseOffer;
  };
  const plotOptions = () => { const p = koda.pos, free = GG_PLOTS.filter(q => !sold(q.id) && !owns(q.id)), by = k => free.filter(q => q.kind === k).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    return by("build").slice(0, 2).concat(by("farm").slice(0, 2)); };
  housesHTML = function () {
    const opts = houseOptions(), plots = plotOptions(), d = (x, z) => Math.round(Math.hypot(x - koda.pos.x, z - koda.pos.z));
    const mine = GG_PLOTS.filter(q => owns(q.id));
    return `<h3>HOMES FOR SALE · YOU HAVE ${money(wallet())}</h3><div class="pack-row">${opts.map((o, i) =>
      `<span class="it"><b>${NAME[o.kind] || "Home"}</b>, ${o.place} · ${d(o.gg.x, o.gg.z)} m · ${money(o.price)}</span><button data-see="${i}">See it</button><button data-buy="${i}" ${wallet() >= o.price ? "" : "disabled"}>Buy for ${money(o.price)}</button>`).join("") || "<span class='it'>Nothing for sale near here.</span>"}</div>
      <h3>LAND FOR SALE</h3><div class="pack-row">${plots.map((q, i) =>
      `<span class="it"><b>${q.kind === "farm" ? "Farmland" : "Building plot"}</b> ${q.w} x ${q.d} m, ${q.address} · ${d(q.x, q.z)} m · ${money(q.price)}</span><button data-plotsee="${q.id}">See it</button><button data-plot="${q.id}" ${wallet() >= q.price ? "" : "disabled"}>Buy for ${money(q.price)}</button>`).join("")}</div>
      ${mine.length ? `<h3>YOUR LAND</h3><div class="pack-row">${mine.map(q => `<span class="it">${q.kind === "farm" ? "Farmland" : "Plot"}: ${q.address}</span><button data-plotsee="${q.id}">Show me</button>`).join("")}</div>` : ""}
      <p style="opacity:.7;font-size:12px;margin:4px 0 0">Work jobs from the BAG to earn more credits. ${life.home ? "Buying a new home moves you out of your old one." : ""}</p>`;
  };
  async function buyProperty(id, price, label) {
    if (wallet() < price) { toast("Not enough credits yet. Take a job from the BAG.", 3); return false; }
    if (online()) {
      const H = GG_HOUSES.find(h => h.id === id), Pl = GG_PLOTS.find(q => q.id === id);
      const { data, error } = await ONLINE.rpc("gill_buy_property", { p_id: id, p_kind: H ? "home" : Pl.kind, p_town: (H || Pl).town, p_address: H ? H.address : Pl.address, p_price: price, p_type: H ? H.type : Pl.kind });
      if (missingFn(error)) { life.coins = (life.coins || 0) - price; }   // the server doesn't sell land yet: keep it on this device
      else if (error || !data) { toast(error && /Not enough|already/.test(error.message) ? error.message : "Couldn't buy it just now. Try again.", 3); if (error && /already bought/.test(error.message)) { MARKET.taken.add(id); houseOffer = null; drawPack(); } return false; }
      else { MARKET.mine = data.mine || []; MARKET.taken = new Set(data.taken || []); if (data.credits != null) credits = data.credits; drawInventory(); }
    } else life.coins -= price;
    if (!life.props.includes(id)) life.props.push(id);
    if (typeof gillLog === "function") gillLog("property", "bought " + label, { id, price });
    return true;
  }
  buyHouse = async function (i) {
    const o = houseOptions()[i]; if (!o) return;
    if (!(await buyProperty(o.gg.id, o.price, o.place))) return;
    if (life.home) life.props = life.props.filter(p => p !== life.home);   // moved out: the old one goes back on the market
    life.home = o.gg.id; const dd = homeDoor(); if (dd) life.spawn = { x: dd.x, z: dd.z }; lifeSave(); houseOffer = null; housesOpen = false;
    closePack(); sfxUnlock();
    pushMsg("note", `It's yours: ${o.place}. BAG, then Go home, brings you back any time, and you wake up here.`, 9);
    homeShowUntil = performance.now() + 60000;
  };
  homeDoor = function (id = life.home) {
    const h = GG_HOUSES.find(h => h.id === id); if (!h) return null;
    const yaw = h.yaw ?? ggFacing(h), r = h.d / 2 + 2;
    return { x: h.x + Math.sin(yaw) * r, z: h.z + Math.cos(yaw) * r };
  };
  settleHome = async function () {
    if (!koda) return;
    await marketLoad();
    if (!life.home) {
      if (!online() && !life.granted) { life.granted = true; life.coins = (life.coins || 0) + 1200; lifeSave(); }
      setTimeout(() => { if (!life.home) { pushMsg("task", "Welcome to Gauteng. Homes and land near you are for sale: open the BAG to pick one.", 8); openHouses(); } }, 2500);
    }
  };
  // land you can see: the gold marker shows the way, as it does for a home
  const plotSee = id => { const q = GG_PLOTS.find(q => q.id === id); if (!q) return; GG_SEE.plot = { x: q.x + q.w / 2, z: q.z + q.d / 2, until: performance.now() + 60000 }; closePack(); pushMsg("task", "Follow the gold marker to " + q.address + ".", 6); };
  const _click = packClick;
  packClick = function (e) {
    const b = e.target.closest && e.target.closest("button"), d = b ? b.dataset : {};
    if (d.plot) { const q = GG_PLOTS.find(q => q.id === d.plot); if (q) buyProperty(q.id, q.price, q.address).then(ok => { if (ok) { sfxUnlock(); pushMsg("note", `The land at ${q.address} is yours. Build on it from the BUILD menu${q.kind === "farm" ? ", or plant your seeds" : ""}.`, 8); drawPack(); } }); return; }
    if (d.plotsee) { plotSee(d.plotsee); return; }
    return _click(e);
  };
  // the gold marker for a plot you're looking at, and your own land, on the map
  const _owned = ownedMarks;
  ownedMarks = function () {
    const out = _owned();
    for (const q of GG_PLOTS) if (owns(q.id)) out.push({ x: q.x + q.w / 2, z: q.z + q.d / 2, col: q.kind === "farm" ? "#d9c26a" : "#7fe39a", label: q.kind === "farm" ? "YOUR FARM" : "YOUR LAND", r: 4 });
    if (GG_SEE.plot && performance.now() < GG_SEE.plot.until) out.push({ x: GG_SEE.plot.x, z: GG_SEE.plot.z, col: "#ffd76a", label: "FOR SALE", r: 5 });
    return out;
  };
}
var GG_SEE = { plot: null };

// A change saved in the map maker reaches everyone: players in the game are told, and the new map is there when they reload.
if (GG && ONLINE) { let told = 0;
  try { ONLINE.channel("gill-maps").on("postgres_changes", { event: "*", schema: "public", table: "gill_maps" }, () => {
    if (performance.now() - told < 60000) return; told = performance.now();
    pushMsg("note", "The map has just been updated. Reload the game to step into the new one.", 12); }).subscribe(); } catch (e) { /* no live updates */ } }

/* ---------- the BAG lives on the phone ----------
   No more menu across the whole screen: the BAG opens on Koda's phone, beside the game, as apps you flip
   between like tabs (Bag, Craft, Jobs, Home, Garage), next to Music, Chat, Voice and Drone. */
const BAG_TABS = [["bag", "🎒 Bag"], ["craft", "🛠 Craft"], ["jobs", "💼 Jobs"], ["home", "🏠 Home"], ["garage", "🚗 Garage"]];
const BAG_OF = t => /^(BACKPACK|THIS CHEST|SEEDS|PAINT|HOW YOU PLAY)/.test(t) ? "bag" : /^CRAFT/.test(t) ? "craft" : /^JOBS/.test(t) ? "jobs"
  : /^(HOMES|HOUSES|LAND|YOUR LAND|HOME)/.test(t) ? "home" : /GARAGE|VEHICLE|STORE|CAR/.test(t) ? "garage" : "bag";
const isBag = a => BAG_TABS.some(([k]) => k === a);
(function bagPhone() {
  const st = document.createElement("style");
  st.textContent = `
    #pack { display: none !important; }
    #player.bag .scr { min-height: 0; height: min(560px, calc(100vh - 120px)); display: flex; flex-direction: column; }
    #player.bag .apps { flex-wrap: wrap; }
    #player.bag .apps button { flex: 1 0 30%; }
    #player .bagapp { flex: 1; min-height: 0; overflow-y: auto; touch-action: pan-y; }
    #player .bagcard { background: transparent !important; border: 0 !important; box-shadow: none !important; padding: 0 !important; width: auto !important; height: auto !important; max-height: none !important; }
    #player .bagcard h3 { font-size: 11px !important; margin: 10px 0 6px !important; padding: 0 0 4px !important; }
    #player .bagcard .pack-row { display: flex; flex-wrap: wrap; gap: 5px; margin: 0 0 6px; }
    #player .bagcard .pack-row button, #player .bagcard .it { font-size: 11px !important; padding: 6px 9px !important; border-radius: 10px !important; min-height: 0 !important; letter-spacing: 0 !important; }
    #player .bagcard .it { background: rgba(255,255,255,.08); border-radius: 10px; color: #f3ecff; }
    #player .bagcard .sw { width: 26px; height: 26px; padding: 0 !important; border-radius: 50% !important; }
    #player .bagcard p { font-size: 11px !important; }`;
  document.head.appendChild(st);
  // the old full-screen bag keeps its element (some code still looks for it) but not its card's name
  const old = document.querySelector("#pack #packCard"); if (old) old.id = "packCardOld";
  // the bag's own buttons go to the bag, before the phone's own handler sees them
  RADIO.el.addEventListener("click", e => { const b = e.target.closest("button"); if (!b || b.dataset.p || !e.target.closest(".bagapp")) return; e.stopPropagation(); packClick(e); }, true);
})();
openPack = function (chestKey) {
  packChest = chestKey || null;   // the game carries on behind the phone, as it does with the music open
  RADIO.style = "phone"; if (!isBag(RADIO.app)) RADIO.app = housesOpen ? "home" : "bag";
  togglePlayer(true);
};
closePack = function () {
  housesOpen = false;
  if (isBag(RADIO.app)) { RADIO.app = "music"; togglePlayer(false); }
  if (life.packPaused) { life.packPaused = false; state = "play"; lastT = performance.now(); }
  drawHotbar();
};
// a section of the bag: only the tab you're on shows
const _drawPack = drawPack;
drawPack = function () {
  const card = document.getElementById("packCard"); if (!card) return;
  _drawPack();
  const tab = RADIO.app, nav = card.querySelector(".pack-nav"); if (nav) nav.remove();
  let cur = "bag";
  for (const el of [...card.children]) { if (el.tagName === "H3") cur = BAG_OF(el.textContent.trim().toUpperCase()); else if (el.id === "sec-garage") cur = "garage"; el.style.display = cur === tab ? "" : "none"; }
  if (![...card.children].some(el => el.style.display !== "none")) card.insertAdjacentHTML("beforeend", `<p class="note2" style="margin-top:40px">Nothing here yet.</p>`);
};
const _phoneApp = phoneApp;
phoneApp = function () { return isBag(RADIO.app) ? `<div class="app bagapp"><div class="pack-card bagcard" id="packCard"></div></div>` : _phoneApp(); };
const _rdraw = RADIO.draw;
RADIO.draw = function () {
  const bag = isBag(RADIO.app);
  RADIO.el.classList.toggle("bag", bag && RADIO.open);
  _rdraw();
  if (!RADIO.open) return;
  // the bag's tabs join the phone's apps
  const apps = RADIO.el.querySelector(".apps");
  if (apps && !apps.querySelector("[data-i=bag]")) apps.insertAdjacentHTML("beforeend", BAG_TABS.map(([k, t]) => `<button data-p="app" data-i="${k}" class="${RADIO.app === k ? "on" : ""}">${t}</button>`).join(""));
  if (bag) drawPack();
};
// the phone's own close button closes the bag too
const _toggle = togglePlayer;
togglePlayer = function (on = !RADIO.open) { _toggle(on); if (!on && life.packPaused) { life.packPaused = false; state = "play"; lastT = performance.now(); drawHotbar(); } };

/* ---------- people at the wheel ----------
   Every car and bike out on the road has someone driving it: one of the townsfolk, sat in the driver's seat
   (or astride the scooter) with their hands out to the wheel, so no car drives itself through the city. */
async function addDriver(c) {
  if (c.driver || c.driverLoading || c === GILL_CARS.driving) return; c.driverLoading = true;
  const a = await makeActor("townsfolk/" + TOWNSFOLK[Math.floor(Math.random() * TOWNSFOLK.length)] + ".glb", 1.62).catch(() => null);
  c.driverLoading = false; if (!a || !TRAFFIC.includes(c)) return;
  a.play("idle");
  if (c.kind.ride) { a.seated = { kind: "scooter", lift: 0.82 - (a.hipsH || 0.95) }; a.pos.set(0, 0, -0.15); }
  else { const D = (c.cab && c.cab.D) || cabinDims(c); a.seated = { kind: "car", lift: D.seatTop + 0.06 - (a.hipsH || 0.95) }; a.pos.set(D.seatX, 0, D.eyeZ - 0.05); }
  a.root.rotation.y = 0; a.yaw = 0;
  c.body.add(a.root); c.driver = a;
}
function driversTick(dt) {
  if (!koda) return;
  // drivers only in the few cars close to you: each one is a whole person to draw and pose, so far-off cars go without
  driversTick.n = (driversTick.n || 0) + 1;
  const D2 = c => c.g.visible ? Math.hypot(c.g.position.x - koda.pos.x, c.g.position.z - koda.pos.z) : 1e9;
  const close = TRAFFIC.filter(c => D2(c) < 40).sort((a, b) => D2(a) - D2(b)).slice(0, phone ? 1 : 2);
  for (const c of TRAFFIC) {
    const want = close.includes(c);
    if (!c.driver) { if (want && !c.driverBusy) { c.driverBusy = true; Promise.resolve(addDriver(c)).finally(() => { c.driverBusy = false; }); } continue; }
    if (!want && D2(c) > 70) { c.body.remove(c.driver.root); c.driver = null; continue; }   // gone past: let them go
    c.driver.root.visible = want;
    if (want && driversTick.n % 3 === 0) { c.driver.update(dt * 3); c.driver.last.copy(c.driver.pos); }   // sat still: a third of the frames is plenty
  }
  // a car taken over by a player: its driver gets out of the way
  const d = GILL_CARS.driving; if (d && d.driver) { d.body.remove(d.driver.root); d.driver = null; }
}
// Buses and minibus taxis carry passengers: people sat in the rows, a few to each, when you're close enough to see in.
async function addPassengers(c) {
  if (c.paxDone || !c.cab || !c.cab.rich || !c.cab.rows || !c.cab.rows.length) return; c.paxDone = true;
  const D = c.cab.D, n = Math.min(c.cab.rows.length * 2, phone ? 0 : 3); c.pax = [];
  for (let i = 0; i < n; i++) {
    const [x, z, w] = c.cab.rows[i % c.cab.rows.length], side = i < c.cab.rows.length ? -1 : 1;
    const a = await makeActor("townsfolk/" + TOWNSFOLK[Math.floor(Math.random() * TOWNSFOLK.length)] + ".glb", 1.62).catch(() => null); if (!a) continue;
    a.play("idle"); a.seated = { kind: "car", lift: D.seatTop + 0.06 - (a.hipsH || 0.95) }; a.pos.set(x + side * w * 0.25, 0, z + 0.05); a.root.rotation.y = 0; a.yaw = 0;
    c.body.add(a.root); c.pax.push(a);
  }
}
function paxTick(dt) {
  for (const c of TRAFFIC.concat(PARKED_CARS)) { if (!["v-quantum", "v-kombi", "v-bus"].includes(c.kind && c.kind.m)) continue;
    const near = c.g && c.g.visible && Math.hypot(c.g.position.x - koda.pos.x, c.g.position.z - koda.pos.z) < 30;
    if (near && !c.paxDone) addPassengers(c);
    if (c.pax) for (const a of c.pax) { a.root.visible = near; if (near) { a.update(dt); a.last.copy(a.pos); } } }
}

/* ---------- the controller's pointer ----------
   With the phone, the map or any menu open, the right stick moves a pointer round the screen and A clicks
   whatever is under it: open and close things, pick tabs, mark a spot on the map, all without a mouse or
   keyboard. With nothing open, the right stick goes back to turning the camera. */
const PC = { x: innerWidth / 2, y: innerHeight / 2, el: null, prevA: false, eat: false, shown: 0 };
(function padCursor() {
  const el = document.createElement("div"); el.id = "padCursor";
  el.style.cssText = "position:fixed;left:0;top:0;width:22px;height:22px;margin:-3px 0 0 -3px;pointer-events:none;z-index:99999;display:none;"
    + "background:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22'><path d='M3 2 L3 18 L7.5 14 L10.5 21 L13.5 19.8 L10.6 13 L17 13 Z' fill='white' stroke='black' stroke-width='1.6' stroke-linejoin='round'/></svg>\") no-repeat;";
  document.body.appendChild(el); PC.el = el;
  // a pointer that never really went down can't be captured: let the map carry on without it
  const cap = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) { try { return cap.call(this, id); } catch (e) { /* the controller's pointer */ } };
  const rel = Element.prototype.releasePointerCapture;
  Element.prototype.releasePointerCapture = function (id) { try { return rel.call(this, id); } catch (e) { } };
})();
// only in the pause menu, the start screen and on the phone (Select opens and closes it)
const padCursorOn = () => state === "paused" || state === "title" || !!(typeof RADIO !== "undefined" && RADIO.open && (state === "play" || state === "build"));
function padFire(type, x, y, target) {
  const o = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" || type === "mouseup" || type === "click" ? 0 : 1 };
  target.dispatchEvent(/^pointer/.test(type) ? new PointerEvent(type, o) : new MouseEvent(type, o));
}
function padClick() {
  PC.el.style.display = "none"; const t = document.elementFromPoint(PC.x, PC.y); PC.el.style.display = "block";
  if (!t) return;
  for (const ty of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) padFire(ty, PC.x, PC.y, t);
  if (t.focus && /INPUT|SELECT|TEXTAREA/.test(t.tagName)) t.focus();
  if (typeof sfxUnlock === "function") try { sfxUnlock(); } catch (e) {}
}
const _pollPadC = pollPad;
pollPad = function () {
  const g0 = getPad();
  if (g0 && (state === "play" || state === "build")) {
    const sel = !!(g0.buttons[8] && g0.buttons[8].pressed), r3 = !!(g0.buttons[11] && g0.buttons[11].pressed);
    if (sel && !PC.prevSel && typeof togglePlayer === "function") togglePlayer();   // Select: the phone
    if (r3 && !PC.prevR3 && state === "play" && !(typeof RADIO !== "undefined" && RADIO.open)) cycleView();   // right stick click: the camera view
    PC.prevSel = sel; PC.prevR3 = r3;
    if (pad.prev) { pad.prev[8] = true; pad.prev[11] = state === "build" ? pad.prev[11] : true; }   // the game doesn't also act on them
  }
  const g = g0, on = !!g && padCursorOn();
  if (on) {
    const ax = g.axes[2] || 0, ay = g.axes[3] || 0, m = Math.hypot(ax, ay);
    if (m > 0.18) {
      const sp = 900 * Math.pow((m - 0.18) / 0.82, 1.6);   // fine near the middle of the stick, quick at full push
      PC.x = clamp(PC.x + ax / m * sp / 60, 0, innerWidth - 2); PC.y = clamp(PC.y + ay / m * sp / 60, 0, innerHeight - 2);
      PC.shown = performance.now();
      if (PC.drag) padFire("pointermove", PC.x, PC.y, PC.drag);
    }
    const a = !!(g.buttons[0] && g.buttons[0].pressed), live = performance.now() - PC.shown < 8000;
    if (a && !PC.prevA && live) { padClick(); PC.eat = true; }
    if (!a) PC.eat = false;
    if (PC.eat && pad.prev) pad.prev[0] = true;   // A went to the pointer, not to the game
    PC.prevA = a;
    PC.el.style.display = live ? "block" : "none"; PC.el.style.transform = `translate(${PC.x}px,${PC.y}px)`;
  } else if (PC.el.style.display !== "none") PC.el.style.display = "none";
  _pollPadC();
  if (on) { pad.rx = 0; pad.ry = 0; }   // the stick is the pointer now, not the camera
};

/* ---------- forests, as the map draws them ----------
   Every forest cell on the map maker's sheet is thick with trees, with bushes and ferns under them; hills
   carry scattered trees, and lone trees stand out on the grass. Close by they are the real tree models; out
   to the haze they are simple shapes in the same greens, so a forest and a wooded mountain read from far
   off. Each kind of tree is one instanced mesh, refilled as you move, so thousands of trees cost a handful
   of draws. You walk between the trunks, not round the crowns. */
const FOREST = { ready: false, near: [], grass: [], rocks: [], far: null, at: null, trunks: new Map(), busy: false };
const FOREST_NEAR = phone ? 50 : 95, FOREST_FAR = phone ? 330 : 760, FOREST_CELL = 16;
const forestHash = (i, j, s) => { let h = (i * 73856093) ^ (j * 19349663) ^ (s * 83492791); h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// how many trees a 16 m patch holds, by the ground under it
function forestSpots(i, j) {
  const x0 = i * FOREST_CELL, z0 = j * FOREST_CELL, k = Math.floor(z0 / GGH.C) * GGH.w + Math.floor(x0 / GGH.C);
  const g = GGH.kind[k]; if (!g || GGH.flat[k]) return 0;
  return g === "f" ? 3 : g === "h" ? (forestHash(i, j, 7) < 0.5 ? 1 : 0) : g === "m" ? (forestHash(i, j, 7) < 0.3 ? 1 : 0) : g === "v" ? (forestHash(i, j, 7) < 0.06 ? 1 : 0) : 0;
}
function forestEach(cx, cz, R, fn) {
  const i0 = Math.max(0, Math.floor((cx - R) / FOREST_CELL)), i1 = Math.min(Math.floor(WORLD_W / FOREST_CELL) - 1, Math.floor((cx + R) / FOREST_CELL));
  const j0 = Math.max(0, Math.floor((cz - R) / FOREST_CELL)), j1 = Math.min(Math.floor(WORLD_H / FOREST_CELL) - 1, Math.floor((cz + R) / FOREST_CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const n = forestSpots(i, j); if (!n) continue;
    for (let s = 0; s < n; s++) {
      const x = (i + 0.1 + 0.8 * forestHash(i, j, s * 3 + 1)) * FOREST_CELL, z = (j + 0.1 + 0.8 * forestHash(i, j, s * 3 + 2)) * FOREST_CELL, d = Math.hypot(x - cx, z - cz);
      if (d > R) continue;
      const y = terrainAt(x, z); if (y > 72) continue;   // bare rock up at the peaks
      fn(x, z, y, forestHash(i, j, s * 3 + 3), d);
    }
  }
}
// one instanced mesh per part of each model, sized to 1 m tall, ready to be placed many times
async function instSet(urls, per, shadow) {
  const got = await Promise.all(urls.map(u => loadGLB(u).catch(() => null))), out = [];
  for (const g of got) {
    if (!g) { out.push({ parts: [], n: 0 }); continue; }
    const root = g.scene; root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), k = 1 / Math.max(0.01, size.y), parts = [];
    root.traverse(o => { if (!o.isMesh) return;
      // the model's own mesh, unchanged: where it sits in the model (and its packed scale) goes into each placement
      const norm = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)).multiply(o.matrixWorld);
      // leaves and blades are cut-outs: draw the leaf, not the square around it, from either side
      for (const mt of [].concat(o.material)) if (mt.map && mt.map.format !== THREE.RGBFormat) { mt.alphaTest = 0.45; mt.transparent = false; mt.side = THREE.DoubleSide; mt.needsUpdate = true; }
      const im = new THREE.InstancedMesh(o.geometry, o.material, per); im.count = 0; im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = true; im.userData.base = norm;
      scene.add(im); parts.push(im); });
    out.push({ parts, n: 0, w: size.x * k, d: size.z * k });
  }
  return out;
}
async function forestInit() {
  if (!GG || FOREST.busy || FOREST.ready) return; FOREST.busy = true;
  const names = ["commontree_1", "commontree_2", "commontree_3", "commontree_4", "commontree_5", "twistedtree_2"];
  const per = phone ? 500 : 1400;
  FOREST.near = (await instSet(names.map(n => "models/nature/" + n + ".glb"), per, !phone)).map((t, gi) => Object.assign(t, { trunk: names[gi].startsWith("twisted") ? 0.05 : 0.04 }));
  // the forest floor: grass of different heights and bushes and ferns; on the mountains, rocks and boulders
  FOREST.grass = await instSet(["grass_common_short", "grass_common_tall", "grass_wispy_short", "fern_1", "bush_common", "bush_common_flowers"].map(n => "models/nature/" + n + ".glb"), phone ? 300 : 1400, false);
  // boulders: a rough stone, knocked out of shape so no two read alike from the angles you see them
  { const geo = new THREE.IcosahedronGeometry(0.5, 2), p = geo.attributes.position, col = [];
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + 0.22 * Math.sin(x * 9.1 + y * 4.3) * Math.cos(z * 7.7 - y * 3.1) + 0.1 * Math.sin(x * 23 + z * 19);
      p.setXYZ(i, x * n, Math.max(-0.2, y * n * 0.8), z * n); const g = 0.36 + 0.12 * Math.sin(x * 13 + z * 11) + (y > 0.25 ? 0.06 : 0); col.push(g, g * 0.97, g * 0.92); }
    geo.translate(0, 0.2, 0); geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), phone ? 60 : 220);
    im.count = 0; im.frustumCulled = false; im.castShadow = !phone; im.receiveShadow = true; im.userData.base = new THREE.Matrix4(); scene.add(im);
    FOREST.rocks = [{ parts: [im], n: 0 }]; }
  // far off: a crown and a trunk, in the forest's greens
  const crown = new THREE.IcosahedronGeometry(0.3, 1); crown.scale(1, 0.85, 1); crown.translate(0, 0.66, 0);   // a round crown, like the near trees
  const trunk = new THREE.CylinderGeometry(0.04, 0.05, 0.3, 5); trunk.translate(0, 0.15, 0);
  const fc = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), phone ? 4000 : 14000);   // each crown takes its own green from its instance colour
  const ft = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), phone ? 4000 : 14000);
  for (const m of [fc, ft]) { m.count = 0; m.frustumCulled = false; m.receiveShadow = true; scene.add(m); }
  // under the trees: bushes and ferns, close by
  FOREST.far = { fc, ft };
  FOREST.ready = true; FOREST.busy = false; FOREST.at = null;
}
const _fM = new THREE.Matrix4(), _fM2 = new THREE.Matrix4(), _fQ = new THREE.Quaternion(), _fS = new THREE.Vector3(), _fP = new THREE.Vector3(), _fUp = new THREE.Vector3(0, 1, 0), _fC = new THREE.Color();
function forestFill(cx, cz) {
  for (const t of FOREST.near) t.n = 0;
  const { fc, ft } = FOREST.far; let nf = 0;
  FOREST.trunks.clear();
  forestEach(cx, cz, FOREST_FAR, (x, z, y, r, d) => {
    const h = 7 + r * 7, yaw = r * 40;
    if (d < FOREST_NEAR) {
      const t = FOREST.near[Math.floor(r * 997) % FOREST.near.length]; if (!t || t.n >= t.parts[0].instanceMatrix.count) return;
      _fQ.setFromAxisAngle(_fUp, yaw); _fS.set(h * (0.9 + r * 0.3), h, h * (0.9 + r * 0.3)); _fP.set(x, y - 0.15, z); _fM.compose(_fP, _fQ, _fS);
      for (const im of t.parts) im.setMatrixAt(t.n, _fM2.multiplyMatrices(_fM, im.userData.base));
      t.n++;
      const key = Math.floor(x / 8) + "," + Math.floor(z / 8); let l = FOREST.trunks.get(key); if (!l) FOREST.trunks.set(key, l = []); l.push(x, z, Math.max(0.3, h * t.trunk));
    } else if (nf < fc.instanceMatrix.count) {
      _fQ.setFromAxisAngle(_fUp, yaw); _fS.set(h * 1.1, h * 0.95, h * 1.1); _fP.set(x, y - 0.2, z); _fM.compose(_fP, _fQ, _fS);
      fc.setMatrixAt(nf, _fM); ft.setMatrixAt(nf, _fM);
      fc.setColorAt(nf, r > 0.95 ? _fC.setHSL(0.99, 0.6, 0.07) : _fC.setHSL(0.25 + r * 0.05, 0.55, 0.035 + r * 0.035)); nf++;
    }
  });
  // grass, ferns and bushes underfoot close by; rocks and boulders on the mountains
  for (const t of FOREST.grass.concat(FOREST.rocks)) t.n = 0;
  const put = (t, x, y, z, w, h, yaw) => { if (!t || !t.parts.length || t.n >= t.parts[0].instanceMatrix.count) return; _fQ.setFromAxisAngle(_fUp, yaw); _fS.set(w, h, w); _fP.set(x, y, z); _fM.compose(_fP, _fQ, _fS); for (const im of t.parts) im.setMatrixAt(t.n, _fM2.multiplyMatrices(_fM, im.userData.base)); t.n++; };
  const GR = phone ? 35 : 70, RR = phone ? 120 : 260;
  for (let j = Math.floor((cz - RR) / 8); j <= Math.floor((cz + RR) / 8); j++) for (let i = Math.floor((cx - RR) / 8); i <= Math.floor((cx + RR) / 8); i++) {
    const x = (i + forestHash(i, j, 11)) * 8, z = (j + forestHash(i, j, 12)) * 8; if (x < 0 || z < 0 || x >= WORLD_W || z >= WORLD_H) continue;
    const k = Math.floor(z / GGH.C) * GGH.w + Math.floor(x / GGH.C), g = GGH.kind[k]; if (!g || GGH.flat[k]) continue;
    const d = Math.hypot(x - cx, z - cz), r = forestHash(i, j, 13), y = terrainAt(x, z);
    if (d < GR && (g === "f" || g === "h" || g === "v")) {
      const n = g === "f" ? 6 : 2;
      for (let q = 0; q < n; q++) { const rq = forestHash(i, j, 20 + q), gx = x + (rq - 0.5) * 7, gz = z + (forestHash(i, j, 30 + q) - 0.5) * 7, pick = rq < 0.55 ? 0 : rq < 0.75 ? 1 : rq < 0.85 ? 2 : rq < 0.93 ? 3 : rq < 0.97 ? 4 : 5;
        const h = pick < 3 ? 0.35 + forestHash(i, j, 40 + q) * 1.1 : 0.6 + forestHash(i, j, 40 + q) * 0.8; put(FOREST.grass[pick], gx, terrainAt(gx, gz) - 0.03, gz, h * 1.2, h, rq * 40); }
    }
    if (d < RR && (g === "m" || (g === "h" && r < 0.15)) && r < (g === "m" ? 0.22 : 1)) { const big = 1.4 + forestHash(i, j, 14) * (g === "m" ? 4.5 : 2); put(FOREST.rocks[0], x, y - big * 0.2, z, big * 1.3, big, r * 50); }
  }
  for (const t of FOREST.grass.concat(FOREST.rocks)) for (const im of t.parts) { im.count = t.n; im.instanceMatrix.needsUpdate = true; }
  for (const t of FOREST.near) for (const im of t.parts) { im.count = t.n; im.instanceMatrix.needsUpdate = true; }
  fc.count = ft.count = nf; fc.instanceMatrix.needsUpdate = ft.instanceMatrix.needsUpdate = true; if (fc.instanceColor) fc.instanceColor.needsUpdate = true;
  FOREST.at = { x: cx, z: cz };
}
function forestTick() {
  if (!GG || !koda) return;
  if (!FOREST.ready) { forestInit(); return; }
  const p = koda.pos;
  if (!FOREST.at || Math.hypot(p.x - FOREST.at.x, p.z - FOREST.at.z) > 30) forestFill(p.x, p.z);
}
// a trunk in the way: you go round it, close to the bark
const TREE_BLOCK = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, top: 999, base: 0, walk: false, tree: true, mats: [] };
function forestTrunk(x, z, r) {
  if (!FOREST.trunks.size) return null;
  const i = Math.floor(x / 8), j = Math.floor(z / 8);
  for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
    const l = FOREST.trunks.get(a + "," + b); if (!l) continue;
    for (let k = 0; k < l.length; k += 3) if (Math.hypot(x - l[k], z - l[k + 1]) < r + l[k + 2]) { TREE_BLOCK.minX = TREE_BLOCK.maxX = l[k]; TREE_BLOCK.minZ = TREE_BLOCK.maxZ = l[k + 1]; return TREE_BLOCK; }
  }
  return null;
}
if (GG) {
  const _blk = blocked;
  blocked = function (x, z, r, y, isKoda) { return forestTrunk(x, z, r || 0.3) || _blk(x, z, r, y, isKoda); };
  const _tt = townTick;
  townTick = function (dt) { _tt(dt); try { forestTick(); } catch (e) { console.warn(e); } };
}

/* ---------- bus stops: take a bus or a taxi ----------
   Every town has bus shelters along its main streets. At one, ACTION opens a small panel: the bus goes to
   another town's stop for a few credits; a taxi takes you to your home, the spot you marked on the map, or
   the middle of the nearest town, for more. You ride there and step out at the other end. */
const TRANSIT = { stops: [], made: false };
const BUS_FARE = 2, TAXI_FARE = 5;   // which fare: the prices themselves are STREET_PRICE.bus, .taxi and .train
function transitStops() {
  if (!GG || TRANSIT.stops.length) return TRANSIT.stops;
  for (const t of GG.towns) {
    const mine = [];
    for (const r of WD.roads) {
      if (r.town !== t.id || (r.width || 0) < 7) continue;
      let run = 120;
      for (let k = 0; k + 1 < r.points.length; k++) {
        const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L, off = r.width / 2 + 2.4;
        for (let s = 0; s < L; s += 10) { run += 10; if (run < 260) continue;
          const x = ax + ux * s + uz * off, z = az + uz * s - ux * off;
          if (mine.some(p => Math.hypot(p.x - x, p.z - z) < 220) || onRoad(x, z, 0.5) || blocked(x, z, 1.5)) continue;
          mine.push({ x, z, yaw: Math.atan2(-uz, ux) + Math.PI / 2, town: t.id, name: t.name }); run = 0;
        }
      }
    }
    TRANSIT.stops.push(...mine.slice(0, 8));
  }
  return TRANSIT.stops;
}
function transitTick() {
  if (!GG || !koda || TRANSIT.made || state !== "play") return;
  TRANSIT.made = true;
  for (const s of transitStops()) placeThing("busstop", s.x, s.z, s.yaw, 4, { h: 3, pad: 0.3 });
}
const stopNear = (r = 4) => GG && koda ? TRANSIT.stops.find(s => Math.hypot(s.x - koda.pos.x, s.z - koda.pos.z) < r) : null;
function rideTo(x, z, how, place) {
  const s = freeSpot(x, z, 0.8);
  if (typeof warpFx === "function") warpFx(koda.pos.x, koda.pos.y, koda.pos.z);
  koda.pushing = null; air = null; koda.pos.set(s.x, groundAt(s.x, s.z), s.z); lastSafe.copy(koda.pos); updateCamera(0, true);
  if (typeof warpFx === "function") warpFx(s.x, groundAt(s.x, s.z), s.z);
  pushMsg("note", `${how === "bus" ? "The bus drops you" : how === "train" ? "The train pulls in" : "The taxi drops you"} at ${place}.`, 4);
}
function openRide(stop) {
  const pay = n => streetBuy(n === BUS_FARE ? "bus" : "taxi", 1);
  const fare = n => money(n === BUS_FARE ? STREET_PRICE.bus : STREET_PRICE.taxi);
  streetPanel("BUS STOP · " + stop.name.toUpperCase(), `Take the bus to another town (${fare(BUS_FARE)}), or a taxi straight to where you're going (${fare(TAXI_FARE)}).`, [
    { label: "Bus", go: async () => { busChoices(stop, pay, fare); return true; } },
    { label: "Taxi", go: async () => { taxiChoices(stop, pay, fare); return true; } },
  ]);
}
function busChoices(stop, pay, fare) {
  // the next towns along, nearest first, each to its first stop
  const towns = GG.towns.filter(t => t.id !== stop.town).map(t => ({ t, s: TRANSIT.stops.find(p => p.town === t.id), d: Math.hypot(t.x + t.w / 2 - stop.x, t.z + t.h / 2 - stop.z) })).filter(o => o.s).sort((a, b) => a.d - b.d).slice(0, 4);
  streetPanel("BUS · " + fare(BUS_FARE), "Where to?", towns.map(o => ({ label: o.t.name, go: async () => { if (!(await pay(BUS_FARE))) return true; rideTo(o.s.x, o.s.z, "bus", "the bus stop in " + o.t.name); return false; } })));
}
function taxiChoices(stop, pay, fare) {
  const out = [];
  const door = typeof homeDoor === "function" && life.home ? homeDoor() : null;
  if (door) out.push({ label: "Home", go: async () => { if (!(await pay(TAXI_FARE))) return true; rideTo(door.x, door.z, "taxi", "your door"); return false; } });
  if (typeof WAYPOINT !== "undefined" && WAYPOINT) { const w = { ...WAYPOINT }; out.push({ label: "My map marker", go: async () => { if (!(await pay(TAXI_FARE))) return true; rideTo(w.x, w.z, "taxi", "your marker"); return false; } }); }
  const near = GG.towns.map(t => ({ t, d: Math.hypot(t.x + t.w / 2 - stop.x, t.z + t.h / 2 - stop.z) })).sort((a, b) => a.d - b.d).filter(o => o.t.id !== stop.town).slice(0, 4 - out.length);
  for (const o of near) { const c = TRANSIT.stops.find(p => p.town === o.t.id) || { x: o.t.x + o.t.w / 2, z: o.t.z + o.t.h / 2 }; out.push({ label: o.t.name, go: async () => { if (!(await pay(TAXI_FARE))) return true; rideTo(c.x, c.z, "taxi", o.t.name); return false; } }); }
  streetPanel("TAXI · " + fare(TAXI_FARE), door || (typeof WAYPOINT !== "undefined" && WAYPOINT) ? "Where to?" : "Where to? (Mark a spot on the map to be taken straight there.)", out);
}
// Train stations: step onto the platform and ACTION takes the train to another station on the line.
const TRAIN_FARE = 3;
const stationNear = (r = 14) => GG && koda ? GG.marks.find(k => k.type === "station" && Math.hypot(k.x - koda.pos.x, k.z - koda.pos.z) < r) : null;
function openTrain(st) {
  const others = GG.marks.filter(k => k.type === "station" && k !== st).map(k => ({ k, d: Math.hypot(k.x - st.x, k.z - st.z) })).sort((a, b) => a.d - b.d).slice(0, 4);
  const label = k => k.name || (GG.towns.find(t => k.x >= t.x && k.x < t.x + t.w && k.z >= t.z && k.z < t.z + t.h) || {}).name || "the next station";
  streetPanel("TRAIN · " + money(STREET_PRICE.train), "Where to?", others.map(o => ({ label: label(o.k), go: async () => { if (!(await streetBuy("train", 1))) return true; rideTo(o.k.x, o.k.z + 10, "train", label(o.k)); return false; } })));
}
if (GG) {
  const _act = action;
  action = function () { const walk = !(typeof carDriving === "function" && carDriving()) && mission && mission.def.free, s = walk && stopNear(), t = walk && !s && stationNear(); if (s) { openRide(s); return; } if (t) { openTrain(t); return; } return _act(); };
  const _tt2 = townTick;
  townTick = function (dt) { _tt2(dt); try { transitTick(); const s = stopNear() || stationNear(); if (s && s !== transitTick.hint) { transitTick.hint = s; popText(s.type === "station" ? "ACTION: TAKE THE TRAIN" : "ACTION: BUS OR TAXI"); } if (!s) transitTick.hint = null; } catch (e) { } };
}

/* ---------- bridges, in the shape chosen in the map maker ----------
   A flat deck with railings, or with an arch over it, a suspension span between two towers, or a steel truss. */
function ggBridges() {
  if (!GG || ggBridges.made) return; ggBridges.made = true;
  const deckM = new THREE.MeshStandardMaterial({ color: 0x8c8780, roughness: 0.85 }), steel = new THREE.MeshStandardMaterial({ color: 0x5a6470, roughness: 0.45, metalness: 0.6 }), cableM = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.5, metalness: 0.7 });
  for (const m of GG.marks.filter(k => k.type === "bridge")) {
    const L = m.len || 30, W = 14, g = new THREE.Group(), y = Math.max(0.2, terrainAt(m.x, m.z) + 0.15), add = (geo, mat, x, yy, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, yy, z); o.rotation.set(rx, 0, rz); o.castShadow = !phone; o.receiveShadow = true; g.add(o); return o; };
    add(new THREE.BoxGeometry(W, 0.6, L), deckM, 0, -0.35, 0);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.25, 1.0, L), steel, s * (W / 2 - 0.1), 0.45, 0);
    const style = m.style || "flat";
    if (style === "arch") for (const s of [-1, 1]) { const a = add(new THREE.TorusGeometry(L / 2, 0.35, 8, 40, Math.PI), steel, s * (W / 2 - 0.1), 0, 0); a.rotation.y = Math.PI / 2; a.scale.set(1, 0.45, 1);
      for (let i = 1; i < 8; i++) { const z = -L / 2 + i * L / 8, h = Math.sqrt(Math.max(0, 1 - (z / (L / 2)) ** 2)) * L / 2 * 0.45; if (h > 0.6) add(new THREE.CylinderGeometry(0.08, 0.08, h, 6), cableM, s * (W / 2 - 0.1), h / 2, z); } }
    if (style === "suspension") { const tz = L * 0.3, th = Math.max(14, L * 0.22);
      for (const z of [-tz, tz]) for (const s of [-1, 1]) add(new THREE.BoxGeometry(1.2, th, 1.2), steel, s * (W / 2 + 0.4), th / 2 - 0.5, z);
      for (const z of [-tz, tz]) add(new THREE.BoxGeometry(W + 2, 1, 1), steel, 0, th - 1.5, z);
      for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 24; i++) { const z = -L / 2 + i * L / 24, u = Math.abs(z) <= tz ? (z / tz) ** 2 : 1 - (Math.abs(z) - tz) / (L / 2 - tz); pts.push(new THREE.Vector3(s * (W / 2 + 0.4), Math.max(1.2, 1.2 + (th - 2.7) * u), z)); }
        add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.18, 6), cableM, 0, 0, 0);
        for (let i = 1; i < 24; i++) { const p = pts[i]; if (p.y > 1.6) add(new THREE.CylinderGeometry(0.05, 0.05, p.y - 0.6, 4), cableM, p.x, (p.y + 0.6) / 2, p.z); } } }
    if (style === "truss") { const h = 6, n = Math.max(4, Math.round(L / 6));
      for (const s of [-1, 1]) { add(new THREE.BoxGeometry(0.35, 0.35, L), steel, s * (W / 2 - 0.1), h, 0);
        for (let i = 0; i <= n; i++) add(new THREE.BoxGeometry(0.3, h, 0.3), steel, s * (W / 2 - 0.1), h / 2, -L / 2 + i * L / n);
        for (let i = 0; i < n; i++) { const d = add(new THREE.BoxGeometry(0.22, Math.hypot(h, L / n), 0.22), steel, s * (W / 2 - 0.1), h / 2, -L / 2 + (i + 0.5) * L / n); d.rotation.x = (i % 2 ? 1 : -1) * Math.atan2(L / n, h); } }
      for (let i = 0; i <= n; i += 2) add(new THREE.BoxGeometry(W, 0.3, 0.3), steel, 0, h, -L / 2 + i * L / n); }
    g.position.set(m.x, y, m.z); g.rotation.y = (m.rot || 0) % 2 ? Math.PI / 2 : 0; scene.add(g); if (typeof FAR_CULL !== "undefined") FAR_CULL.push(g);
  }
}
if (GG) { const _tt3 = townTick; townTick = function (dt) { _tt3(dt); try { ggBridges(); } catch (e) { console.warn(e); } }; }

/* ---------- places on the map ----------
   Filling stations, clinics and hospitals, train stations, taxi ranks and bus stops, so you can find them; the big map
   names them when you zoom in, and fuel and clinics show on the radar. Low on fuel, the nearest filling station is
   marked for you. */
let MAP_PLACES = null;
function mapPlaces() {
  if (!GG) return [];
  if (!MAP_PLACES) { MAP_PLACES = [];
    const H = t => GG_HOUSES.filter(h => h.type === t);
    for (const h of H("filling")) MAP_PLACES.push({ x: h.x, z: h.z, col: "#f2b544", label: "FUEL", glyph: "\u26fd", radar: true, kind: "fuel" });
    for (const h of H("clinic").concat(H("hospital"))) MAP_PLACES.push({ x: h.x, z: h.z, col: "#ff6b7d", label: h.type === "hospital" ? "HOSPITAL" : "CLINIC", glyph: "+", radar: true });
    for (const k of GG.marks.filter(k => k.type === "station")) MAP_PLACES.push({ x: k.x, z: k.z, col: "#7fd3ff", label: (k.name || "STATION").toUpperCase(), glyph: "\ud83d\ude86" });
    for (const h of H("taxirank")) MAP_PLACES.push({ x: h.x, z: h.z, col: "#c9a2ff", label: "TAXI RANK", glyph: "\ud83d\ude90", small: true });
    for (const s of transitStops()) MAP_PLACES.push({ x: s.x, z: s.z, col: "#e8e2f5", label: "BUS", small: true });
    for (const h of H("mall")) MAP_PLACES.push({ x: h.x, z: h.z, col: "#7fe39a", label: "MALL", glyph: "\ud83d\udecd", small: true });
  }
  return MAP_PLACES;
}
function nearestFuel() { let best = null, bd = Infinity; for (const o of mapPlaces()) if (o.kind === "fuel") { const d = Math.hypot(o.x - koda.pos.x, o.z - koda.pos.z); if (d < bd) { bd = d; best = o; } } return best; }
function fuelGuide() {
  const c = typeof carDriving === "function" && carDriving() && GILL_CARS.driving; if (!c || c.kind.ride) { fuelGuide.done = false; return; }
  const f = c.fuel ?? 1; if (f > 0.3) { fuelGuide.done = false; return; }
  if (fuelGuide.done || WAYPOINT) return; const st = nearestFuel(); if (!st) return; fuelGuide.done = true;
  WAYPOINT = { x: st.x, z: st.z, label: "FUEL" };
  pushMsg("note", `Fuel's getting low. The nearest filling station is ${Math.round(Math.hypot(st.x - koda.pos.x, st.z - koda.pos.z))} m away: it's marked on your map.`, 6);
}
if (GG) { const _tt4 = townTick; townTick = function (dt) { _tt4(dt); try { fuelGuide(); } catch (e) { } }; }

/* ---------- guard rails along the highways ----------
   The N roads have a steel rail down each side, with gaps where other roads join, so cars can't jump the verge and
   people stay off the fast lanes. The rails are solid. */
const RAILS = { grid: new Map(), made: false };
function ggGuardRails() {
  if (!GG || RAILS.made) return; RAILS.made = true;
  const segs = [], others = WD.roads.filter(r => r.cls !== "highway" || r.town);
  const nearJoin = (x, z) => others.some(r => r.points.some(([px, pz]) => Math.abs(px - x) < 40 && Math.abs(pz - z) < 40 && Math.hypot(px - x, pz - z) < 40)) ||
    WD.roads.some(r => r.cls !== "highway" && r.points.length > 1 && (() => { for (let k = 0; k + 1 < r.points.length; k++) { const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = clamp(((x - ax) * vx + (z - az) * vz) / L, 0, 1); if (Math.hypot(ax + vx * t - x, az + vz * t - z) < r.width / 2 + 12) return true; } return false; })());
  for (const r of WD.roads) { if (r.cls !== "highway" || r.town) continue; const off = r.width / 2 + 0.8;
    for (let k = 0; k + 1 < r.points.length; k++) { const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 4) continue; const ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let s = 6; s + 6 <= L - 6; s += 6) { const x = ax + ux * s, z = az + uz * s; if (onRiver(x, z, 2) || nearJoin(x, z)) continue;
        for (const sd of [-1, 1]) segs.push([x + uz * off * sd, z - ux * off * sd, ux, uz]); } } }
  if (!segs.length) return;
  const beam = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.32, 6.05), new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.4, metalness: 0.7 }), segs.length);
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.75, 0.12), new THREE.MeshStandardMaterial({ color: 0x6b7077, roughness: 0.6, metalness: 0.5 }), segs.length);
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  segs.forEach(([x, z, ux, uz], i) => { const y = terrainAt(x, z); Q.setFromAxisAngle(up, Math.atan2(ux, uz));
    P.set(x, y + 0.6, z); beam.setMatrixAt(i, M4.compose(P, Q, S)); P.set(x, y + 0.37, z); post.setMatrixAt(i, M4.compose(P, Q, S));
    const key = Math.floor(x / 20) + "," + Math.floor(z / 20); let l = RAILS.grid.get(key); if (!l) RAILS.grid.set(key, l = []); l.push(x, z, ux, uz); });
  for (const m of [beam, post]) { m.receiveShadow = true; m.castShadow = !phone; scene.add(m); }
}
const RAIL_BLOCK = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, top: 999, base: 0, walk: false, mats: [] };
function guardRailAt(x, z, r) {
  if (!RAILS.grid.size) return null;
  const i = Math.floor(x / 20), j = Math.floor(z / 20);
  for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const l = RAILS.grid.get(a + "," + b); if (!l) continue;
    for (let k = 0; k < l.length; k += 4) { const dx = x - l[k], dz = z - l[k + 1], along = dx * l[k + 2] + dz * l[k + 3], across = Math.abs(dx * l[k + 3] - dz * l[k + 2]);
      if (Math.abs(along) <= 3.05 && across < r + 0.12) { RAIL_BLOCK.minX = RAIL_BLOCK.maxX = x - (dx * l[k + 3] - dz * l[k + 2]) * l[k + 3]; RAIL_BLOCK.minZ = RAIL_BLOCK.maxZ = z + (dx * l[k + 3] - dz * l[k + 2]) * l[k + 2]; return RAIL_BLOCK; } } }
  return null;
}
if (GG) {
  const _blk2 = blocked; blocked = function (x, z, r, y, isKoda) { return guardRailAt(x, z, r || 0.3) || _blk2(x, z, r, y, isKoda); };
  const _tt5 = townTick; townTick = function (dt) { _tt5(dt); try { ggGuardRails(); } catch (e) { console.warn(e); } };
}

/* ---------- driving together ----------
   In a room, friends see you in the car you're driving, moving with you, and can ride along: walk up to a friend's
   car and press ACTION to get in beside them (ACTION again to get out). The driver sees their passenger in the seat. */
const PASSENGER = { of: null };
const coopDriveSig = () => { const c = GILL_CARS.driving; return c && !c.kind.ride ? { m: c.kind.m, paint: c.paint || null, yaw: +(c.yaw || 0).toFixed(2) } : null; };
function seatIn(a, car, side) {
  // sat in a car's front seat: the driver's on the car's right (-x), a passenger on the left
  const F = typeof seatFit === "function" && car.cab ? seatFit(car) : {}, D = car.cab && car.cab.D;
  const seatX = F.wheel ? F.wheel[0] : D ? D.seatX : -0.35, z = F.z ?? (D ? D.eyeZ - 0.4 : 0), y = F.y ?? (D ? D.seatTop + 0.05 : 0.7);
  a.seated = a.seated && a.seated.kind === "car" ? a.seated : { kind: "car", lift: 0 };
  a.seated.lift = car.g.position.y + y - a.root.position.y - (a.hipsH || 0.95);
  a.model.position.x = side < 0 ? -Math.abs(seatX) : Math.abs(seatX); a.model.position.z = z;
}
function coopCarTick(id, o, dt) {
  // their car, following them
  if (o.dv) {
    if ((!o.car || o.car.kind.m !== o.dv.m) && !o.carLoading) { const k = CAR_KINDS.find(q => q.m === o.dv.m); if (k) { o.carLoading = true;
      makeCar(k, o.dv.paint).then(c => { o.carLoading = false; if (!c) return; if (o.car) scene.remove(o.car.g); try { fitCabin(c); } catch (e) { } o.car = c; }); } }
    if (o.car) { hoverPose(o.car, dt, o.root.position.x, o.root.position.z, o.dv.yaw, Math.hypot(o.tx - o.root.position.x, o.tz - o.root.position.z) / Math.max(dt, 1e-3)); seatIn(o.a, o.car, -1); }
  } else if (o.car) { scene.remove(o.car.g); o.car = null; o.a.seated = null; o.a.model.position.set(0, o.a.baseY, 0); }
  // they're riding in my car
  if (o.ps && o.ps === coop.id && GILL_CARS.driving && !o.dv) { const c = GILL_CARS.driving; o.root.position.set(c.g.position.x, terrainAt(c.g.position.x, c.g.position.z), c.g.position.z); o.a.face(c.yaw, 1); seatIn(o.a, c, 1); o.rideSeat = true; }
  else if (o.ps && !o.dv) { const d = coop.others.get(o.ps); if (d && d.car) { o.a.face(d.car.yaw, 1); seatIn(o.a, d.car, 1); o.rideSeat = true; } }
  else if (o.rideSeat && !o.dv) { o.rideSeat = false; o.a.seated = null; o.a.model.position.set(0, o.a.baseY, 0); }
}
// riding along in a friend's car
function passengerTick() {
  if (!PASSENGER.of || !koda) return;
  const o = coop.others.get(PASSENGER.of);
  if (!o || !o.car || !o.dv) { passengerOut(); return; }
  const c = o.car; koda.pos.set(c.g.position.x, terrainAt(c.g.position.x, c.g.position.z), c.g.position.z); koda.face(c.yaw, 1); seatIn(koda, c, 1); koda.root.visible = true;
}
function passengerOut() {
  const o = coop.others.get(PASSENGER.of); PASSENGER.of = null; koda.seated = null; koda.model.position.set(0, koda.baseY, 0);
  const yaw = o && o.car ? o.car.yaw : koda.yaw, s = freeSpot(koda.pos.x - Math.cos(yaw) * 2.2, koda.pos.z + Math.sin(yaw) * 2.2, 0.5);
  koda.pos.set(s.x, groundAt(s.x, s.z), s.z);
}
{ const _act2 = action;
  action = function () {
    if (PASSENGER.of) { passengerOut(); return; }
    if (coop.ch && !(GILL_CARS.driving)) for (const [id, o] of coop.others) if (o.car && Math.hypot(o.car.g.position.x - koda.pos.x, o.car.g.position.z - koda.pos.z) < 3.4) {
      PASSENGER.of = id; pushMsg("note", `Riding with ${(coopWho(id) || {}).name || "your friend"}. ACTION to get out.`, 4); return; }
    return _act2();
  };
  const _uc = updateCoop;
  updateCoop = function (dt) { _uc(dt); try { passengerTick(); } catch (e) { } };
}

/* ---------- driving jobs on the Gauteng map ----------
   Taxi driver: pick up a passenger waiting at a bus stop or taxi rank and get them to where they're going, in any car,
   before the clock runs out (faster pays a tip). Bus driver: a bus is brought round for you; drive it round four
   stops in town, stopping at each. */
if (GG) {
  JOBS.bus = { name: "Bus driver", icon: "🚌", pay: 50, about: "Drive the town bus round 4 stops, stopping at each one." };
  JOBS.taxi.about = "Pick up a passenger at a stop and drive them across town in any car, before time runs out.";
  const stopsNear = (r, min = 0) => transitStops().concat(mapPlaces().filter(o => o.label === "TAXI RANK")).filter(s => { const d = Math.hypot(s.x - koda.pos.x, s.z - koda.pos.z); return d < r && d >= min; });
  const _start = startJob;
  startJob = function (kind) {
    if (kind !== "taxi" && kind !== "bus") return _start(kind);
    endJob(true);
    if (kind === "taxi") {
      const from = stopsNear(700).sort((a, b) => Math.hypot(a.x - koda.pos.x, a.z - koda.pos.z) - Math.hypot(b.x - koda.pos.x, b.z - koda.pos.z))[0];
      if (!from) { toast("No passengers waiting near here. Try a town.", 3); return; }
      const far = transitStops().filter(s => { const d = Math.hypot(s.x - from.x, s.z - from.z); return d > 350 && d < 1800; });
      const to = far[Math.floor(Math.random() * far.length)]; if (!to) { toast("Nobody needs a lift from here right now.", 3); return; }
      const dist = Math.hypot(to.x - from.x, to.z - from.z);
      job = { kind, gg: true, step: "go", at: from, to, left: 0, time: Math.round(40 + dist / 9), say: `A passenger's waiting at the stop in ${from.name || "town"}. Get there in any car and pick them up.` };
    } else {
      const town = GG.towns.find(t => koda.pos.x >= t.x && koda.pos.x < t.x + t.w && koda.pos.z >= t.z && koda.pos.z < t.z + t.h) || GG.towns.slice().sort((a, b) => Math.hypot(a.x + a.w / 2 - koda.pos.x, a.z + a.h / 2 - koda.pos.z) - Math.hypot(b.x + b.w / 2 - koda.pos.x, b.z + b.h / 2 - koda.pos.z))[0];
      const route = transitStops().filter(s => s.town === town.id).sort((a, b) => Math.hypot(a.x - koda.pos.x, a.z - koda.pos.z) - Math.hypot(b.x - koda.pos.x, b.z - koda.pos.z)).slice(0, 4);
      if (route.length < 2) { toast("This town hasn't enough bus stops for a route.", 3); return; }
      job = { kind, gg: true, step: "board", route, i: 0, at: null, say: `The ${town.name} bus is round the corner. Get in and drive the route: ${route.length} stops.` };
      const k = CAR_KINDS.find(q => q.m === "v-bus");
      if (k) makeCar(k).then(c => { if (!c || !job || job.kind !== "bus") { if (c) scene.remove(c.g); return; }
        const s = freeSpot(koda.pos.x + 8, koda.pos.z + 4, 3); c.x = s.x; c.z = s.z; c.yaw = koda.yaw; hoverPose(c, 0.016, c.x, c.z, c.yaw, 0); PARKED_CARS.push(c); job.bus = c; job.at = { x: c.x, z: c.z }; });
    }
    if (job) { pushMsg("task", JOBS[kind].icon + " " + job.say, 10); closePack(); }
  };
  const _update = updateJob;
  updateJob = function (dt) {
    if (!job || !job.gg) return _update(dt);
    const drv = typeof GILL_CARS !== "undefined" && GILL_CARS.driving, v = Math.abs(CAR.v || 0);
    if (job.kind === "taxi") {
      const d = Math.hypot(job.at.x - koda.pos.x, job.at.z - koda.pos.z);
      if (job.step === "go" && d < 8) {
        if (!drv) { if (!job.told) { job.told = true; toast("Bring a car: the passenger needs a ride.", 3); } return; }
        if (v > 3) return; job.step = "drop"; job.at = job.to; job.left = job.time; pushMsg("task", `Passenger in. Get them to the stop in ${job.to.name} in ${job.time} seconds.`, 8);
      } else if (job.step === "drop") {
        job.left -= dt; if (typeof setTimerText === "function") setTimerText(Math.ceil(job.left));
        if (d < 8 && v < 3) { pay("taxi", Math.max(0, Math.round(job.left / 3))); endJob(true); }
        else if (job.left <= 0) { toast("Too slow: the passenger got out and walked. No fare.", 3); endJob(true); }
      }
    } else if (job.kind === "bus") {
      if (job.step === "board") { if (drv && drv === job.bus) { job.step = "route"; job.at = job.route[0]; pushMsg("task", `First stop: ${job.route.length} to go. Stop at each one.`, 6); } return; }
      if (drv !== job.bus) return;
      const d = Math.hypot(job.at.x - koda.pos.x, job.at.z - koda.pos.z);
      if (d < 10 && v < 2) { job.i++; sfxUnlock();
        if (job.i >= job.route.length) { pay("bus"); pushMsg("note", "Route done. Leave the bus here: the depot will collect it.", 5); endJob(true); }
        else { job.at = job.route[job.i]; popText(`STOP ${job.i} OF ${job.route.length}`); } }
    }
  };
}
