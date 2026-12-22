/* FM Studio automation.
   Right-click any knob, fader or slider and choose Create automation. The lane
   appears directly under the track that owns the control, and every lane added
   after it stacks underneath, so automation always sits with the sound it moves.
   Master controls (FEEL, Space, Delay and the rest) automate on a Master row.
   Lanes store values from 0 to 1 and the engine maps them onto each control's range. */
'use strict';

const MIX_TARGETS = {
  vol: { label: 'Volume', min: 0, max: 1.2, def: 0.8 },
  pan: { label: 'Pan', min: -1, max: 1, def: 0 },
  sendRev: { label: 'Space send', min: 0, max: 1, def: 0.15 },
  sendDel: { label: 'Delay send', min: 0, max: 1, def: 0 },
  feel: { label: 'FEEL', min: 0, max: 1, def: 0 },
  crush: { label: 'Bitcrush', min: 0, max: 1, def: 0 },
  sat: { label: 'Saturation', min: 0, max: 1, def: 0 }
};
const MASTER_TARGETS = {
  vol: { label: 'Master volume', min: 0, max: 1.2, def: 0.85 },
  feel: { label: 'FEEL', min: 0, max: 1, def: 0 },
  resonance: { label: 'Resonance', min: 0, max: 1, def: 0.2 },
  pitch: { label: 'Pitch', min: 0, max: 1, def: 0.5 },
  eq: { label: 'EQ', min: 0, max: 1, def: 0.65 },
  delayMix: { label: 'Delay', min: 0, max: 1, def: 0.5 },
  reverbMix: { label: 'Space', min: 0, max: 1, def: 0.5 },
  stereo: { label: 'Stereo', min: 0, max: 1, def: 0.5 }
};

function fxUid(item) { return item.uid || (item.uid = uid('f')); }
function laneOwner(ownerId) { return ownerId === 'master' ? 'master' : trackById(ownerId); }
function lanesOf(owner) { return owner === 'master' ? project.masterLanes : owner.lanes; }

/* Everything the app needs to know about one automatable control. */
function targetInfo(owner, tg) {
  if (owner === 'master') {
    if (tg.t === 'mfx') { const p = MASTER_FX_PARAMS.find(x => x.key === tg.k); return p && { label: p.label, min: p.min, max: p.max, def: p.def, get: () => masterFxValue(p.key) }; }
    const m = MASTER_TARGETS[tg.k]; return m && { label: m.label, min: m.min, max: m.max, def: m.def, get: () => project.master[tg.k] };
  }
  const tr = owner;
  if (tg.t === 'mix') { const m = MIX_TARGETS[tg.k]; return m && { label: m.label, min: m.min, max: m.max, def: m.def, get: () => tr[tg.k] }; }
  if (tg.t === 'inst') {
    const def = FMStudio.getInstrument(tr.instrument) || FMStudio.getInstrument('fm-synth');
    const p = def && def.params.find(x => x.key === tg.k); if (!p) return null;
    const store = def.id === 'fm-synth' ? tr.synth : tr.instParams;
    return { label: def.name + ': ' + p.label, min: p.min, max: p.max, def: p.def, fmt: p.fmt, get: () => (store && store[tg.k] != null ? store[tg.k] : p.def) };
  }
  if (tg.t === 'fx') {
    const item = tr.chain.find(x => fxUid(x) === tg.id); if (!item) return null;
    const def = FMStudio.getPlugin(item.plugin); const p = def && def.params.find(x => x.key === tg.k); if (!p) return null;
    return { label: def.name + ': ' + p.label, min: p.min, max: p.max, def: p.def, fmt: p.fmt, get: () => (item.params[tg.k] != null ? item.params[tg.k] : p.def) };
  }
  return null;
}
const sameTarget = (a, b) => a.t === b.t && a.k === b.k && (a.id || '') === (b.id || '');
const norm = (info, v) => clamp((v - info.min) / ((info.max - info.min) || 1), 0, 1);
const denorm = (info, n) => info.min + n * (info.max - info.min);

