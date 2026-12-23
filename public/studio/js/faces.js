/* FM Studio plugin faces.
   Every plugin and instrument opens as a 720 x 420 faceplate in the FM style.
   A drop can bring its own wallpaper (designed in Canva at 1440 x 840) and its own
   control layout. Admins get a layout editor: upload a wallpaper, drag the controls
   into place, resize them, then copy the face code into the drop file. */
'use strict';

const faceState = { target: null, editing: false, sel: -1, wallpaperOverride: null, guides: true, grid: 16, layout: null, userPresets: [], communityPresets: [] };

/* Design grid. Controls snap to it when you move or stretch them, and every
   control kind has a smallest and largest size so a face always stays usable. */
/* How each kind stretches: one size (knob, VU), width only (slider), or width and height. */
const FACE_KINDS = {
  knob:   { label: 'Knob',             mode: 'size', min: 40, max: 160, def: 72 },
  slider: { label: 'Slider',           mode: 'w', minW: 96, maxW: 480, defW: 160, h: 44 },
  fader:  { label: 'Fader',            mode: 'wh', minW: 36, maxW: 96, minH: 96, maxH: 340, defW: 48, defH: 170 },
  toggle: { label: 'Toggle',           mode: 'wh', minW: 56, maxW: 240, minH: 32, maxH: 120, defW: 96, defH: 40 },
  meter:  { label: 'Level meter',      mode: 'wh', minW: 12, maxW: 80, minH: 48, maxH: 340, defW: 24, defH: 160, visual: true },
  hmeter: { label: 'Wide level meter', mode: 'wh', minW: 80, maxW: 480, minH: 10, maxH: 40, defW: 200, defH: 14, visual: true },
  vu:     { label: 'VU needle',        mode: 'size', min: 80, max: 240, def: 128, visual: true },
  graph:  { label: 'Visual display',   mode: 'wh', minW: 200, maxW: 720, minH: 96, maxH: 320, defW: 672, defH: 168, visual: true }
};
const isVisualKind = k => !!(FACE_KINDS[k] && FACE_KINDS[k].visual);
function faceGrid() { return faceState.grid > 1 ? faceState.grid : 1; }
function snapX(v) { const g = faceGrid(); return Math.round(v / g) * g; }
function snapY(v) { const g = faceGrid(); return FACE_TOP + Math.round((v - FACE_TOP) / g) * g; }
function snapLen(v) { const g = faceGrid(); return Math.max(g, Math.round(v / g) * g); }
function ctlBox(c) {
  const K = FACE_KINDS[c.kind] || FACE_KINDS.knob;
  if (c.kind === 'knob') return { w: c.size, h: c.size + 28 };
  if (c.kind === 'vu') return { w: c.size, h: Math.round(c.size * 0.62) + 18 };
  if (c.kind === 'slider') return { w: c.w || Math.max(K.defW, (c.size || 60) * 2), h: K.h };
  const lab = c.kind === 'fader' || c.kind === 'meter' ? 18 : c.kind === 'hmeter' ? 16 : c.kind === 'graph' ? 0 : 0;
  return { w: c.w || K.defW, h: (c.h || K.defH) + lab };
}
function fitCtl(c) {
  const K = FACE_KINDS[c.kind] || (c.kind = 'knob', FACE_KINDS.knob);
  if (K.mode === 'size') c.size = clamp(c.size || K.def, K.min, K.max);
  if (K.mode === 'w') c.w = clamp(c.w || Math.max(K.defW, (c.size || 60) * 2), K.minW, K.maxW);
  if (K.mode === 'wh') { c.w = clamp(c.w || K.defW, K.minW, K.maxW); c.h = clamp(c.h || K.defH, K.minH, K.maxH); }
  if (!c.size) c.size = 72;
  const b = ctlBox(c);
  c.x = clamp(c.x || 0, 0, Math.max(0, FACE_W - b.w)); c.y = clamp(c.y || FACE_TOP, FACE_TOP, Math.max(FACE_TOP, FACE_H - b.h));
  return c;
}
function resizeCtl(c, o, dx, dy) {
  const K = FACE_KINDS[c.kind];
  if (K.mode === 'size') c.size = snapLen(o.size + Math.max(dx, dy));
  else if (K.mode === 'w') c.w = snapLen(o.w + dx);
  else { c.w = snapLen(o.cw + dx); c.h = snapLen(o.ch + dy); }
  return fitCtl(c);
}
function ctlSizeText(c) { const K = FACE_KINDS[c.kind] || FACE_KINDS.knob; return K.mode === 'size' ? c.size + ' px' : K.mode === 'w' ? c.w + ' wide' : c.w + ' x ' + c.h; }

function faceTargetInfo(t) {
  if (t.kind === 'mfx') {
    const item = (project.masterChain || [])[t.index]; if (!item) return null;
    const def = FMStudio.getPlugin(item.plugin); if (!def) return null;
    const tr = { id: 'master', num: 'M', name: 'Master', color: '#8AA82C', chain: project.masterChain, type: 'master' };
    return { tr, def, kindLabel: 'MASTER INSERT', values: () => Object.assign(FMStudio.defaults(def), item.params),
      set(k, v) { item.params[k] = v; markDirty(); if (live) { const hit = live.e.mInsts.find(x => x.item === item); if (hit) hit.inst.set(k, v); } },
      applyAll(params) { commit(); item.params = Object.assign({}, params); if (live) buildMasterChain(live.e); } };
  }
  const tr = trackById(t.trackId); if (!tr) return null;
  if (t.kind === 'fx') {
    const item = tr.chain[t.index]; if (!item) return null;
    const def = FMStudio.getPlugin(item.plugin); if (!def) return null;
    return {
      tr, def, kindLabel: 'EFFECT',
      values: () => Object.assign(FMStudio.defaults(def), item.params),
      set(k, v) { item.params[k] = v; markDirty(); if (live) { const s = live.e.strips[tr.id], hit = s && s.insts.find(x => x.item === item); if (hit) hit.inst.set(k, v); } },
      applyAll(params) { commit(); item.params = Object.assign({}, params); refreshStrip(tr); }
    };
  }
  const def = FMStudio.getInstrument(tr.instrument) || FMStudio.getInstrument('fm-synth');
  const store = () => def.id === 'fm-synth' ? tr.synth : (tr.instParams = Object.assign(FMStudio.defaults(def), tr.instParams));
  return {
    tr, def, kindLabel: 'INSTRUMENT',
    values: () => Object.assign(FMStudio.defaults(def), store()),
    set(k, v) { store()[k] = v; markDirty(); if (live) { const s = live.e.strips[tr.id]; if (s && s.instr && s.instr.set) s.instr.set(k, v); } },
    applyAll(params) {
      commit();
      if (def.id === 'fm-synth') { Object.assign(tr.synth, params); if (params.wave) tr.synth.preset = params.name || tr.synth.preset; }
      else tr.instParams = Object.assign(FMStudio.defaults(def), params);
      refreshStrip(tr);
    }
  };
}

/* A face nobody drew still looks like FM Studio: knobs in neat rows under the bar. */
/* Every face opens with a live display on top (the EQ curve with grab points for an EQ, the
   sound itself for everything else) and the knobs underneath. */
