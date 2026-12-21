/* FM Studio plugin faces.
   Every plugin and instrument opens as a 720 x 420 faceplate in the FM style.
   A drop can bring its own wallpaper (designed in Canva at 1440 x 840) and its own
   control layout. Admins get a layout editor: upload a wallpaper, drag the controls
   into place, resize them, then copy the face code into the drop file. */
'use strict';

const faceState = { target: null, editing: false, sel: -1, wallpaperOverride: null, guides: true, layout: null, userPresets: [], communityPresets: [] };

function faceTargetInfo(t) {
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
function autoLayout(def) {
  const ps = def.params || [], n = ps.length, per = Math.min(6, Math.max(1, n)), rows = Math.ceil(n / per);
  const size = n <= 4 ? 96 : n <= 8 ? 80 : 68;
  const areaH = FACE_H - FACE_TOP, rowH = areaH / Math.max(1, rows);
  return ps.map((p, i) => {
    const r = Math.floor(i / per), inRow = Math.min(per, n - r * per), c = i - r * per;
    const colW = FACE_W / inRow;
    return { param: p.key, kind: 'knob', size, x: Math.round(colW * (c + 0.5) - size / 2), y: Math.round(FACE_TOP + rowH * (r + 0.5) - size / 2 - 10), label: p.label.toUpperCase() };
  });
}
function faceLayout(def) { return (def.face && Array.isArray(def.face.controls) && def.face.controls.length) ? def.face.controls.map(c => Object.assign({}, c)) : autoLayout(def); }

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
  $('faceTitle').textContent = 'TRK ' + tr.num + ' \u2022 ' + def.name;
  $('faceEditBtn').hidden = !state.access.is_admin;
  $('faceEditBtn').classList.toggle('active', faceState.editing);
  $('faceEditTools').hidden = !faceState.editing;

  const host = $('faceHost');
  const scale = Math.min(1, (host.clientWidth || FACE_W) / FACE_W);
  const controls = faceState.layout.map((c, i) => {
    const p = def.params.find(x => x.key === c.param); if (!p) return '';
    const sel = faceState.editing && faceState.sel === i;
    const v = vals[p.key], t = (v - p.min) / (p.max - p.min);
    const cls = c.kind === 'slider' ? 'pf-slider' : c.kind === 'toggle' ? 'pf-toggle' + (t >= 0.5 ? ' on' : '') : 'pf-knob';
    const w = c.kind === 'slider' ? Math.max(120, c.size * 2) : c.size;
    return '<div class="pf-ctl ' + cls + (sel ? ' sel' : '') + '" data-i="' + i + '" style="left:' + c.x + 'px;top:' + c.y + 'px;width:' + w + 'px">' + controlInner(c, p, v, accent) + '</div>';
  }).join('');

  host.innerHTML = '<div class="pf-scale" style="width:' + (FACE_W * scale) + 'px;height:' + (FACE_H * scale) + 'px"><div class="pf" id="pfFace" style="--pf-accent:' + accent + ';transform:scale(' + scale + ');' + (wall ? 'background-image:url(\'' + String(wall).replace(/'/g, '%27') + '\');' : '') + '">' +
    '<svg width="0" height="0" style="position:absolute"><defs><radialGradient id="pfKnobGrad" cx="0.35" cy="0.35" r="0.8"><stop offset="0" stop-color="#2a2a2d"/><stop offset="1" stop-color="#070708"/></radialGradient></defs></svg>' +
    '<div class="pf-bar"><span class="pf-badge">' + (isDrop ? 'FM STUDIO DROP' : 'FM STUDIO') + '</span><span class="pf-name">' + esc(def.name) + '</span>' +
      (def.alternativeTo ? '<span class="pf-alt">Free alternative to ' + esc(def.alternativeTo) + '</span>' : '<span class="pf-alt">' + info.kindLabel + '</span>') +
      '<select id="facePreset" class="pf-preset" aria-label="Presets"></select><button class="pf-save ghost" id="faceSavePreset" title="Save these settings as your own preset">Save</button><button class="pf-save" id="faceSharePreset" title="Share this sound with every producer using this plugin">Share</button></div>' +
    (faceState.editing && faceState.guides ? '<div class="pf-guide-top"></div><div class="pf-guide-grid"></div>' : '') +
    controls + '</div></div>';
  renderFacePresets();
  wireFaceControls(info);
}

function controlInner(c, p, v, accent) {
  const t = (v - p.min) / (p.max - p.min);
  if (c.kind === 'slider') return '<div class="pf-lbl">' + esc(c.label || p.label) + '</div><div class="pf-track"><div class="pf-fill" style="width:' + (t * 100) + '%"></div><div class="pf-thumb" style="left:' + (t * 100) + '%"></div></div><div class="pf-val">' + esc(fmtParam(p, v)) + '</div>';
  if (c.kind === 'toggle') return '<span>' + esc(c.label || p.label) + '</span>';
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
    const i = +el.dataset.i, c = faceState.layout[i], p = info.def.params.find(x => x.key === c.param);
    el.addEventListener('pointerdown', ev => {
      ev.preventDefault(); el.setPointerCapture(ev.pointerId);
      const sx = ev.clientX, sy = ev.clientY;
      if (faceState.editing) {
        faceState.sel = i; const ox = c.x, oy = c.y;
        face.querySelectorAll('.pf-ctl.sel').forEach(x => x.classList.remove('sel')); el.classList.add('sel'); syncEditTools();
        const mv = e2 => { c.x = clamp(Math.round((ox + (e2.clientX - sx) / scale) / 8) * 8, 0, FACE_W - 40); c.y = clamp(Math.round((oy + (e2.clientY - sy) / scale) / 8) * 8, FACE_TOP, FACE_H - 40); el.style.left = c.x + 'px'; el.style.top = c.y + 'px'; };
        const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
        el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
        return;
      }
      commit();
      const v0 = info.values()[p.key];
      if (c.kind === 'toggle') { info.set(p.key, (v0 - p.min) / (p.max - p.min) >= 0.5 ? p.min : p.max); renderFace(); return; }
      const mv = e2 => {
        const range = p.max - p.min;
        const d = c.kind === 'slider' ? (e2.clientX - sx) / (Math.max(120, c.size * 2) * scale) : (sy - e2.clientY) / 160;
        info.set(p.key, clamp(v0 + d * range, p.min, p.max)); el.innerHTML = controlInner(c, p, info.values()[p.key], accentOf(info));
      };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); if (isOpenFx()) renderFxPanel(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    el.addEventListener('dblclick', () => { if (faceState.editing) return; commit(); info.set(p.key, p.def); renderFace(); });
    el.addEventListener('wheel', ev => {
      ev.preventDefault();
      if (faceState.editing) { c.size = clamp(c.size + (ev.deltaY < 0 ? 4 : -4), 32, 200); renderFace(); return; }
      const v = info.values()[p.key];
      info.set(p.key, clamp(v - Math.sign(ev.deltaY) * (p.max - p.min) / 50, p.min, p.max)); el.innerHTML = controlInner(c, p, info.values()[p.key], accentOf(info));
    }, { passive: false });
  });
}
function isOpenFx() { return $('fxPanel').classList.contains('open'); }

function accentOf(info) { return (info.def.face && info.def.face.accent) || info.tr.color || '#8AA82C'; }

function syncEditTools() {
  const c = faceState.layout[faceState.sel];
  $('faceCtlKind').disabled = !c; $('faceCtlLabel').disabled = !c;
  if (!c) { $('faceCtlLabel').value = ''; return; }
  $('faceCtlKind').value = c.kind; $('faceCtlLabel').value = c.label || '';
}

function faceCode() {
  const info = faceTargetInfo(faceState.target); if (!info) return '';
  const accent = (info.def.face && info.def.face.accent) || '#8AA82C';
  const lines = faceState.layout.map(c => "      { param: '" + c.param + "', kind: '" + c.kind + "', x: " + c.x + ', y: ' + c.y + ', size: ' + c.size + ", label: '" + String(c.label || '').replace(/'/g, '') + "' }");
  return "  face: {\n    accent: '" + accent + "',\n    wallpaper: new URL('face.png', import.meta.url).href,\n    controls: [\n" + lines.join(',\n') + '\n    ]\n  },';
}

function wireFaces() {
  $('faceEditBtn').addEventListener('click', () => { faceState.editing = !faceState.editing; faceState.sel = -1; renderFace(); syncEditTools(); });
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
  $('faceCtlKind').addEventListener('change', ev => { const c = faceState.layout[faceState.sel]; if (c) { c.kind = ev.target.value; renderFace(); } });
  $('faceCtlLabel').addEventListener('input', ev => { const c = faceState.layout[faceState.sel]; if (c) { c.label = ev.target.value.toUpperCase().slice(0, 16); renderFace(); syncEditTools(); } });
  $('faceCopyBtn').addEventListener('click', async () => {
    const code = faceCode();
    try { await navigator.clipboard.writeText(code); showToast('Face code copied. Paste it into the drop file.'); }
    catch (e) { prompt('Copy the face code', code); }
  });
  window.addEventListener('resize', () => { if (isPanelOpen('facePanel')) renderFace(); });
}