function laneValueAt(points, pos) {
  if (!points.length) return null;
  const pts = points.slice().sort((a, b) => a.bar - b.bar);
  if (pos <= pts[0].bar) return pts[0].v;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (pos >= a.bar && pos <= b.bar) return a.v + (b.v - a.v) * ((pos - a.bar) / Math.max(0.0001, b.bar - a.bar));
  }
  return pts[pts.length - 1].v;
}

function createLane(ownerId, tg) {
  const owner = laneOwner(ownerId); if (!owner) return;
  const info = targetInfo(owner, tg); if (!info) { showToast('That control cannot be automated yet'); return; }
  const lanes = lanesOf(owner);
  let lane = lanes.find(l => sameTarget(l.target, tg));
  if (!lane) {
    commit();
    lane = { id: uid('l'), target: Object.assign({}, tg), points: [{ bar: 0, v: norm(info, info.get()) }] };
    lanes.push(lane);
  }
  if (owner === 'master') project.masterLanesOpen = true; else owner.lanesOpen = true;
  state.flashLane = lane.id;
  renderPlaylist();
  const row = document.querySelector('[data-lane="' + lane.id + '"]');
  if (row) row.scrollIntoView({ block: 'nearest' });
  showToast(info.label + ' automation added. Click the lane to add points, drag them, right-click one to remove it.');
}
function removeLane(ownerId, laneId) {
  const owner = laneOwner(ownerId); if (!owner) return;
  commit();
  const lanes = lanesOf(owner), i = lanes.findIndex(l => l.id === laneId);
  if (i >= 0) lanes.splice(i, 1);
  restoreAutomated(); renderPlaylist();
}

/* ---------- Engine side ---------- */
function stripHitFx(s, id) { return s && s.insts.find(x => fxUid(x.item) === id); }
function applyLanes(e, pos, time) {
  const offline = isOffline(e.ctx);
  const later = fn => {
    if (offline) { (e.deferred = e.deferred || []).push({ time, fn }); return; }
    const ms = Math.max(0, (time - e.ctx.currentTime) * 1000);
    if (ms < 4) fn(); else setTimeout(fn, ms);
  };
  project.tracks.forEach(tr => {
    if (!tr.lanes.length) return;
    const s = e.strips[tr.id]; if (!s) return;
    tr.lanes.forEach(l => {
      const n = laneValueAt(l.points, pos); if (n == null) return;
      const key = tr.id + l.id;
      e.laneLast = e.laneLast || {};
      if (e.laneLast[key] != null && Math.abs(e.laneLast[key] - n) < 0.0005) return;
      e.laneLast[key] = n;
      const info = targetInfo(tr, l.target); if (!info) return;
      const v = denorm(info, n), tg = l.target;
      if (tg.t === 'mix' && (tg.k === 'feel' || tg.k === 'crush' || tg.k === 'sat')) {
        if (tg.k === 'feel') { if (s.tone) s.tone.frequency.setTargetAtTime(feelFreq(v), time, 0.01); }
        else later(() => { const s2 = e.strips[tr.id]; if (s2) setStripColour(s2, tg.k, v); });
      } else if (tg.t === 'mix') {
        const p = tg.k === 'vol' ? s.input.gain : tg.k === 'pan' ? s.pan.pan : tg.k === 'sendRev' ? s.sendRev.gain : s.sendDel.gain;
        p.setTargetAtTime(tg.k === 'vol' && !audible(tr) ? 0 : v, time, 0.01);
      } else if (tg.t === 'inst') {
        later(() => { const s2 = e.strips[tr.id]; if (s2 && s2.instr && s2.instr.set) s2.instr.set(tg.k, v, true); });
      } else if (tg.t === 'fx') {
        later(() => { const hit = stripHitFx(e.strips[tr.id], tg.id); if (hit && hit.inst.set) hit.inst.set(tg.k, v); });
      }
    });
  });
  if (project.masterLanes.length) {
    let changed = false;
    e.mAuto = e.mAuto || {};
    project.masterLanes.forEach(l => {
      const n = laneValueAt(l.points, pos); if (n == null) return;
      const info = targetInfo('master', l.target); if (!info) return;
      const v = denorm(info, n), k = (l.target.t === 'mfx' ? 'fx:' : '') + l.target.k;
      if (e.mAuto[k] == null || Math.abs(e.mAuto[k] - v) > 0.0005) { e.mAuto[k] = v; changed = true; }
    });
    if (changed) applyMaster(e, false, time);
  }
}
/* When playback stops every control goes back to where its knob sits. */
function restoreAutomated() {
  if (!live) return;
  const e = live.e;
  e.laneLast = {}; e.mAuto = {};
  const now = e.ctx.currentTime;
  project.tracks.forEach(tr => {
    const s = e.strips[tr.id]; if (!s) return;
    // Drop any automation already queued ahead of the playhead.
    [s.input.gain, s.pan.pan, s.sendRev.gain, s.sendDel.gain].forEach(p => { try { p.cancelScheduledValues(now); } catch (err) {} });
    if (s.instr && s.instr.clearAuto) s.instr.clearAuto();
    s.insts.forEach(x => { if (x.inst.set) { const def = FMStudio.getPlugin(x.item.plugin); if (def) def.params.forEach(p => { if (tr.lanes.some(l => l.target.t === 'fx' && l.target.id === fxUid(x.item) && l.target.k === p.key)) x.inst.set(p.key, x.item.params[p.key] != null ? x.item.params[p.key] : p.def); }); } });
  });
  [e.out.gain, e.feel.frequency, e.feel.Q, e.eq.gain, e.pan.pan, e.verbReturn.gain, e.delReturn.gain, e.dL.delayTime, e.dR.delayTime, e.fbLL.gain, e.fbRR.gain, e.fbLR.gain, e.fbRL.gain, e.inR.gain, e.dTone.frequency, e.preDelay.delayTime]
    .forEach(p => { try { p.cancelScheduledValues(now); } catch (err) {} });
  applyMixAll(); applyMaster(e);
}

