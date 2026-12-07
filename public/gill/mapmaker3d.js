/* public/gill/mapmaker3d.js: the Drone view for the map maker.
   The map you have open, as a hologram you can fly round: land and water, blocks, buildings standing at their height,
   roads on the ground, Underground roads glowing below it, sky lanes above, railways, landmarks and street pieces.
   It reads the same map the sheet draws, so what you see is what you just placed. Click a thing to select it on the sheet.
   Fly: drag to turn round, right-drag (or Shift-drag) to slide, wheel to zoom, W A S D to fly, Q and E down and up.
   Controller: left stick flies, right stick turns, LT down, RT up, B closes. */
(function () {
  const HH = { rdp: 3.5, rdp2: 3.5, matchbox: 4, wendy: 2.6, townhouse: 7, tuscan: 8, apartments: 18, flats: 15, hostelblock: 9, office: 40, warehouse: 9,
    shopstrip: 5, spaza: 3, tuckshop: 3, shebeen: 4, church: 12, clinic: 5, school: 8, library: 8, hospital: 16, firestation: 8, studio: 6, gym: 6, mall: 12,
    ghosthouse: 10, taxirank: 5, filling: 6, trainstation: 9 };
  const GH = { mountain: 34, hill: 10, forest: 2.5, veld: 0.4, desert: 0.6, water: -2 };
  let T = null, R = null, open = false, root = null, scene, camera, renderer, picks = [], drone, raf = 0, keys = new Set(), hoverEl, lastPad = {};

  function ui() {
    const btn = document.createElement("button"); btn.id = "droneBtn"; btn.textContent = "Drone view"; btn.title = "Fly round the map in 3D";
    const hdr = document.querySelector("header"), undo = document.getElementById("undoBtn"); hdr.insertBefore(btn, undo); btn.onclick = () => openView();
    root = document.createElement("div");
    root.style.cssText = "position:fixed;inset:0;z-index:60;display:none;background:radial-gradient(ellipse at 50% 40%,#10203a,#05040b 75%)";
    root.innerHTML = `<canvas style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
      <div style="position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(120,220,255,.035) 0 1px,transparent 1px 3px)"></div>
      <div style="position:absolute;left:16px;top:12px;font:700 16px var(--display);letter-spacing:.1em;color:#9fe8ff;text-transform:uppercase;text-shadow:0 0 12px #2ab8ff">Drone view <span id="droneName" style="color:#ece6f7;font-weight:600"></span></div>
      <div style="position:absolute;left:16px;bottom:12px;max-width:calc(100% - 32px);font:12px var(--body);color:#9fbfd8">Drag to turn round · right-drag to slide · wheel to zoom · W A S D fly · Q E down and up · click a thing to select it · controller: sticks fly and turn, LT RT down and up, B closes</div>
      <div id="droneHover" style="position:absolute;display:none;pointer-events:none;font:600 12px var(--body);color:#fff;background:rgba(20,40,70,.85);border:1px solid #2ab8ff;border-radius:6px;padding:4px 8px"></div>
      <div style="position:absolute;right:16px;top:10px;display:flex;gap:8px"><button id="droneTop">From above</button><button id="droneLow">Drone height</button><button id="droneClose" class="go">Back to the sheet</button></div>`;
    document.body.appendChild(root); hoverEl = root.querySelector("#droneHover");
    root.querySelector("#droneClose").onclick = closeView;
    root.querySelector("#droneTop").onclick = () => { drone.pitch = 1.45; drone.dist = Math.max(map.w, map.h) * 0.75; };
    root.querySelector("#droneLow").onclick = () => { drone.pitch = 0.32; drone.dist = Math.min(drone.dist, 260); };
  }

  async function three() { if (!T) T = await import("../run/vendor/three-0.160.0/three.module.min.js"); return T; }

  function holo(col, op) { return new T.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }); }
  function edgeMat(col, op = 0.9) { return new T.LineBasicMaterial({ color: col, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false }); }

  // one box per thing, with glowing edges; kept for picking
  function box(w, h, d, x, y, z, rot, col, fillOp, pick) {
    const g = new T.BoxGeometry(w, h, d), m = new T.Mesh(g, holo(col, fillOp)); m.position.set(x, y, z); m.rotation.y = rot || 0; scene.add(m);
    const e = new T.LineSegments(new T.EdgesGeometry(g), edgeMat(col)); e.position.copy(m.position); e.rotation.copy(m.rotation); scene.add(e);
    if (pick) { m.userData.pick = pick; picks.push(m); }
    return m;
  }
  function line(pts, y, col, op = 0.95, dashed = false) {
    const g = new T.BufferGeometry().setFromPoints(pts.map(([x, z]) => new T.Vector3(x, y, z)));
    const m = dashed ? new T.LineDashedMaterial({ color: col, dashSize: 6, gapSize: 4, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false }) : edgeMat(col, op);
    const l = new T.Line(g, m); if (dashed) l.computeLineDistances(); scene.add(l); return l;
  }
  // a road as a flat glowing strip, so it reads as a road and can be clicked
  function strip(pts, w, y, col, op, pick) {
    const pos = [], idx = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L * w / 2, nz = (bx - ax) / L * w / 2, n = pos.length / 3;
      pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx - nx, y, bz - nz, bx + nx, y, bz + nz); idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    if (!idx.length) return;
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new T.Mesh(g, holo(col, op)); scene.add(m); if (pick) { m.userData.pick = pick; picks.push(m); }
  }

  // the land: each painted cell a column at its height (instanced, one draw per kind of ground)
  function ground(m, ox, oz) {
    const cell = m.cell || 10, c = Math.ceil(m.w / cell), r = Math.ceil(m.h / cell);
    const cells = withMap(m, () => { const o = {}; for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) { const g = GLIST[grid[j * c + i]]; if (g) (o[g] = o[g] || []).push([i, j]); } return o; });
    const geo = new T.BoxGeometry(1, 1, 1), M = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Vector3(), P = new T.Vector3();
    for (const [g, list] of Object.entries(cells)) {
      const def = GROUND[g] || {}, h = GH[g] ?? 0.4, im = new T.InstancedMesh(geo, holo(def.col || "#888", g === "water" ? 0.55 : 0.22), list.length);
      list.forEach(([i, j], n) => { const hh = g === "mountain" ? h * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7 + j * 0.9))) : h; S.set(cell * 0.98, Math.max(0.2, Math.abs(hh)), cell * 0.98); P.set(ox + (i + 0.5) * cell, hh / 2, oz + (j + 0.5) * cell); M.compose(P, Q, S); im.setMatrixAt(n, M); });
      scene.add(im);
    }
  }

  function town(m, ox, oz, own) {
    ground(m, ox, oz);
    for (const b of m.blocks || []) { const t = BLOCKS[b.type] || BLOCKS.township;
      box(b.w, 0.6, b.d, ox + b.x + b.w / 2, 0.3, oz + b.z + b.d / 2, 0, t.col, 0.18, own ? { kind: "block", o: b } : null); }
    for (const h of m.houses || []) { const [k, x, z, rot] = h, t = HOUSES[k] || HOUSES.rdp, ht = HH[k] || 5, c = houseCat(k);
      box(t.w, ht, t.d, ox + x, ht / 2 + 0.6, oz + z, -(rot || 0) * Math.PI / 2, c.col, ht > 12 ? 0.1 : 0.26, own ? { kind: "house", o: h } : null); }
    for (const r of m.roads || []) { const t = ROAD[r.cls] || ROAD.main, w = r.lanes === 1 ? t.w * 0.6 : t.w, pts = r.pts.map(([x, z]) => [ox + x, oz + z]), pick = own ? { kind: "road", o: r } : null;
      if (r.level === "under") { strip(pts, w, -9, "#b48cff", 0.35, pick); line(pts, -9, "#d9c2ff", 0.9, true);
        // where it goes down: a glowing post at each end
        for (const p of [pts[0], pts[pts.length - 1]]) line([p, p], 0, "#d9c2ff"), box(1.2, 10, 1.2, p[0], -4, p[1], 0, "#d9c2ff", 0.4, null); }
      else if (r.level === "sky") { strip(pts, w, 40, "#5fe8ff", 0.35, pick); line(pts, 40, "#bff6ff"); }
      else { strip(pts, w, 0.7, t.edge || "#b8aed0", 0.32, pick); line(pts, 0.75, "#e8e3ff", 0.5); } }
    for (const r of m.rails || []) { const pts = r.pts.map(([x, z]) => [ox + x, oz + z]), y = r.level === "sky" ? 42 : r.level === "under" ? -10 : 0.9;
      line(pts, y, "#ffb86a", 0.95, r.level === "under"); }
    for (const k of m.marks || []) { const t = MARKS[k.type] || {}, w = k.w || t.w || 10, d = k.span || k.d || t.d || 10, rot = k.rot || 0, ang = Number.isInteger(rot) && Math.abs(rot) <= 3 ? rot * Math.PI / 2 : rot;
      box(w, k.type === "bridge" ? 1.5 : 6, d, ox + (k.x || 0), k.type === "bridge" ? 3 : 3, oz + (k.z || 0), -ang, t.col || "#c9b8ff", 0.25, own ? { kind: "mark", o: k } : null); }
  }

  function build() {
    picks = []; scene = new T.Scene(); scene.fog = new T.Fog(0x05040b, 400, Math.max(map.w, map.h) * 2.2);
    // the survey table: a glowing grid under everything
    const step = map.w > 2000 ? 250 : 50, gpos = [];
    for (let x = 0; x <= map.w; x += step) gpos.push(x, 0, 0, x, 0, map.h);
    for (let z = 0; z <= map.h; z += step) gpos.push(0, 0, z, map.w, 0, z);
    const gg = new T.BufferGeometry(); gg.setAttribute("position", new T.Float32BufferAttribute(gpos, 3)); scene.add(new T.LineSegments(gg, edgeMat("#2a6fb0", 0.35)));
    const base = new T.Mesh(new T.PlaneGeometry(map.w, map.h), new T.MeshBasicMaterial({ color: 0x0a1628, transparent: true, opacity: 0.55, depthWrite: false })); base.rotation.x = -Math.PI / 2; base.position.set(map.w / 2, -0.05, map.h / 2); scene.add(base);
    if (map.kind === "world") {
      ground(map, 0, 0);
      for (const t of map.towns || []) { const f = foot(t); if (!f) continue; town(f.m, f.x, f.z, false); box(f.w, 0.4, f.d, f.x + f.w / 2, 0.2, f.z + f.d / 2, 0, "#8a5bdc", 0.06, { kind: "town", o: t }); }
      for (const r of map.roads || []) { const t = ROAD[r.cls] || ROAD.main; strip(r.pts, t.w, r.level === "sky" ? 40 : r.level === "under" ? -9 : 0.7, r.level === "under" ? "#b48cff" : t.edge || "#b8aed0", 0.32, { kind: "road", o: r }); }
      for (const r of map.rails || []) line(r.pts, r.level === "sky" ? 42 : 0.9, "#ffb86a");
    } else town(map, 0, 0, true);
    // street pieces the game put up (lamps, signs, lights): small glowing posts
    try { for (const [f, x, z] of fixVisible()) { if (f.gone) continue; const col = (FIX_LOOK[f.model] || ["#ccc"])[0]; box(0.8, Math.max(2, f.h || 3), 0.8, x, Math.max(2, f.h || 3) / 2, z, 0, col, 0.5, { kind: "fix", o: f }); } } catch (e) { /* not loaded */ }
    root.querySelector("#droneName").textContent = map.name || "";
  }

  function size() { const w = root.clientWidth, h = root.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix(); }
  function place() {
    const { tx, tz, yaw, pitch, dist } = drone, cp = Math.cos(pitch);
    camera.position.set(tx + Math.sin(yaw) * cp * dist, Math.sin(pitch) * dist, tz + Math.cos(yaw) * cp * dist); camera.lookAt(tx, 0, tz);
  }
  function fly(dt) {
    const sp = Math.max(30, drone.dist * 0.9) * dt, fwd = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0), side = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    let up = (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0);
    let f = fwd, s = side, ty = 0, tp = 0;
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p) : null;
    if (gp) { const ax = i => Math.abs(gp.axes[i] || 0) > 0.15 ? gp.axes[i] : 0, bt = i => gp.buttons[i] ? gp.buttons[i].value : 0;
      f -= ax(1); s += ax(0); ty = -ax(2) * 1.6 * dt; tp = ax(3) * 1.0 * dt; up += bt(7) - bt(6);
      if (bt(1) && !lastPad.b) closeView(); lastPad.b = bt(1) > 0.5; }
    drone.yaw += ty; drone.pitch = Math.min(1.5, Math.max(0.08, drone.pitch + tp));
    const sy = Math.sin(drone.yaw), cy = Math.cos(drone.yaw);
    drone.tx += (-sy * f + cy * s) * sp; drone.tz += (-cy * f - sy * s) * sp;
    drone.dist = Math.min(Math.max(map.w, map.h) * 2, Math.max(15, drone.dist * (1 - up * dt * 1.2)));
  }
  let last = 0;
  function loop(t) { if (!open) return; const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t; fly(dt); place(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); }

  function hit(e) {
    const r = renderer.domElement.getBoundingClientRect(), v = new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new T.Raycaster(); ray.setFromCamera(v, camera); const hs = ray.intersectObjects(picks, false);
    // the smallest thing under the pointer wins, so a house beats the block it stands on
    hs.sort((a, b) => (a.object.userData.pick.kind === "block") - (b.object.userData.pick.kind === "block") || a.distance - b.distance);
    return hs.length ? hs[0].object.userData.pick : null;
  }
  function label(p) { if (!p) return ""; if (p.kind === "town") { const f = foot(p.o); return f ? f.name : "Town"; } try { return thingName(p); } catch (e) { return p.kind; } }

  function wire() {
    const cv = renderer.domElement; let drag = null;
    cv.addEventListener("contextmenu", e => e.preventDefault());
    cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, moved: 0 }; });
    cv.addEventListener("pointermove", e => {
      if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
        if (drag.pan) { const k = drone.dist / 600, sy = Math.sin(drone.yaw), cy = Math.cos(drone.yaw); drone.tx -= (cy * dx - sy * dy) * k; drone.tz -= (-sy * dx - cy * dy) * k; }
        else { drone.yaw -= dx * 0.006; drone.pitch = Math.min(1.5, Math.max(0.08, drone.pitch + dy * 0.005)); }
        hoverEl.style.display = "none"; return; }
      const p = hit(e); if (p) { hoverEl.textContent = label(p); hoverEl.style.display = "block"; hoverEl.style.left = (e.clientX + 14) + "px"; hoverEl.style.top = (e.clientY + 10) + "px"; } else hoverEl.style.display = "none";
    });
    cv.addEventListener("pointerup", e => { const d = drag; drag = null; if (d && d.moved < 5 && e.button === 0) { const p = hit(e); if (p && p.kind !== "town") { sel = p; try { showSel(); draw(); } catch (er) { } toast((label(p) || "Selected") + ": selected on the sheet"); } } });
    cv.addEventListener("wheel", e => { e.preventDefault(); drone.dist = Math.min(Math.max(map.w, map.h) * 2, Math.max(15, drone.dist * (1 + Math.sign(e.deltaY) * 0.12))); }, { passive: false });
    addEventListener("keydown", e => { if (!open) return; if (e.code === "Escape") closeView(); keys.add(e.code); });
    addEventListener("keyup", e => keys.delete(e.code));
    addEventListener("resize", () => open && size());
  }

  async function openView() {
    try { await three(); } catch (e) { toast("The drone view couldn't load. Refresh and try again."); return; }
    root.style.display = "block"; open = true;
    if (!renderer) { renderer = new T.WebGLRenderer({ canvas: root.querySelector("canvas"), antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); camera = new T.PerspectiveCamera(50, 1, 1, 30000); wire(); }
    // start over what's selected, or the middle of the map
    const s = sel && sel.o, at = s && s.x != null ? [s.x + (s.w || 0) / 2, s.z + (s.d || 0) / 2] : Array.isArray(s) ? [s[1], s[2]] : [map.w / 2, map.h / 2];
    drone = { tx: at[0], tz: at[1], yaw: 0.6, pitch: 0.55, dist: Math.max(map.w, map.h) * (s ? 0.15 : 0.6) };
    build(); size(); last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  }
  function closeView() { open = false; root.style.display = "none"; keys.clear(); cancelAnimationFrame(raf); }

  if (document.readyState === "loading") addEventListener("DOMContentLoaded", ui); else ui();
})();