function autoLayout(def) {
  const ps = (def.params || []).filter(p => !p.hidden), n = ps.length, per = Math.min(n > 8 ? 7 : 6, Math.max(1, n)), rows = Math.ceil(n / per);
  const gH = rows > 1 ? 136 : 168, top = FACE_TOP + gH + 16;
  const size = rows > 1 ? 56 : n <= 4 ? 80 : 68;
  const areaH = FACE_H - top, rowH = areaH / Math.max(1, rows);
  const graph = { kind: 'graph', src: 'out', x: 24, y: FACE_TOP + 8, w: 672, h: gH, label: def.conflicts ? 'RED = CLASHES, DRAG ONE DOWN' : def.graph ? 'DRAG THE POINTS' : 'LIVE' };
  return [graph].concat(ps.map((p, i) => {
    const r = Math.floor(i / per), inRow = Math.min(per, n - r * per), c = i - r * per;
    const colW = FACE_W / inRow;
    return { param: p.key, kind: 'knob', size, x: Math.round(colW * (c + 0.5) - size / 2), y: Math.round(top + rowH * (r + 0.5) - size / 2 - 12), label: p.label.toUpperCase() };
  }));
}
function faceLayout(def) { return (def.face && Array.isArray(def.face.controls) && def.face.controls.length) ? def.face.controls.map(c => fitCtl(Object.assign({}, c))) : autoLayout(def); }

function openFace(target) {
  faceState.target = target; faceState.editing = false; faceState.sel = -1; faceState.wallpaperOverride = null;
  const info = faceTargetInfo(target); if (!info) return;
  faceState.layout = faceLayout(info.def);
  openPanel('facePanel');
  renderFace();
  faceState.userPresets = []; faceState.communityPresets = [];
  reloadFacePresets(info.def.id);
}

function fmtParam(p, v) { return p.fmt ? p.fmt(v) : Math.round(((v - p.min) / (p.max - p.min)) * 100) + '%'; }