/* ---------- Playlist rows ---------- */
function laneRowsHtml(ownerId, owner) {
  const lanes = lanesOf(owner);
  const open = owner === 'master' ? project.masterLanesOpen !== false : owner.lanesOpen !== false;
  if (!lanes.length || !open) return '';
  const color = owner === 'master' ? 'var(--fm-lime)' : owner.color;
  return lanes.map(l => {
    const info = targetInfo(owner, l.target);
    const label = info ? info.label : 'Missing control';
    const pts = l.points.slice().sort((a, b) => a.bar - b.bar);
    const W = TOTAL_BARS * BAR_W, y = v => (1 - v) * 100;
    const line = pts.length ? ['0,' + y(pts[0].v)].concat(pts.map(p => (p.bar * BAR_W) + ',' + y(p.v))).concat([W + ',' + y(pts[pts.length - 1].v)]).join(' ') : '';
    const cur = info ? info.fmt ? info.fmt(denorm(info, laneValueAt(pts, state.cursorBar) || 0)) : Math.round((laneValueAt(pts, state.cursorBar) || 0) * 100) + '%' : '';
    return '<div class="track-row auto-row' + (state.flashLane === l.id ? ' flash' : '') + '" data-lane="' + l.id + '" data-owner="' + ownerId + '" style="--trk-color:' + color + '">' +
      '<div class="track-header auto-head"><span class="auto-ico">&#8627;</span><span class="auto-name" title="' + esc(label) + '">' + esc(label) + '</span><span class="auto-val">' + esc(cur) + '</span>' +
        '<button class="mini-btn" data-lane-del="1" title="Remove this automation" aria-label="Remove automation">&#10005;</button></div>' +
      '<div class="track-lane auto-lane">' +
        '<svg class="lane-svg" viewBox="0 0 ' + W + ' 100" preserveAspectRatio="none">' +
          (line ? '<polygon points="0,100 ' + line + ' ' + W + ',100" fill="' + color + '" fill-opacity="0.13"></polygon><polyline points="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" vector-effect="non-scaling-stroke"></polyline>' : '') +
        '</svg>' +
        pts.map(p => '<i class="lane-pt" data-bar="' + p.bar + '" style="left:' + (p.bar * BAR_W) + 'px;top:' + y(p.v) + '%;--pc:' + color + '"></i>').join('') +
      '</div></div>';
  }).join('');
}

