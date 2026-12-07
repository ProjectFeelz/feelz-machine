/* public/gill/mapmaker3d.js: the Drone view for the map maker.
   The map you have open, as a hologram you can fly round and build on. It sits over the sheet, so the tools on the
   left and the selected thing on the right stay in reach.
   Look mode: click anything to select it; the tools jump to that kind of thing, ready to move it.
   Build mode: the tool you have on the left works right here (draw blocks, lay roads and track, place houses and
   landmarks, move things, erase), on the ground under the pointer.
   Street pieces show as small pictures of themselves. Buildings stand at their height.
   Fly: W A S D (Shift for fast), Q and E down and up, right-drag to turn round, wheel to zoom; in Look mode a left
   drag turns round too. Controller: left stick flies, right stick turns, LT down, RT up, B closes. */
(function () {
  const HH = { rdp: 3.5, rdp2: 3.5, matchbox: 4, wendy: 2.6, townhouse: 7, tuscan: 8, apartments: 18, flats: 15, hostelblock: 9, office: 40, warehouse: 9,
    shopstrip: 5, spaza: 3, tuckshop: 3, shebeen: 4, church: 12, clinic: 5, school: 8, library: 8, hospital: 16, firestation: 8, studio: 6, gym: 6, mall: 12,
    ghosthouse: 10, taxirank: 5, filling: 6, trainstation: 9 };
  const GH = { mountain: 34, hill: 10, forest: 2.5, veld: 0.4, desert: 0.6, water: -2 };
  const FIX_SIZE = { streetlamp: 7, stopsign: 3.5, trafficlight: 6, billboard: 9, busstop: 5, parkbay: 4 };
  let T = null, open = false, root, scene, camera, renderer, drone, raf = 0, keys = new Set(), hoverEl, mode = "look", lastPad = {}, dirtyT = 0;
  let pickables = [], preview = null, texCache = {};
  const vel = { x: 0, z: 0, up: 0 };

  /* ---------- the panel over the sheet ---------- */
  function ui() {
    const btn = document.createElement("button"); btn.id = "droneBtn"; btn.textContent = "Drone view"; btn.title = "Fly round the map in 3D, and build on it";
    document.querySelector("header").insertBefore(btn, document.getElementById("undoBtn")); btn.onclick = () => open ? closeView() : openView();
    root = document.createElement("div");
    root.style.cssText = "position:fixed;z-index:40;display:none;overflow:hidden;background:radial-gradient(ellipse at 50% 40%,#10203a,#05040b 75%)";
    root.innerHTML = `<canvas style="position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none"></canvas>
      <div style="position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(120,220,255,.03) 0 1px,transparent 1px 3px)"></div>
      <div style="position:absolute;left:12px;top:10px;display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <b style="font:700 14px var(--display);letter-spacing:.1em;color:#9fe8ff;text-transform:uppercase;text-shadow:0 0 12px #2ab8ff">Drone</b>
        <button id="dLook" class="on">Look</button><button id="dBuild">Build</button>
        <span id="dTool" style="font:600 12px var(--body);color:#cfe9ff"></span></div>
      <div style="position:absolute;right:12px;top:10px;display:flex;gap:6px"><button id="droneTop">From above</button><button id="droneLow">Drone height</button><button id="droneClose" class="go">Back to the sheet</button></div>
      <div id="dHint" style="position:absolute;left:12px;bottom:10px;right:12px;font:12px var(--body);color:#9fbfd8;text-shadow:0 1px 3px #000"></div>
      <div id="droneHover" style="position:absolute;display:none;pointer-events:none;font:600 12px var(--body);color:#fff;background:rgba(20,40,70,.88);border:1px solid #2ab8ff;border-radius:6px;padding:4px 8px"></div>`;
    document.body.appendChild(root); hoverEl = root.querySelector("#droneHover");
    root.querySelector("#droneClose").onclick = closeView;
    root.querySelector("#droneTop").onclick = () => { drone.pitch = 1.45; drone.dist = Math.max(map.w, map.h) * 0.75; };
    root.querySelector("#droneLow").onclick = () => { drone.pitch = 0.32; drone.dist = Math.min(drone.dist, 220); };
    root.querySelector("#dLook").onclick = () => setMode("look");
    root.querySelector("#dBuild").onclick = () => setMode("build");
  }
  function setMode(m) {
    mode = m; root.querySelector("#dLook").className = m === "look" ? "on" : ""; root.querySelector("#dBuild").className = m === "build" ? "on" : "";
    hint();
  }
  function hint() {
    const tn = (TOOLS.find(t => t[0] === tool) || [])[1] || tool;
    root.querySelector("#dTool").textContent = mode === "build" ? "Tool: " + tn + (pick[tool] && (HOUSES[pick[tool]] || BLOCKS[pick[tool]] || ROAD[pick[tool]] || MARKS[pick[tool]]) ? " · " + (HOUSES[pick[tool]] || BLOCKS[pick[tool]] || ROAD[pick[tool]] || MARKS[pick[tool]]).name : "") : "";
    root.querySelector("#dHint").textContent = mode === "build"
      ? "Build: the tool on the left works on the ground here · right-drag turns round · W A S D fly (Shift fast) · Q E down and up · wheel zooms"
      : "Look: click a thing to select it (the tools jump to it) · drag or right-drag turns round · W A S D fly (Shift fast) · Q E down and up · wheel zooms";
  }
  // the panel covers the sheet only
  function fitPanel() { const r = cv.getBoundingClientRect(); Object.assign(root.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" }); if (renderer) { renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); } }

  async function three() { if (!T) T = await import("../run/vendor/three-0.160.0/three.module.min.js"); return T; }
  const holo = (op, extra = {}) => new T.MeshBasicMaterial({ transparent: true, opacity: op, depthWrite: false, side: T.DoubleSide, ...extra });   // plain glass: a street of towers never washes out to white
  const col = c => new T.Color(c);

  /* ---------- the scene, built in a few draws: boxes as one instanced mesh, edges as one set of lines ---------- */
  function build() {
    if (!scene) scene = new T.Scene();
    while (scene.children.length) { const o = scene.children.pop(); o.geometry && o.geometry.dispose(); }
    scene.fog = new T.Fog(0x05040b, 600, Math.max(map.w, map.h) * 2.4);
    pickables = [];
    const boxes = [], edges = [], strips = [], lines = [], dashes = [], posts = {};
    const addBox = (w, h, d, x, y, z, rot, c, op, pick) => boxes.push({ w, h, d, x, y, z, rot: rot || 0, c, op, pick });
    const addStrip = (pts, w, y, c, pick) => strips.push({ pts, w, y, c, pick });
    // the survey table
    const step = map.w > 2000 ? 250 : 50; for (let x = 0; x <= map.w; x += step) lines.push([[x, 0, 0], [x, 0, map.h], "#2a6fb0"]); for (let z = 0; z <= map.h; z += step) lines.push([[0, 0, z], [map.w, 0, z], "#2a6fb0"]);
    const town = (m, ox, oz, own) => {
      // ground: each painted cell a column at its height
      const cell = m.cell || 10, c = Math.ceil(m.w / cell), r = Math.ceil(m.h / cell);
      withMap(m, () => { for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) { const g = GLIST[grid[j * c + i]]; if (!g) continue; const h = g === "mountain" ? GH.mountain * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7 + j * 0.9))) : GH[g] ?? 0.4;
        boxes.push({ w: cell * 0.98, h: Math.max(0.2, Math.abs(h)), d: cell * 0.98, x: ox + (i + 0.5) * cell, y: h / 2, z: oz + (j + 0.5) * cell, rot: 0, c: (GROUND[g] || {}).col || "#888", op: g === "water" ? 0.55 : 0.22, ground: true }); } });
      for (const b of m.blocks || []) addBox(b.w, 0.6, b.d, ox + b.x + b.w / 2, 0.3, oz + b.z + b.d / 2, 0, (BLOCKS[b.type] || BLOCKS.township).col, 0.16, own ? { kind: "block", o: b } : null);
      for (const h of m.houses || []) { const [k, x, z, rot] = h, t = HOUSES[k] || HOUSES.rdp, ht = HH[k] || 5; addBox(t.w, ht, t.d, ox + x, ht / 2 + 0.6, oz + z, -(rot || 0) * Math.PI / 2, houseCat(k).col, ht > 12 ? 0.14 : 0.3, own ? { kind: "house", o: h } : null); }
      for (const r2 of m.roads || []) { const t = ROAD[r2.cls] || ROAD.main, w = r2.lanes === 1 ? t.w * 0.6 : t.w, pts = r2.pts.map(([x, z]) => [ox + x, oz + z]), pick2 = own ? { kind: "road", o: r2 } : null;
        if (r2.level === "under") { addStrip(pts, w, -9, "#b48cff", pick2); dashes.push([pts, -9, "#d9c2ff"]); }
        else if (r2.level === "sky") { addStrip(pts, w, 40, "#5fe8ff", pick2); lines.push(...pts.slice(1).map((p, i) => [[pts[i][0], 40, pts[i][1]], [p[0], 40, p[1]], "#bff6ff"])); }
        else addStrip(pts, w, 0.7, t.edge || "#b8aed0", pick2); }
      for (const r2 of m.rails || []) { const pts = r2.pts.map(([x, z]) => [ox + x, oz + z]), y = r2.level === "sky" ? 42 : r2.level === "under" ? -10 : 0.9;
        addStrip(pts, 3, y, "#ffb86a", own ? { kind: "rail", o: r2 } : null); }
      for (const k of m.marks || []) { const t = MARKS[k.type] || {}, w = k.w || t.w || 10, d = k.span || k.d || t.d || 10, rot = k.rot || 0, ang = Number.isInteger(rot) && Math.abs(rot) <= 3 ? rot * Math.PI / 2 : rot;
        addBox(w, k.type === "bridge" ? 1.5 : 6, d, ox + (k.x || 0), 3, oz + (k.z || 0), -ang, t.col || "#c9b8ff", 0.25, own ? { kind: "mark", o: k } : null); }
    };
    if (map.kind === "world") {
      town(map, 0, 0, true);
      for (const t of map.towns || []) { const f = foot(t); if (!f) continue; town(f.m, f.x, f.z, false); addBox(f.w, 0.4, f.d, f.x + f.w / 2, 0.2, f.z + f.d / 2, 0, "#8a5bdc", 0.05, { kind: "town", o: t }); }
    } else town(map, 0, 0, true);
    try { for (const [f, x, z] of fixVisible()) { if (f.gone) continue; (posts[f.model] = posts[f.model] || []).push({ f, x, z }); } } catch (e) { }
    // the lights and stop signs the junctions will get (worked out from the roads)
    if (map.kind !== "world" && layerOn.junctions) try { for (const j of junctions()) { if (j.kind === "lights") (posts.trafficlight = posts.trafficlight || []).push({ f: null, x: j.x, z: j.z });
      else for (const l of j.stops) (posts.stopsign = posts.stopsign || []).push({ f: null, x: j.x + Math.sin(l.a) * 9, z: j.z + Math.cos(l.a) * 9 }); } } catch (e) { }

    // boxes: one instanced mesh, coloured per box (ground in its own, never picked)
    const M = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Vector3(), P = new T.Vector3(), Y = new T.Vector3(0, 1, 0);
    for (const ground of [true, false]) {
      for (const op of [...new Set(boxes.filter(b => !!b.ground === ground).map(b => b.op))]) {
        const list = boxes.filter(b => !!b.ground === ground && b.op === op); if (!list.length) continue;
        const im = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), holo(op), list.length);
        list.forEach((b, n) => { Q.setFromAxisAngle(Y, b.rot); M.compose(P.set(b.x, b.y, b.z), Q, S.set(b.w, b.h, b.d)); im.setMatrixAt(n, M); im.setColorAt(n, col(b.c)); });
        im.userData.picks = list.map(b => b.pick); scene.add(im); if (!ground) pickables.push(im);
      }
    }
    // the edges of every building, block and landmark: one set of lines
    { const E = [[-1, -1, -1, 1, -1, -1], [1, -1, -1, 1, -1, 1], [1, -1, 1, -1, -1, 1], [-1, -1, 1, -1, -1, -1], [-1, 1, -1, 1, 1, -1], [1, 1, -1, 1, 1, 1], [1, 1, 1, -1, 1, 1], [-1, 1, 1, -1, 1, -1], [-1, -1, -1, -1, 1, -1], [1, -1, -1, 1, 1, -1], [1, -1, 1, 1, 1, 1], [-1, -1, 1, -1, 1, 1]];
      const pos = [], cl = [];
      for (const b of boxes) { if (b.ground) continue; const cs = Math.cos(b.rot), sn = Math.sin(b.rot), c2 = col(b.c);
        for (const e of E) for (const k of [0, 3]) { const lx = e[k] * b.w / 2, ly = e[k + 1] * b.h / 2, lz = e[k + 2] * b.d / 2; pos.push(b.x + lx * cs + lz * sn, b.y + ly, b.z - lx * sn + lz * cs); cl.push(c2.r, c2.g, c2.b); } }
      for (const [a, b2, c3] of lines) { const c2 = col(c3); pos.push(...a, ...b2); cl.push(c2.r, c2.g, c2.b, c2.r, c2.g, c2.b); }
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new T.Float32BufferAttribute(cl, 3));
      scene.add(new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false }))); }
    // roads and track: one mesh, each road's triangles remembered for picking
    { const pos = [], cl = [], idx = [], ranges = [];
      for (const s of strips) { const c2 = col(s.c), f0 = idx.length / 3;
        for (let k = 0; k + 1 < s.pts.length; k++) { const [ax, az] = s.pts[k], [bx, bz] = s.pts[k + 1], L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L * s.w / 2, nz = (bx - ax) / L * s.w / 2, n = pos.length / 3;
          pos.push(ax + nx, s.y, az + nz, ax - nx, s.y, az - nz, bx - nx, s.y, bz - nz, bx + nx, s.y, bz + nz); for (let q = 0; q < 4; q++) cl.push(c2.r, c2.g, c2.b); idx.push(n, n + 1, n + 2, n, n + 2, n + 3); }
        ranges.push([f0, idx.length / 3, s.pick]); }
      if (idx.length) { const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new T.Float32BufferAttribute(cl, 3)); g.setIndex(idx);
        const m = new T.Mesh(g, holo(0.38, { vertexColors: true })); m.userData.ranges = ranges; scene.add(m); pickables.push(m); } }
    for (const [pts, y, c] of dashes) { const g = new T.BufferGeometry().setFromPoints(pts.map(([x, z]) => new T.Vector3(x, y, z))); const l = new T.Line(g, new T.LineDashedMaterial({ color: c, dashSize: 6, gapSize: 4, transparent: true, opacity: 0.9 })); l.computeLineDistances(); scene.add(l); }
    // street pieces: a small picture of each, standing where it stands (one draw per kind)
    for (const [model, list] of Object.entries(posts)) {
      const size = FIX_SIZE[model] || 4, pos = [];
      for (const { x, z } of list) pos.push(x, size * 0.55, z);
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      const mat = new T.PointsMaterial({ size, sizeAttenuation: true, transparent: true, alphaTest: 0.2, depthWrite: true, color: 0xffffff });
      const tex = texFor(model); if (tex) mat.map = tex; else mat.color = col((FIX_LOOK[model] || ["#ccc"])[0]);
      const pts = new T.Points(g, mat); pts.userData.picks = list.map(o => o.f ? { kind: "fix", o: o.f } : null); scene.add(pts); pickables.push(pts);
      // a coloured foot under each, so they read from straight above too
      const fp = []; for (const { x, z } of list) fp.push(x, 0.8, z);
      const fg = new T.BufferGeometry(); fg.setAttribute("position", new T.Float32BufferAttribute(fp, 3));
      scene.add(new T.Points(fg, new T.PointsMaterial({ size: 1.6, color: (FIX_LOOK[model] || ["#ccc"])[0], sizeAttenuation: true })));
    }
    // the selected thing glows
    if (sel && sel.o) { const s = sel, b = s.kind === "house" ? { x: s.o[1], z: s.o[2], w: (HOUSES[s.o[0]] || HOUSES.rdp).w, d: (HOUSES[s.o[0]] || HOUSES.rdp).d } : s.kind === "block" ? { x: s.o.x + s.o.w / 2, z: s.o.z + s.o.d / 2, w: s.o.w, d: s.o.d } : s.kind === "mark" ? { x: s.o.x, z: s.o.z, w: 14, d: 14 } : s.kind === "fix" ? (() => { const v = fixVisible().find(q => q[0] === s.o); return v ? { x: v[1], z: v[2], w: 4, d: 4 } : null; })() : null;
      if (b) { const ring = new T.Mesh(new T.RingGeometry(Math.max(b.w, b.d) * 0.62, Math.max(b.w, b.d) * 0.62 + 1.2, 48), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: T.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.set(b.x, 1, b.z); scene.add(ring); } }
    preview = null;
  }
  function texFor(model) {
    if (texCache[model] !== undefined) return texCache[model];
    texCache[model] = null;
    // the picture on a round badge in the piece's colour, so even a thin dark pole reads at a glance
    const im = new Image(); im.onload = () => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), hue = (FIX_LOOK[model] || ["#ccc"])[0];
      g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fillStyle = "rgba(235,240,255,.88)"; g.fill(); g.lineWidth = 6; g.strokeStyle = hue; g.stroke();
      g.drawImage(im, 10, 10, 108, 108); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; texCache[model] = t; if (open) rebuildSoon(); };
    im.onerror = () => { texCache[model] = null; }; im.src = "thumbs/" + model + ".webp";
    return null;
  }
  function rebuildSoon() { clearTimeout(dirtyT); dirtyT = setTimeout(() => { if (open) build(); }, 250); }

  /* ---------- flying ---------- */
  function place() { const { tx, tz, yaw, pitch, dist } = drone, cp = Math.cos(pitch); camera.position.set(tx + Math.sin(yaw) * cp * dist, Math.sin(pitch) * dist, tz + Math.cos(yaw) * cp * dist); camera.lookAt(tx, 0, tz); }
  function fly(dt) {
    const fast = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 3 : 1;
    let f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0), s = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0), up = (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0);
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p) : null;
    if (gp) { const ax = i => Math.abs(gp.axes[i] || 0) > 0.15 ? gp.axes[i] : 0, bt = i => gp.buttons[i] ? gp.buttons[i].value : 0;
      f -= ax(1); s += ax(0); drone.yaw -= ax(2) * 1.6 * dt; drone.pitch = Math.min(1.5, Math.max(0.08, drone.pitch + ax(3) * dt)); up += bt(7) - bt(6);
      if (bt(1) > 0.5 && !lastPad.b) closeView(); lastPad.b = bt(1) > 0.5; }
    // speed eases in and out, so flying glides instead of jerking
    const top = Math.max(25, drone.dist * 0.8) * fast, k = 1 - Math.exp(-dt * 6), sy = Math.sin(drone.yaw), cy = Math.cos(drone.yaw);
    vel.x += ((-sy * f + cy * s) * top - vel.x) * k; vel.z += ((-cy * f - sy * s) * top - vel.z) * k; vel.up += (up - vel.up) * k;
    drone.tx = Math.max(-200, Math.min(map.w + 200, drone.tx + vel.x * dt)); drone.tz = Math.max(-200, Math.min(map.h + 200, drone.tz + vel.z * dt));
    drone.dist = Math.min(Math.max(map.w, map.h) * 2, Math.max(12, drone.dist * (1 - vel.up * dt * 1.2)));
}
  let last = 0;
  function loop(t) { if (!open) return; const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t; fly(dt); place(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); }

  /* ---------- pointing at things ---------- */
  const ray = () => new T.Raycaster();
  function ndc(e) { const r = renderer.domElement.getBoundingClientRect(); return new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
  function hitThing(e) {
    const rc = ray(); rc.params.Points.threshold = 2.5; rc.setFromCamera(ndc(e), camera);
    const hs = rc.intersectObjects(pickables, false).map(h => { const o = h.object; let p = null;
      if (o.isInstancedMesh) p = o.userData.picks[h.instanceId]; else if (o.isPoints) p = o.userData.picks[h.index]; else if (o.userData.ranges) { const r = o.userData.ranges.find(q => h.faceIndex >= q[0] && h.faceIndex < q[1]); p = r && r[2]; }
      return p ? { p, d: h.distance, rank: p.kind === "block" || p.kind === "town" ? 2 : p.kind === "road" || p.kind === "rail" ? 1 : 0 } : null; }).filter(Boolean);
    hs.sort((a, b) => a.rank - b.rank || a.d - b.d);
    return hs.length ? hs[0].p : null;
  }
  function groundAtPointer(e) { const rc = ray(); rc.setFromCamera(ndc(e), camera); const p = new T.Vector3(); return rc.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), p) ? p : null; }
  function label(p) { if (!p) return ""; if (p.kind === "town") { const f = foot(p.o); return f ? f.name : "Town"; } try { return thingName(p); } catch (e) { return p.kind; } }

  // Build mode: the sheet's own tool does the work, as if you'd pressed on the sheet at that spot
  function toSheet(type, e, p) {
    const r = cv.getBoundingClientRect(), sx = p.x * view.s + view.x, sy = p.z * view.s + view.y;
    const ev = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: "pen", isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, clientX: r.left + sx, clientY: r.top + sy, shiftKey: e.shiftKey });
    const sc = cv.setPointerCapture, rl = cv.releasePointerCapture; cv.setPointerCapture = () => { }; cv.releasePointerCapture = () => { };
    try { cv.dispatchEvent(ev); } finally { cv.setPointerCapture = sc; cv.releasePointerCapture = rl; }
  }

  function wire() {
    const c = renderer.domElement; let drag = null;
    c.addEventListener("contextmenu", e => e.preventDefault());
    c.addEventListener("pointerdown", e => {
      c.setPointerCapture(e.pointerId);
      const turn = e.button === 2 || (mode === "look" && e.button === 0), slide = e.button === 1 || (e.shiftKey && mode === "look");
      drag = { x: e.clientX, y: e.clientY, moved: 0, turn: turn && !slide, slide, build: mode === "build" && e.button === 0 };
      if (drag.build) { const g = groundAtPointer(e); if (g) { drag.g0 = g; toSheet("pointerdown", e, g); } }
    });
    c.addEventListener("pointermove", e => {
      if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
        if (drag.build) { const g = groundAtPointer(e); if (g) { toSheet("pointermove", e, g); showPreview(drag.g0, g); } return; }
        if (drag.slide) { const k = drone.dist / 600, sy = Math.sin(drone.yaw), cy = Math.cos(drone.yaw); drone.tx -= (cy * dx - sy * dy) * k; drone.tz -= (-sy * dx - cy * dy) * k; }
        else if (drag.turn) { drone.yaw -= dx * 0.006; drone.pitch = Math.min(1.5, Math.max(0.08, drone.pitch + dy * 0.005)); }
        hoverEl.style.display = "none"; return; }
      const p = hitThing(e); if (p) { hoverEl.textContent = label(p); hoverEl.style.display = "block"; const r = root.getBoundingClientRect(); hoverEl.style.left = (e.clientX - r.left + 14) + "px"; hoverEl.style.top = (e.clientY - r.top + 10) + "px"; } else hoverEl.style.display = "none";
    });
    const up = e => { const d = drag; drag = null; if (!d) return;
      if (d.build) { const g = groundAtPointer(e) || d.g0; if (g) toSheet("pointerup", e, g); clearPreview(); rebuildSoon(); return; }
      if (d.moved < 5 && e.button === 0) { const p = hitThing(e); if (p && p.kind !== "town") { sel = p; showSel(); draw(); rebuildSoon(); } } };
    c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", e => { e.preventDefault(); drone.dist = Math.min(Math.max(map.w, map.h) * 2, Math.max(12, drone.dist * (1 + Math.sign(e.deltaY) * 0.12))); }, { passive: false });
    addEventListener("keydown", e => { if (!open || /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || "")) return; if (e.code === "Escape") closeView(); else if (e.code === "KeyB") setMode(mode === "build" ? "look" : "build"); keys.add(e.code); });
    addEventListener("keyup", e => keys.delete(e.code));
    addEventListener("blur", () => keys.clear());
    addEventListener("resize", () => open && fitPanel());
  }
  // while drawing a road, track or block in Build mode: a bright line from where you started
  function showPreview(a, b) { clearPreview(); const g = new T.BufferGeometry().setFromPoints([new T.Vector3(a.x, 1.2, a.z), new T.Vector3(b.x, 1.2, b.z)]); preview = new T.Line(g, new T.LineBasicMaterial({ color: 0xffffff })); scene.add(preview); }
  function clearPreview() { if (preview) { scene.remove(preview); preview.geometry.dispose(); preview = null; } }

  /* ---------- open and close ---------- */
  async function openView() {
    try { await three(); } catch (e) { toast("The drone view couldn't load. Refresh and try again."); return; }
    root.style.display = "block"; open = true; document.getElementById("droneBtn").classList.add("on");
    if (!renderer) { renderer = new T.WebGLRenderer({ canvas: root.querySelector("canvas"), antialias: true, alpha: true, powerPreference: "high-performance" }); renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1)); camera = new T.PerspectiveCamera(50, 1, 1, 30000); wire(); }
    fitPanel();
    const s = sel && sel.o, at = s && s.x != null ? [s.x + (s.w || 0) / 2, s.z + (s.d || 0) / 2] : Array.isArray(s) ? [s[1], s[2]] : [map.w / 2, map.h / 2];
    drone = { tx: at[0], tz: at[1], yaw: 0.6, pitch: 0.55, dist: Math.max(map.w, map.h) * (s ? 0.15 : 0.6) };
    vel.x = vel.z = vel.up = 0; build(); hint(); last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  }
  function closeView() { open = false; root.style.display = "none"; keys.clear(); cancelAnimationFrame(raf); clearPreview(); document.getElementById("droneBtn").classList.remove("on"); }

  /* ---------- selecting a thing brings up its own tool ---------- */
  // Select anything (here or on the sheet) and the tools jump to it: a house picks Houses with that house, a road
  // picks Roads with that kind of road, and so on, ready to move it. Street pieces pick Move.
  const KIND_TOOL = { house: "house", block: "block", road: "road", rail: "rail", mark: "mark", fix: "move", town: "move" };
  const _show = showSel;
  showSel = function () {
    _show.apply(this, arguments);
    if (sel && sel.o && !showSel.busy) {
      const k = sel.kind, t = KIND_TOOL[k];
      if (t && !(map.kind === "world" && (t === "house" || t === "block"))) {
        if (k === "house") pick.house = sel.o[0]; else if (k === "block") pick.block = sel.o.type; else if (k === "road") { pick.road = sel.o.cls; pick.level = sel.o.level || "ground"; } else if (k === "mark") pick.mark = sel.o.type; else if (k === "rail") pick.level = sel.o.level || "ground";
        if (tool !== t) { tool = t; showSel.busy = true; try { buildTools(); } finally { showSel.busy = false; } }
        buildPal();
        const on = document.querySelector("#pal button.on"); if (on) on.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }
    if (open) { hint(); rebuildSoon(); }
  };
  // anything that changes the map redraws the hologram too
  const _draw = draw; draw = function () { _draw.apply(this, arguments); if (open) rebuildSoon(); };

  if (document.readyState === "loading") addEventListener("DOMContentLoaded", ui); else ui();
})();