function renderFace() {
  const info = faceTargetInfo(faceState.target);
  if (!info) { closePanel('facePanel'); return; }
  const { def, tr } = info, vals = info.values();
  const accent = (def.face && def.face.accent) || tr.color || '#8AA82C';
  const wall = faceState.wallpaperOverride || (def.face && def.face.wallpaper) || null;
  const isDrop = def.category === 'Stream Drops';
  $('faceTitle').textContent = (tr.id === 'master' ? 'MASTER' : 'TRK ' + tr.num) + ' \u2022 ' + def.name;
  $('faceEditBtn').hidden = false; // designing faces is Pro and Premium (and admins)
  $('faceEditBtn').classList.toggle('active', faceState.editing);
  $('faceEditTools').hidden = !faceState.editing;

  const host = $('faceHost'), panel = $('facePanel');
  const hw = Math.max(200, (host.clientWidth || FACE_W + 24) - 24), hh = (host.clientHeight || 0) - 24;
  /* A stretched panel grows the face too, up to double size. */
  const scale = panel.style.height && hh > 100 ? Math.min(hw / FACE_W, hh / FACE_H, 2) : Math.min(1, hw / FACE_W);
  const controls = faceState.layout.map((c, i) => {
    const sel = faceState.editing && faceState.sel === i;
    if (isVisualKind(c.kind)) return '<div class="pf-ctl pf-vis pf-' + c.kind + (faceState.editing ? ' editing' : '') + (sel ? ' sel' : '') + '" data-i="' + i + '" style="' + ctlStyle(c, ctlBox(c)) + '">' + meterInner(c) + (faceState.editing ? editHandle(c) : '') + '</div>';
    const p = def.params.find(x => x.key === c.param); if (!p) return '';
    const v = vals[p.key], t = (v - p.min) / (p.max - p.min);
    const cls = c.kind === 'slider' ? 'pf-slider' : c.kind === 'fader' ? 'pf-fader' : c.kind === 'toggle' ? 'pf-toggle' + (t >= 0.5 ? ' on' : '') : 'pf-knob';
    const b = ctlBox(c);
    const aa = faceAutoAttr(info, p.key), pr = c.press ? ' data-press="' + esc(c.press) + '" data-press-label="' + esc(pressLabel(info, c.press)) + '"' : '';
    return '<div data-auto="' + aa + '"' + pr + ' class="pf-ctl ' + cls + (faceState.editing ? ' editing' : '') + (sel ? ' sel' : '') + '" data-i="' + i + '" style="' + ctlStyle(c, b) + '">' + controlInner(c, p, v, accent) + (faceState.editing ? editHandle(c) : '') + '</div>';
  }).join('');

  host.innerHTML = '<div class="pf-scale" style="width:' + (FACE_W * scale) + 'px;height:' + (FACE_H * scale) + 'px"><div class="pf" id="pfFace" style="--pf-accent:' + accent + ';transform:scale(' + scale + ');' + (wall ? 'background-image:url(\'' + String(wall).replace(/'/g, '%27') + '\');' : '') + '">' +
    '<svg width="0" height="0" style="position:absolute"><defs><radialGradient id="pfKnobGrad" cx="0.35" cy="0.35" r="0.8"><stop offset="0" stop-color="#2a2a2d"/><stop offset="1" stop-color="#070708"/></radialGradient></defs></svg>' +
    '<div class="pf-bar"><span class="pf-badge">' + (isDrop ? 'FM STUDIO DROP' : 'FM STUDIO') + '</span><span class="pf-name">' + esc(def.name) + '</span>' +
      (def.alternativeTo ? '<span class="pf-alt">Free alternative to ' + esc(def.alternativeTo) + '</span>' : '<span class="pf-alt">' + info.kindLabel + '</span>') +
      '<select id="facePreset" class="pf-preset" aria-label="Presets"></select><button class="pf-save ghost" id="faceSavePreset" title="Save these settings as your own preset">Save</button><button class="pf-save" id="faceSharePreset" title="Share this sound with every producer using this plugin">Share</button></div>' +
    (faceState.editing && faceState.guides ? '<div class="pf-guide-top"></div><div class="pf-guide-grid" style="--g:' + faceGrid() + 'px"></div>' : '') +
    controls + '</div></div>';
  renderFacePresets();
  wireFaceControls(info);
  startFaceMeters();
}

function faceAutoAttr(info, key) {
  if (faceState.target.kind === 'mfx') return '';
  if (faceState.target.kind === 'fx') { const item = info.tr.chain[faceState.target.index]; return autoAttr(info.tr.id, 'fx', key, fxUid(item)); }
  return autoAttr(info.tr.id, 'inst', key);
}
/* "Press in" (right-click) a control to open a deeper panel: another plugin on this track, or the instrument. */
function pressTargets(info) {
  const out = [{ v: '', label: 'Nothing' }];
  info.tr.chain.forEach((it, i) => { const d = FMStudio.getPlugin(it.plugin); if (d) out.push({ v: 'fx:' + info.tr.id + ':' + i, label: d.name + ' panel' }); });
  if (info.tr.type === 'synth') out.push({ v: 'inst:' + info.tr.id, label: 'Instrument panel' });
  out.push({ v: 'master-space', label: 'Master Space' }, { v: 'master-delay', label: 'Master Delay' });
  return out;
}
function pressLabel(info, v) { const t = pressTargets(info).find(x => x.v === v); return t ? t.label : 'panel'; }
function ctlStyle(c, b) {
  return 'left:' + c.x + 'px;top:' + c.y + 'px;width:' + b.w + 'px' + (FACE_KINDS[c.kind] && FACE_KINDS[c.kind].mode !== 'size' && c.kind !== 'slider' ? ';height:' + b.h + 'px' : '');
}
/* Meters show sound, they don't change it. IN is what enters the plugin, OUT is what leaves it. */
function meterInner(c) {
  const lab = '<div class="pf-lbl">' + esc(c.label || (c.src === 'in' ? 'IN' : 'OUT')) + '</div>';
  if (c.kind === 'vu') {
    const w = c.size, h = Math.round(c.size * 0.62), cx = w / 2, cy = h * 0.95, r = h * 0.8;
    const ticks = Array.from({ length: 11 }, (_, k) => { const a = (-50 + k * 10) * Math.PI / 180, r1 = r * 0.86, r2 = r * (k % 5 === 0 ? 0.72 : 0.78);
      return '<line x1="' + (cx + Math.sin(a) * r1) + '" y1="' + (cy - Math.cos(a) * r1) + '" x2="' + (cx + Math.sin(a) * r2) + '" y2="' + (cy - Math.cos(a) * r2) + '" stroke="' + (k > 7 ? '#EF4444' : 'rgba(255,255,255,0.55)') + '" stroke-width="2"/>'; }).join('');
    return '<div class="pf-vu-face" style="height:' + h + 'px"><svg width="' + w + '" height="' + h + '">' + ticks +
      '<line class="pf-needle" x1="' + cx + '" y1="' + cy + '" x2="' + cx + '" y2="' + (cy - r * 0.92) + '" stroke="var(--pf-accent)" stroke-width="3" stroke-linecap="round" style="transform-origin:' + cx + 'px ' + cy + 'px;transform:rotate(-50deg)"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="5" fill="#F1F5F9"/></svg></div>' + lab;
  }
  if (c.kind === 'graph') return '<canvas class="pf-graph-cv"></canvas><span class="pf-graph-lbl">' + esc(c.label || 'LIVE') + '</span>';
  if (c.kind === 'hmeter') return '<div class="pf-mbar h"><div class="pf-mfill"></div><div class="pf-mpeak"></div></div>' + lab;
  return '<div class="pf-mbar"><div class="pf-mfill"></div><div class="pf-mpeak"></div></div>' + lab;
}

/* Live meter feed: an analyser taps the plugin's input or output while the face is open. */
const faceTaps = new WeakMap();
let faceMeterRaf = 0;
function tapNode(node) {
  if (!node || !live) return null;
  let an = faceTaps.get(node);
  if (!an) { an = live.ctx.createAnalyser(); an.fftSize = 512; try { node.connect(an); } catch (e) { return null; } faceTaps.set(node, an); }
  return an;
}
function faceMeterSource(info, src) {
  if (!live || !info) return null;
  const strip = live.e.strips && live.e.strips[info.tr.id]; if (!strip) return null;
  if (faceState.target.kind === 'fx') {
    const item = info.tr.chain[faceState.target.index], hit = strip.insts.find(x => x.item === item);
    if (!hit) return src === 'in' ? null : strip.meter;
    return tapNode(src === 'in' ? hit.inst.input : hit.inst.output);
  }
  return src === 'in' ? tapNode(strip.instr && strip.instr.output) : strip.meter;
}
function startFaceMeters() { if (!faceMeterRaf && $('pfFace') && $('pfFace').querySelector('.pf-vis')) faceMeterRaf = requestAnimationFrame(tickFaceMeters); }
function tickFaceMeters() {
  const face = $('pfFace');
  if (!face || !isPanelOpen('facePanel')) { faceMeterRaf = 0; return; }
  const info = faceTargetInfo(faceState.target), now = performance.now();
  face.querySelectorAll('.pf-vis').forEach(el => {
    const c = faceState.layout[+el.dataset.i]; if (!c) return;
    if (c.kind === 'graph') { drawFaceGraph(el, c, info); return; }
    const raw = state.playing || heldAnyNote() ? meterLevel(faceMeterSource(info, c.src || 'out')) : 0;
    const prev = +(el.dataset.lv || 0), lv = raw > prev ? raw : prev * 0.9 + raw * 0.1;
    el.dataset.lv = lv;
    if (lv >= +(el.dataset.pk || 0) || now - +(el.dataset.pt || 0) > 900) { el.dataset.pk = lv; el.dataset.pt = now; }
    if (c.kind === 'vu') { const n = el.querySelector('.pf-needle'); if (n) n.style.transform = 'rotate(' + (-50 + lv * 100) + 'deg)'; }
    else { el.style.setProperty('--lv', lv.toFixed(3)); el.style.setProperty('--pk', (+el.dataset.pk).toFixed(3)); }
  });
  faceMeterRaf = requestAnimationFrame(tickFaceMeters);
}
function heldAnyNote() { return typeof heldNotes !== 'undefined' && heldNotes.size > 0; }
function editHandle(c) { return '<i class="pf-rz" title="Drag to resize"></i><b class="pf-size">' + ctlSizeText(c) + '</b>'; }

function controlInner(c, p, v, accent) {
  const t = (v - p.min) / (p.max - p.min);
  if (c.kind === 'slider') return '<div class="pf-lbl">' + esc(c.label || p.label) + '</div><div class="pf-track"><div class="pf-fill" style="width:' + (t * 100) + '%"></div><div class="pf-thumb" style="left:' + (t * 100) + '%"></div></div><div class="pf-val">' + esc(fmtParam(p, v)) + '</div>';
  if (c.kind === 'toggle') return '<span>' + esc(c.label || p.label) + '</span>';
  if (c.kind === 'fader') return '<div class="pf-ftrack"><div class="pf-ffill" style="height:' + (t * 100) + '%"></div><div class="pf-fcap" style="bottom:' + (t * 100) + '%"></div></div><div class="pf-lbl">' + esc(c.label || p.label) + '</div>';
  const r = c.size / 2, R = r - 5, circ = 2 * Math.PI * R, arc = circ * 0.75, a = (135 + 270 * t) * Math.PI / 180;
  return '<svg width="' + c.size + '" height="' + c.size + '" viewBox="0 0 ' + c.size + ' ' + c.size + '"><g transform="rotate(135 ' + r + ' ' + r + ')">' +
    '<circle cx="' + r + '" cy="' + r + '" r="' + R + '" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="5" stroke-dasharray="' + arc + ' ' + circ + '" stroke-linecap="round"/>' +
    '<circle cx="' + r + '" cy="' + r + '" r="' + R + '" fill="none" stroke="' + accent + '" stroke-width="5" stroke-dasharray="' + (arc * t) + ' ' + circ + '" stroke-linecap="round"/></g>' +
    '<circle cx="' + r + '" cy="' + r + '" r="' + Math.max(4, R - 9) + '" fill="url(#pfKnobGrad)" stroke="#2a2a2d" stroke-width="2"/>' +
    '<line x1="' + r + '" y1="' + r + '" x2="' + (r + Math.cos(a) * (R - 14)) + '" y2="' + (r + Math.sin(a) * (R - 14)) + '" stroke="' + accent + '" stroke-width="3" stroke-linecap="round"/></svg>' +
    '<div class="pf-lbl">' + esc(c.label || p.label) + '</div><div class="pf-val">' + esc(fmtParam(p, v)) + '</div>';
}

async function reloadFacePresets(pluginId) {
  if (typeof fetchUserPresets !== 'function') return;
  const [mine, comm] = await Promise.all([fetchUserPresets(pluginId), fetchCommunityPresets(pluginId)]);
  faceState.userPresets = mine || []; faceState.communityPresets = comm || [];
  renderFacePresets();
}

function renderFacePresets() {
  const sel = $('facePreset'); if (!sel) return;
  const info = faceTargetInfo(faceState.target); if (!info) return;
  const drop = info.def.presets || [];
  sel.innerHTML = '<option value="">Presets</option>' +
    (drop.length ? '<optgroup label="' + esc(info.def.name) + '">' + drop.map((p, i) => '<option value="d' + i + '">' + esc(p.name) + '</option>').join('') + '</optgroup>' : '') +
    (faceState.userPresets.length ? '<optgroup label="My presets">' + faceState.userPresets.map((p, i) => '<option value="u' + i + '">' + esc(p.name) + (p.is_public ? ' (shared)' : '') + '</option>').join('') + '</optgroup>' : '') +
    (faceState.communityPresets.length ? '<optgroup label="Community">' + faceState.communityPresets.map((p, i) => '<option value="c' + i + '">' + esc(p.name) + ' by ' + esc(p.author_name || 'a producer') + '</option>').join('') + '</optgroup>' : '');
  sel.onchange = () => {
    const v = sel.value; if (!v) return;
    const p = v[0] === 'd' ? drop[+v.slice(1)] : v[0] === 'u' ? faceState.userPresets[+v.slice(1)] : faceState.communityPresets[+v.slice(1)];
    if (p) { info.applyAll(Object.assign({}, p.params, { name: p.name })); renderFace(); showToast('Preset: ' + p.name); if (v[0] === 'c' && p.id && typeof presetUsed === 'function') presetUsed(p.id); }
  };
  const savePreset = async share => {
    const name = prompt(share ? 'Name your preset. Everyone using ' + info.def.name + ' will see it.' : 'Name this preset'); if (!name || !name.trim()) return;
    if (typeof saveUserPreset !== 'function') return;
    const ok = await saveUserPreset(info.def.id, name.trim().slice(0, 40), info.values(), share);
    if (ok) reloadFacePresets(info.def.id);
  };
  const save = $('faceSavePreset'), share = $('faceSharePreset');
  if (save) save.onclick = () => savePreset(false);
  if (share) share.onclick = () => savePreset(true);
}

function wireFaceControls(info) {
  const face = $('pfFace'); if (!face) return;
  const scale = face.getBoundingClientRect().width / FACE_W || 1;
  face.querySelectorAll('.pf-ctl').forEach(el => {
    const i = +el.dataset.i, c = faceState.layout[i], p = isVisualKind(c.kind) ? null : info.def.params.find(x => x.key === c.param);
    const inner = () => p ? controlInner(c, p, info.values()[p.key], accentOf(info)) : meterInner(c);
    el.addEventListener('pointerdown', ev => {
      ev.preventDefault(); el.setPointerCapture(ev.pointerId);
      const sx = ev.clientX, sy = ev.clientY;
      if (faceState.editing) {
        faceState.sel = i;
        face.querySelectorAll('.pf-ctl.sel').forEach(x => x.classList.remove('sel')); el.classList.add('sel'); syncEditTools();
        const resizing = ev.target.classList.contains('pf-rz');
        const o = { x: c.x, y: c.y, size: c.size, w: c.w || ctlBox(c).w, cw: c.w || ctlBox(c).w, ch: c.h || (FACE_KINDS[c.kind].defH || 40) };
        const mv = e2 => {
          const dx = (e2.clientX - sx) / scale, dy = (e2.clientY - sy) / scale;
          if (resizing) {
            resizeCtl(c, o, dx, dy);
            el.style.cssText = ctlStyle(c, ctlBox(c));
            el.innerHTML = inner() + editHandle(c);
          } else {
            c.x = snapX(o.x + dx); c.y = snapY(o.y + dy); fitCtl(c);
            el.style.left = c.x + 'px'; el.style.top = c.y + 'px';
            const sz = el.querySelector('.pf-size'); if (sz) sz.textContent = c.x + ', ' + c.y;
          }
        };
        const up = () => {
          el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up);
          const sz = el.querySelector('.pf-size'); if (sz) sz.textContent = ctlSizeText(c);
        };
        el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
        return;
      }
      if (c.kind === 'graph') { graphPointer(ev, el, c, info); return; }
      if (!p) return;
      commit();
      const v0 = info.values()[p.key];
      if (c.kind === 'toggle') { info.set(p.key, (v0 - p.min) / (p.max - p.min) >= 0.5 ? p.min : p.max); renderFace(); return; }
      const mv = e2 => {
        const range = p.max - p.min;
        const d = c.kind === 'slider' ? (e2.clientX - sx) / (ctlBox(c).w * scale) : c.kind === 'fader' ? (sy - e2.clientY) / ((c.h || 170) * scale) : (sy - e2.clientY) / 160;
        info.set(p.key, clamp(v0 + d * range, p.min, p.max)); el.innerHTML = controlInner(c, p, info.values()[p.key], accentOf(info));
      };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); if (isOpenFx()) renderFxPanel(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    el.addEventListener('dblclick', () => { if (faceState.editing || !p) return; commit(); info.set(p.key, p.def); renderFace(); });
    el.addEventListener('wheel', ev => {
      ev.preventDefault();
      if (faceState.editing) {
        const step = Math.max(4, faceGrid()) * (ev.deltaY < 0 ? 1 : -1);
        const K = FACE_KINDS[c.kind];
        if (K.mode === 'size') c.size = snapLen(c.size + step);
        else if (K.mode === 'w') c.w = snapLen(c.w + step);
        else if (c.kind === 'hmeter') c.w = snapLen(c.w + step);
        else c.h = snapLen(c.h + step);
        fitCtl(c); faceState.sel = i; renderFace(); syncEditTools(); return;
      }
      if (!p) return;
      const v = info.values()[p.key];
      info.set(p.key, clamp(v - Math.sign(ev.deltaY) * (p.max - p.min) / 50, p.min, p.max)); el.innerHTML = controlInner(c, p, info.values()[p.key], accentOf(info));
    }, { passive: false });
  });
}
function isOpenFx() { return $('fxPanel').classList.contains('open'); }

function accentOf(info) { return (info.def.face && info.def.face.accent) || info.tr.color || '#8AA82C'; }

function syncEditTools() {
  const c = faceState.layout[faceState.sel], vis = !!c && isVisualKind(c.kind);
  const kindSel = $('faceCtlKind');
  kindSel.innerHTML = Object.keys(FACE_KINDS).filter(k => !!FACE_KINDS[k].visual === vis).map(k => '<option value="' + k + '">' + FACE_KINDS[k].label + '</option>').join('');
  kindSel.disabled = !c; $('faceCtlLabel').disabled = !c;
  const pal = $('facePalette');
  if (pal) {
    const kc = { knob: '#00E5FF', slider: '#A855F7', fader: '#8AA82C', toggle: '#FF9F0A', meter: '#3B82F6', hmeter: '#00E5FF', vu: '#FACC15' };
    pal.innerHTML = Object.keys(FACE_KINDS).map(k => '<button class="pal-k' + (c && c.kind === k ? ' on' : '') + '" style="--k:' + kc[k] + '" data-pk="' + k + '" title="' + (FACE_KINDS[k].visual ? 'Add a ' : 'Make the selected control a ') + FACE_KINDS[k].label.toLowerCase() + '">' + paletteIcon(k) + '<span>' + FACE_KINDS[k].label + '</span></button>').join('');
  }
  const ps = $('facePress'), info = faceTargetInfo(faceState.target);
  if (ps && info) { ps.innerHTML = pressTargets(info).map(t => '<option value="' + esc(t.v) + '">' + esc(t.label) + '</option>').join(''); ps.disabled = !c || vis; ps.value = (c && c.press) || ''; }
  $('faceMeterSrc').hidden = !vis; $('faceRemoveBtn').hidden = !vis;
  if (!c) { $('faceCtlLabel').value = ''; return; }
  kindSel.value = c.kind; $('faceCtlLabel').value = c.label || '';
  if (vis) $('faceMeterSrc').value = c.src || 'out';
}

function paletteIcon(k) {
  const i = { knob: '<circle cx="12" cy="12" r="8"/><path d="M12 12l4-4"/>', slider: '<path d="M3 12h18"/><circle cx="9" cy="12" r="3" fill="currentColor"/>', fader: '<path d="M12 3v18"/><rect x="8" y="10" width="8" height="5" rx="1" fill="currentColor"/>',
    toggle: '<rect x="3" y="8" width="18" height="8" rx="4"/><circle cx="16" cy="12" r="2.5" fill="currentColor"/>', meter: '<rect x="9" y="3" width="6" height="18" rx="1"/><rect x="9" y="11" width="6" height="10" fill="currentColor"/>',
    hmeter: '<rect x="3" y="9" width="18" height="6" rx="1"/><rect x="3" y="9" width="11" height="6" fill="currentColor"/>', vu: '<path d="M4 17a8 8 0 0 1 16 0"/><path d="M12 17l4-7"/>' }[k];
  return '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + i + '</svg>';
}
function faceCode() {
  const info = faceTargetInfo(faceState.target); if (!info) return '';
  const accent = (info.def.face && info.def.face.accent) || '#8AA82C';
  const lines = faceState.layout.map(c => {
    const K = FACE_KINDS[c.kind] || FACE_KINDS.knob, lbl = ", label: '" + String(c.label || '').replace(/'/g, '') + "' }";
    const dims = K.mode === 'size' ? ', size: ' + c.size : K.mode === 'w' ? ', w: ' + c.w : ', w: ' + c.w + ', h: ' + c.h;
    const head = K.visual ? "      { kind: '" + c.kind + "', src: '" + (c.src || 'out') + "'" : "      { param: '" + c.param + "', kind: '" + c.kind + "'";
    return head + ', x: ' + c.x + ', y: ' + c.y + dims + (c.press ? ", press: '" + c.press.replace(/^fx:[^:]+:/, 'fx:TRACK:') + "'" : '') + lbl;
  });
  return "  face: {\n    accent: '" + accent + "',\n    wallpaper: new URL('face.png', import.meta.url).href,\n    controls: [\n" + lines.join(',\n') + '\n    ]\n  },';
}

function wireFaces() {
  $('faceEditBtn').addEventListener('click', () => { if (!faceState.editing && !(state.access.is_admin || state.access.pro)) { openUpgrade('general', 'Designing your own plugin faces is part of Pro and Premium.'); return; } faceState.editing = !faceState.editing; faceState.sel = -1; renderFace(); syncEditTools(); });
  $('faceWallBtn').addEventListener('click', () => $('faceWallInput').click());
  $('faceWallInput').addEventListener('change', ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      faceState.wallpaperOverride = url; renderFace();
      const ok = img.naturalWidth === FACE_W * 2 && img.naturalHeight === FACE_H * 2;
      showToast(ok ? 'Wallpaper fits: 1440 x 840' : 'This image is ' + img.naturalWidth + ' x ' + img.naturalHeight + '. Faces are designed at 1440 x 840.');
    };
    img.src = url;
  });
  $('faceGuideBtn').addEventListener('click', () => { faceState.guides = !faceState.guides; renderFace(); });
  $('faceResetBtn').addEventListener('click', () => { const info = faceTargetInfo(faceState.target); if (!info) return; faceState.layout = autoLayout(info.def); faceState.sel = -1; renderFace(); });
  $('faceCtlKind').addEventListener('change', ev => { const c = faceState.layout[faceState.sel]; if (c) { c.kind = ev.target.value; delete c.w; delete c.h; fitCtl(c); renderFace(); syncEditTools(); } });
  $('facePalette').addEventListener('click', ev => {
    const b = ev.target.closest('[data-pk]'); if (!b) return;
    const k = b.dataset.pk, c = faceState.layout[faceState.sel];
    if (FACE_KINDS[k].visual) {
      if (c && isVisualKind(c.kind)) { c.kind = k; delete c.w; delete c.h; fitCtl(c); }
      else { faceState.layout.push(fitCtl({ kind: k, src: 'out', x: 32, y: FACE_TOP + 16, label: '' })); faceState.sel = faceState.layout.length - 1; }
    } else if (c && !isVisualKind(c.kind)) { c.kind = k; delete c.w; delete c.h; fitCtl(c); }
    else { showToast('Click a control on the face first, then pick what it should be'); return; }
    renderFace(); syncEditTools();
  });
  $('facePress').addEventListener('change', ev => { const c = faceState.layout[faceState.sel]; if (c) { c.press = ev.target.value || undefined; renderFace(); } });
  $('faceMeterSrc').addEventListener('change', ev => { const c = faceState.layout[faceState.sel]; if (c) { c.src = ev.target.value; renderFace(); } });
  $('faceAddMeterBtn').addEventListener('click', () => {
    const outs = faceState.layout.filter(c => isVisualKind(c.kind)).length;
    const c = fitCtl({ kind: 'meter', src: outs % 2 ? 'in' : 'out', x: FACE_W - 48 - outs * 32, y: FACE_TOP + 32, label: '' });
    faceState.layout.push(c); faceState.sel = faceState.layout.length - 1; renderFace(); syncEditTools();
  });
  $('faceRemoveBtn').addEventListener('click', () => { const c = faceState.layout[faceState.sel]; if (c && isVisualKind(c.kind)) { faceState.layout.splice(faceState.sel, 1); faceState.sel = -1; renderFace(); syncEditTools(); } });
  $('faceGridSel').addEventListener('change', ev => { faceState.grid = parseInt(ev.target.value, 10) || 0; try { localStorage.setItem('fm-face-grid', String(faceState.grid)); } catch (e) {} renderFace(); });
  try { const g = parseInt(localStorage.getItem('fm-face-grid'), 10); if (g >= 0) { faceState.grid = g; $('faceGridSel').value = String(g); } } catch (e) {}
  /* Arrow keys nudge the selected control one grid step (Shift for four). */
  document.addEventListener('keydown', ev => {
    if (!faceState.editing || faceState.sel < 0 || !isPanelOpen('facePanel')) return;
    if (ev.target.closest && ev.target.closest('input, select, textarea')) return;
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && isVisualKind(faceState.layout[faceState.sel].kind)) { ev.preventDefault(); ev.stopPropagation(); $('faceRemoveBtn').click(); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]; if (!d) return;
    ev.preventDefault(); ev.stopPropagation();
    const c = faceState.layout[faceState.sel], step = Math.max(1, faceGrid()) * (ev.shiftKey ? 4 : 1);
    c.x += d[0] * step; c.y += d[1] * step; fitCtl(c); renderFace();
  }, true);
  $('faceCtlLabel').addEventListener('input', ev => { const c = faceState.layout[faceState.sel]; if (c) { c.label = ev.target.value.toUpperCase().slice(0, 16); renderFace(); syncEditTools(); } });
  $('faceCopyBtn').addEventListener('click', async () => {
    const code = faceCode();
    try { await navigator.clipboard.writeText(code); showToast('Face code copied. Paste it into the drop file.'); }
    catch (e) { prompt('Copy the face code', code); }
  });
  window.addEventListener('resize', () => { if (isPanelOpen('facePanel')) renderFace(); });
}