function wireLaneRow(row) {
  const owner = laneOwner(row.dataset.owner); if (!owner) return;
  const lane = lanesOf(owner).find(l => l.id === row.dataset.lane); if (!lane) return;
  row.querySelector('[data-lane-del]').addEventListener('click', () => removeLane(row.dataset.owner, lane.id));
  const area = row.querySelector('.auto-lane');
  const toBar = (clientX, free) => { const r = area.getBoundingClientRect(); return clamp(snapBar((clientX - r.left) / BAR_W, free), 0, TOTAL_BARS); };
  const toV = clientY => { const r = area.getBoundingClientRect(); return clamp(1 - (clientY - r.top) / r.height, 0, 1); };
  const findPt = el => lane.points.find(p => Math.abs(p.bar - parseFloat(el.dataset.bar)) < 1e-6);
  area.addEventListener('contextmenu', ev => {
    const el = ev.target.closest('.lane-pt'); ev.preventDefault(); ev.stopPropagation(); if (!el) return;
    const pt = findPt(el); if (!pt || lane.points.length <= 1) { showToast('A lane keeps at least one point. Use the X to remove the lane.'); return; }
    commit(); lane.points.splice(lane.points.indexOf(pt), 1); renderPlaylist();
  });
  area.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    let pt;
    const hit = ev.target.closest('.lane-pt');
    commit();
    if (hit) pt = findPt(hit);
    if (!pt) {
      const bar = toBar(ev.clientX, ev.altKey);
      lane.points = lane.points.filter(p => Math.abs(p.bar - bar) > 1e-6);
      pt = { bar, v: toV(ev.clientY) }; lane.points.push(pt);
    }
    area.setPointerCapture(ev.pointerId);
    const draw = () => {
      const tmp = area.querySelector('.lane-pt.drag') || hit;
      renderLaneRowInPlace(row, owner, lane);
    };
    draw();
    const mv = e2 => { pt.bar = toBar(e2.clientX, e2.altKey); pt.v = toV(e2.clientY); renderLaneRowInPlace(row, owner, lane, pt); };
    const up = () => { area.removeEventListener('pointermove', mv); area.removeEventListener('pointerup', up); lane.points.sort((a, b) => a.bar - b.bar); markDirty(); renderPlaylist(); };
    area.addEventListener('pointermove', mv); area.addEventListener('pointerup', up);
  });
}
function renderLaneRowInPlace(row, owner, lane, active) {
  const html = laneRowsHtml(row.dataset.owner, owner === 'master' ? { lanes: [lane], lanesOpen: true, color: 'var(--fm-lime)' } : Object.assign({}, owner, { lanes: [lane], lanesOpen: true }));
  const tmp = document.createElement('div'); tmp.innerHTML = html;
  const fresh = tmp.firstElementChild; if (!fresh) return;
  row.querySelector('.auto-lane').innerHTML = fresh.querySelector('.auto-lane').innerHTML;
  row.querySelector('.auto-val').textContent = fresh.querySelector('.auto-val').textContent;
}

/* Clips carry their automation with them when they move. */
function shiftLanePoints(tr, from, len, delta) {
  if (!delta) return;
  tr.lanes.forEach(l => l.points.forEach(p => { if (p.bar >= from - 1e-6 && p.bar < from + len - 1e-6) p.bar = clamp(p.bar + delta, 0, TOTAL_BARS); }));
}

/* ---------- Right-click menu on any control ---------- */
/* Controls opt in with data-auto="ownerId|kind|key|fxId". */
function autoAttr(ownerId, t, k, id) { return ownerId + '|' + t + '|' + k + '|' + (id || ''); }
function setAutoAttr(el, ownerId, t, k, id) { if (el) el.dataset.auto = autoAttr(ownerId, t, k, id); return el; }

