// Measures where the driver sits and where the steering wheel is, in each car's game frame (the same
// scale/turn/centre makeCar applies), by casting rays through the model's triangles.
const M = '/home/claude/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules/';
const { NodeIO } = await import(M + '@gltf-transform/core/dist/index.js');
const { ALL_EXTENSIONS } = await import(M + '@gltf-transform/extensions/dist/index.js');
const { dequantize } = await import(M + '@gltf-transform/functions/dist/index.js');
const { MeshoptDecoder } = await import(M + 'meshoptimizer/index.module.js');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const LEN = { "v-quantum": 5.4, "v-kombi": 4.7, "v-polo": 4.1, "v-golf": 4.3, "v-jetta": 4.4, "v-citi": 3.8, "v-corolla": 4.3, "v-bakkie": 5.3, "v-bus": 10.5 };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const out = {};
for (const [name, len] of Object.entries(LEN)) {
  const doc = await io.read(`/tmp/gill/gill/models/world/${name}.glb`); await doc.transform(dequantize());
  const T = []; // triangles in model space
  for (const node of doc.getRoot().listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const W = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) { const P = p.getAttribute('POSITION'), I = p.getIndices(); const v = []; const e = [0, 0, 0];
      for (let i = 0; i < P.getCount(); i++) { P.getElement(i, e); v.push([W[0] * e[0] + W[4] * e[1] + W[8] * e[2] + W[12], W[1] * e[0] + W[5] * e[1] + W[9] * e[2] + W[13], W[2] * e[0] + W[6] * e[1] + W[10] * e[2] + W[14]]); }
      const ix = I.getArray(); for (let i = 0; i < ix.length; i += 3) T.push([v[ix[i]], v[ix[i + 1]], v[ix[i + 2]]]); } }
  // makeCar's frame: scale to length, nose from -x turned to +z, centred, standing on y = 0
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const t of T) for (const p of t) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
  const sx = mx[0] - mn[0], sz = mx[2] - mn[2], alongX = sx > sz, k = len / Math.max(sx, sz);
  const tf = p => { let x = p[0] * k, y = p[1] * k, z = p[2] * k; if (alongX) { const nx = z, nz = -x; x = nx; z = nz; } return [x, y, z]; };
  const TT = T.map(t => t.map(tf)); mn = [1e9, 1e9, 1e9]; mx = [-1e9, -1e9, -1e9]; for (const t of TT) for (const p of t) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
  const cx = (mn[0] + mx[0]) / 2, cz = (mn[2] + mx[2]) / 2, y0 = mn[1]; for (const t of TT) for (const p of t) { p[0] -= cx; p[1] -= y0; p[2] -= cz; }
  const H = mx[1] - mn[1], Wd = mx[0] - mn[0], half = len / 2;
  // ray against all triangles (Moller-Trumbore), nearest hit distance
  const ray = (o, d) => { let best = Infinity; for (const [a, b, c] of TT) { const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det, s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv; if (u < 0 || u > 1) continue;
      const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv; if (v < 0 || u + v > 1) continue;
      const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv; if (t > 1e-4 && t < best) best = t; } return best; };
  // the driver's side is -x; the seat's middle a fifth of the width in
  const x = -Wd * 0.2, top = H * 0.78, prof = [];
  for (let z = half - 0.25; z > -half + 0.25; z -= 0.04) { const t = ray([x, top, z], [0, -1, 0]); prof.push([z, t === Infinity ? 0 : top - t]); }
  const floor = prof.map(p => p[1]).filter(h => h > 0.05).sort((a, b) => a - b)[Math.floor(prof.length * 0.1)] || 0.2;
  // from the nose back: past the dash, down into the footwell, up onto the cushion, then the backrest
  let i = 0; while (i < prof.length && prof[i][1] > floor + 0.25) i++;          // dash and bonnet
  while (i < prof.length && prof[i][1] < floor + 0.12) i++;                     // footwell
  const c0 = i; while (i < prof.length && prof[i][1] < prof[c0][1] + 0.18) i++;   // cushion
  const cushion = prof.slice(c0, Math.max(c0 + 1, i)).map(p => p[1]).sort((a, b) => a - b), cy = cushion[Math.floor(cushion.length / 2)];
  const back = prof[Math.min(i, prof.length - 1)][0], hipsZ = back + 0.16;
  // the wheel: straight ahead of his chest, the nearest thing at arm's height
  let near = Infinity; for (let h = cy + 0.3; h <= cy + 0.6; h += 0.05) near = Math.min(near, ray([x, h, hipsZ + 0.1], [0, 0, 1]));
  const wz = hipsZ + 0.1 + Math.min(0.75, Math.max(0.35, near)) + 0.04;
  out[name] = { y: +(cy + 0.03).toFixed(2), z: +hipsZ.toFixed(2), wheel: [+x.toFixed(2), +(cy + 0.4).toFixed(2), +wz.toFixed(2)], _floor: +floor.toFixed(2), _H: +H.toFixed(2), _W: +Wd.toFixed(2) };
  console.log(name, JSON.stringify(out[name]));
}