/* ---------- Piano roll: open and save sounds ---------- */
function rollInfo() { const tr = trackById(state.pianoTrack); return tr ? faceTargetInfo({ kind: 'inst', trackId: tr.id }) : null; }
async function openRollPresets(anchor) {
  const info = rollInfo(); if (!info) return;
  const id = info.def.id;
  const [mine, comm] = await Promise.all([typeof fetchUserPresets === 'function' ? fetchUserPresets(id) : [], typeof fetchCommunityPresets === 'function' ? fetchCommunityPresets(id) : []]);
  const items = [];
  const apply = (name, params, remoteId) => { info.applyAll(Object.assign({}, params, { name })); if (info.def.id === 'fm-synth') info.tr.synth.preset = name; renderPianoRoll(); if (isPanelOpen('facePanel')) renderFace(); showToast('Sound: ' + name); if (remoteId && typeof presetUsed === 'function') presetUsed(remoteId); };
  (info.def.presets || []).forEach(p => items.push({ label: p.name, run: () => apply(p.name, p.params) }));
  if (id === 'fm-synth') PACKS.list.filter(pk => pk.kind === 'synth').forEach(pk => { items.push({ sep: true }); pk.presets.forEach(pr => items.push({ label: pk.name + ': ' + pr.name.replace(pk.name + ' ', ''), run: () => apply(pr.name, pr.params) })); });
  if (id === 'fm-sampler') PACKS.list.filter(pk => pk.kind === 'sampler').forEach(pk => { items.push({ sep: true }); pk.presets.forEach(pr => items.push({ label: pk.name + ': ' + pr.name, run: () => { commit(); info.tr.instParams = packPresetParams(pk, pr); info.tr.name = pr.name.slice(0, 22); refreshStrip(info.tr); renderAll(); showToast('Sound: ' + pr.name); } })); });
  if ((mine || []).length) { items.push({ sep: true }); mine.forEach(p => items.push({ label: 'Mine: ' + p.name, run: () => apply(p.name, p.params) })); }
  if ((comm || []).length) { items.push({ sep: true }); comm.forEach(p => items.push({ label: p.name + ' by ' + (p.author_name || 'a producer'), run: () => apply(p.name, p.params, p.id) })); }
  const r = anchor.getBoundingClientRect();
  openCtxMenu(r.left, r.bottom + 4, items).classList.add('scroll');
}
async function saveRollPreset() {
  const info = rollInfo(); if (!info) return;
  if (!state.access.signed_in) { requireSignIn('save your sounds'); return; }
  const name = prompt('Name this sound'); if (!name || !name.trim()) return;
  const share = confirm('Share "' + name.trim() + '" with every producer using ' + info.def.name + '?\nOK shares it, Cancel keeps it to yourself.');
  const vals = Object.assign({}, info.values()); delete vals.name;
  if (typeof saveUserPreset === 'function' && await saveUserPreset(info.def.id, name.trim().slice(0, 40), vals, share)) showToast(share ? 'Saved and shared' : 'Saved to your sounds');
}
function wireRollPresets() {
  const o = $('rollOpenPreset'), sv = $('rollSavePreset');
  if (o) o.addEventListener('click', ev => { ev.stopPropagation(); openRollPresets(o); });
  if (sv) sv.addEventListener('click', saveRollPreset);
}