function openCtxMenu(x, y, items) {
  closeMenus();
  const m = document.createElement('div');
  m.className = 'drop-menu open ctx-menu'; m.id = 'trackMenu';
  m.style.position = 'fixed'; m.style.right = 'auto'; m.style.maxHeight = 'min(70vh, 520px)'; m.style.overflowY = 'auto';
  m.innerHTML = items.map((it, i) => it.sep ? '<hr>' : '<button data-i="' + i + '"' + (it.cls ? ' class="' + it.cls + '"' : '') + (it.title ? ' title="' + esc(it.title) + '"' : '') + '>' + (it.icon || '') + esc(it.label) + '</button>').join('');
  m.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; ev.stopPropagation(); m.remove(); items[+b.dataset.i].run(); });
  document.body.appendChild(m);
  // Open where it fits: below the click when there is room, otherwise above it, never off screen.
  const h = m.offsetHeight, w = m.offsetWidth;
  m.style.left = clamp(x, 6, window.innerWidth - w - 6) + 'px';
  m.style.top = (y + h + 6 < window.innerHeight ? y : Math.max(6, y - h - 8)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off); } }), 0);
  return m;
}

function wireAutomationMenus() {
  document.addEventListener('contextmenu', ev => {
    const el = ev.target.closest('[data-auto]'); if (!el) return;
    ev.preventDefault();
    const [ownerId, t, k, id] = el.dataset.auto.split('|');
    const owner = laneOwner(ownerId); if (!owner) return;
    const tg = { t, k }; if (id) tg.id = id;
    const info = targetInfo(owner, tg); if (!info) return;
    const items = [{ label: 'Create automation: ' + info.label, run: () => createLane(ownerId, tg) }];
    if (el.dataset.press) items.push({ label: 'Open ' + el.dataset.pressLabel, run: () => pressIn(el) });
    if (typeof startCtlLink === 'function') items.push(hasCtlLink(ownerId, tg) ? { label: 'Remove controller link', run: () => removeCtlLink(ownerId, tg) } : { label: 'Link to controller: move a knob on your keyboard', run: () => startCtlLink(ownerId, tg, info.label) });
    openCtxMenu(ev.clientX, ev.clientY, items);
  });
}
/* "Pressing in" a control opens its deeper panel (set on the element as data-press). */
function pressIn(el) {
  const v = el.dataset.press;
  if (v === 'master-delay' || v === 'master-space') openMasterFx(v === 'master-delay' ? 'delay' : 'space');
  else if (v.startsWith('fx:')) { const [, tid, idx] = v.split(':'); if (typeof openFace === 'function') openFace({ kind: 'fx', trackId: tid, index: +idx }); }
  else if (v.startsWith('inst:')) { if (typeof openFace === 'function') openFace({ kind: 'inst', trackId: v.slice(5) }); }
}

/* The A button lists everything on the track that can move. */
function openLaneMenu(tr, anchor) {
  const r = anchor.getBoundingClientRect(), items = [];
  Object.keys(MIX_TARGETS).forEach(k => items.push({ label: MIX_TARGETS[k].label, run: () => createLane(tr.id, { t: 'mix', k }) }));
  if (tr.type === 'synth') {
    const def = FMStudio.getInstrument(tr.instrument) || FMStudio.getInstrument('fm-synth');
    if (def) def.params.forEach(p => items.push({ label: def.name + ': ' + p.label, run: () => createLane(tr.id, { t: 'inst', k: p.key }) }));
  }
  tr.chain.forEach(item => { const def = FMStudio.getPlugin(item.plugin); if (def) def.params.forEach(p => items.push({ label: def.name + ': ' + p.label, run: () => createLane(tr.id, { t: 'fx', k: p.key, id: fxUid(item) }) })); });
  if (tr.lanes.length) items.push({ sep: true }, { label: tr.lanesOpen === false ? 'Show automation' : 'Hide automation', run: () => { tr.lanesOpen = tr.lanesOpen === false; renderPlaylist(); } });
  const m = openCtxMenu(r.left, r.bottom + 4, items);
  m.classList.add('scroll');
}