/* ---------- Art prompt: the exact layout, ready for any image AI ---------- */
function faceArtPrompt() {
  const info = faceTargetInfo(faceState.target); if (!info) return '';
  const W = FACE_W * 2, H = FACE_H * 2, px = v => Math.round(v * 2), pc = (v, of) => (v / of * 100).toFixed(1) + '%';
  const lines = faceState.layout.map((c, i) => {
    const b = ctlBox(c), x = px(c.x), y = px(c.y), w = px(b.w), h = px(b.h);
    const shape = c.kind === 'knob' || c.kind === 'vu' ? 'round' : c.kind === 'fader' || c.kind === 'meter' ? 'tall narrow' : c.kind === 'toggle' ? 'rounded button' : 'long narrow';
    return (i + 1) + '. ' + (c.label || c.param || c.kind).toString().toUpperCase() + ' (' + (FACE_KINDS[c.kind] || {}).label + '): a ' + shape + ' empty well from x ' + x + ' to ' + (x + w) + ' px, y ' + y + ' to ' + (y + h) + ' px (left ' + pc(x, W) + ', top ' + pc(y, H) + ', ' + w + ' x ' + h + ' px). Centre at ' + (x + Math.round(w / 2)) + ', ' + (y + Math.round(h / 2)) + '.';
  });
  return 'Create a plugin background image for an audio plugin called "' + info.def.name + '".\n\n' +
    'Canvas: exactly ' + W + ' x ' + H + ' pixels, landscape, no border, no transparency.\n' +
    'Top band: from y 0 to y 112 px, keep it plain and dark (the name and preset bar sits there).\n' +
    'Style: dark near-black base (#0a0a0a), olive-lime accent (#8AA82C), soft glow, gloss and depth, premium hardware look. No brown, no pink. Dark purples are allowed.\n' +
    'Do NOT draw any knobs, sliders, buttons, text, labels, numbers or logos: the app draws the controls on top. Instead, leave a subtle recessed area (a well or plate) under each control at these exact positions:\n\n' +
    lines.join('\n') + '\n\n' +
    'Keep 48 px clear at the left, right and bottom edges. Everything outside the wells can carry texture, lighting and artwork.\n' +
    'My own touches: [add your ideas here, for example brushed metal, neon lines, a sunset behind the wells]';
}
function openArtPrompt() {
  let m = $('artModal');
  if (!m) { m = document.createElement('div'); m.id = 'artModal'; m.className = 'modal-backdrop'; m.innerHTML = '<div class="modal" role="dialog" aria-label="Art prompt"><div class="modal-head"><h3>Art prompt</h3><button class="mini-btn" data-x title="Close" aria-label="Close">&#10005;</button></div><p class="fx-note">Every control\'s exact spot on the 1440 x 840 picture. Add your own ideas at the end, copy it into Gemini or any image AI, then upload the picture with Upload wallpaper.</p><textarea id="artText" rows="16"></textarea><button class="action-btn primary" id="artCopy">Copy prompt</button></div>'; document.body.appendChild(m);
    m.addEventListener('click', ev => { if (ev.target === m || ev.target.closest('[data-x]')) m.classList.remove('open'); });
    m.querySelector('#artCopy').onclick = async () => { const t = $('artText').value; try { await navigator.clipboard.writeText(t); showToast('Prompt copied'); } catch (e) { prompt('Copy this', t); } };
  }
  $('artText').value = faceArtPrompt();
  m.classList.add('open');
}
document.addEventListener('click', ev => { if (ev.target.closest('#faceArtBtn')) openArtPrompt(); });

/* ---------- Visual display: spectrum, EQ curve and grab points ---------- */
const GF = { lo: 20, hi: 20000, db: 15 };
const gx = (f, w) => Math.log(f / GF.lo) / Math.log(GF.hi / GF.lo) * w;
const gfreq = (x, w) => GF.lo * Math.pow(GF.hi / GF.lo, clamp(x / w, 0, 1));
const gy = (db, h) => h / 2 - db / GF.db * (h / 2 - 8);
const gdb = (y, h) => (h / 2 - y) / (h / 2 - 8) * GF.db;
let graphFilters = null;
function graphCurve(def, vals, w) {
  if (!def.graph || !live) return null;
  const bands = def.graph.bands(vals), ctx = live.ctx;
  graphFilters = graphFilters || [];
  while (graphFilters.length < bands.length) graphFilters.push(ctx.createBiquadFilter());
  const N = Math.max(64, Math.floor(w / 2)), fr = new Float32Array(N), mag = new Float32Array(N), ph = new Float32Array(N), total = new Float32Array(N).fill(1);
  for (let i = 0; i < N; i++) fr[i] = gfreq(i / (N - 1) * w, w);
  bands.forEach((b, i) => { const f = graphFilters[i]; f.type = b.type; f.frequency.value = b.f; f.Q.value = b.q || 0.707; f.gain.value = b.g || 0; f.getFrequencyResponse(fr, mag, ph); for (let k = 0; k < N; k++) total[k] *= mag[k]; });
  return { fr, db: Array.from(total, m => 20 * Math.log10(Math.max(m, 1e-5))) };
}
function graphNodes(def, vals, w, h) {
  if (!def.graph) return [];
  return def.graph.nodes.filter(n => !n.ifSet || Math.abs(vals[n.g] || 0) > 0.1).map(n => { const f = typeof n.f === 'string' ? vals[n.f] : n.f, g = n.g ? vals[n.g] : 0; return Object.assign({ x: gx(f, w), y: gy(g, h), fv: f, gv: g }, n); });
}
function drawFaceGraph(el, c, info) {
  const cv = el.querySelector('canvas'); if (!cv) return;
  const w = c.w || 672, h = c.h || 168, dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const acc = accentOf(info) || '#8AA82C', def = info.def, vals = info.values();
  // grid
  g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1; g.font = '600 9px Inter, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.32)';
  [50, 100, 200, 500, 1000, 2000, 5000, 10000].forEach(f => { const x = gx(f, w); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x + 3, h - 4); });
  [-12, -6, 0, 6, 12].forEach(d => { const y = gy(d, h); g.strokeStyle = d === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)'; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); if (def.graph) g.fillText((d > 0 ? '+' : '') + d, 4, y - 3); });
  // live spectrum, glowing like a hologram
  const an = faceMeterSource(info, c.src || 'out');
  if (an) {
    if (an.fftSize < 2048) an.fftSize = 2048;
    const bins = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(bins);
    const ny = live.ctx.sampleRate / 2, sm = el._sm || (el._sm = new Float32Array(160));
    g.beginPath(); g.moveTo(0, h);
    for (let i = 0; i < sm.length; i++) {
      const f = gfreq(i / (sm.length - 1) * w, w), f2 = gfreq((i + 1) / (sm.length - 1) * w, w);
      const fb = Math.min(bins.length - 1.001, f / ny * bins.length), b0 = Math.floor(fb), b1 = Math.min(bins.length - 1, Math.max(b0 + 1, Math.floor(f2 / ny * bins.length)));
      let pk = bins[b0] + (bins[b0 + 1] - bins[b0]) * (fb - b0); for (let k = b0 + 1; k < b1; k++) pk = Math.max(pk, bins[k]);
      if (!isFinite(pk)) pk = -140; if (!isFinite(sm[i])) sm[i] = 0;
      const v = clamp((pk + 100) / 80, 0, 1); sm[i] = v > sm[i] ? v : sm[i] * 0.9 + v * 0.1;
      g.lineTo(i / (sm.length - 1) * w, h - sm[i] * (h - 6));
    }
    g.lineTo(w, h); g.closePath();
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#00E5FF55'); grd.addColorStop(0.6, '#A855F733'); grd.addColorStop(1, '#A855F705');
    g.fillStyle = grd; g.fill();
    g.save(); g.shadowColor = '#00E5FF'; g.shadowBlur = 10; g.strokeStyle = '#00E5FFAA'; g.lineWidth = 1.2; g.stroke(); g.restore();
  }
  if (def.conflicts) drawConflicts(g, el, info, w, h);
  // EQ curve and points
  const cur = graphCurve(def, vals, w);
  if (cur) {
    g.beginPath(); cur.db.forEach((d, i) => { const x = i / (cur.db.length - 1) * w, y = gy(clamp(d, -GF.db - 4, GF.db + 4), h); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.save(); g.shadowColor = acc; g.shadowBlur = 14; g.strokeStyle = acc; g.lineWidth = 2.5; g.stroke(); g.restore();
    g.lineTo(w, gy(0, h)); g.lineTo(0, gy(0, h)); g.closePath(); g.fillStyle = acc + '22'; g.fill();
    graphNodes(def, vals, w, h).forEach((n, k) => {
      const hot = el._drag === k;
      g.save(); g.shadowColor = acc; g.shadowBlur = hot ? 22 : 12;
      g.fillStyle = hot ? '#fff' : acc; g.beginPath(); g.arc(n.x, n.y, hot ? 9 : 7, 0, Math.PI * 2); g.fill(); g.restore();
      g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 2; g.beginPath(); g.arc(n.x, n.y, hot ? 9 : 7, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#F1F5F9'; g.font = '800 9px Inter, sans-serif'; { const lw = g.measureText(n.label).width; g.fillText(n.label, clamp(n.x - lw / 2, 2, w - lw - 2), n.y - 13); }
      if (hot) { const t = Math.round(n.fv) + ' Hz' + (n.g ? ' \u2022 ' + n.gv.toFixed(1) + ' dB' : ''); g.fillText(t, Math.min(w - 90, n.x + 12), n.y + 4); }
    });
  }
}
function graphPointer(ev, el, c, info) {
  const def = info.def; if (!def.graph && !def.conflicts) return;
  const face = $('pfFace'), scale = face.getBoundingClientRect().width / FACE_W || 1;
  const w = c.w || 672, h = c.h || 168, r = el.getBoundingClientRect();
  const pos = e => ({ x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale });
  const p0 = pos(ev), nodes = graphNodes(def, info.values(), w, h);
  let best = -1, bd = 26; nodes.forEach((n, k) => { const d = Math.hypot(n.x - p0.x, n.y - p0.y); if (d < bd) { bd = d; best = k; } });
  if (best < 0) { if (def.conflicts) conflictPointer(el, info, p0, pos, w, h); return; }
  commit(); el._drag = best;
  const n = nodes[best], pf = typeof n.f === 'string' ? def.params.find(x => x.key === n.f) : null, pg = n.g ? def.params.find(x => x.key === n.g) : null;
  const mv = e2 => { const q = pos(e2);
    if (pf) info.set(pf.key, clamp(gfreq(q.x, w), pf.min, pf.max));
    if (pg) info.set(pg.key, clamp(gdb(q.y, h), pg.min, pg.max));
    syncFaceKnobs(info); };
  const up = () => { el._drag = null; el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); if (isOpenFx()) renderFxPanel(); };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
}
/* Knobs follow the points you drag. */
function syncFaceKnobs(info) {
  const face = $('pfFace'); if (!face) return;
  const vals = info.values();
  face.querySelectorAll('.pf-ctl:not(.pf-vis)').forEach(el => { const c = faceState.layout[+el.dataset.i], p = c && info.def.params.find(x => x.key === c.param); if (p) el.innerHTML = controlInner(c, p, vals[p.key], accentOf(info)); });
}

/* ---------- Clash detection (EQ and compressor) ----------
   While the song plays, this channel's sound is compared with every other channel's,
   averaged over a few seconds. Where both are strong in the same frequencies the
   face shades a red zone and names the channel it clashes with. Drag a zone down:
   the EQ cuts that range with a clash cut; the compressor ducks this channel under
   the other one. */
const CONF_N = 120;
function stripSpectrum(an, out) {
  if (!an) return false;
  if (an.fftSize < 2048) an.fftSize = 2048;
  const bins = an._fb || (an._fb = new Float32Array(an.frequencyBinCount)); an.getFloatFrequencyData(bins);
  const ny = live.ctx.sampleRate / 2;
  for (let i = 0; i < CONF_N; i++) {
    const f0 = gfreq(i / CONF_N * 672, 672), f1 = gfreq((i + 1) / CONF_N * 672, 672);
    const b0 = Math.floor(f0 / ny * bins.length), b1 = Math.max(b0 + 1, Math.floor(f1 / ny * bins.length));
    let pk = -140; for (let k = b0; k < b1 && k < bins.length; k++) if (bins[k] > pk) pk = bins[k];
    out[i] = clamp((pk + 95) / 70, 0, 1);
  }
  return true;
}
function drawConflicts(g, el, info, w, h) {
  if (!live || faceState.target.kind !== 'fx') return;
  const tr = info.tr, C = el._conf || (el._conf = { me: new Float32Array(CONF_N), oth: new Float32Array(CONF_N), who: new Array(CONF_N).fill(null), tmp: new Float32Array(CONF_N), mine: new Float32Array(CONF_N) });
  if (state.isPlaying) {
    const meAn = faceMeterSource(info, 'in') || (live.e.strips[tr.id] && live.e.strips[tr.id].meter);
    if (stripSpectrum(meAn, C.mine)) for (let i = 0; i < CONF_N; i++) C.me[i] = Math.max(C.me[i] * 0.996, C.mine[i]);   // rises at once, fades over a few seconds: hits count, not just held notes
    const cur = new Float32Array(CONF_N), whoNow = new Array(CONF_N).fill(null);
    project.tracks.forEach(t => {
      if (t.id === tr.id || t.muted) return; const s = live.e.strips[t.id]; if (!s || !stripSpectrum(s.meter, C.tmp)) return;
      for (let i = 0; i < CONF_N; i++) if (C.tmp[i] > cur[i]) { cur[i] = C.tmp[i]; whoNow[i] = t.id; }
    });
    for (let i = 0; i < CONF_N; i++) { if (cur[i] >= C.oth[i] * 0.996 && whoNow[i]) C.who[i] = whoNow[i]; C.oth[i] = Math.max(C.oth[i] * 0.996, cur[i]); }
  }
  // Zones where both are strong, joined into runs, the three biggest kept.
  const runs = []; let r = null;
  for (let i = 0; i < CONF_N; i++) {
    const sc = Math.min(C.me[i], C.oth[i]);
    if (sc > 0.5) { if (!r) r = { i0: i, i1: i, sum: 0, who: {} }; r.i1 = i; r.sum += sc; if (C.who[i]) r.who[C.who[i]] = (r.who[C.who[i]] || 0) + sc; }
    else if (r) { runs.push(r); r = null; }
  }
  if (r) runs.push(r);
  const zones = runs.filter(z => z.i1 - z.i0 >= 2).sort((a, b) => b.sum - a.sum).slice(0, 3).map(z => {
    const who = Object.keys(z.who).sort((a, b) => z.who[b] - z.who[a])[0];
    const x0 = z.i0 / CONF_N * w, x1 = (z.i1 + 1) / CONF_N * w;
    return { x0, x1, fc: Math.sqrt(gfreq(x0, w) * gfreq(x1, w)), who, depth: z.sum / (z.i1 - z.i0 + 1) };
  });
  el._zones = zones;
  zones.forEach(z => {
    const t = trackById(z.who);
    g.fillStyle = 'rgba(239,68,68,' + (0.10 + z.depth * 0.18).toFixed(3) + ')'; g.fillRect(z.x0, 0, z.x1 - z.x0, h);
    g.strokeStyle = 'rgba(239,68,68,0.65)'; g.setLineDash([3, 3]); g.strokeRect(z.x0 + 0.5, 0.5, z.x1 - z.x0 - 1, h - 1); g.setLineDash([]);
    g.fillStyle = '#FCA5A5'; g.font = '800 9px Inter, sans-serif';
    const lab = 'CLASH' + (t ? ' WITH ' + t.name.toUpperCase().slice(0, 14) : '');
    g.fillText(lab, Math.max(2, Math.min(w - g.measureText(lab).width - 2, (z.x0 + z.x1) / 2 - g.measureText(lab).width / 2)), 14);
  });
  if (!zones.length && !state.isPlaying) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = '700 10px Inter, sans-serif'; const m = 'Play the song to find clashes with your other channels'; g.fillText(m, w / 2 - g.measureText(m).width / 2, h / 2 + 30); }
}
function conflictPointer(el, info, p0, pos, w, h) {
  const z = (el._zones || []).find(q => p0.x >= q.x0 && p0.x <= q.x1); if (!z) return;
  commit();
  const def = info.def, tr = info.tr;
  let slot = null;
  if (def.conflicts === 'eq') {
    const v = info.values();
    slot = [1, 2, 3].find(n => (v['c' + n + 'g'] || 0) < -0.1 && Math.abs(Math.log2((v['c' + n + 'f'] || 1) / z.fc)) < 0.5) || [1, 2, 3].find(n => Math.abs(v['c' + n + 'g'] || 0) < 0.1) || 3;
    info.set('c' + slot + 'f', clamp(z.fc, 30, 16000));
  }
  const g0 = def.conflicts === 'eq' ? (info.values()['c' + slot + 'g'] || 0) : 0;
  const mv = e2 => {
    const dy = pos(e2).y - p0.y;
    if (def.conflicts === 'eq') { info.set('c' + slot + 'g', clamp(g0 - dy / h * 24, -15, 0)); syncFaceKnobs(info); }
    else { tr.duck = { from: z.who, amount: clamp(dy / h * 1.4, 0, 0.9) }; markDirty(); el.dataset.duck = Math.round(tr.duck.amount * 100); }
  };
  const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up);
    if (def.conflicts === 'duck' && tr.duck) { const t = trackById(tr.duck.from); showToast(tr.duck.amount > 0.02 ? tr.name + ' now dips ' + Math.round(tr.duck.amount * 100) + '% when ' + (t ? t.name : 'it') + ' plays' : 'Ducking off'); if (tr.duck.amount <= 0.02) tr.duck = null; }
    else if (slot) showToast('Cut ' + Math.round(info.values()['c' + slot + 'g'] * 10) / 10 + ' dB at ' + Math.round(z.fc) + ' Hz'); };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
}
