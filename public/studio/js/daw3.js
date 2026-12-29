/* FM Studio: automation and the right tool in the right place (December 2026).
   - Write: twist any knob while the song plays and the move is recorded.
   - Lane menu: shapes (ramps, swells, steps, wobbles), copy, paste, loop and clear a range.
   - VST3 controls can be automated too.
   - A tools strip that shows what fits the selected track.
   - Smart drop, Quick find (Tab), smart starts for vocals and 808s.
   - Each track remembers its editor and piano roll zoom.
   - Mixer patch bay: real looking cables from each channel to the sends it feeds.
   - Project Feelz vocal presets in the FX chain.
   - The helper tells you when there is a newer one and updates itself. */
'use strict';

const D3 = { write: false, autoClip: null, seen: new Set(), offerT: 0 };

/* ============================================================
   1. WRITE AUTOMATION BY PLAYING
============================================================ */
function d3SongPos() { return state.bar + (state.step || 0) / stepsPerBar(); }
function d3LaneFor(owner, ownerId, tg) {
  const lanes = lanesOf(owner);
  let lane = lanes.find(l => sameTarget(l.target, tg));
  if (!lane) {
    const info = targetInfo(owner, tg); if (!info) return null;
    lane = { id: uid('l'), target: Object.assign({}, tg), points: [{ bar: 0, v: norm(info, info.get()) }] };
    lanes.push(lane);
    if (owner === 'master') project.masterLanesOpen = true; else owner.lanesOpen = true;
  }
  return lane;
}
function d3StartWrite(el) {
  const [ownerId, t, k, id] = el.dataset.auto.split('|');
  const owner = laneOwner(ownerId); if (!owner) return;
  const tg = { t, k }; if (id) tg.id = id;
  const info = targetInfo(owner, tg); if (!info) return;
  commit();
  const lane = d3LaneFor(owner, ownerId, tg); if (!lane) return;
  const old = lane.points.slice(), rec = [], p0 = d3SongPos();
  lane.points = []; // the lane stays quiet while you play it, so it never fights your hand
  let last = -1, lastPos = -1, raf = 0, on = true;
  const tick = () => {
    if (!on) return;
    const pos = d3SongPos(), v = norm(info, info.get());
    if (state.isPlaying && (Math.abs(v - last) > 0.004 || pos - lastPos >= 0.25)) { rec.push({ bar: +pos.toFixed(4), v: +v.toFixed(4) }); last = v; lastPos = pos; }
    raf = requestAnimationFrame(tick);
  };
  tick();
  const stop = () => {
    on = false; cancelAnimationFrame(raf);
    window.removeEventListener('pointerup', stop, true); window.removeEventListener('pointercancel', stop, true);
    const p1 = Math.max(p0, d3SongPos());
    const keep = old.filter(p => p.bar < p0 - 1e-4 || p.bar > p1 + 1e-4);
    lane.points = keep.concat(rec).sort((a, b) => a.bar - b.bar);
    if (!lane.points.length) lane.points = [{ bar: 0, v: norm(info, info.get()) }];
    markDirty(); renderPlaylist();
    if (rec.length) showToast('Recorded ' + info.label + ' from bar ' + fmtBar(p0) + ' to ' + fmtBar(p1));
  };
  window.addEventListener('pointerup', stop, true); window.addEventListener('pointercancel', stop, true);
}
function d3SetWrite(on) {
  D3.write = !!on;
  const b = $('d3Write'); if (b) b.classList.toggle('on', D3.write);
  if (D3.write && state.mode !== 'song') showToast('Write is on. Play the song (Song mode) and move any knob or fader to record it.');
  else if (D3.write) showToast('Write is on: knob and fader moves you make while the song plays are recorded.');
}

/* ============================================================
   2. LANE MENU: shapes, copy, paste, loop, clear
============================================================ */
const SHAPES = [
  ['Ramp up', t => t], ['Ramp down', t => 1 - t], ['Swell', t => t * t], ['Fade out (curve)', t => 1 - t * t],
  ['Steps (4)', t => Math.floor(t * 4) / 3], ['Wobble every beat', 'sine:1'], ['Wobble every half beat', 'sine:0.5'],
  ['Wobble every bar', 'sine:4'], ['Pump (saw) every beat', 'saw:1'], ['Gate (square) every half beat', 'sq:0.5']
];
function d3Range(defFrom) {
  if (state.sel && state.sel.to > state.sel.from) return { from: state.sel.from, to: state.sel.to };
  const f = Math.floor(defFrom); return { from: f, to: Math.min(TOTAL_BARS, f + 4) };
}
function d3WriteShape(lane, from, to, shape) {
  const beat = 1 / project.beats, pts = [];
  if (typeof shape === 'function') {
    const n = 24; for (let i = 0; i <= n; i++) pts.push({ bar: from + (to - from) * i / n, v: clamp(shape(i / n), 0, 1) });
  } else {
    const [kind, beats] = shape.split(':'), per = beat * +beats, lo = 0.15, hi = 0.85;
    for (let b = from; b < to - 1e-6; b += per) {
      if (kind === 'sine') { for (let i = 0; i < 8; i++) pts.push({ bar: b + per * i / 8, v: lo + (hi - lo) * (0.5 - 0.5 * Math.cos(i / 8 * Math.PI * 2)) }); }
      else if (kind === 'saw') { pts.push({ bar: b, v: lo }, { bar: Math.min(to, b + per * 0.98), v: hi }); }
      else { pts.push({ bar: b, v: hi }, { bar: b + per * 0.49, v: hi }, { bar: b + per * 0.5, v: lo }, { bar: b + per * 0.99, v: lo }); }
    }
    pts.push({ bar: to, v: pts.length ? pts[pts.length - 1].v : lo });
  }
  lane.points = lane.points.filter(p => p.bar < from - 1e-6 || p.bar > to + 1e-6).concat(pts.map(p => ({ bar: +p.bar.toFixed(4), v: +p.v.toFixed(4) }))).sort((a, b) => a.bar - b.bar);
}
function d3LaneMenu(row, x, y, atBar) {
  const owner = laneOwner(row.dataset.owner); if (!owner) return;
  const lane = lanesOf(owner).find(l => l.id === row.dataset.lane); if (!lane) return;
  const r = d3Range(atBar), label = 'bars ' + fmtBar(r.from) + ' to ' + fmtBar(r.to);
  const items = SHAPES.map(([name, fn]) => ({ label: 'Shape: ' + name + ' (' + label + ')', run: () => { commit(); d3WriteShape(lane, r.from, r.to, fn); renderPlaylist(); } }));
  items.push({ sep: true });
  items.push({ label: 'Copy ' + label, run: () => { D3.autoClip = { len: r.to - r.from, pts: lane.points.filter(p => p.bar >= r.from - 1e-6 && p.bar <= r.to + 1e-6).map(p => ({ bar: p.bar - r.from, v: p.v })).concat([{ bar: 0, v: laneValueAt(lane.points, r.from) }, { bar: r.to - r.from, v: laneValueAt(lane.points, r.to) }]) }; showToast('Automation copied (' + fmtBar(r.to - r.from) + ' bars)'); } });
  if (D3.autoClip) items.push({ label: 'Paste at bar ' + fmtBar(Math.floor(atBar)), run: () => { commit(); const at = Math.floor(atBar), c = D3.autoClip; lane.points = lane.points.filter(p => p.bar < at - 1e-6 || p.bar > at + c.len + 1e-6).concat(c.pts.map(p => ({ bar: at + p.bar, v: p.v }))).sort((a, b) => a.bar - b.bar); renderPlaylist(); } });
  items.push({ label: 'Loop ' + label + ' to the end of the song', run: () => {
    commit(); const len = r.to - r.from, end = Math.max(r.to, songBars()), src = lane.points.filter(p => p.bar >= r.from - 1e-6 && p.bar < r.to - 1e-6).map(p => ({ bar: p.bar - r.from, v: p.v }));
    if (!src.length) src.push({ bar: 0, v: laneValueAt(lane.points, r.from) });
    let pts = lane.points.filter(p => p.bar < r.to - 1e-6 || p.bar > end + 1e-6);
    for (let b = r.to; b < end - 1e-6; b += len) pts = pts.concat(src.map(p => ({ bar: +(b + p.bar).toFixed(4), v: p.v })).filter(p => p.bar <= end));
    lane.points = pts.sort((a, b) => a.bar - b.bar); renderPlaylist(); showToast('Looped to bar ' + fmtBar(end));
  } });
  items.push({ label: 'Clear ' + label, run: () => { commit(); const v0 = laneValueAt(lane.points, r.from); lane.points = lane.points.filter(p => p.bar < r.from - 1e-6 || p.bar > r.to + 1e-6).concat([{ bar: r.from, v: v0 }, { bar: r.to, v: v0 }]).sort((a, b) => a.bar - b.bar); renderPlaylist(); } });
  openCtxMenu(x, y, items);
}
function decorateLanes() {
  document.querySelectorAll('#tracksContainer .auto-row[data-lane]').forEach(row => {
    const head = row.querySelector('.auto-head'); if (!head || head.querySelector('.d3-shape')) return;
    const b = document.createElement('button'); b.className = 'mini-btn d3-shape'; b.textContent = '~'; b.title = 'Shapes, copy, paste and loop for this automation';
    b.addEventListener('click', ev => { ev.stopPropagation(); const r = b.getBoundingClientRect(); d3LaneMenu(row, r.left, r.bottom + 4, state.cursorBar); });
    head.insertBefore(b, head.querySelector('[data-lane-del]'));
  });
}

/* ============================================================
   3. VST3 CONTROLS CAN BE AUTOMATED
============================================================ */
function vstParamsOf(def) { return def && def.vstParams || []; }
function d3VstInfo(owner, tg) {
  if (!owner || owner === 'master' || (tg.t !== 'fx' && tg.t !== 'inst') || !/^p\d+$/.test(tg.k)) return null;
  let def, store;
  if (tg.t === 'inst') { if (!String(owner.instrument || '').startsWith('vst:')) return null; def = FMStudio.getInstrument(owner.instrument); store = owner.instParams = owner.instParams || {}; }
  else { const item = owner.chain.find(x => fxUid(x) === tg.id); if (!item || !String(item.plugin).startsWith('vst:')) return null; def = FMStudio.getPlugin(item.plugin); store = item.params; }
  const p = vstParamsOf(def).find(x => x.key === tg.k);
  const name = def ? def.name : 'VST';
  return { label: name + ': ' + (p ? p.label : 'control ' + tg.k.slice(1)), min: 0, max: 1, def: p ? p.def : 0, fmt: v => Math.round(v * 100) + '%', get: () => (store[tg.k] != null ? store[tg.k] : p ? p.def : 0) };
}
function d3WireVstParams() {
  // When a plugin opens in the helper, its controls become automatable.
  const _open = window.vstOpenSlot;
  window.vstOpenSlot = async function (s) {
    const r = await _open.apply(this, arguments);
    if (s.info && Array.isArray(s.info.params)) {
      const id = vstIdFor(s.path), def = s.instrument ? FMStudio.getInstrument(id) : FMStudio.getPlugin(id);
      if (def) def.vstParams = s.info.params.map(p => ({ key: 'p' + p.index, label: p.name || 'Control ' + (p.index + 1), def: p.value }));
    }
    return r;
  };
  // Automation moves the plugin's control in the helper.
  const send = (s, k, v) => { if (s && s.slot && VSTH.up && /^p\d+$/.test(k)) vstCall({ op: 'param', slot: s.slot, index: +k.slice(1), value: clamp(v, 0, 1) }).catch(() => {}); };
  const gp = FMStudio.getPlugin.bind(FMStudio), gi = FMStudio.getInstrument.bind(FMStudio);
  const patch = def => {
    if (!def || !def.isVst || def.d3) return def;
    def.d3 = true;
    const create = def.create;
    def.create = function () {
      const inst = create.apply(this, arguments);
      const s = inst.vst, old = inst.set;
      inst.set = function (k, v) { send(s, k, v); if (old) return old.apply(this, arguments); };
      return inst;
    };
    return def;
  };
  FMStudio.getPlugin = id => patch(gp(id));
  FMStudio.getInstrument = id => patch(gi(id));
  const _ti = window.targetInfo;
  window.targetInfo = function (owner, tg) {
    const info = d3VstInfo(owner, tg) || _ti.apply(this, arguments);
    // A control that was never touched reads as its default, so new lanes start where the knob sits.
    if (info && info.get) { const g = info.get; info.get = () => { const v = g(); return v == null || !isFinite(v) ? info.def : v; }; }
    return info;
  };
  // The plugin's face in FM Studio gets an Automate list.
  const _rf = window.renderFace;
  window.renderFace = function () {
    const r = _rf.apply(this, arguments);
    const t = faceState.target, host = $('faceHost'); if (!t || !host || !host.querySelector('.vst-face')) return r;
    const tr = trackById(t.trackId); if (!tr) return r;
    const item = t.kind === 'fx' ? tr.chain[t.index] : null;
    const def = item ? FMStudio.getPlugin(item.plugin) : FMStudio.getInstrument(tr.instrument);
    const ps = vstParamsOf(def);
    const box = document.createElement('div'); box.className = 'd3-vauto';
    box.innerHTML = ps.length ? '<label>Automate a control <select><option value="">Pick one</option>' + ps.slice(0, 128).map(p => '<option value="' + p.key + '">' + esc(p.label) + '</option>').join('') + '</select></label>' : '<p class="fx-note">Once the plugin is running in the helper, its controls can be automated from here.</p>';
    host.querySelector('.vst-face').appendChild(box);
    const sel = box.querySelector('select');
    if (sel) sel.onchange = () => { if (!sel.value) return; createLane(tr.id, item ? { t: 'fx', k: sel.value, id: fxUid(item) } : { t: 'inst', k: sel.value }); closePanel('facePanel'); };
    return r;
  };
}

/* ============================================================
   4. TOOLS STRIP: what fits the selected track
============================================================ */
function d3Tools() {
  const bar = $('d3Ctx'); if (!bar || !project) return;
  const tr = trackById(state.selected);
  const sc = state.selClip && trackById(state.selClip.trackId), clip = sc && sc.clips[state.selClip.index];
  const b = (k, label, title) => '<button class="d3-tb" data-t="' + k + '" title="' + esc(title || label) + '">' + label + '</button>';
  let html = '';
  if (!tr) { bar.innerHTML = ''; return; }
  const kind = tr.type === 'audio' ? 'AUDIO' : tr.type === 'synth' ? 'KEYS' : 'DRUMS';
  html += '<span class="d3-who" style="--c:' + tr.color + '"><i></i>' + kind + ' &middot; ' + esc(tr.num + ' ' + tr.name) + '</span>';
  if (tr.type === 'audio') {
    const has = clip && clip.kind === 'audio' ? true : tr.clips.some(c => c.kind === 'audio');
    if (has) html += b('chop', 'Chop', 'Open the clip in the Chopper') + b('audio', 'Pitch and stretch', 'Pitch, speed and fades') + b('rev', 'Reverse') + b('norm', 'Normalise');
    html += b('arm', tr.arm ? 'Disarm' : 'Arm to record');
  } else if (tr.type === 'synth') {
    html += b('roll', 'Piano Roll') + b('chords', 'Chords') + b('scale', 'Scale') + b('copy', 'Copy notes') + (D2.clip ? b('paste', 'Paste') : '');
    if (vstOf(tr).length) html += b('vst', vstOf(tr)[0].label + ' window');
  } else {
    html += b('fills', 'Fills and beats &#9662;') + b('drum', 'Drum Roll') + b('copy', 'Copy pattern') + (D2.clip ? b('paste', 'Paste') : '') + b('loose', 'Loosen');
  }
  html += '<span class="d3-sep"></span>' + b('folder', (FOLD.multi.size > 1 ? 'Folder (' + FOLD.multi.size + ')' : tr.folder ? 'In ' + esc((folderById(tr.folder) || {}).name || 'folder') : 'Folder') + ' &#9662;', 'Put this track in a folder. Ctrl or Shift-click track names to pick several.') + b('fx', 'FX') + b('auto', 'Automate &#9662;') + '<button class="d3-tb d3-write' + (D3.write ? ' on' : '') + '" id="d3Write" title="Write: record knob and fader moves while the song plays">&#9679; Write</button>' + b('find', 'Find (Tab)', 'Search and add anything');
  bar.innerHTML = html;
}
function d3ToolClick(t, btn) {
  const tr = trackById(state.selected); if (!tr && t !== 'find') return;
  const sc = state.selClip && trackById(state.selClip.trackId);
  const ci = sc && sc.id === tr.id ? state.selClip.index : tr.clips.findIndex(c => c.kind === 'audio');
  const c = tr && tr.clips[ci];
  if (t === 'folder') return foldMenu(tr, btn);
  if (t === 'chop') openChopper(tr.id, Math.max(0, ci));
  else if (t === 'audio') openEditorFor(tr);
  else if (t === 'rev' && c) { reverseClip(tr, c); renderPlaylist(); }
  else if (t === 'norm' && c) { normaliseClip(c); renderPlaylist(); }
  else if (t === 'arm') toggleArm(tr);
  else if (t === 'roll') openEditorFor(tr);
  else if (t === 'chords' || t === 'scale') { openEditorFor(tr); setTimeout(() => { const el = $(t === 'chords' ? 'rtChord' : 'rtScale'); if (el) { el.focus(); el.classList.add('d3-flash'); setTimeout(() => el.classList.remove('d3-flash'), 1200); } }, 250); }
  else if (t === 'copy') copyPattern(tr);
  else if (t === 'paste') pastePattern(tr);
  else if (t === 'vst') openVstWindow(vstOf(tr)[0].path);
  else if (t === 'fills') { const r = btn.getBoundingClientRect(); channelMenu(tr, r.left, r.bottom + 4); }
  else if (t === 'drum') { D2.drum = true; d2Save(); showDock('rack'); renderChannelRack(); }
  else if (t === 'loose') humanise(tr);
  else if (t === 'fx') openFxPanel(tr.id);
  else if (t === 'auto') openLaneMenu(tr, btn);
  else if (t === 'find') d3Find();
  d3Tools();
}

/* ============================================================
   5. SMART DROP
============================================================ */
const SAMPLE_KINDS = ['sound', 'local', 'comm', 'mine', 'audio'];
async function d3DropOnDrum(it, tr, bar) {
  if (it.kind === 'sound' && it.s && it.s.sound) { commit(); tr.sound = it.s.sound; tr.sample = null; refreshStrip(tr); renderAll(); showToast(tr.name + ' now plays ' + it.s.name); return true; }
  showToast('Loading ' + itemText(it)[0] + '...');
  const id = await itemSampleId(it); if (!id) return false;
  const dur = project.samples[id].dur;
  if ((await soundKind(it, dur)) === 'shot') { await loadIntoChannel(tr, id, project.samples[id].name); renderAll(); showToast(tr.name + ' now plays ' + project.samples[id].name); return true; }
  return false; // a loop: it goes on an audio track in time
}
function d3WireSmartDrop() {
  const _drop = window.dropExplorerItem;
  window.dropExplorerItem = async function (it, tr, bar) {
    try {
      if (tr && tr.type !== 'synth' && tr.type !== 'audio' && it && SAMPLE_KINDS.includes(it.kind) && !(it.s && typeof isMidiPath === 'function' && isMidiPath(it.s.path))) {
        if (await d3DropOnDrum(it, tr, bar)) return;
        return _drop.call(this, it, null, bar);
      }
    } catch (e) { console.warn(e); }
    return _drop.apply(this, arguments);
  };
  // Files from your computer: a MIDI file on an instrument track becomes its notes,
  // a short sound on a drum track becomes that channel's sound.
  window.addEventListener('drop', async ev => {
    const lane = ev.target.closest && ev.target.closest('.track-lane[data-ti]'); if (!lane) return;
    const tr = trackById(lane.dataset.ti); if (!tr || !ev.dataTransfer || !ev.dataTransfer.files.length) return;
    const f = ev.dataTransfer.files[0];
    if (tr.type === 'synth' && /\.midi?$/i.test(f.name)) {
      ev.preventDefault(); ev.stopImmediatePropagation(); lane.classList.remove('lane-drop');
      try {
        const mid = parseMidi(await f.arrayBuffer()), part = mid.parts.slice().sort((a, b) => b.notes.length - a.notes.length)[0];
        if (!part) { showToast('No notes in that MIDI file'); return; }
        commit(); tr.notes = midiToSteps(mid, part).filter(n => n.s < patSteps()); renderAll();
        showToast(tr.name + ': ' + tr.notes.length + ' notes from ' + f.name);
      } catch (e) { showToast('That MIDI file could not be read'); }
      return;
    }
    if (tr.type !== 'synth' && tr.type !== 'audio' && /^audio\//.test(f.type || '') || (tr.type !== 'synth' && tr.type !== 'audio' && /\.(wav|mp3|ogg|flac|aif+)$/i.test(f.name))) {
      ev.preventDefault(); ev.stopImmediatePropagation(); lane.classList.remove('lane-drop');
      ensureAudio();
      const id = await addSampleFromBlob(f, f.name.replace(/\.[^.]+$/, ''));
      if (project.samples[id].dur <= 2.5) { await loadIntoChannel(tr, id, project.samples[id].name); renderAll(); showToast(tr.name + ' now plays ' + project.samples[id].name); }
      else { const r = lane.getBoundingClientRect(); importFiles([f], null, clamp(snapBar((ev.clientX - r.left) / BAR_W, ev.altKey), 0, TOTAL_BARS - 1)); }
    }
  }, true);
}

/* ============================================================
   6. QUICK FIND (Tab)
============================================================ */
function d3FindItems() {
  const tr = trackById(state.selected), out = [];
  const add = (label, hint, run, kw) => out.push({ label, hint, run, kw: (label + ' ' + (kw || '') + ' ' + hint).toLowerCase() });
  ADD_CHANNEL_TYPES.forEach(t => add('Add ' + t.label.replace(/ \(.*\)/, ''), 'new channel', () => addLinkedTrack(t), t.preset || t.sound || ''));
  add('Add 808', 'new channel', () => addLinkedTrack(ADD_CHANNEL_TYPES.find(x => x.preset === '808 Sub')), 'bass sub');
  FMStudio.listInstruments().forEach(d => add(d.name, 'new instrument track', () => { const t = ADD_CHANNEL_TYPES.find(x => x.type === 'synth'); addLinkedTrack(t); const n = trackById(state.selected); if (n) { n.instrument = d.id; n.instParams = {}; refreshStrip(n); renderAll(); } }, 'instrument'));
  FMStudio.listPlugins().filter(p => !p.isVst).forEach(p => add(p.name, tr ? 'add to ' + tr.name : 'effect', () => { if (tr) addEffectEntry(tr, { kind: 'fm', id: p.id, name: p.name }); else showToast('Pick a track first'); }, (typeof pluginType === 'function' ? pluginType(p) : '') + ' effect'));
  if (typeof HELPER !== 'undefined' && HELPER.up) HELPER.list.filter(p => p.format === 'VST3').forEach(p => {
    if (p.kind !== 'instrument') add(p.name, (p.vendor || 'VST3') + (tr ? ', add to ' + tr.name : ''), () => { if (tr) addEffectEntry(tr, { kind: 'vst', path: p.path, name: p.name }); }, 'vst plugin effect');
    if (p.kind !== 'effect') add(p.name + ' (instrument)', (p.vendor || 'VST3') + ', new track', () => addVstInstrument(p.path), 'vst plugin instrument');
  });
  FMStudio.listChains().forEach(c => add(c.name, tr ? 'chain on ' + tr.name : 'chain', () => { if (tr) addChainToTrack(tr, c.id); }, 'chain preset'));
  VOCAL_PRESETS.forEach(v => add(v.name, 'Project Feelz vocal preset', () => { if (tr) d3LoadPreset(tr, v); else showToast('Pick a track first'); }, 'vocal preset feelz'));
  if (tr && tr.type !== 'synth' && tr.type !== 'audio') BEATS.forEach(([n, hits]) => add('Beat: ' + n, 'on ' + tr.name, () => setSteps(tr, (i, b) => hits.includes(b)), 'pattern drums'));
  [['rack', 'Channel Rack'], ['roll', 'Piano Roll'], ['audio', 'Audio'], ['pads', 'Pads'], ['chop', 'Chopper'], ['mixer', 'Mixer']].forEach(([id, n]) => add('Open ' + n, 'view', () => showDock(id), 'show'));
  add('Drum Roll', 'view', () => { D2.drum = true; d2Save(); showDock('rack'); renderChannelRack(); }, 'off grid');
  add('Write automation on or off', 'record knob moves', () => d3SetWrite(!D3.write), 'record automate');
  add('Plugins on this PC', 'your VST3 plugins', () => openHelperPanel(), 'vst helper');
  add('Metronome on or off', 'click', () => $('btnClick').click(), 'click');
  return out;
}
function d3Find() {
  const old = $('d3Find'); if (old) { old.remove(); return; }
  const m = document.createElement('div'); m.id = 'd3Find'; m.className = 'd3-find';
  m.innerHTML = '<div class="d3-find-box"><input placeholder="Type anything: a plugin, a sound, add 808, mixer..." autocomplete="off"><div class="d3-find-list"></div><div class="d3-find-foot">Enter adds it &middot; arrows to move &middot; Esc closes</div></div>';
  document.body.appendChild(m);
  const inp = m.querySelector('input'), list = m.querySelector('.d3-find-list'), all = d3FindItems();
  let shown = [], sel = 0;
  const draw = () => {
    const q = inp.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    shown = (words.length ? all.filter(x => words.every(w => x.kw.includes(w))) : all.slice(0, 0)).slice(0, 40);
    if (!words.length) shown = all.filter(x => /^Add |^Open /.test(x.label)).slice(0, 12);
    sel = clamp(sel, 0, Math.max(0, shown.length - 1));
    list.innerHTML = shown.map((x, i) => '<button class="d3-find-row' + (i === sel ? ' on' : '') + '" data-i="' + i + '"><b>' + esc(x.label) + '</b><small>' + esc(x.hint) + '</small></button>').join('') || '<p class="fx-note">Nothing matches.</p>';
  };
  const go = i => { const x = shown[i]; m.remove(); if (x) x.run(); };
  inp.addEventListener('input', () => { sel = 0; draw(); });
  inp.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Escape') m.remove();
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); sel++; draw(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); sel--; draw(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); go(sel); }
  });
  list.addEventListener('click', ev => { const b = ev.target.closest('[data-i]'); if (b) go(+b.dataset.i); });
  m.addEventListener('pointerdown', ev => { if (ev.target === m) m.remove(); });
  draw(); inp.focus();
}

/* ============================================================
   7. SMART STARTS: a vocal chain for a new vocal track, ducking for a new 808
============================================================ */
function d3Offer(text, actions) {
  const old = $('d3Offer'); if (old) old.remove();
  const o = document.createElement('div'); o.id = 'd3Offer'; o.className = 'd3-offer';
  o.innerHTML = '<span>' + esc(text) + '</span>' + actions.map((a, i) => '<button class="d3-tb' + (i === 0 ? ' on' : '') + '" data-i="' + i + '">' + esc(a[0]) + '</button>').join('') + '<button class="d3-x" aria-label="Close">&#10005;</button>';
  document.body.appendChild(o);
  o.addEventListener('click', ev => { const b = ev.target.closest('[data-i]'); if (b) { o.remove(); actions[+b.dataset.i][1](); } else if (ev.target.closest('.d3-x')) o.remove(); });
  clearTimeout(D3.offerT); D3.offerT = setTimeout(() => o.remove(), 14000);
}
function d3CheckNew() {
  if (!project) return;
  const fresh = project.tracks.filter(t => !D3.seen.has(t.id));
  project.tracks.forEach(t => D3.seen.add(t.id));
  if (D3.boot !== project) { D3.boot = project; return; } // a project that just opened is not "new tracks"
  const tr = fresh[fresh.length - 1]; if (!tr) return;
  const is808 = tr.type === 'synth' && /808|sub|bass/i.test((tr.synth && tr.synth.preset) + ' ' + tr.name) || /808/i.test(tr.sound || '');
  if (tr.type === 'audio' && !tr.chain.length) {
    const lead = VOCAL_PRESETS[0];
    d3Offer(tr.name + ' is ready for a voice. Add a vocal chain?', [
      ['Project Feelz lead vocal', () => d3LoadPreset(tr, lead)],
      ['FM Studio vocal chain', () => addChainToTrack(tr, 'feelz-vocal-1')],
      ['No thanks', () => {}]
    ]);
  } else if (is808) {
    const kick = project.tracks.find(t => t !== tr && (/kick/i.test(t.name) || t.sound === 'kick'));
    if (kick && !tr.duck) d3Offer('Make ' + tr.name + ' dip under ' + kick.name + ' so they do not fight?', [
      ['Duck under the kick', () => { commit(); tr.duck = { from: kick.id, amount: 0.6, release: 0.18 }; refreshStrip(tr); renderAll(); showToast(tr.name + ' now ducks under ' + kick.name); }],
      ['No thanks', () => {}]
    ]);
  }
}

/* ============================================================
   8. EACH TRACK REMEMBERS ITS EDITOR AND ZOOM
============================================================ */
function d3WireMemory() {
  const _show = window.showDock;
  window.showDock = function (id, trackId) {
    const r = _show.apply(this, arguments);
    const tr = trackById(trackId || (id === 'roll' ? state.pianoTrack : state.selected));
    if (tr && EDITOR_TABS.includes(id)) { tr.ui = tr.ui || {}; tr.ui.ed = id === 'rack' && D2.drum ? 'drum' : id; }
    return r;
  };
  const _oe = window.openEditorFor;
  window.openEditorFor = function (tr) {
    if (tr && tr.ui) {
      if (tr.type !== 'synth' && tr.type !== 'audio') { D2.drum = tr.ui.ed === 'drum'; d2Save(); }
      if (tr.type === 'synth' && tr.ui.zx) { ROLL.zx = tr.ui.zx; ROLL.zy = tr.ui.zy; }
    }
    return _oe.apply(this, arguments);
  };
  openEditorFor = window.openEditorFor;
  if (typeof window.rollZoom === 'function') {
    const _rz = window.rollZoom;
    window.rollZoom = function () { const r = _rz.apply(this, arguments); const tr = trackById(state.pianoTrack); if (tr) { tr.ui = tr.ui || {}; tr.ui.zx = ROLL.zx; tr.ui.zy = ROLL.zy; markDirty(); } return r; };
  }
  const _sdd = window.d2SetDrum;
  window.d2SetDrum = function (on) { const r = _sdd.apply(this, arguments); const tr = trackById(state.selected); if (tr && tr.type !== 'synth' && tr.type !== 'audio') { tr.ui = tr.ui || {}; tr.ui.ed = on ? 'drum' : 'rack'; } return r; };
}

/* ============================================================
   9. MIXER PATCH BAY: one cable from each channel to each send it feeds
============================================================ */
const PATCH_H = 64;
function d3Patch() {
  const box = $('mixerStrips'); if (!box || !project) return;
  box.classList.add('d3-patched');
  box.querySelectorAll('.mx2[data-id]').forEach(st => {
    if (st.dataset.id === 'master' || st.querySelector('.d3-jack')) return;
    const tr = trackById(st.dataset.id); if (!tr) return;
    const j = document.createElement('button'); j.className = 'd3-jack' + (tr.type === 'send' ? ' send' : '');
    j.dataset.jack = tr.id; j.style.setProperty('--jc', tr.type === 'send' ? tr.color : '#5b6270');
    j.title = tr.type === 'send' ? tr.name + ': drag a cable here from any channel' : 'Drag a cable from here to a send. Right-click to unplug.';
    j.innerHTML = '<i></i>'; st.appendChild(j);
  });
  let svg = box.querySelector('.d3-cables');
  if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'd3-cables'); box.appendChild(svg); }
  d3DrawCables();
}
function d3JackPos(id) {
  const box = $('mixerStrips'), j = box && box.querySelector('.d3-jack[data-jack="' + id + '"]'); if (!j) return null;
  const br = box.getBoundingClientRect(), r = j.getBoundingClientRect();
  return { x: r.left - br.left + box.scrollLeft + r.width / 2, y: r.top - br.top + box.scrollTop + r.height / 2 };
}
function d3CablePath(a, b, sag) {
  const d = Math.abs(b.x - a.x), drop = sag != null ? sag : Math.min(PATCH_H - 18, 10 + d * 0.06);
  return 'M' + a.x + ' ' + a.y + ' C' + (a.x + (b.x - a.x) * 0.15) + ' ' + (a.y + drop * 1.35) + ' ' + (b.x - (b.x - a.x) * 0.15) + ' ' + (b.y + drop * 1.35) + ' ' + b.x + ' ' + b.y;
}
function d3CableSvg(a, b, color, cls, sag) {
  const p = d3CablePath(a, b, sag);
  return '<g class="' + (cls || '') + '"><path d="' + p + '" stroke="rgba(0,0,0,.55)" stroke-width="7" fill="none" stroke-linecap="round" transform="translate(0,2)"/>' +
    '<path d="' + p + '" stroke="' + color + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
    '<path d="' + p + '" stroke="rgba(255,255,255,.35)" stroke-width="1.3" fill="none" stroke-linecap="round" transform="translate(-0.6,-1.2)"/>' +
    '<rect x="' + (a.x - 4) + '" y="' + (a.y - 2) + '" width="8" height="12" rx="2" fill="#1f232b" stroke="' + color + '" stroke-width="1.5"/>' +
    '<rect x="' + (b.x - 4) + '" y="' + (b.y - 2) + '" width="8" height="12" rx="2" fill="#1f232b" stroke="' + color + '" stroke-width="1.5"/></g>';
}
function d3DrawCables(drag) {
  const box = $('mixerStrips'), svg = box && box.querySelector('.d3-cables'); if (!svg) return;
  const W = box.scrollWidth, H = box.scrollHeight;
  svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  const sends = (project.buses || []).filter(b => b.type === 'send');
  let html = '';
  project.tracks.concat((project.buses || []).filter(b => b.type === 'bus')).forEach(tr => {
    Object.keys(tr.sends || {}).forEach(sid => {
      const s = sends.find(x => x.id === sid); if (!s) return;
      const a = d3JackPos(tr.id), b = d3JackPos(sid); if (!a || !b) return;
      html += d3CableSvg(a, b, s.color || SEND_COLOR, 'd3-cable');
    });
  });
  if (drag) html += d3CableSvg(drag.a, drag.b, drag.color, 'd3-cable live', 8);
  if (!sends.length) { const first = box.querySelector('.d3-jack'); if (first) { const p = d3JackPos(first.dataset.jack); html += '<text x="' + (p.x + 16) + '" y="' + (p.y + 5) + '" class="d3-hint">Add a send channel (+ Send at the top) and drag a cable to it</text>'; } }
  svg.innerHTML = html;
}
function d3WirePatch() {
  const _rm = window.renderMixer;
  window.renderMixer = function () { const r = _rm.apply(this, arguments); requestAnimationFrame(d3Patch); return r; };
  document.addEventListener('pointerdown', ev => {
    const j = ev.target.closest && ev.target.closest('.d3-jack'); if (!j || ev.button !== 0) return;
    const src = trackById(j.dataset.jack); if (!src || src.type === 'send') return;
    ev.preventDefault(); ev.stopPropagation();
    const box = $('mixerStrips'), a = d3JackPos(src.id), sends = (project.buses || []).filter(b => b.type === 'send');
    if (!sends.length) { showToast('Add a send channel first: + Send at the top of the mixer'); return; }
    const mv = e2 => {
      const br = box.getBoundingClientRect(), hit = document.elementFromPoint(e2.clientX, e2.clientY), sj = hit && hit.closest && hit.closest('.d3-jack.send');
      const s = sj && trackById(sj.dataset.jack);
      d3DrawCables({ a, b: s ? d3JackPos(s.id) : { x: e2.clientX - br.left + box.scrollLeft, y: e2.clientY - br.top + box.scrollTop }, color: s ? s.color : '#c9ced8' });
    };
    const up = e2 => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
      const hit = document.elementFromPoint(e2.clientX, e2.clientY), sj = hit && hit.closest && hit.closest('.d3-jack.send'), s = sj && trackById(sj.dataset.jack);
      if (s) { if (src.sends && src.sends[s.id] != null) showToast(src.name + ' already feeds ' + s.name); else { linkSend(src, s.id); showToast(src.name + ' now feeds ' + s.name); } }
      d3DrawCables();
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }, true);
  document.addEventListener('contextmenu', ev => {
    const j = ev.target.closest && ev.target.closest('.d3-jack'); if (!j) return;
    ev.preventDefault(); ev.stopPropagation();
    const tr = trackById(j.dataset.jack); if (!tr) return;
    const items = [];
    if (tr.type === 'send') project.tracks.concat(project.buses || []).filter(t => t.sends && t.sends[tr.id] != null).forEach(t => items.push({ label: 'Unplug ' + t.name, run: () => { unlinkSend(t, tr.id); } }));
    else Object.keys(tr.sends || {}).forEach(sid => { const s = trackById(sid); if (s) items.push({ label: 'Unplug from ' + s.name, run: () => { unlinkSend(tr, sid); } }); });
    if (!items.length) items.push({ label: 'Nothing plugged in here', run: () => {} });
    openCtxMenu(ev.clientX, ev.clientY, items);
  }, true);
  window.addEventListener('resize', () => { if (isPanelOpen('mixerPanel')) d3DrawCables(); });
  document.addEventListener('scroll', ev => { if (ev.target && ev.target.id === 'mixerStrips') d3DrawCables(); }, true);
}

/* ============================================================
   10. PROJECT FEELZ VOCAL PRESETS
   From the Free Vocal Presets V.1 (FL Studio) and the Free Vocal Mixing Plugin Guide.
   Each step is a free plugin; when it is not on this PC an FM Studio effect stands in.
============================================================ */
const VOCAL_PRESETS = [
  { id: 'pf-lead', name: 'Lead Vocal (Project Feelz V.1)', kind: 'insert', steps: [
    { name: 'MAutoPitch', maker: 'MeldaProduction', file: 'MAutoPitch', job: 'Pitch correction', sub: null },
    { name: 'Ozone 11 Equalizer', maker: 'iZotope', file: 'Ozone 11 Equalizer', job: 'EQ', sub: 'eq3' },
    { name: 'MCompressor', maker: 'MeldaProduction', file: 'MCompressor', job: 'Compression', sub: 'comp' },
    { name: 'T-Saturator', maker: 'Techivation', file: 'T-Saturator', job: 'Warmth', sub: 'drive' },
    { name: 'Fresh Air', maker: 'Slate Digital', file: 'Fresh Air', job: 'Air and clarity', sub: null }] },
  { id: 'pf-backup', name: 'Backup Vocals (Project Feelz V.1)', kind: 'insert', steps: [
    { name: 'MAutoPitch', maker: 'MeldaProduction', file: 'MAutoPitch', job: 'Pitch correction', sub: null },
    { name: 'Ozone 11 Equalizer', maker: 'iZotope', file: 'Ozone 11 Equalizer', job: 'EQ', sub: 'eq3' }] },
  { id: 'pf-delay', name: 'Delay Send (Project Feelz V.1)', kind: 'send', color: '#FF9F0A', steps: [
    { name: 'Baby Comeback', maker: 'BABY Audio', file: 'BabyComeback', job: 'Delay', sub: 'tape-delay' },
    { name: 'Ozone 11 Equalizer', maker: 'iZotope', file: 'Ozone 11 Equalizer', job: 'EQ', sub: 'eq3' }] },
  { id: 'pf-reverb', name: 'Reverb Send (Project Feelz V.1)', kind: 'send', color: '#14B8A6', steps: [
    { name: 'Valhalla Supermassive', maker: 'Valhalla DSP', file: 'ValhallaSupermassive', job: 'Big space', sub: 'reverb' },
    { name: 'TAL-Reverb-4', maker: 'TAL Software', file: 'TAL-Reverb-4', job: 'Room', sub: null },
    { name: 'Ozone 11 Equalizer', maker: 'iZotope', file: 'Ozone 11 Equalizer', job: 'EQ', sub: 'eq3' }] },
  { id: 'pf-guide', name: 'Free Vocal Guide chain (Project Feelz)', kind: 'insert', steps: [
    { name: 'MAutoPitch', maker: 'MeldaProduction', file: 'MAutoPitch', job: 'Pitch correction', sub: null },
    { name: 'TDR Nova', maker: 'Tokyo Dawn Records', file: 'TDR Nova', job: 'EQ', sub: 'eq3' },
    { name: 'TDR Kotelnikov', maker: 'Tokyo Dawn Records', file: 'TDR Kotelnikov', job: 'Compression', sub: 'comp' },
    { name: 'Spitfish', maker: 'Digital Fish Phones', file: 'SPITFISH', job: 'De-essing', sub: 'sibilance' },
    { name: 'LoudMax', maker: 'Thomas Mundt', file: 'LoudMax', job: 'Loudness', sub: 'limiter' }] }
];
const nz = s => String(s || '').toLowerCase().replace(/\(x64\)|x64|vst3?|[^a-z0-9]/g, '');
function d3Installed(step) {
  if (typeof HELPER === 'undefined' || !HELPER.up) return null;
  const want = [nz(step.file), nz(step.name)];
  return HELPER.list.find(p => p.format === 'VST3' && want.some(w => w && (nz(p.name) === w || nz(p.path.split(/[\\/]/).pop()) === w || nz(p.name).startsWith(w)))) || null;
}
function d3ChainItems(preset) {
  return preset.steps.map(st => {
    const p = d3Installed(st);
    if (p) { const id = vstIdFor(p.path); FMStudio.getPlugin(id); return { uid: uid('f'), plugin: id, params: { __iid: uid('vi'), __path: p.path }, enabled: true }; }
    if (st.sub && FMStudio.getPlugin(st.sub)) return { uid: uid('f'), plugin: st.sub, params: {}, enabled: true };
    return null;
  }).filter(Boolean);
}
function d3LoadPreset(tr, preset) {
  const items = d3ChainItems(preset);
  if (!items.length) { showToast('Start the FM Studio Helper to use these plugins'); return; }
  commit();
  if (preset.kind === 'send') {
    project.buses = project.buses || [];
    let s = project.buses.find(b => b.type === 'send' && b.preset === preset.id);
    if (!s) {
      s = newTrack({ id: uid('s'), name: preset.name.replace(/ \(.*\)/, '').replace(' Send', ''), type: 'send', group: 'Mix', color: preset.color || SEND_COLOR, sound: null, vol: 0.8, sendRev: 0, sendDel: 0, clips: [] });
      s.num = 'S' + (busesOf('send').length + 1); s.preset = preset.id; s.chain = items; s.fx = true;
      project.buses.push(s); if (live) buildStrip(live.e, s);
    }
    tr.sends = tr.sends || {}; tr.sends[s.id] = 0.3; refreshStrip(tr);
    showToast(tr.name + ' now feeds ' + s.name + '. Turn its send up or down in the mixer.');
  } else {
    tr.chain = tr.chain.concat(items); tr.fx = true; refreshStrip(tr);
    const vst = items.filter(x => String(x.plugin).startsWith('vst:')).length;
    showToast(preset.name + ' on ' + tr.name + ': ' + vst + ' of your plugins' + (items.length - vst ? ', ' + (items.length - vst) + ' FM Studio stand-ins' : ''));
  }
  renderAll(); if (isPanelOpen('mixerPanel')) renderMixer();
  if ($('fxPanel').classList.contains('open')) renderFxPanel();
}
function d3PresetsHtml(tr) {
  const up = typeof HELPER !== 'undefined' && HELPER.up;
  return '<div class="kb-box d3-presets"><div class="kb-h"><b>Project Feelz vocal presets</b></div>' +
    VOCAL_PRESETS.map(v => '<div class="d3-pre"><div class="d3-pre-top"><b>' + esc(v.name) + '</b><button class="action-btn" data-d3pre="' + v.id + '">' + (v.kind === 'send' ? 'Make the send' : 'Load') + '</button></div><div class="d3-chips">' +
      v.steps.map(st => { const p = d3Installed(st); return p ? '<span class="d3-chip ok" title="' + esc(st.job) + ': on this PC">&#10003; ' + esc(st.name) + '</span>' : '<button class="d3-chip get" data-pg="' + esc(st.name) + '" title="' + esc(st.job) + (st.sub ? '. Until you have it, an FM Studio effect stands in.' : '') + ' Get it free on Plugin Gallery">' + esc(st.name) + ' &#8599;</button>'; }).join('') +
    '</div></div>').join('') + (up ? '' : '<p class="fx-note">Start the FM Studio Helper and the plugins you have load straight in.</p>') + '</div>';
}

/* ============================================================
   11. HELPER UPDATES
============================================================ */
const vnum = v => { const p = String(v || '0').split('.').map(x => parseInt(x, 10) || 0); return p[0] * 10000 + (p[1] || 0) * 100 + (p[2] || 0); };
async function d3LatestHelper() {
  if (D3.latest) return D3.latest;
  try { const r = await fetch('helper/version.json', { cache: 'no-store' }); if (r.ok) D3.latest = (await r.json()).version; } catch (e) {}
  return D3.latest;
}
async function d3HelperUpdate() {
  vstWant();
  const t0 = Date.now(); while (!VSTH.up && Date.now() - t0 < 5000) await new Promise(r => setTimeout(r, 200));
  try { await vstCall({ op: 'update' }); showToast('The helper is updating. It restarts by itself in a few seconds.'); }
  catch (e) { showToast('This helper is too old to update itself. Download the new one, close the old one and open the new one.'); const a = document.createElement('a'); a.href = 'helper/FMStudioHelper.exe'; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }
}

/* ============================================================
   12. CHOPPER: each slice can end before the next one starts
   Right-click inside a slice (or switch on End and click) to set where it stops.
   The next slice still starts where it did. Drag the orange end line to move it,
   double-click it to remove it. Auto end stops every slice where its sound dies away.
============================================================ */
const CHOPEND = { on: false, drag: null };
const endKey = a => a.toFixed(4);
function chopEnds() { const s = project.samples[chop.sample]; return s ? (s.sliceEnds = s.sliceEnds || {}) : {}; }
function rawRanges() {
  const pts = [0].concat(chop.slices.filter(s => s > 0.01 && s < chop.buf.duration - 0.01)).concat([chop.buf.duration]);
  const out = []; for (let i = 0; i < pts.length - 1 && out.length < 16; i++) out.push([pts[i], pts[i + 1]]);
  return out;
}
function chopTime(ev) { const cv = $('chWave'), r = cv.getBoundingClientRect(); return clamp((ev.clientX - r.left) / r.width, 0, 1) * chop.buf.duration; }
function chopSetEnd(t) {
  const r = rawRanges().find(([a, b]) => t > a && t < b); if (!r) return;
  commit(); chopEnds()[endKey(r[0])] = +t.toFixed(4); markDirty(); drawChop(); renderChopPads();
}
function chopEndNear(t) {
  const tol = chop.buf.duration / 120, ends = chopEnds();
  return rawRanges().find(([a]) => ends[endKey(a)] != null && Math.abs(ends[endKey(a)] - t) < tol) || null;
}
function chopAutoEnd() {
  if (!chop.buf) return;
  const d = chop.buf.getChannelData(0), sr = chop.buf.sampleRate, win = Math.floor(sr * 0.01);
  commit(); const ends = chopEnds(); let n = 0;
  rawRanges().forEach(([a, b]) => {
    const i0 = Math.floor(a * sr), i1 = Math.floor(b * sr); let peak = 0;
    for (let i = i0; i < i1; i += 4) peak = Math.max(peak, Math.abs(d[i]));
    if (peak < 0.02) return;
    // Walk back from the end until the sound comes back above 6% of this slice's peak.
    let end = i1;
    for (let i = i1 - win; i > i0 + win; i -= win) { let m = 0; for (let j = i; j < i + win; j += 2) m = Math.max(m, Math.abs(d[j])); if (m > peak * 0.06) { end = Math.min(i1, i + win * 3); break; } }
    if ((i1 - end) / sr > 0.04) { ends[endKey(a)] = +(end / sr).toFixed(4); n++; } else delete ends[endKey(a)];
  });
  markDirty(); drawChop(); renderChopPads();
  showToast(n ? n + ' slices now stop where their sound dies away' : 'Every slice already rings to the next one');
}
function wireChopEnds() {
  const _sr = window.sliceRanges;
  window.sliceRanges = function () {
    const r = _sr.apply(this, arguments); if (!chop.buf || !chop.sample) return r;
    const ends = chopEnds();
    return r.map(([a, b]) => { const e = ends[endKey(a)]; return e != null && e > a && e < b ? [a, e] : [a, b]; });
  };
  const _dc = window.drawChop;
  window.drawChop = function () {
    const r = _dc.apply(this, arguments);
    const cv = $('chWave'); if (!cv || !chop.buf) return r;
    const g = cv.getContext('2d'), w = cv.clientWidth, h = cv.clientHeight, ends = chopEnds(), D = chop.buf.duration;
    g.save(); g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    rawRanges().forEach(([a, b]) => {
      const e = ends[endKey(a)]; if (e == null || e <= a || e >= b) return;
      const x = e / D * w, x2 = b / D * w;
      g.fillStyle = 'rgba(5,6,8,0.72)'; g.fillRect(x, 0, x2 - x, h);
      g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
      g.save(); g.beginPath(); g.rect(x, 0, x2 - x, h); g.clip(); for (let k = x - h; k < x2; k += 9) { g.beginPath(); g.moveTo(k, h); g.lineTo(k + h, 0); g.stroke(); } g.restore();
      g.strokeStyle = '#FF9F0A'; g.lineWidth = 2.5; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#FF9F0A'; g.fillRect(x - 7, h - 16, 7, 14); g.fillStyle = '#0b0b0e'; g.font = '800 9px Inter, sans-serif'; g.fillText(']', x - 5.5, h - 5);
    });
    g.restore();
    return r;
  };
  // Buttons next to Clear slices
  const _oc = window.openChopper;
  window.openChopper = function () {
    const r = _oc.apply(this, arguments);
    const clr = $('chClear');
    if (clr && !$('chEndBtn')) {
      clr.insertAdjacentHTML('afterend', '<button class="action-btn' + (CHOPEND.on ? ' active' : '') + '" id="chEndBtn" title="Click inside a slice to set where it stops (or right-click any time). The next slice keeps its start.">] End</button><button class="action-btn" id="chAutoEnd" title="Every slice stops where its sound dies away">Auto end</button>');
      $('chEndBtn').onclick = () => { CHOPEND.on = !CHOPEND.on; $('chEndBtn').classList.toggle('active', CHOPEND.on); showToast(CHOPEND.on ? 'End: click inside a slice to set where it stops' : 'End off: clicks play again'); };
      $('chAutoEnd').onclick = chopAutoEnd;
      const cv = $('chWave'); if (cv) cv.title = 'Drag to highlight. Click to play from there. Right-click inside a slice to set where it stops.';
    }
    return r;
  };
  window.addEventListener('pointerdown', ev => {
    const cv = ev.target; if (!cv || cv.id !== 'chWave' || !chop.buf) return;
    const t = chopTime(ev), near = chopEndNear(t);
    if (near && ev.button === 0) {
      // Drag an end line
      ev.preventDefault(); ev.stopImmediatePropagation(); commit();
      cv.setPointerCapture(ev.pointerId);
      const [a] = near, b = rawRanges().find(x => x[0] === a)[1];
      const mv = e2 => { chopEnds()[endKey(a)] = +clamp(chopTime(e2), a + 0.005, b - 0.002).toFixed(4); drawChop(); };
      const up = () => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); markDirty(); renderChopPads(); };
      cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up);
      return;
    }
    if (ev.button === 2 || (CHOPEND.on && ev.button === 0)) { ev.preventDefault(); ev.stopImmediatePropagation(); chopSetEnd(t); }
  }, true);
  window.addEventListener('contextmenu', ev => { if (ev.target && ev.target.id === 'chWave') ev.preventDefault(); }, true);
  window.addEventListener('dblclick', ev => {
    if (!ev.target || ev.target.id !== 'chWave' || !chop.buf) return;
    const near = chopEndNear(chopTime(ev)); if (!near) return;
    ev.preventDefault(); ev.stopImmediatePropagation(); commit(); delete chopEnds()[endKey(near[0])]; markDirty(); drawChop(); renderChopPads();
  }, true);
  window.addEventListener('mousemove', ev => { if (ev.target && ev.target.id === 'chWave' && chop.buf) ev.target.style.cursor = chopEndNear(chopTime(ev)) ? 'ew-resize' : CHOPEND.on ? 'crosshair' : ''; });
}

/* ============================================================
   13. YOUR PROJECTS STAY YOURS
   - A refresh or update opens the project you were in, not a blank one.
   - Unsaved changes are kept on this computer until they reach the cloud.
   - Two windows on one project never save over each other without asking.
============================================================ */
const PROJ = { stamp: 0, warned: false };
// "Where you left off" belongs to the account, not the computer: two people can use one browser.
const meId = () => (typeof session !== 'undefined' && session && session.user && session.user.id) || null;
const lastCloudKey = () => 'fm-last-cloud:' + (meId() || 'anon');
function lastCloudSet(id) { try { if (id) localStorage.setItem(lastCloudKey(), id); localStorage.removeItem('fm-last-cloud'); } catch (e) {} }
function wireProjectSafety() {
  const _open = window.openCloudProject;
  window.openCloudProject = async function (id) {
    const r = await _open.apply(this, arguments);
    if (state.cloudId === id) {
      lastCloudSet(id); PROJ.warned = false;
      try { const { data } = await fmDb.from('fm_studio_projects').select('updated_at').eq('id', id).single(); PROJ.stamp = data ? new Date(data.updated_at).getTime() : Date.now(); } catch (e) { PROJ.stamp = Date.now(); }
    }
    return r;
  };
  const _save = window.saveToCloud;
  window.saveToCloud = async function (silent) {
    if (state.cloudId && PROJ.stamp && !(typeof TEAM !== 'undefined' && TEAM.role)) {
      try {
        const { data } = await fmDb.from('fm_studio_projects').select('updated_at').eq('id', state.cloudId).single();
        const remote = data ? new Date(data.updated_at).getTime() : 0;
        if (remote > PROJ.stamp + 2000 && !PROJ.force) {
          if (!PROJ.warned) {
            PROJ.warned = true;
            const when = new Date(remote).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            d3Offer(project.title + ' was saved in another window at ' + when + '. Which one do you keep?', [
              ['Keep this one (save over it)', async () => { PROJ.force = true; await _save.call(this, false); PROJ.force = false; PROJ.stamp = Date.now(); PROJ.warned = false; }],
              ['Save this one as a copy', () => { PROJ.warned = false; saveCopy(); }],
              ['Open the newer one', () => { PROJ.warned = false; state.dirty = false; openCloudProject(state.cloudId); }]
            ]);
            clearTimeout(D3.offerT);
          }
          return false;
        }
      } catch (e) {}
    }
    const ok = await _save.apply(this, arguments);
    if (ok) { PROJ.stamp = Date.now(); lastCloudSet(state.cloudId); try { localStorage.removeItem('fm-recover'); } catch (e) {} }
    return ok;
  };
  // Unsaved changes also live on this computer (a closed window keeps them).
  const _stash = window.stashRecovery;
  window.stashRecovery = function () {
    const r = _stash.apply(this, arguments);
    if (state.dirty && project && project.tracks.length) { try { localStorage.setItem('fm-recover', JSON.stringify({ at: Date.now(), uid: meId(), cloudId: state.cloudId, title: project.title, project: JSON.parse(snapshot()) })); } catch (e) {} }
    return r;
  };
  // No project in the address and nothing open: open the one you were last in.
  const _offer = window.offerContinue;
  window.offerContinue = async function () {
    const q = new URLSearchParams(location.search);
    if (!state.access || !state.access.signed_in || state.cloudId || state.dirty || q.get('p') || q.get('team') || q.get('share') || (typeof TEAM !== 'undefined' && (TEAM.role || TEAM.forkCode))) return _offer.apply(this, arguments);
    try {
      const { data } = await fmDb.from('fm_studio_projects').select('id,title,updated_at').eq('user_id', session.user.id).order('updated_at', { ascending: false }).limit(1);
      let id = data && data[0] && data[0].id, title = data && data[0] && data[0].title;
      let last = null; try { last = localStorage.getItem(lastCloudKey()); } catch (e) {}
      if (last && last !== id) { const { data: d2 } = await fmDb.from('fm_studio_projects').select('id,title').eq('id', last).eq('user_id', session.user.id).maybeSingle(); if (d2) { id = d2.id; title = d2.title; } }
      if (!id || state.cloudId || state.dirty) return;
      await openCloudProject(id);
      showToast('Opened ' + title + ', where you left off. Start fresh from Project, New project.');

    } catch (e) { return _offer.apply(this, arguments); }
  };
  // After opening a project: changes kept on this computer that are newer than the cloud copy
  window.d3OfferLocal = async function (id) {
    let rec = null; try { rec = JSON.parse(localStorage.getItem('fm-recover') || 'null'); } catch (e) {}
    if (!rec || rec.cloudId !== id || !rec.project || (rec.uid && rec.uid !== meId())) return;
    if (rec.at <= PROJ.stamp + 2000) { try { localStorage.removeItem('fm-recover'); } catch (e) {} return; }
    const when = new Date(rec.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    d3Offer('This computer has changes to ' + (rec.title || 'this project') + ' from ' + when + ' that never reached the cloud.', [
      ['Bring them back', () => { setProject(rec.project, { cloudId: rec.cloudId }); state.dirty = true; updateSaveState(); loadSampleAudio(); showToast('Your changes are back. Save to keep them.'); }],
      ['Keep the cloud copy', () => { try { localStorage.removeItem('fm-recover'); } catch (e) {} }]
    ]);
    clearTimeout(D3.offerT);
  };
  const _oc2 = window.openCloudProject;
  window.openCloudProject = async function (id) { const r = await _oc2.apply(this, arguments); if (state.cloudId === id && !state.dirty) d3OfferLocal(id); return r; };
  const _new = window.newProject;
  window.newProject = function () { const r = _new.apply(this, arguments); if (!state.cloudId) { PROJ.stamp = 0; try { localStorage.removeItem(lastCloudKey()); } catch (e) {} } return r; };
}

/* ============================================================
   14. SMALL THINGS FOUND ON THE LIVE SITE
============================================================ */
function wireLiveFixes() {
  // Names that carry their number ("Kick 01") follow the number when tracks move.
  const _ren = window.renumber;
  window.renumber = function () {
    const before = project.tracks.map(t => t.num);
    const r = _ren.apply(this, arguments);
    project.tracks.forEach((t, i) => { const old = before[i]; if (old && old !== t.num && t.name.endsWith(' ' + old)) t.name = t.name.slice(0, -old.length) + t.num; });
    return r;
  };
  // The plugin list comes in as soon as the helper answers, and refreshes while it reads your plugins.
  if (typeof HELPER !== 'undefined') {
    const _get = window.helperGet;
    window.helperGet = async function (path) {
      if (!String(path).startsWith('/plugins')) return _get.apply(this, arguments);
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
      try { const r = await fetch(HELPER.url + path, { signal: ctl.signal, cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); }
    };
    const _probe = window.helperProbe;
    window.helperProbe = async function () {
      const up = await _probe.apply(this, arguments);
      if (up && !HELPER.list.length && !HELPER.scanning) { HELPER.scanning = true; helperScan().finally(() => { HELPER.scanning = false; if (typeof renderSamples === 'function') renderSamples(); }); }
      return up;
    };
    let n = 0; const t = setInterval(() => { if (HELPER.up) { helperScan(); if (++n > 20) clearInterval(t); } }, 45000);
    if (HELPER.up && !HELPER.list.length) helperScan();
  }
}

/* ============================================================
   15. JAM, FASTER AND SAFER
   - Only what changed travels (one track, the order, the song settings),
     not the whole project every time.
   - Each part keeps a stamp (who and when), so every producer ends up with
     the same beat even when two people change things at the same moment.
   - An incoming change touches only what it changed: a step or a note never
     rebuilds the mixer; only a new plugin or instrument rebuilds that channel.
   - Play starts at the same moment for everyone: each producer measures the
     delay to the host and starts on the host's clock.
============================================================ */
const JAM2 = { clock: 0, ver: {}, last: {}, renderT: 0, off: 0, rtt: 1e9, lead: 160, pingT: 0 };
const jcmp = (a, b) => (a[0] - b[0]) || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
function jamParts() {
  const parts = {};
  project.tracks.forEach(t => {
    // Steps travel one cell at a time, so two producers clicking the same drum never undo each other.
    const st = t.steps; t.steps = undefined;
    parts['t:' + t.id] = JSON.stringify(t);
    t.steps = st;
    for (let k = 0; k < st.length; k++) if (st[k]) parts['c:' + t.id + ':' + k] = JSON.stringify(st[k]);
  });
  parts.order = JSON.stringify(project.tracks.map(t => t.id));
  const top = Object.assign({}, project); delete top.tracks; delete top.samples;
  parts.top = JSON.stringify(top);
  parts.samples = JSON.stringify(project.samples || {});
  return parts;
}
function stripSig(t) {
  return JSON.stringify([t.type, t.instrument, t.sound, t.sample, t.sliceStart, t.sliceEnd, t.rate, t.mono, t.off, t.frozen, t.out, t.duck,
    Object.keys(t.sends || {}).sort(), (t.chain || []).map(c => [c.uid, c.plugin, c.enabled !== false]),
    Object.keys(t.instParams || {}).filter(k => k.startsWith('__') || typeof t.instParams[k] === 'string').map(k => [k, t.instParams[k]])]);
}
function jamApplyTrack(old, obj) {
  const sigChanged = !old || stripSig(old) !== stripSig(obj);
  if (!old) { project.tracks.push(obj); if (live) buildStrip(live.e, obj); return; }
  const prev = JSON.parse(JSON.stringify(old));
  Object.keys(old).forEach(k => { if (!(k in obj)) delete old[k]; });
  Object.assign(old, obj);
  if (!live) return;
  if (sigChanged) { refreshStrip(old); return; }
  const e = live.e, s = e.strips[old.id]; if (!s) return;
  if (prev.vol !== old.vol || prev.pan !== old.pan || prev.muted !== old.muted || prev.solo !== old.solo || prev.sendRev !== old.sendRev || prev.sendDel !== old.sendDel) applyMixAll();
  ['feel', 'crush', 'sat'].forEach(k => { if ((prev[k] || 0) !== (old[k] || 0)) setStripColour(s, k, old[k] || 0); });
  Object.keys(old.sends || {}).forEach(id => { if (prev.sends && prev.sends[id] !== old.sends[id] && s.sendGains && s.sendGains[id]) s.sendGains[id].gain.setTargetAtTime(old.sends[id], e.ctx.currentTime, 0.02); });
  // Knob moves on effects and instruments go straight to the running plugin.
  (old.chain || []).forEach(it => {
    const was = (prev.chain || []).find(x => x.uid === it.uid); if (!was) return;
    const hit = s.insts && s.insts.find(x => x.item && x.item.uid === it.uid); if (!hit || !hit.inst.set) return;
    Object.keys(it.params || {}).forEach(k => { if (!k.startsWith('__') && was.params[k] !== it.params[k]) hit.inst.set(k, it.params[k]); });
    hit.item.params = it.params;
  });
  if (s.instr && s.instr.set && old.instParams) Object.keys(old.instParams).forEach(k => { if (!k.startsWith('__') && prev.instParams && prev.instParams[k] !== old.instParams[k]) s.instr.set(k, old.instParams[k]); });
}
function jamRenderSoon() {
  if (JAM2.renderT) return;
  JAM2.renderT = setTimeout(() => { JAM2.renderT = 0; renderAll(); }, 150);
}
function wireJam2() {
  if (typeof JAM === 'undefined') return;
  // Clock and delay to the host, measured over the jam's own channel
  const _channel = fmDb && fmDb.channel ? fmDb.channel.bind(fmDb) : null;
  if (fmDb) fmDb.channel = function (name) {
    const ch = (JAM2.chanBase || _channel).apply(this, arguments);
    if (String(name).startsWith('fm-jam-')) {
      JAM2.clock = 0; JAM2.ver = {}; JAM2.last = {}; JAM2.off = 0; JAM2.rtt = 1e9;
      ch.on('broadcast', { event: 'tping' }, ({ payload }) => { if (JAM.host && payload && payload.from !== JAM.me) ch.send({ type: 'broadcast', event: 'tpong', payload: { to: payload.from, t0: payload.t0, th: Date.now() } }); });
      ch.on('broadcast', { event: 'tpong' }, ({ payload }) => {
        if (!payload || payload.to !== JAM.me) return;
        const now = Date.now(), rtt = now - payload.t0;
        if (rtt < JAM2.rtt * 1.5) { if (rtt < JAM2.rtt) JAM2.rtt = rtt; JAM2.off = payload.th + rtt / 2 - now; }
      });
    }
    return ch;
  };
  const ping = () => { if (JAM.ch && !JAM.host) JAM.ch.send({ type: 'broadcast', event: 'tping', payload: { from: JAM.me, t0: Date.now() } }); };
  setInterval(() => { if (JAM.ch && !JAM.host) { ping(); setTimeout(ping, 300); setTimeout(ping, 600); } }, 15000);
  const _start = window.startJam;
  window.startJam = async function () { const r = await _start.apply(this, arguments); [800, 1100, 1400, 1700, 2000].forEach(t => setTimeout(ping, t)); return r; };

  // Sending: only the parts that changed
  window.sendProject = function (now) {
    if (!JAM.ch || JAM.applying) return;
    clearTimeout(JAM.sendT);
    JAM.sendT = setTimeout(() => {
      const parts = jamParts(), out = {}, stamps = {}, removed = [];
      let bumped = null;
      Object.keys(parts).forEach(k => {
        if (parts[k] !== JAM2.last[k]) { bumped = bumped || [++JAM2.clock, JAM.me]; JAM2.ver[k] = bumped; out[k] = parts[k]; stamps[k] = bumped; }
        else if (now) { out[k] = parts[k]; stamps[k] = JAM2.ver[k] || [0, JAM.me]; }
      });
      Object.keys(JAM2.last).forEach(k => { if (!(k in parts)) { bumped = bumped || [++JAM2.clock, JAM.me]; JAM2.ver[k] = bumped; removed.push(k); } });
      JAM2.last = parts;
      if (!Object.keys(out).length && !removed.length) return;
      JAM.rev++;
      JAM.ch.send({ type: 'broadcast', event: 'project', payload: { from: JAM.me, v: 2, rev: JAM.rev, parts: out, stamps, removed, rstamp: bumped, full: !!now } });
      jamShareAudio();
    }, now ? 0 : 90);
  };
  // Receiving: apply each part only if it is newer than what we have
  const _apply = window.applyRemoteProject;
  window.applyRemoteProject = function (msg) {
    if (!msg || msg.from === JAM.me) return;
    if (msg.v !== 2) return _apply.apply(this, arguments);
    JAM.applying = true;
    try {
      let order = null, rebuildAll = false, header = false, samples = false; const pendingCells = [];
      const newer = (k, st) => { if (!st) return false; JAM2.clock = Math.max(JAM2.clock, st[0]); const cur = JAM2.ver[k]; if (cur && jcmp(st, cur) <= 0) return false; JAM2.ver[k] = st; return true; };
      Object.keys(msg.parts || {}).forEach(k => {
        if (!newer(k, msg.stamps[k])) return;
        const v = msg.parts[k]; JAM2.last[k] = v;
        if (k.startsWith('t:')) { const obj = JSON.parse(v), old = project.tracks.find(t => t.id === obj.id); obj.steps = old ? old.steps : mkSteps([]); jamApplyTrack(old, obj); }
        else if (k.startsWith('c:')) { const [, id, ks] = k.split(':'), t = project.tracks.find(x => x.id === id); if (t) t.steps[+ks] = JSON.parse(v); else pendingCells.push([id, +ks, JSON.parse(v)]); }
        else if (k === 'order') order = JSON.parse(v);
        else if (k === 'top') {
          const top = JSON.parse(v), was = JSON.stringify([project.buses, project.masterChain]);
          const bpm = project.bpm;
          Object.keys(project).forEach(x => { if (x !== 'tracks' && x !== 'samples' && !(x in top)) delete project[x]; });
          Object.assign(project, top);
          if (JSON.stringify([project.buses, project.masterChain]) !== was) rebuildAll = true;
          else if (live) applyMaster(live.e);
          if (bpm !== project.bpm) header = true;
        }
        else if (k === 'samples') { Object.assign(project.samples, JSON.parse(v)); samples = true; }
      });
      (msg.removed || []).forEach(k => {
        if (!newer(k, msg.rstamp)) return; delete JAM2.last[k];
        if (k.startsWith('c:')) { const [, id, ks] = k.split(':'), t = project.tracks.find(x => x.id === id); if (t) t.steps[+ks] = 0; return; }
        if (k.startsWith('t:')) { const id = k.slice(2), i = project.tracks.findIndex(t => t.id === id); if (i >= 0) { project.tracks.splice(i, 1); if (live && live.e.strips[id]) { disposeStrip(live.e.strips[id]); delete live.e.strips[id]; } } }
      });
      // A full copy from the host also drops anything here that never came from the jam.
      if (msg.full) project.tracks.forEach(t => t.steps.forEach((v, k) => { const key = 'c:' + t.id + ':' + k; if (v && !JAM2.ver[key] && !msg.parts[key]) t.steps[k] = 0; }));
      if (msg.full) project.tracks.filter(t => !JAM2.ver['t:' + t.id] && !msg.parts['t:' + t.id]).forEach(t => { project.tracks.splice(project.tracks.indexOf(t), 1); if (live && live.e.strips[t.id]) { disposeStrip(live.e.strips[t.id]); delete live.e.strips[t.id]; } });
      pendingCells.forEach(([id, k, v]) => { const t = project.tracks.find(x => x.id === id); if (t) t.steps[k] = v; });
      if (order) { const pos = new Map(order.map((id, i) => [id, i])); project.tracks.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e6) - (pos.has(b.id) ? pos.get(b.id) : 1e6)); }
      if (rebuildAll) rebuildAllStrips();
      if (header) syncHeaderFromProject();
      if (samples && typeof loadSampleAudio === 'function') loadSampleAudio();
      jamRenderSoon();
    } finally { JAM.applying = false; }
  };
  // Play on the host's clock
  const _st = window.startTransport;
  window.startTransport = function (mode) {
    if (JAM.ch && JAM.host && !JAM2.going) {
      const at = Date.now() + JAM2.lead;
      JAM.ch.send({ type: 'broadcast', event: 'transport', payload: { playing: true, mode, bar: state.cursorBar, at } });
      JAM2.going = true;
      setTimeout(() => { const h = JAM.host; JAM.host = false; try { _st.call(this, mode); } finally { JAM.host = h; JAM2.going = false; } }, Math.max(0, at - Date.now()));
      return;
    }
    return _st.apply(this, arguments);
  };
  const _art = window.applyRemoteTransport;
  window.applyRemoteTransport = function (t) {
    if (!t || JAM.host || !t.playing || !t.at) return _art.apply(this, arguments);
    const wait = t.at - (Date.now() + JAM2.off);
    setTimeout(() => { state.cursorBar = t.bar || 0; window.startTransport(t.mode || 'song'); }, Math.max(0, wait));
  };
}

/* ============================================================
   16. SPEED: lighter playlist drawing, tighter plugin delay
   - Pattern and note previews on clips are one shape each instead of one
     element per hit, and the same clip is drawn once and reused.
   - The delay to your own plugins tightens again by itself after a quiet spell.
============================================================ */
const CLIPCACHE = new Map();
function patPathHtml(html) {
  // <rect x="a" y="2" width="0.76" height="16" rx="0.3"/> ... becomes one path
  return html.replace(/<g class="pl-pat-beats">([\s\S]*?)<\/g><g class="pl-pat-hits">([\s\S]*?)<\/g>/, (m, beats, hits) => {
    const bx = [...beats.matchAll(/x="([\d.]+)"/g)].map(x => 'M' + x[1] + ' 0h0.06v20h-0.06z').join('');
    const hx = [...hits.matchAll(/x="([\d.]+)"/g)].map(x => 'M' + x[1] + ' 2h0.76v16h-0.76z').join('');
    return '<g class="pl-pat-beats"><path d="' + bx + '" fill="rgba(255,255,255,0.12)"/></g><g class="pl-pat-hits"><path d="' + hx + '" style="fill:var(--trk-color,var(--fm-lime))"/></g>';
  });
}
function notesPathHtml(html) {
  return html.replace(/<div class="notes-mini">([\s\S]*?)<\/div>/, (m, inner) => {
    const d = [...inner.matchAll(/left:([\d.e-]+)%;width:([\d.e-]+)%;top:([\d.e-]+)%/g)].map(x => 'M' + (+x[1]).toFixed(2) + ' ' + (+x[3]).toFixed(2) + 'h' + (+x[2]).toFixed(2) + 'v2.4h-' + (+x[2]).toFixed(2) + 'z').join('');
    return '<svg class="notes-mini" viewBox="0 0 100 102.4" preserveAspectRatio="none" aria-hidden="true" style="width:100%;flex:1"><path d="' + d + '" style="fill:var(--trk-color)"/></svg>';
  });
}
function wireSpeed() {
  const _clip = window.clipHtml;
  window.clipHtml = function (tr, c, ci, highlight) {
    if (c.kind === 'audio') return _clip.apply(this, arguments);
    const key = tr.id + '|' + ci + '|' + c.start + '|' + c.len + '|' + (c.offset || 0) + '|' + (c.pat == null ? '' : c.pat) + '|' + BAR_W + '|' + !!highlight + '|' + tr.name + '|' + project.patBars + '|' + project.beats +
      '|' + (state.selClip && state.selClip.trackId === tr.id && state.selClip.index === ci) + '|' + (state.sel ? state.sel.keys.join(',') : '') + '|' + project.pat + '|' + (project.patterns ? project.patterns.length : 0) +
      '|' + (tr.type === 'synth' ? JSON.stringify(c.pat >= 0 && typeof patContent === 'function' ? patContent(tr, c.pat).notes : tr.notes) : (c.pat >= 0 && typeof patContent === 'function' ? patContent(tr, c.pat).steps : tr.steps).slice(0, patSteps()).map(x => x ? 1 : 0).join(''));
    const hit = CLIPCACHE.get(key); if (hit) return hit;
    let html = _clip.apply(this, arguments);
    html = tr.type === 'synth' ? notesPathHtml(html) : patPathHtml(html);
    if (CLIPCACHE.size > 4000) CLIPCACHE.clear();
    CLIPCACHE.set(key, html);
    return html;
  };
  // Plugin delay: after 20 quiet seconds without a late block, and only while stopped, step back down.
  if (typeof VSTH !== 'undefined') setInterval(() => {
    if (state.isPlaying || !VSTH.up || VSTH.latency <= 512 || Date.now() - (VSTH.lateAt || 0) < 20000) return;
    VSTH.latency = Math.max(512, VSTH.latency - VSTH.block);
    VSTH.slots.forEach(x => x.node && x.node.port.postMessage({ type: 'latency', latency: VSTH.latency }));
  }, 5000);
}

/* ============================================================
   WIRING
============================================================ */
function wireDaw3() {
  try { wireDockResize(); } catch (e) { console.warn('[dock resize]', e); }
  try { wireFxSlots(); } catch (e) { console.warn('[fx slots]', e); }
  try { wirePdc(); } catch (e) { console.warn('[pdc]', e); }
  try { wireSteadyScreen(); } catch (e) { console.warn('[steady]', e); }
  try { wireFolderGroups(); } catch (e) { console.warn('[folders]', e); }
  try { wirePreCount(); } catch (e) { console.warn('[precount]', e); }
  try { wireChannelPresets(); } catch (e) { console.warn('[channel presets]', e); }
  try { wireLiveProject(); } catch (e) { console.warn('[live project]', e); }
  try { wireMobilePolish(); } catch (e) { console.warn('[mobile polish]', e); }
  try { wireMyTemplates(); } catch (e) { console.warn('[my templates]', e); }
  try { wireThemes(); } catch (e) { console.warn('[themes]', e); }
  try { wireLockedFiles(); } catch (e) { console.warn('[locked files]', e); }
  try { if (typeof wireTune === 'function') wireTune(); } catch (e) { console.warn('[tune]', e); }
  const css = document.createElement('style');
  css.textContent =
    '.d3-ctx{display:flex;align-items:center;gap:6px;padding:4px 10px;min-height:30px;border-top:1px solid var(--border);background:linear-gradient(180deg,var(--bg-surface),var(--bg-panel));overflow-x:auto;scrollbar-width:none;white-space:nowrap}.d3-ctx:empty{display:none}' +
    '.d3-who{display:inline-flex;align-items:center;gap:6px;font:800 10px Inter,sans-serif;letter-spacing:.06em;color:#dfe3ea;margin-right:4px}.d3-who i{width:8px;height:8px;border-radius:2px;background:var(--c)}' +
    '.d3-tb{flex:0 0 auto;background:var(--bg-app,#0b0d11);border:1px solid var(--border);color:#d6dae2;border-radius:7px;padding:3px 9px;font:600 11px Inter,sans-serif;cursor:pointer}.d3-tb:hover{border-color:var(--fm-lime);color:#fff}.d3-tb.on{background:var(--fm-lime);color:#0b0d11;border-color:var(--fm-lime)}' +
    '.d3-write.on{background:#ef4444;border-color:#ef4444;color:#fff;animation:d3pulse 1.2s infinite}@keyframes d3pulse{50%{box-shadow:0 0 0 4px rgba(239,68,68,.25)}}.d3-sep{flex:0 0 1px;height:18px;background:var(--border);margin:0 4px}' +
    '.d3-flash{outline:2px solid var(--fm-lime);outline-offset:2px}.d3-shape{margin-right:4px}' +
    '.d3-find{position:fixed;inset:0;z-index:9600;background:rgba(0,0,0,.45);display:flex;justify-content:center;align-items:flex-start;padding-top:12vh}.d3-find-box{width:min(560px,94vw);background:var(--bg-elevated,#16161b);border:1px solid var(--fm-lime);border-radius:14px;box-shadow:0 24px 64px rgba(0,0,0,.7);overflow:hidden}' +
    '.d3-find-box input{width:100%;height:48px;border:0;border-bottom:1px solid var(--border);background:transparent;color:#fff;font:600 16px Inter,sans-serif;padding:0 16px;outline:none}.d3-find-list{max-height:50vh;overflow:auto;padding:6px}' +
    '.d3-find-row{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;text-align:left;background:none;border:0;color:#e6e9ef;padding:8px 10px;border-radius:8px;cursor:pointer;font-size:13px}.d3-find-row small{opacity:.55;font-size:11px;white-space:nowrap}.d3-find-row.on,.d3-find-row:hover{background:rgba(167,139,250,.18)}' +
    '.d3-find-foot{padding:6px 14px;font-size:10px;opacity:.5;border-top:1px solid var(--border)}' +
    '.d3-offer{position:fixed;right:16px;bottom:56px;z-index:9400;display:flex;align-items:center;gap:8px;max-width:min(620px,94vw);flex-wrap:wrap;padding:10px 12px;border-radius:12px;background:var(--bg-elevated,#16161b);border:1px solid var(--fm-lime);box-shadow:0 16px 40px rgba(0,0,0,.6);font-size:12px;color:#e6e9ef}.d3-offer>span{flex:1 1 220px}.d3-x{background:none;border:0;color:#999;cursor:pointer}' +
    '#mixerStrips.d3-patched{position:relative}#mixerStrips.d3-patched .mx2:not(.master){padding-bottom:' + PATCH_H + 'px;position:relative}#mixerStrips.d3-patched .mx2.master{padding-bottom:' + PATCH_H + 'px}' +
    '#mixerStrips.d3-patched::after{content:"";position:absolute;left:0;bottom:0;height:' + (PATCH_H - 6) + 'px;width:var(--pw,100%);pointer-events:none}' +
    '.d3-jack{position:absolute;left:50%;bottom:' + (PATCH_H - 30) + 'px;transform:translateX(-50%);width:22px;height:22px;border-radius:50%;border:2px solid var(--jc);background:radial-gradient(circle at 50% 45%,#000 0 34%,#2a2f38 36% 100%);cursor:grab;padding:0;z-index:3;box-shadow:0 2px 6px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.15)}' +
    '.d3-jack.send{width:26px;height:26px;bottom:' + (PATCH_H - 32) + 'px;box-shadow:0 0 10px var(--jc)}.d3-jack i{display:none}' +
    '.mx2::before{content:"";position:absolute;left:4px;right:4px;bottom:6px;height:' + (PATCH_H - 14) + 'px;border-radius:8px;background:repeating-linear-gradient(90deg,#14171d 0 6px,#171b22 6px 12px);border:1px solid #23272f;pointer-events:none}' +
    '.d3-cables{position:absolute;left:0;top:0;pointer-events:none;z-index:4;overflow:visible}.d3-cables .live{opacity:.9}.d3-hint{fill:#8a8f99;font:600 11px Inter,sans-serif}' +
    '.d3-presets .d3-pre{padding:8px 0;border-top:1px solid var(--border-subtle,#222)}.d3-pre-top{display:flex;justify-content:space-between;align-items:center;gap:8px}.d3-pre-top b{font-size:12px}.d3-pre-top .action-btn{padding:3px 10px;font-size:11px}' +
    '.d3-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.d3-chip{font:600 10px Inter,sans-serif;padding:3px 7px;border-radius:999px;border:1px solid var(--border);background:none;color:#cfd3db}.d3-chip.ok{border-color:#A78BFA;color:#c8e06a}.d3-chip.get{cursor:pointer;border-style:dashed}.d3-chip.get:hover{border-color:#3B82F6;color:#93C5FD}' +
    '.d3-vauto{margin-top:12px}.d3-vauto select{max-width:260px;margin-left:6px}' +
    '.d3-upd{display:flex;align-items:center;gap:10px;padding:10px 12px;margin:8px 0;border-radius:10px;border:1px solid #3B82F6;background:#3B82F61a;font-size:12px}.d3-upd b{color:#93C5FD}.d3-upd span{flex:1}' +
    '.topbar:has(.drop-menu.open),.topbar:has(.sub-wrap.open),.topbar:has(#extrasPop:not([hidden])){z-index:70}' +
    '@media (max-width:820px){#mixerStrips.d3-patched .mx2,#mixerStrips.d3-patched .mx2.master{padding-bottom:8px}.d3-jack,.d3-cables,.mx2::before{display:none !important}.d3-ctx .d3-who{display:none}.d3-offer{left:8px;right:8px;bottom:70px}}';
  document.head.appendChild(css);

  // Tools strip, under the playlist
  const zb = $('zoomBar');
  if (zb && !$('d3Ctx')) { const c = document.createElement('div'); c.id = 'd3Ctx'; c.className = 'd3-ctx'; zb.parentNode.insertBefore(c, zb); c.addEventListener('click', ev => { const b = ev.target.closest('[data-t]'); if (b) d3ToolClick(b.dataset.t, b); else if (ev.target.closest('#d3Write')) { d3SetWrite(!D3.write); d3Tools(); } }); }
  const _rpl = window.renderPlaylist;
  window.renderPlaylist = function () { const r = _rpl.apply(this, arguments); decorateLanes(); d3Tools(); d3CheckNew(); return r; };

  // Write automation
  document.addEventListener('pointerdown', ev => {
    if (!D3.write || !state.isPlaying || state.mode !== 'song' || ev.button !== 0) return;
    const el = ev.target.closest && ev.target.closest('[data-auto]'); if (el) d3StartWrite(el);
  }, true);
  // Lane menu: right-click empty lane space
  document.addEventListener('contextmenu', ev => {
    const area = ev.target.closest && ev.target.closest('.auto-lane'); if (!area || ev.target.closest('.lane-pt')) return;
    const row = area.closest('.auto-row'); if (!row) return;
    ev.preventDefault(); ev.stopPropagation();
    const r = area.getBoundingClientRect();
    d3LaneMenu(row, ev.clientX, ev.clientY, clamp((ev.clientX - r.left) / BAR_W, 0, TOTAL_BARS));
  }, true);

  d3WireVstParams();
  d3WireSmartDrop();
  d3WireMemory();
  d3WirePatch();
  wireChopEnds();
  wireProjectSafety();
  wireLiveFixes();
  wireJam2();
  wireSpeed();

  // Quick find
  window.addEventListener('keydown', ev => {
    if (ev.key !== 'Tab' || ev.ctrlKey || ev.altKey || ev.metaKey || typingTarget(ev.target) || document.querySelector('.modal-backdrop.open')) return;
    ev.preventDefault(); ev.stopPropagation(); d3Find();
  }, true);

  // Vocal presets in the FX chain (audio and voice tracks first, every track can use them)
  const _rfx = window.renderFxPanel;
  window.renderFxPanel = function () {
    const r = _rfx.apply(this, arguments);
    const tr = trackById(state.fxTrack), body = $('fxpBody'); if (!tr || !body) return r;
    const html = d3PresetsHtml(tr), kb = body.querySelector('.kb-box');
    if (tr.type === 'audio' || tr.group === 'Voice') { if (kb) kb.insertAdjacentHTML('beforebegin', html); else body.insertAdjacentHTML('beforeend', html); }
    else body.insertAdjacentHTML('beforeend', html);
    return r;
  };
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-d3pre]'); if (!b) return;
    const tr = trackById(state.fxTrack) || trackById(state.selected), v = VOCAL_PRESETS.find(x => x.id === b.dataset.d3pre);
    if (tr && v) d3LoadPreset(tr, v);
  });

  // Helper: show when a newer one is out, update with one click
  const _ohp = window.openHelperPanel;
  window.openHelperPanel = async function () {
    const r = await _ohp.apply(this, arguments);
    const latest = await d3LatestHelper(), m = $('helperModal');
    if (HELPER.up && latest && vnum(HELPER.ver) < vnum(latest) && m && !m.querySelector('.d3-upd')) {
      const on = m.querySelector('.helper-on');
      if (on) { on.insertAdjacentHTML('afterend', '<div class="d3-upd"><span>Helper <b>' + esc(latest) + '</b> is out (you have ' + esc(HELPER.ver) + ').</span><button class="action-btn primary" id="d3UpdBtn">Update now</button></div>'); $('d3UpdBtn').onclick = () => { m.classList.remove('open'); d3HelperUpdate(); }; }
    }
    return r;
  };
  // A one-time note when the helper you run is older than the newest
  setTimeout(async () => {
    if (typeof HELPER === 'undefined' || !HELPER.up) return;
    const latest = await d3LatestHelper();
    if (latest && vnum(HELPER.ver) < vnum(latest)) d3Offer('FM Studio Helper ' + latest + ' is out.', [['Update now', d3HelperUpdate], ['Later', () => {}]]);
  }, 6000);

  if (project) { project.tracks.forEach(t => D3.seen.add(t.id)); D3.boot = project; d3Tools(); }
}

// ── Dock resize: every panel, visible grip, drag from the tab bar ──────
function d3DockResize(el, ev) {
  if (isMobile()) return;
  ev.preventDefault(); document.body.classList.add('resizing');
  const sy = ev.clientY, h0 = el.getBoundingClientRect().height, tab = currentDock();
  const mv = e2 => { setLayoutVar('--dock-h', clamp(h0 + (sy - e2.clientY), 180, window.innerHeight - 140)); if (tab && tab.id === 'roll') renderPianoRoll(); if (tab && tab.id === 'chop' && typeof drawChop === 'function' && chop.buf) drawChop(); };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); try { localStorage.setItem('fm-dock-h', String(Math.round(el.getBoundingClientRect().height))); } catch (e) {} if (typeof drawWaves === 'function') drawWaves(); if (tab && tab.id === 'audio' && typeof renderAudioPanel === 'function') renderAudioPanel(); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function wireDockResize() {
  const css = document.createElement('style');
  css.textContent = '.dock-rz{height:12px;top:-6px}.dock-rz::after{content:"";position:absolute;left:50%;top:4px;width:44px;height:4px;margin-left:-22px;border-radius:3px;background:rgba(167,139,250,.45)}.dock-rz:hover::after{background:#A78BFA}' +
    '.dock-tabs{cursor:ns-resize}.dock-tabs .dock-tab{cursor:pointer}.float-panel.dock .fp-head,#channelRackPanel .fp-head,#rollPanel .fp-head,#audioPanel .fp-head,#padsPanel .fp-head,#chopPanel .fp-head,#mixerPanel .fp-head{cursor:ns-resize}';
  document.head.appendChild(css);
  const addHandles = () => DOCK_TABS.forEach(t => {
    const el = $(t.el); if (!el || el.querySelector(':scope > .dock-rz')) return;
    const h = document.createElement('div'); h.className = 'dock-rz'; h.title = 'Drag to make the panel taller or shorter'; el.appendChild(h);
    h.addEventListener('pointerdown', ev => d3DockResize(el, ev));
  });
  addHandles(); setTimeout(addHandles, 1500);
  // Empty space on the tab bar (or the panel's title row) drags too.
  document.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    const bar = ev.target.closest('.dock-tabs, .ttl, .fp-head'); if (!bar) return;
    if (ev.target.closest('button, input, select, textarea, a, [data-act], [contenteditable]')) return;
    const t = DOCK_TABS.find(x => { const el = $(x.el); return el && el.contains(bar); }); if (!t) return;
    d3DockResize($(t.el), ev);
  }, true);
}

// ── Mixer effect slots: replace, drag to reorder, drag to another channel to copy ──
const FXS = { drag: null };
function fxsCopyItem(it, done) {
  const copy = JSON.parse(JSON.stringify(it)); copy.uid = uid('f');
  const vst = String(it.plugin).startsWith('vst:');
  if (vst) copy.params.__iid = uid('vi');
  if (!vst || typeof VSTH === 'undefined' || !VSTH.up) return done(copy);
  // Take the original's current settings, not the last 8 second snapshot.
  const src = [...VSTH.slots.values()].find(x => x.params && x.params.__iid === it.params.__iid && x.slot);
  if (!src) return done(copy);
  vstCall({ op: 'getState', slot: src.slot }).then(r => { if (r && r.state) copy.params.__state = r.state; done(copy); }).catch(() => done(copy));
}
function fxsAfter(trs) {
  trs.forEach(t => { t.fx = t.chain.length > 0; refreshStrip(t); });
  renderMixer(); renderPlaylist(); markDirty();
  if (typeof isOpenFx === 'function' && isOpenFx()) renderFxPanel();
}
function fxsMove(tr, from, to) {
  if (from === to || from < 0 || to < 0 || from >= tr.chain.length) return;
  commit(); const [it] = tr.chain.splice(from, 1); tr.chain.splice(Math.min(to, tr.chain.length), 0, it); fxsAfter([tr]);
}
function fxsCopyTo(srcTr, i, dstTr, at) {
  const it = srcTr.chain[i]; if (!it || !dstTr || dstTr === srcTr) return;
  fxsCopyItem(it, copy => {
    commit(); dstTr.chain.splice(at == null ? dstTr.chain.length : at, 0, copy); fxsAfter([dstTr]);
    const def = FMStudio.getPlugin(it.plugin); showToast('Copied ' + (def ? def.name : 'the effect') + ' to TRK ' + dstTr.num + ' with its settings');
  });
}
function fxsReplace(tr, i, anchor) {
  const before = tr.chain.length, old = tr.chain[i];
  openEffectPicker(tr, anchor);
  const pk = $('d2Picker'); if (!pk) return;
  const ob = new MutationObserver(() => {
    if (document.body.contains(pk)) return; ob.disconnect();
    const swap = () => {
      if (tr.chain.length !== before + 1 || tr.chain[i] !== old) return false;
      const fresh = tr.chain.pop(); tr.chain.splice(i, 1, fresh);
      if (typeof faceState !== 'undefined' && faceState.target && faceState.target.trackId === tr.id) faceState.target.index = i;
      fxsAfter([tr]);
      if (document.querySelector('#facePanel.open') && !String(fresh.plugin).startsWith('vst:')) openFace({ kind: 'fx', trackId: tr.id, index: i });
      return true;
    };
    if (!swap()) setTimeout(swap, 0);
  });
  ob.observe(document.body, { childList: true });
}
function fxsMenu(tr, i, x, y, anchor) {
  const it = tr.chain[i]; if (!it) return;
  const others = project.tracks.concat(project.buses || []).filter(t => t !== tr && t.type !== 'master');
  openCtxMenu(x, y, [
    { label: 'Replace with...', run: () => fxsReplace(tr, i, anchor) },
    { label: 'Open', run: () => anchor.querySelector('[data-open]') ? anchor.querySelector('[data-open]').click() : openFace({ kind: 'fx', trackId: tr.id, index: i }) },
    { label: it.enabled === false ? 'Turn on' : 'Bypass', run: () => { commit(); it.enabled = it.enabled === false; fxsAfter([tr]); } },
    { label: 'Move up', run: () => fxsMove(tr, i, i - 1) },
    { label: 'Move down', run: () => fxsMove(tr, i, i + 1) },
    { label: 'Duplicate', run: () => fxsCopyItem(it, c => { commit(); tr.chain.splice(i + 1, 0, c); fxsAfter([tr]); }) },
    { label: 'Copy to channel...', run: () => openCtxMenu(x + 20, y, others.slice(0, 40).map(t => ({ label: t.num + ' ' + t.name, run: () => fxsCopyTo(tr, i, t) }))).classList.add('scroll') },
    { sep: true },
    { label: 'Remove', run: () => { commit(); tr.chain.splice(i, 1); fxsAfter([tr]); } },
  ]);
}
function wireFxSlots() {
  const css = document.createElement('style');
  css.textContent = '.mx2-slot{cursor:grab;position:relative}.mx2-slot.fxs-drag{opacity:.4}.mx2-slot.fxs-before::before,.mx2-slot.fxs-after::after{content:"";position:absolute;left:2px;right:2px;height:3px;border-radius:2px;background:#A78BFA;box-shadow:0 0 6px #A78BFA}' +
    '.mx2-slot.fxs-before::before{top:-3px}.mx2-slot.fxs-after::after{bottom:-3px}.mx2.fxs-target{outline:2px dashed #A78BFA;outline-offset:-3px}.fxs-ghost{position:fixed;z-index:9999;pointer-events:none;padding:4px 10px;border-radius:7px;background:#A78BFA;color:#0b0d11;font:700 11px Inter,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.5)}';
  document.head.appendChild(css);
  const stripTr = el => { const st = el && el.closest('.mx2[data-id]'); return st && st.dataset.id !== 'master' ? trackById(st.dataset.id) : null; };
  const clear = () => document.querySelectorAll('.fxs-before,.fxs-after,.fxs-target,.fxs-drag').forEach(x => x.classList.remove('fxs-before', 'fxs-after', 'fxs-target', 'fxs-drag'));
  // Right-click a slot
  document.addEventListener('contextmenu', ev => {
    const sl = ev.target.closest('.mx2-slot[data-slot]'), tr = sl && stripTr(sl); if (!tr) return;
    ev.preventDefault(); ev.stopPropagation(); fxsMenu(tr, +sl.dataset.slot, ev.clientX, ev.clientY, sl);
  }, true);
  // Drag: up and down in the same strip moves it, onto another strip copies it
  document.addEventListener('pointerdown', ev => {
    if (ev.button !== 0 || isMobile()) return;
    const sl = ev.target.closest('.mx2-slot[data-slot]'), tr = sl && stripTr(sl); if (!tr || ev.target.closest('button')) return;
    const sx = ev.clientX, sy = ev.clientY, from = +sl.dataset.slot;
    let ghost = null, drop = null;
    const mv = e2 => {
      if (!ghost) {
        if (Math.hypot(e2.clientX - sx, e2.clientY - sy) < 6) return;
        ghost = document.createElement('div'); ghost.className = 'fxs-ghost'; ghost.textContent = sl.textContent.replace('\u2715', '').trim(); document.body.appendChild(ghost); sl.classList.add('fxs-drag');
      }
      ghost.style.left = (e2.clientX + 12) + 'px'; ghost.style.top = (e2.clientY + 8) + 'px';
      document.querySelectorAll('.fxs-before,.fxs-after,.fxs-target').forEach(x => x.classList.remove('fxs-before', 'fxs-after', 'fxs-target'));
      const el = document.elementFromPoint(e2.clientX, e2.clientY), dt = stripTr(el); drop = null; if (!dt) return;
      const target = el.closest('.mx2-slot[data-slot]');
      let at = dt.chain.length;
      if (target) { const r = target.getBoundingClientRect(), before = e2.clientY < r.top + r.height / 2; at = +target.dataset.slot + (before ? 0 : 1); target.classList.add(before ? 'fxs-before' : 'fxs-after'); }
      if (dt !== tr) el.closest('.mx2').classList.add('fxs-target');
      drop = { dt, at };
    };
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
      if (ghost) { ghost.remove(); clear(); FXS.justDragged = Date.now(); }
      if (!ghost || !drop) return;
      if (drop.dt === tr) fxsMove(tr, from, drop.at > from ? drop.at - 1 : drop.at);
      else fxsCopyTo(tr, from, drop.dt, drop.at);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }, true);
  // A drag must not also open the plugin
  document.addEventListener('click', ev => { if (FXS.justDragged && Date.now() - FXS.justDragged < 300 && ev.target.closest('.mx2-slot')) { ev.stopPropagation(); ev.preventDefault(); } }, true);
}

// ── Plugin delay compensation (PDC) ────────────────────────────────────
// A VST comes back late (the bridge plus the plugin's own latency). Every other
// path waits the same amount, so all tracks stay in time with each other.
const PDC = { on: true, last: '' };
function pdcSlotLat(iid) {
  if (!iid || typeof VSTH === 'undefined') return 0;
  const s = [...VSTH.slots.values()].find(x => x.params && x.params.__iid === iid && x.ctx === (live && live.ctx));
  return s ? VSTH.latency + (s.plat || 0) : 0;
}
function pdcOwnLat(tr) {
  let n = 0;
  (tr.chain || []).forEach(it => { if (it.enabled !== false && String(it.plugin).startsWith('vst:')) n += pdcSlotLat(it.params && it.params.__iid); });
  if (tr.type === 'synth' && String(tr.instrument || '').startsWith('vst:')) n += pdcSlotLat(tr.instParams && tr.instParams.__iid);
  return n;
}
function pdcUpdate() {
  if (!live || !project) return;
  const e = live.e, sr = live.ctx.sampleRate, all = project.tracks.concat(project.buses || []);
  const path = {};
  project.tracks.forEach(tr => { const bus = tr.out && all.find(b => b.id === tr.out); path[tr.id] = pdcOwnLat(tr) + (bus ? pdcOwnLat(bus) : 0); });
  const max = PDC.on ? Math.max(0, ...Object.values(path)) : 0;
  const sig = JSON.stringify(path) + max;
  if (sig === PDC.last) return; PDC.last = sig;
  project.tracks.forEach(tr => {
    const st = e.strips[tr.id]; if (!st || !st.pdc) return;
    const d = Math.max(0, (max - path[tr.id]) / sr);
    if (Math.abs(st.pdc.delayTime.value - d) > 0.0005) { st.pdc.delayTime.cancelScheduledValues(0); st.pdc.delayTime.value = d; }
  });
  PDC.ms = Math.round(max / sr * 1000); PDC.sec = max / sr;
}
function wirePdc() {
  const _bs = window.buildStrip;
  window.buildStrip = function (e, tr) {
    const r = _bs.apply(this, arguments);
    const s = e && e.strips && tr && e.strips[tr.id];
    if (s && s.input && s.pan && !s.pdc && tr.type !== 'bus' && tr.type !== 'send') {
      try {
        s.pdc = e.ctx.createDelay(1.0);
        s.input.disconnect(); s.input.connect(s.pdc).connect(s.pan);
      } catch (err) { s.pdc = null; }
    }
    PDC.last = ''; setTimeout(pdcUpdate, 0);
    return r;
  };
  const _ds = window.disposeStrip;
  window.disposeStrip = function (s) { try { s && s.pdc && s.pdc.disconnect(); } catch (e) {} return _ds.apply(this, arguments); };
  setInterval(pdcUpdate, 1000);
  // You hear the mix later by the plugin delay too: the playhead and recorded MIDI follow it.
  if (typeof heardDelay === 'function') { const _hd = window.heardDelay; window.heardDelay = function () { return _hd.apply(this, arguments) + (PDC.on && PDC.sec ? PDC.sec : 0); }; }
}

// ── Steady screen on phones, tablets and PC ────────────────────────────
// The playlist moves, the frame never does. Touching the view pauses
// follow-the-playhead so the two never fight. Taps can buzz.
const FEEL = { userAt: 0, head: null };
function feelHaptics() { try { return localStorage.getItem('fm-haptics') !== '0'; } catch (e) { return true; } }
function feelBuzz(ms) { if (feelHaptics() && navigator.vibrate) try { navigator.vibrate(ms || 8); } catch (e) {} }
function wireSteadyScreen() {
  const css = document.createElement('style');
  css.textContent = 'html,body{overscroll-behavior:none}#timelineScroll,#rollWrap,.dock-body,.mx2-wrap{overscroll-behavior:contain}' +
    '@media (pointer: coarse){.track-header{touch-action:pan-y}.topbar,.toolbar,.m-nav,.dock-tabs,.fp-head,.d3-ctx,.zoom-bar{touch-action:manipulation}}';
  document.head.appendChild(css);
  const sc = $('timelineScroll');
  // 1. A tap on a track's name panel keeps the view where it is
  document.addEventListener('pointerdown', ev => {
    if (!sc || !ev.target.closest || !ev.target.closest('#tracksContainer .track-header, #tracksContainer .th-name')) return;
    FEEL.head = { sl: sc.scrollLeft, t: performance.now() };
  }, true);
  if (sc) sc.addEventListener('scroll', () => {
    const h = FEEL.head; if (!h) return;
    if (performance.now() - h.t > 600) { FEEL.head = null; return; }
    if (Math.abs(sc.scrollLeft - h.sl) > 1) sc.scrollLeft = h.sl;
  }, { passive: true });
  document.addEventListener('focusin', ev => {
    const h = FEEL.head; if (!h || !sc || !ev.target.closest('#tracksContainer')) return;
    if (sc.scrollLeft !== h.sl) sc.scrollLeft = h.sl;
    requestAnimationFrame(() => { if (FEEL.head && sc.scrollLeft !== h.sl) sc.scrollLeft = h.sl; });
  }, true);
  // 2. Touching or scrolling the view pauses follow for 3 seconds
  const touched = () => { FEEL.userAt = performance.now(); };
  ['#timelineScroll', '#rollWrap'].forEach(q => { const el = document.querySelector(q); if (!el) return; ['touchstart', 'wheel', 'pointerdown'].forEach(t => el.addEventListener(t, touched, { passive: true, capture: true })); });
  const _uph = window.updatePlayheadUI;
  window.updatePlayheadUI = function (follow) { if (follow && performance.now() - FEEL.userAt < 3000) follow = false; return _uph.call(this, follow); };
  // 3. The app frame never scrolls; only real scrolling areas do
  const real = el => { const cs = getComputedStyle(el); return /(auto|scroll)/.test(cs.overflowX + cs.overflowY); };
  document.addEventListener('scroll', ev => {
    const el = ev.target;
    if (el === document || el === document.documentElement || el === document.body) { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); return; }
    if (!(el instanceof Element) || real(el)) return;
    if (el.scrollLeft || el.scrollTop) { el.scrollLeft = 0; el.scrollTop = 0; }
  }, true);
  // 4. A short buzz when you touch a control (Android phones; iPhones have no web vibration)
  document.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'touch') return;
    const c = ev.target.closest && ev.target.closest('button, .mini-btn, .dock-tab, .step, .pad, .mk, .knob-unit, .mx2-fader, .pf-ctl, [role="tab"], select, input[type="range"]');
    if (c) feelBuzz(c.matches('.pad, .step') ? 12 : 7);
  }, { capture: true, passive: true });
}

// ── Folders as groups: pick several, folder button, drag onto a folder, folder volume ──
const FOLD = { multi: new Set(), drag: null };
function foldPicked(tr) { const ids = FOLD.multi.size > 1 ? [...FOLD.multi] : [tr.id]; return ids.map(trackById).filter(Boolean); }
function foldAskName(anchor, def, done) {
  const old = $('foldName'); if (old) old.remove();
  const r = anchor.getBoundingClientRect(), box = document.createElement('div'); box.id = 'foldName'; box.className = 'fold-name';
  box.style.left = Math.min(window.innerWidth - 250, Math.max(8, r.left)) + 'px'; box.style.top = (r.bottom + 6) + 'px';
  box.innerHTML = '<input maxlength="32" value="' + esc(def) + '"><button class="d3-tb on">Make folder</button>';
  document.body.appendChild(box);
  const inp = box.querySelector('input'); inp.focus({ preventScroll: true }); inp.select();
  const go = () => { const v = inp.value.trim(); box.remove(); if (v) done(v); };
  box.querySelector('button').onclick = go;
  inp.onkeydown = ev => { if (ev.key === 'Enter') go(); if (ev.key === 'Escape') box.remove(); ev.stopPropagation(); };
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!box.contains(ev.target)) { box.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
}
function foldMenu(tr, btn) {
  const picked = foldPicked(tr), n = picked.length;
  const put = fid => { commit(); picked.forEach(t => { t.folder = fid; }); if (fid) gatherFolder(folderChain(fid).pop().id); FOLD.multi.clear(); applyMixAll(); renderAll(); };
  const items = folders().map(f => ({ label: '  '.repeat(folderDepth(f)) + 'Into ' + f.name, run: () => put(f.id) }));
  items.push({ label: 'New folder' + (n > 1 ? ' with these ' + n + ' tracks' : '') + '...', run: () => foldAskName(btn, tr.group || 'Vocals', name => { const f = newFolder(name); put(f.id); showToast(name + ': ' + n + ' track' + (n > 1 ? 's' : '') + ' grouped. M, S and the folder slider work on all of them.'); }) });
  if (picked.some(t => t.folder)) items.push({ label: 'Take out of the folder', run: () => put(null) });
  const r = btn.getBoundingClientRect(); openCtxMenu(r.left, r.bottom + 4, items);
}
function foldGain(tr) { let g = 1; if (tr.folder) folderChain(tr.folder).forEach(f => { g *= f.vol == null ? 1 : f.vol; }); return g; }
function wireFolderGroups() {
  const css = document.createElement('style');
  css.textContent = '.track-row.multi-sel>.track-header{box-shadow:inset 3px 0 0 #A78BFA,inset 0 0 0 1px rgba(167,139,250,.5)}.track-row.fold-drop>.track-header,.track-row.fold-drop>.track-lane{background:rgba(167,139,250,.18)!important}' +
    '.folder-row{min-height:58px!important}.folder-row>.track-header .th-top{flex-wrap:wrap;row-gap:4px}.folder-row>.track-header .th-name{flex:1 1 calc(100% - 30px);min-width:0;display:block!important}.folder-row>.track-header .th-actions{flex:1 1 100%;display:flex;align-items:center;gap:4px}' +
    '.fold-vol{flex:1 1 auto;min-width:50px;max-width:110px;accent-color:#A78BFA;margin:0 4px 0 0}.fold-name{position:fixed;z-index:9999;display:flex;gap:6px;padding:8px;border-radius:10px;background:var(--bg-panel,#15171c);border:1px solid var(--border);box-shadow:0 10px 30px rgba(0,0,0,.5)}.fold-name input{width:150px;background:var(--bg-input,#0b0d11);border:1px solid var(--border);color:#fff;border-radius:6px;padding:4px 8px;font:600 12px Inter,sans-serif}';
  document.head.appendChild(css);
  // Group volume
  const _asm = window.applyStripMix;
  window.applyStripMix = function (e, tr, immediate) {
    const r = _asm.apply(this, arguments);
    const s = e && e.strips[tr.id], fg = tr && tr.folder ? foldGain(tr) : 1;
    if (s && fg !== 1) { const g = (audible(tr) ? tr.vol : 0) * fg; if (immediate || isOffline(e.ctx)) s.input.gain.value = g; else s.input.gain.setTargetAtTime(g, e.ctx.currentTime, 0.03); }
    return r;
  };
  const _fr = window.folderRow;
  window.folderRow = function (f) {
    const row = _fr.apply(this, arguments);
    const acts = row.querySelector('.th-actions');
    if (acts) {
      const v = document.createElement('input'); v.type = 'range'; v.className = 'fold-vol'; v.min = 0; v.max = 1.2; v.step = 0.01; v.value = f.vol == null ? 1 : f.vol;
      v.title = 'Folder volume: turns every track in it up or down together';
      v.addEventListener('pointerdown', ev => { ev.stopPropagation(); commit(); });
      v.addEventListener('input', () => { f.vol = +v.value; if (live) folderTracks(f.id).forEach(t => applyStripMix(live.e, t)); markDirty(); });
      acts.insertBefore(v, acts.firstChild);
    }
    return row;
  };
  // Ctrl or Shift-click track names to pick several
  document.addEventListener('click', ev => {
    const head = ev.target.closest('#tracksContainer .track-row[data-id] > .track-header'); if (!head || ev.target.closest('button, input, select')) return;
    const id = head.parentElement.dataset.id;
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
      if (state.selected && !FOLD.multi.size) FOLD.multi.add(state.selected);
      FOLD.multi.has(id) ? FOLD.multi.delete(id) : FOLD.multi.add(id);
    } else FOLD.multi.clear();
    document.querySelectorAll('#tracksContainer .track-row[data-id]').forEach(r => r.classList.toggle('multi-sel', FOLD.multi.has(r.dataset.id)));
    setTimeout(() => { if (typeof d3Tools === 'function') d3Tools(); }, 0);
  }, true);
  // Drag a track's grip onto a folder row to put it in
  document.addEventListener('pointerdown', ev => { const g = ev.target.closest('#tracksContainer .track-row[data-id] .d2-grip'); FOLD.drag = g ? g.closest('.track-row').dataset.id : null; }, true);
  window.addEventListener('pointermove', ev => {
    if (!FOLD.drag) return;
    document.querySelectorAll('.fold-drop').forEach(x => x.classList.remove('fold-drop'));
    const el = document.elementFromPoint(ev.clientX, ev.clientY), fr = el && el.closest('.folder-row'); if (fr) fr.classList.add('fold-drop');
  }, true);
  window.addEventListener('pointerup', ev => {
    const id = FOLD.drag; FOLD.drag = null; if (!id) return;
    document.querySelectorAll('.fold-drop').forEach(x => x.classList.remove('fold-drop'));
    const el = document.elementFromPoint(ev.clientX, ev.clientY), fr = el && el.closest('.folder-row'); if (!fr) return;
    setTimeout(() => { const tr = trackById(id); if (tr) { putInFolder(tr, fr.dataset.folder); showToast(tr.name + ' is in ' + (folderById(fr.dataset.folder) || {}).name); } }, 30);
  }, true);
}

// ── Pre-count: one or two bars of clicks, big 4 3 2 1, then recording starts ──
const PRE = { timers: [], counting: false };
function preBars() { try { const v = localStorage.getItem('fm-precount'); return v == null ? 1 : +v; } catch (e) { return 1; } }
function preCancel() { PRE.timers.forEach(clearTimeout); PRE.timers = []; PRE.counting = false; const o = $('preCount'); if (o) o.remove(); }
function wirePreCount() {
  const css = document.createElement('style');
  css.textContent = '#preCount{position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;pointer-events:none}' +
    '#preCount b{font:900 min(34vw,220px)/1 Inter,sans-serif;color:#fff;text-shadow:0 0 40px rgba(239,68,68,.8);animation:prePop .32s ease-out}#preCount b.one{color:#ef4444}' +
    '#preCount small{position:absolute;bottom:22%;font:700 14px Inter,sans-serif;letter-spacing:.12em;color:#ef4444;text-transform:uppercase}@keyframes prePop{from{transform:scale(1.5);opacity:0}to{transform:scale(1);opacity:1}}';
  document.head.appendChild(css);
  const _st = window.startTransport;
  window.startTransport = function (mode) {
    const bars = preBars();
    if (PRE.counting) return;
    if (!(state.armed && mode === 'song' && bars > 0) || PRE.skip) return _st.apply(this, arguments);
    const e = ensureAudio(), args = arguments, self = this, ctx = live.ctx;
    const bpm = project.bpm || 120, beat = 60 / bpm, n = Math.round(bars * 4), t0 = ctx.currentTime + 0.12;
    PRE.counting = true;
    const o = document.createElement('div'); o.id = 'preCount'; o.innerHTML = '<b></b><small>Recording in</small>'; document.body.appendChild(o);
    for (let i = 0; i < n; i++) {
      clickAt(live.e, t0 + i * beat, i % 4 === 0);
      PRE.timers.push(setTimeout(() => { const b = o.querySelector('b'); if (!b) return; const left = n - i; b.textContent = left > 4 ? String(((left - 1) % 4) + 1) : String(left); b.className = left === 1 ? 'one' : ''; b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; feelBuzz(left === 1 ? 20 : 8); }, Math.max(0, (t0 + i * beat - ctx.currentTime) * 1000)));
    }
    // Start so the first bar lands right after the last count
    PRE.timers.push(setTimeout(() => { preCancel(); _st.apply(self, args); }, Math.max(0, (t0 + n * beat - 0.06 - ctx.currentTime) * 1000)));
  };
  const _stop = window.stopTransport;
  window.stopTransport = function () { if (PRE.counting) preCancel(); return _stop.apply(this, arguments); };
  // Right-click (or long-press) the record button to choose the count
  const rb = $('btnRec');
  if (rb) {
    rb.title = (rb.title ? rb.title + '. ' : '') + 'Right-click for the count-in';
    rb.addEventListener('contextmenu', ev => {
      ev.preventDefault(); const r = rb.getBoundingClientRect(), cur = preBars();
      openCtxMenu(r.left, r.bottom + 4, [[0, 'No count-in'], [1, '1 bar count-in'], [2, '2 bar count-in']].map(([v, l]) => ({ label: (cur === v ? '\u2713 ' : '') + l, run: () => { try { localStorage.setItem('fm-precount', String(v)); } catch (e) {} showToast(l); } })));
    });
  }
  const _arm = window.armRecording;
  window.armRecording = async function (on) {
    const r = await _arm.apply(this, arguments);
    if (on && state.armed) { const b = preBars(); showToast('Armed. Press play: ' + (b ? b + ' bar count-in, then it records.' : 'it records straight away.') + ' Right-click record to change the count.'); }
    return r;
  };
}

// ── Channel presets: effects plus the sends and bus they feed, in one click ──
const CHP = { local: 'fm-channel-presets', list: [] };
function chpCloneChain(chain) { return (chain || []).map(it => { const c = JSON.parse(JSON.stringify(it)); c.uid = uid('f'); if (String(c.plugin).startsWith('vst:')) c.params.__iid = uid('vi'); return c; }); }
async function chpFreshChain(chain) {
  const out = [];
  for (const it of chain || []) { await new Promise(res => fxsCopyItem(it, c => { out.push(c); res(); })); }
  return out;
}
async function chpCapture(tr) {
  const all = project.buses || [], route = { sends: [], out: null, mix: { pan: tr.pan, sendRev: tr.sendRev, sendDel: tr.sendDel } };
  for (const [id, amt] of Object.entries(tr.sends || {})) { const b = all.find(x => x.id === id); if (b) route.sends.push({ name: b.name, type: b.type, color: b.color, vol: b.vol, amount: amt, chain: await chpFreshChain(b.chain) }); }
  const ob = tr.out && all.find(x => x.id === tr.out);
  if (ob) route.out = { name: ob.name, type: ob.type, color: ob.color, vol: ob.vol, chain: await chpFreshChain(ob.chain) };
  return { steps: await chpFreshChain(tr.chain), routing: route };
}
function chpBus(def) {
  project.buses = project.buses || [];
  let b = project.buses.find(x => x.type === def.type && x.name === def.name);
  if (!b) {
    b = newTrack({ id: uid(def.type === 'bus' ? 'b' : 's'), name: def.name, type: def.type, group: 'Mix', color: def.color || SEND_COLOR, sound: null, vol: def.vol == null ? 0.8 : def.vol, sendRev: 0, sendDel: 0, clips: [] });
    b.num = (def.type === 'bus' ? 'B' : 'S') + (busesOf(def.type).length + 1); b.chain = chpCloneChain(def.chain); b.fx = b.chain.length > 0;
    project.buses.push(b); if (live) buildStrip(live.e, b);
  }
  return b;
}
function chpApply(tr, p) {
  commit();
  tr.chain = chpCloneChain(p.steps); tr.fx = tr.chain.length > 0;
  const r = p.routing || {};
  if (r.mix) { if (r.mix.pan != null) tr.pan = r.mix.pan; if (r.mix.sendRev != null) tr.sendRev = r.mix.sendRev; if (r.mix.sendDel != null) tr.sendDel = r.mix.sendDel; }
  if (r.out) tr.out = chpBus(r.out).id;
  (r.sends || []).forEach(sd => { const b = chpBus(sd); tr.sends = tr.sends || {}; tr.sends[b.id] = sd.amount == null ? 0.3 : sd.amount; });
  refreshStrip(tr); renderAll(); if (isPanelOpen('mixerPanel')) renderMixer();
  const extra = (r.sends || []).length + (r.out ? 1 : 0);
  showToast('"' + p.name + '" on ' + tr.name + (extra ? ', with ' + extra + ' send' + (extra > 1 ? 's and buses' : '') + ' wired up' : ''));
}
function chpLocal() { try { return JSON.parse(localStorage.getItem(CHP.local) || '[]'); } catch (e) { return []; } }
async function chpLoadList() {
  let rows = chpLocal().map(x => Object.assign({ mine: true, local: true }, x));
  if (typeof fmDb !== 'undefined' && fmDb) {
    const me = session && session.user ? session.user.id : null;
    const { data, error } = await fmDb.from('fm_studio_chains').select('id,name,author_name,steps,routing,user_id,is_public,kind').eq('kind', 'channel').order('uses', { ascending: false }).limit(80);
    if (!error && data) rows = rows.concat(data.map(d => ({ id: d.id, name: d.name, author: d.author_name, steps: d.steps || [], routing: d.routing || {}, mine: d.user_id === me, shared: d.is_public })));
  }
  CHP.list = rows; return rows;
}
async function chpSave(tr, name, share) {
  const cap = await chpCapture(tr), row = { name: name.slice(0, 60), steps: cap.steps, routing: cap.routing };
  if (typeof fmDb !== 'undefined' && fmDb && session) {
    if (!authorName) { const { data } = await fmDb.from('artists').select('artist_name').eq('user_id', session.user.id).maybeSingle(); authorName = (data && data.artist_name) || 'FM Studio producer'; }
    const { error } = await fmDb.from('fm_studio_chains').insert(Object.assign({ author_name: authorName, is_public: !!share, kind: 'channel' }, row));
    if (!error) { showToast('Saved "' + name + '"' + (share ? ' and shared it with everyone' : ' to your channel presets')); return; }
  }
  const l = chpLocal(); l.unshift(Object.assign({ id: uid('cp') }, row)); try { localStorage.setItem(CHP.local, JSON.stringify(l.slice(0, 60))); } catch (e) {}
  showToast('Saved "' + name + '" on this device' + (share ? '. Sign in to share it.' : ''));
}
function chpAskName(anchor, def, done) {
  const old = $('foldName'); if (old) old.remove();
  const r = anchor.getBoundingClientRect(), box = document.createElement('div'); box.id = 'foldName'; box.className = 'fold-name';
  box.style.left = Math.min(window.innerWidth - 330, Math.max(8, r.left)) + 'px'; box.style.top = Math.min(window.innerHeight - 60, r.bottom + 6) + 'px';
  box.innerHTML = '<input maxlength="60" value="' + esc(def) + '"><label class="chp-share"><input type="checkbox"> Share</label><button class="d3-tb on">Save</button>';
  document.body.appendChild(box);
  const inp = box.querySelector('input'); inp.focus({ preventScroll: true }); inp.select();
  const go = () => { const v = inp.value.trim(), sh = box.querySelector('.chp-share input').checked; box.remove(); if (v) done(v, sh); };
  box.querySelector('button').onclick = go;
  inp.onkeydown = ev => { if (ev.key === 'Enter') go(); if (ev.key === 'Escape') box.remove(); ev.stopPropagation(); };
}
async function chpMenu(tr, anchor, x, y) {
  const list = await chpLoadList();
  const items = [{ label: 'Save this channel as a preset...', run: () => chpAskName(anchor, tr.name + ' chain', (n, sh) => chpSave(tr, n, sh)) }];
  if (list.length) items.push({ sep: true });
  list.slice(0, 40).forEach(p => items.push({ label: (p.mine ? '' : '\u2605 ') + p.name + ((p.routing && ((p.routing.sends || []).length || p.routing.out)) ? '  + sends' : '') + (p.mine ? '' : '  (' + (p.author || 'Community') + ')'), run: () => chpApply(tr, p) }));
  openCtxMenu(x, y, items).classList.add('scroll');
}
function wireChannelPresets() {
  const css = document.createElement('style');
  css.textContent = '.chp-share{display:flex;align-items:center;gap:4px;font:600 11px Inter,sans-serif;color:#cfd3da}';
  document.head.appendChild(css);
  document.addEventListener('contextmenu', ev => {
    const nm = ev.target.closest('.mx2[data-id] .mx2-name'); if (!nm) return;
    const st = nm.closest('.mx2'), tr = st.dataset.id !== 'master' && trackById(st.dataset.id); if (!tr || tr.type === 'bus' || tr.type === 'send') return;
    ev.preventDefault(); ev.stopPropagation(); chpMenu(tr, nm, ev.clientX, ev.clientY);
  }, true);
  document.addEventListener('pointerdown', ev => {
    const nm = ev.target.closest('.mx2[data-id] .mx2-name'); if (!nm || ev.pointerType !== 'touch') return;
    const t = setTimeout(() => { const st = nm.closest('.mx2'), tr = trackById(st.dataset.id); if (tr && tr.type !== 'bus' && tr.type !== 'send') { feelBuzz(15); chpMenu(tr, nm, ev.clientX, ev.clientY); } }, 500);
    const clear = () => { clearTimeout(t); window.removeEventListener('pointerup', clear, true); window.removeEventListener('pointermove', clear, true); };
    window.addEventListener('pointerup', clear, true); window.addEventListener('pointermove', clear, true);
  }, true);
  const nm = document.querySelector('.mx2-name'); if (nm) nm.title = 'Right-click (or hold) for channel presets';
}

// ── Same project on every device: picks up saves from your other devices ──
const LIVEP = { busy: false, offered: 0 };
async function liveProjectCheck(reason) {
  if (LIVEP.busy || !state.cloudId || !PROJ.stamp || typeof fmDb === 'undefined' || !fmDb || document.hidden) return;
  if ((typeof TEAM !== 'undefined' && TEAM.role) || (typeof JAM !== 'undefined' && JAM.ch)) return;
  LIVEP.busy = true;
  try {
    const { data } = await fmDb.from('fm_studio_projects').select('updated_at').eq('id', state.cloudId).single();
    const remote = data ? new Date(data.updated_at).getTime() : 0;
    if (remote <= PROJ.stamp + 2000) return;
    if (state.isPlaying || state.recording || PRE.counting) return; // waits until you stop
    if (!state.dirty) {
      const sc = $('timelineScroll'), sl = sc ? sc.scrollLeft : 0, st = sc ? sc.scrollTop : 0, dock = typeof currentDock === 'function' && currentDock();
      await openCloudProject(state.cloudId);
      if (sc) { sc.scrollLeft = sl; sc.scrollTop = st; }
      if (dock && dock.id) try { showDock(dock.id); } catch (e) {}
      showToast('Up to date with your other device');
    } else if (Date.now() - LIVEP.offered > 60000) {
      LIVEP.offered = Date.now();
      d3Offer('You saved ' + project.title + ' on another device. Open that version here?', [
        ['Open it', () => { state.dirty = false; openCloudProject(state.cloudId); }],
        ['Keep working on this one', () => {}]
      ]);
    }
  } catch (e) {} finally { LIVEP.busy = false; }
}
function wireLiveProject() {
  setInterval(() => liveProjectCheck('timer'), 15000);
  // Leaving the window saves straight away, so the other device gets the latest
  const saveNow = () => { if (state.access && state.access.signed_in && state.dirty && state.cloudId && project && project.tracks.length && !(typeof saving !== 'undefined' && saving.busy)) saveToCloud(true); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); else liveProjectCheck('back'); });
  window.addEventListener('pagehide', saveNow);
  window.addEventListener('focus', () => liveProjectCheck('focus'));
  window.addEventListener('online', () => liveProjectCheck('online'));
}

// ── Phone and tablet polish (touch screens only) ───────────────────────
// Multi and Off-grid live on the tools strip instead of floating over it.
// With an editor open on a phone the playlist above keeps its room.
// Every control is big enough for a thumb.
function wireMobilePolish() {
  const css = document.createElement('style');
  css.textContent = '@media (pointer: coarse){' +
    '#touchMods{display:none!important}' +
    '.mini-step-btn{min-width:30px;min-height:28px}#timeSig{min-height:30px}' +
    '.d2-grip{width:24px;height:30px}.route-pill{min-height:26px}' +
    '.d3-tb{min-height:34px;padding:6px 12px}.d3-ctx{min-height:44px}' +
    '.pl-clip-head .pl-clip-del:not(.pl-clip-more){display:none}.pl-clip-head .pl-clip-more{min-width:30px;min-height:24px;font-size:16px}' +
    '#sampleSearch{min-height:40px;font-size:15px}' +
    '.fp-head .mini-btn,.fp-head .action-btn{min-height:32px}' +
    '.d3-offer{font-size:12px;padding:8px 10px}' +
    '.d3-mod.on{background:#A78BFA;color:#0b0d11;border-color:#A78BFA}' +
    '.mini-btn{min-height:30px}.action-btn{min-height:32px}.d3-chip{min-height:28px;display:inline-flex;align-items:center}' +
    '.step-pad{min-height:34px}.bars-step-btn{min-width:30px;min-height:30px}.d2-more{min-width:28px;min-height:30px}' +
    '.mx2 .mini-btn{min-height:30px;min-width:28px}.mx2 .arm-btn{width:26px;height:26px;min-width:26px}.mx2 .mx2-btns{gap:3px;flex-wrap:nowrap}#zoomBar button,#zoomBar select{min-height:32px}#zoomBar .zb-btn{min-width:32px}#crMinBtn,#crCloseBtn,#cursorDec,#cursorInc{min-width:32px;min-height:32px}' +
    '.mx2-add{min-height:30px}.mk.tone{width:28px;height:28px}#swingSlider{min-height:28px}' +
    '.cr-led,.cr-solo-dot,.arm-btn,.knob-gear{position:relative}.cr-led::before,.cr-solo-dot::before,.arm-btn::before,.knob-gear::before{content:"";position:absolute;inset:-9px}' +
    '}' +
    '@media (pointer: coarse) and (max-width: 900px){' +
    'body.dock-open #zoomBar{display:none!important}' +
    '.cr-row .steps-grid,.cr-row.selected .steps-grid{grid-template-columns:repeat(8,minmax(30px,1fr))!important;row-gap:5px!important;overflow-x:visible!important}.cr-row .step-pad.beat-start{margin-left:0}.cr-row .step-pad:nth-child(8n+1){margin-left:0}' +
    'body.dock-open #d3Ctx>:not(.d3-mod){display:none!important}body.dock-open #d3Ctx{min-height:40px;justify-content:flex-end}' +
    '.d3-offer{top:calc(env(safe-area-inset-top,0px) + 112px);bottom:auto!important}' +
    '}';
  document.head.appendChild(css);
  const touch = () => matchMedia('(pointer: coarse)').matches;
  const _t = window.d3Tools;
  window.d3Tools = function () {
    const r = _t.apply(this, arguments);
    const bar = $('d3Ctx'); if (!bar || !touch() || typeof TOUCH === 'undefined') return r;
    if (!bar.querySelector('.d3-mod')) {
      bar.insertAdjacentHTML('beforeend', '<span class="d3-sep d3-mod"></span>' +
        '<button class="d3-tb d3-mod' + (TOUCH.mods.shift ? ' on' : '') + '" data-mod="shift" title="Tap clips to add them to the selection">Multi</button>' +
        '<button class="d3-tb d3-mod' + (TOUCH.mods.alt ? ' on' : '') + '" data-mod="alt" title="Place clips and points off the grid">Off-grid</button>');
    }
    return r;
  };
  document.addEventListener('click', ev => {
    const b = ev.target.closest('#d3Ctx .d3-mod[data-mod]'); if (!b) return;
    ev.stopPropagation();
    const k = b.dataset.mod; TOUCH.mods[k] = !TOUCH.mods[k]; b.classList.toggle('on', TOUCH.mods[k]);
    const old = document.querySelector('#touchMods [data-mod="' + k + '"]'); if (old) old.classList.toggle('on', TOUCH.mods[k]);
    showToast(k === 'shift' ? (TOUCH.mods.shift ? 'Multi on: tap clips to select several' : 'Multi off') : (TOUCH.mods.alt ? 'Off-grid on: things land exactly where you put them' : 'Off-grid off: things snap to the grid'));
  }, true);
  // Offers get out of the way sooner on a phone
  const _o = window.d3Offer;
  window.d3Offer = function () { const r = _o.apply(this, arguments); if (touch()) { clearTimeout(D3.offerT); D3.offerT = setTimeout(() => { const o = $('d3Offer'); if (o) o.remove(); }, 8000); } return r; };
  try { d3Tools(); } catch (e) {}
}

/* ============================================================
   MY TEMPLATES: save any project as a template, share it, use other producers' templates
============================================================ */
const MYT = { local: 'fm-my-templates', cache: null };
function mytLocal() { try { return JSON.parse(localStorage.getItem(MYT.local) || '[]'); } catch (e) { return []; } }
function mytSignedIn() { return typeof fmDb !== 'undefined' && fmDb && typeof session !== 'undefined' && session && state.access && state.access.signed_in; }
// A shared template carries patterns, instruments, sounds and the mix. Recorded audio stays with its owner.
function mytData(share) {
  const p = JSON.parse(snapshot()); delete p.title;
  if (share) {
    const own = new Set(Object.keys(p.samples || {}).filter(id => !p.samples[id].lib));
    (p.tracks || []).forEach(t => { if (t.clips) t.clips = t.clips.filter(c => !(c.sample && own.has(c.sample))); if (t.sample && own.has(t.sample)) t.sample = null; });
    own.forEach(id => delete p.samples[id]);
  }
  return p;
}
async function mytAuthor() {
  if (authorName) return authorName;
  try { const { data } = await fmDb.from('artists').select('artist_name').eq('user_id', session.user.id).maybeSingle(); authorName = (data && data.artist_name) || 'FM Studio producer'; } catch (e) { authorName = 'FM Studio producer'; }
  return authorName;
}
async function mytSave(name, sub, share) {
  const row = { name: name.slice(0, 60), sub: (sub || '').slice(0, 80) || null, bpm: Math.round(project.bpm || 0) || null, color: (project.tracks[0] && /^#[0-9A-Fa-f]{6}$/.test(project.tracks[0].color || '') ? project.tracks[0].color : '#8AA82C') };
  if (mytSignedIn()) {
    const { error } = await fmDb.from('fm_studio_templates').insert(Object.assign({ author_name: await mytAuthor(), is_public: !!share, data: mytData(share) }, row));
    if (!error) { MYT.cache = null; showToast('Saved "' + row.name + '"' + (share ? ' and shared it with everyone' : ' to your templates')); return true; }
  }
  const l = mytLocal(); l.unshift(Object.assign({ id: uid('tp'), data: mytData(true) }, row));
  try { localStorage.setItem(MYT.local, JSON.stringify(l.slice(0, 30))); } catch (e) { showToast('This project is too big to keep as a template on this device'); return false; }
  showToast('Saved "' + row.name + '" on this device' + (share ? '. Sign in to share it.' : ''));
  return true;
}
async function mytLists() {
  const mine = mytLocal().map(t => Object.assign({ local: true, mine: true }, t)), community = [];
  if (mytSignedIn()) {
    const uidNow = session.user.id;
    const { data } = await fmDb.from('fm_studio_templates').select('id,user_id,author_name,name,sub,color,bpm,is_public,uses').order('uses', { ascending: false }).limit(80);
    (data || []).forEach(t => (t.user_id === uidNow ? mine : community).push(Object.assign({ mine: t.user_id === uidNow }, t)));
  }
  return { mine, community };
}
async function mytUse(t) {
  let data = t.data;
  if (!data) { const { data: row, error } = await fmDb.from('fm_studio_templates').select('data').eq('id', t.id).single(); if (error || !row) { showToast('That template could not be opened'); return; } data = row.data; }
  if (!confirmDiscard()) return;
  setProject(Object.assign({}, data, { title: t.name }));
  if (typeof loadSampleAudio === 'function') loadSampleAudio();
  if (!t.mine && !t.local && mytSignedIn()) fmDb.rpc('fm_studio_count_use', { kind: 'template', item: t.id });
  const m = $('tplModal'); if (m) m.classList.remove('open');
  showToast(t.name + ' is ready');
}
function mytCard(t) {
  const c = /^#[0-9A-Fa-f]{6}$/.test(t.color || '') ? t.color : '#8AA82C';
  return '<div class="at-card tpl myt-card" style="--c:' + c + '" data-myt="' + esc(t.id) + '" role="button" tabindex="0">' +
    (t.bpm ? '<span class="tpl-bpm">' + t.bpm + '<small>BPM</small></span>' : '') + '<b>' + esc(t.name) + '</b><small>' + esc(t.sub || (t.mine ? (t.is_public ? 'Shared with everyone' : 'Only you') : 'by ' + (t.author_name || 'a producer'))) + '</small>' +
    (!t.mine && t.uses ? '<small class="myt-uses">&#9889; ' + t.uses + '</small>' : '') +
    (t.mine ? '<button class="myt-del" data-mytdel="' + esc(t.id) + '" aria-label="Delete this template">&#10005;</button>' : '') + '</div>';
}
async function mytFill(m) {
  const box = m.querySelector('.myt-zone'); if (!box) return;
  box.innerHTML = '<div class="fx-note">Loading templates...</div>';
  const { mine, community } = await mytLists();
  const all = mine.concat(community);
  box.innerHTML =
    '<div class="myt-head"><b>&#128193; Your templates</b><button class="d3-tb on" data-mytsave>&#43; Save this project as a template</button></div>' +
    (mine.length ? '<div class="at-grid myt-grid">' + mine.map(mytCard).join('') + '</div>' : '<div class="myt-empty">&#11088; Build a session you love, then save it here to start every beat from it.</div>') +
    (community.length ? '<div class="myt-head"><b>&#127758; From the community</b></div><div class="at-grid myt-grid">' + community.map(mytCard).join('') + '</div>' : '');
  box.querySelector('[data-mytsave]').onclick = ev => mytAsk(ev.currentTarget);
  box.querySelectorAll('[data-myt]').forEach(el => {
    const t = all.find(x => String(x.id) === el.dataset.myt);
    const go = ev => { if (ev.target.closest('[data-mytdel]')) return; mytUse(t); };
    el.onclick = go; el.onkeydown = ev => { if (ev.key === 'Enter') go(ev); };
  });
  box.querySelectorAll('[data-mytdel]').forEach(b => b.onclick = async ev => {
    ev.stopPropagation(); const id = b.dataset.mytdel; const t = all.find(x => String(x.id) === id);
    if (!confirm('Delete the template "' + t.name + '"?')) return;
    if (t.local) { try { localStorage.setItem(MYT.local, JSON.stringify(mytLocal().filter(x => x.id !== id))); } catch (e) {} }
    else await fmDb.from('fm_studio_templates').delete().eq('id', id);
    mytFill(m);
  });
}
function mytAsk(anchor) {
  const old = $('foldName'); if (old) old.remove();
  const r = anchor.getBoundingClientRect(), box = document.createElement('div'); box.id = 'foldName'; box.className = 'fold-name myt-ask';
  box.style.left = Math.min(window.innerWidth - 340, Math.max(8, r.left)) + 'px'; box.style.top = Math.min(window.innerHeight - 120, r.bottom + 6) + 'px';
  box.innerHTML = '<input maxlength="60" placeholder="Name it" value="' + esc(project.title && project.title !== 'Untitled project' ? project.title : '') + '"><input maxlength="80" placeholder="Short line, e.g. Log drums and pads at 113"><div class="myt-row"><label class="chp-share"><input type="checkbox"> Share with everyone</label><button class="d3-tb on">Save</button></div>';
  document.body.appendChild(box);
  const [n, s] = box.querySelectorAll('input[maxlength]'), sh = box.querySelector('input[type=checkbox]');
  n.focus();
  const done = async () => { const v = n.value.trim(); if (!v) { n.focus(); return; } box.remove(); if (await mytSave(v, s.value.trim(), sh.checked)) { const m = $('tplModal'); if (m && m.classList.contains('open')) mytFill(m); } };
  box.querySelector('button').onclick = done;
  box.addEventListener('keydown', ev => { if (ev.key === 'Enter') done(); if (ev.key === 'Escape') box.remove(); });
  setTimeout(() => document.addEventListener('pointerdown', function out(ev) { if (!box.contains(ev.target)) { box.remove(); document.removeEventListener('pointerdown', out); } }), 0);
}
function wireMyTemplates() {
  const _open = window.openTemplateCards;
  window.openTemplateCards = function () {
    const r = _open.apply(this, arguments);
    const m = $('tplModal');
    if (m && !m.querySelector('.myt-zone')) { const z = document.createElement('div'); z.className = 'myt-zone'; const note = m.querySelector('.fx-note'); m.querySelector('.modal').insertBefore(z, note); }
    if (m) mytFill(m);
    return r;
  };
  const tplBtn = document.querySelector('#fileMenu [data-f="templates"]');
  if (tplBtn && !document.querySelector('#fileMenu [data-f="mytpl"]')) { const b = document.createElement('button'); b.dataset.f = 'mytpl'; b.textContent = 'Save as a template'; tplBtn.after(b); }
  $('fileMenu').addEventListener('click', ev => { const b = ev.target.closest('[data-f="mytpl"]'); if (b) mytAsk($('fileBtn')); });
  const css = document.createElement('style');
  css.textContent = '.myt-zone{margin-top:4px}.myt-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:14px 0 6px;flex-wrap:wrap}.myt-head b{font-size:13px}.myt-grid{max-height:none;overflow:visible}.myt-card{position:relative}.myt-del{position:absolute;top:8px;right:8px;background:none;border:0;color:var(--text-muted);cursor:pointer;font-size:12px;padding:6px;line-height:1}.myt-del:hover{color:var(--rec-red)}.myt-uses{color:var(--fm-lime)!important}.myt-empty{font-size:12px;color:var(--text-secondary);padding:14px;border:1px dashed var(--border);border-radius:12px}.myt-ask{flex-direction:column;align-items:stretch;width:320px}.myt-ask input[maxlength]{width:100%}.myt-row{display:flex;align-items:center;justify-content:space-between;gap:8px}#tplModal .modal{max-height:92vh;overflow-y:auto}#tplModal .at-grid:not(.myt-grid){max-height:none}';
  document.head.appendChild(css);
}

/* ============================================================
   THEMES: built-in looks, make your own, share it with the theme community
============================================================ */
const THEME_KEYS = [['bg-app', 'Background'], ['bg-panel', 'Panels'], ['bg-surface', 'Cards'], ['bg-elevated', 'Raised'], ['border', 'Lines'], ['text-primary', 'Text'], ['text-secondary', 'Soft text'], ['fm-lime', 'Accent']];
const THEMES_BUILTIN = [
  { id: 'fm-dark', name: 'Feelz Dark', mode: 'dark', vars: null, look: ['#0a0a0a', '#101012', '#1d1d20', '#A78BFA'] },
  { id: 'fm-light', name: 'Studio Light', mode: 'light', vars: null, look: ['#E8ECF2', '#FFFFFF', '#EFF2F6', '#7C5CE0'] },
  { id: 'midnight', name: 'Midnight', mode: 'dark', vars: { 'bg-app': '#070B14', 'bg-panel': '#0C1220', 'bg-surface': '#101828', 'bg-elevated': '#172136', 'border': '#22304A', 'text-primary': '#EEF2FF', 'text-secondary': '#9AA8C7', 'fm-lime': '#5B8CFF' } },
  { id: 'forest', name: 'Forest', mode: 'dark', vars: { 'bg-app': '#07100B', 'bg-panel': '#0C1711', 'bg-surface': '#111E16', 'bg-elevated': '#18291F', 'border': '#223829', 'text-primary': '#EEF7F0', 'text-secondary': '#9DB8A5', 'fm-lime': '#8AA82C' } },
  { id: 'ocean', name: 'Ocean', mode: 'dark', vars: { 'bg-app': '#061012', 'bg-panel': '#0A171A', 'bg-surface': '#0F1F23', 'bg-elevated': '#152A2F', 'border': '#1F3A40', 'text-primary': '#ECFBFD', 'text-secondary': '#93B9BF', 'fm-lime': '#14B8A6' } },
  { id: 'violet', name: 'Violet Night', mode: 'dark', vars: { 'bg-app': '#0B0814', 'bg-panel': '#120E1F', 'bg-surface': '#181228', 'bg-elevated': '#211936', 'border': '#30264A', 'text-primary': '#F3EEFF', 'text-secondary': '#AFA2CC', 'fm-lime': '#A855F7' } },
  { id: 'graphite', name: 'Graphite', mode: 'dark', vars: { 'bg-app': '#111214', 'bg-panel': '#17181B', 'bg-surface': '#1C1E22', 'bg-elevated': '#25282D', 'border': '#33363C', 'text-primary': '#F1F2F4', 'text-secondary': '#A4A8B0', 'fm-lime': '#00E5FF' } },
  { id: 'paper', name: 'Paper', mode: 'light', vars: { 'bg-app': '#F2F3EE', 'bg-panel': '#FFFFFF', 'bg-surface': '#F8F9F5', 'bg-elevated': '#EEF0E8', 'border': '#D3D7CB', 'text-primary': '#16181C', 'text-secondary': '#5A6070', 'fm-lime': '#6F8A1F' } }
];
const THEME = { key: 'fm-theme-v2', cur: null };
const hexOk = v => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);
function themeClean(vars) { const out = {}; if (!vars || typeof vars !== 'object') return null; THEME_KEYS.forEach(([k]) => { if (hexOk(vars[k])) out[k] = vars[k]; }); return Object.keys(out).length === THEME_KEYS.length ? out : null; }
function themeMix(a, b, t) { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const ch = s => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t); return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join(''); }
function themeRgba(h, a) { const p = parseInt(h.slice(1), 16); return 'rgba(' + ((p >> 16) & 255) + ',' + ((p >> 8) & 255) + ',' + (p & 255) + ',' + a + ')'; }
function themeApply(t, keep) {
  const root = document.documentElement, mode = t && t.mode === 'light' ? 'light' : 'dark';
  ['bg-input', 'border-subtle', 'text-muted', 'fm-lime-glow', 'fm-lime-dark', 'trk-lime'].concat(THEME_KEYS.map(k => k[0])).forEach(k => root.style.removeProperty('--' + k));
  state.theme = mode; root.setAttribute('data-theme', mode);
  const v = t && themeClean(t.vars);
  root.classList.toggle('fm-custom-theme', !!v);
  if (v) {
    Object.keys(v).forEach(k => root.style.setProperty('--' + k, v[k]));
    root.style.setProperty('--bg-input', themeMix(v['bg-app'], mode === 'light' ? '#ffffff' : '#000000', 0.35));
    root.style.setProperty('--border-subtle', themeMix(v.border, v['bg-panel'], 0.5));
    root.style.setProperty('--text-muted', themeMix(v['text-secondary'], v['bg-app'], 0.35));
    root.style.setProperty('--fm-lime-glow', themeRgba(v['fm-lime'], 0.42));
    root.style.setProperty('--fm-lime-dark', themeMix(v['fm-lime'], '#000000', 0.45));
    root.style.setProperty('--trk-lime', v['fm-lime']);
  }
  THEME.cur = t ? { id: t.id, name: t.name, mode, vars: v } : null;
  if (!keep) { try { localStorage.setItem(THEME.key, JSON.stringify(THEME.cur)); } catch (e) {} }
  try { if (isPanelOpen('rollPanel')) renderPianoRoll(); } catch (e) {}
  try { if (typeof drawWaves === 'function') drawWaves(); } catch (e) {}
}
function themeLook(t) { const v = themeClean(t.vars); return t.look || (v ? [v['bg-app'], v['bg-panel'], v['bg-elevated'], v['fm-lime']] : ['#0a0a0a', '#101012', '#1d1d20', '#90AF2F']); }
function themeCard(t, extra) {
  const [a, b, c, d] = themeLook(t), on = THEME.cur ? THEME.cur.id === t.id : t.id === 'fm-dark';
  return '<div class="th-card' + (on ? ' on' : '') + '" data-th="' + esc(t.id) + '" role="button" tabindex="0">' +
    '<div class="th-prev" style="background:' + a + '"><i style="background:' + b + '"></i><i style="background:' + c + '"></i><s style="background:' + d + '"></s><u style="background:' + d + '"></u></div>' +
    '<b>' + esc(t.name) + '</b><small>' + esc(extra || (t.mode === 'light' ? 'Light' : 'Dark')) + '</small>' + (t.mine ? '<button class="myt-del" data-thdel="' + esc(t.id) + '" aria-label="Delete this theme">&#10005;</button>' : '') + '</div>';
}
async function themeLists() {
  const mine = [], community = [];
  if (mytSignedIn()) {
    const { data } = await fmDb.from('fm_studio_themes').select('id,user_id,author_name,name,mode,vars,is_public,uses').order('uses', { ascending: false }).limit(80);
    (data || []).forEach(t => { if (!themeClean(t.vars)) return; (t.user_id === session.user.id ? mine : community).push(Object.assign({ mine: t.user_id === session.user.id }, t)); });
  }
  try { (JSON.parse(localStorage.getItem('fm-my-themes') || '[]')).forEach(t => { if (themeClean(t.vars)) mine.push(Object.assign({ mine: true, local: true }, t)); }); } catch (e) {}
  return { mine, community };
}
function openThemes(tab) {
  let m = $('themeModal');
  if (!m) { m = document.createElement('div'); m.id = 'themeModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  tab = tab || 'looks';
  m.innerHTML = '<div class="modal th-modal" role="dialog" aria-label="Themes"><div class="modal-head"><h3>&#127912; Themes</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div>' +
    '<div class="th-tabs">' + [['looks', '&#127912; Looks'], ['community', '&#127758; Community'], ['make', '&#9998;&#65039; Make your own']].map(([k, l]) => '<button class="tab' + (k === tab ? ' active' : '') + '" data-thtab="' + k + '">' + l + '</button>').join('') + '</div><div class="th-body"></div></div>';
  m.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  m.querySelectorAll('[data-thtab]').forEach(b => b.onclick = () => openThemes(b.dataset.thtab));
  m.classList.add('open');
  const body = m.querySelector('.th-body');
  if (tab === 'make') return themeEditor(body);
  body.innerHTML = '<div class="fx-note">Loading themes...</div>';
  themeLists().then(({ mine, community }) => {
    const list = tab === 'looks' ? THEMES_BUILTIN.concat(mine) : community;
    body.innerHTML = list.length ? '<div class="th-grid">' + list.map(t => themeCard(t, tab === 'community' ? 'by ' + (t.author_name || 'a producer') + (t.uses ? ' &#9889; ' + t.uses : '') : t.mine ? (t.is_public ? 'Yours, shared' : 'Yours') : '')).join('') + '</div>'
      : '<div class="myt-empty">&#11088; Make a theme and tick Share to put it here for every producer.</div>';
    body.querySelectorAll('[data-th]').forEach(el => {
      const t = list.find(x => String(x.id) === el.dataset.th);
      const go = ev => { if (ev.target.closest('[data-thdel]')) return; themeApply(t); if (tab === 'community' && mytSignedIn()) fmDb.rpc('fm_studio_count_use', { kind: 'theme', item: t.id }); body.querySelectorAll('.th-card').forEach(c => c.classList.toggle('on', c === el)); showToast(t.name + ' theme on'); };
      el.onclick = go; el.onkeydown = ev => { if (ev.key === 'Enter') go(ev); };
    });
    body.querySelectorAll('[data-thdel]').forEach(b => b.onclick = async ev => {
      ev.stopPropagation(); const t = list.find(x => String(x.id) === b.dataset.thdel); if (!confirm('Delete the theme "' + t.name + '"?')) return;
      if (t.local) { try { localStorage.setItem('fm-my-themes', JSON.stringify(JSON.parse(localStorage.getItem('fm-my-themes') || '[]').filter(x => x.id !== t.id))); } catch (e) {} }
      else await fmDb.from('fm_studio_themes').delete().eq('id', t.id);
      if (THEME.cur && THEME.cur.id === t.id) themeApply(THEMES_BUILTIN[0]);
      openThemes(tab);
    });
  });
}
function themeEditor(body) {
  const base = THEME.cur && THEME.cur.vars ? THEME.cur : THEMES_BUILTIN[2];
  const draft = { id: 'draft', name: '', mode: base.mode || 'dark', vars: Object.assign({}, themeClean(base.vars) || themeClean(THEMES_BUILTIN[2].vars)) };
  const before = THEME.cur;
  body.innerHTML = '<div class="th-make"><div class="th-swatches">' + THEME_KEYS.map(([k, l]) => '<label class="th-sw"><input type="color" data-k="' + k + '" value="' + draft.vars[k] + '"><span>' + l + '</span></label>').join('') + '</div>' +
    '<div class="th-mode"><button class="d3-tb" data-mode="dark">&#127769; Dark</button><button class="d3-tb" data-mode="light">&#9728;&#65039; Light</button></div>' +
    '<div class="th-save"><input maxlength="40" placeholder="Name your theme"><label class="chp-share"><input type="checkbox"> Share with everyone</label><button class="d3-tb" data-undo>Back to my theme</button><button class="d3-tb on" data-save>Save</button></div>' +
    '<p class="fx-note">Pick a colour and FM Studio changes as you go.</p></div>';
  const live = () => { body.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === draft.mode)); themeApply(draft, true); };
  body.querySelectorAll('input[type=color]').forEach(i => i.oninput = () => { draft.vars[i.dataset.k] = i.value; live(); });
  body.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { draft.mode = b.dataset.mode; live(); });
  body.querySelector('[data-undo]').onclick = () => { themeApply(before && before.id !== 'draft' ? before : THEMES_BUILTIN[0]); openThemes('looks'); };
  body.querySelector('[data-save]').onclick = async () => {
    const nm = body.querySelector('.th-save input[maxlength]'), share = body.querySelector('.th-save input[type=checkbox]').checked, name = nm.value.trim();
    if (!name) { nm.focus(); return; }
    const vars = themeClean(draft.vars); let id = null;
    if (mytSignedIn()) {
      const { data, error } = await fmDb.from('fm_studio_themes').insert({ author_name: await mytAuthor(), name, mode: draft.mode, vars, is_public: share }).select('id').single();
      if (!error && data) id = data.id;
    }
    if (!id) { id = uid('th'); try { const l = JSON.parse(localStorage.getItem('fm-my-themes') || '[]'); l.unshift({ id, name, mode: draft.mode, vars }); localStorage.setItem('fm-my-themes', JSON.stringify(l.slice(0, 30))); } catch (e) {} }
    themeApply({ id, name, mode: draft.mode, vars });
    showToast('Saved "' + name + '"' + (share ? (mytSignedIn() ? ' and shared it with everyone' : ' on this device. Sign in to share it.') : ''));
    openThemes('looks');
  };
  live();
}
function wireThemes() {
  try { const saved = JSON.parse(localStorage.getItem(THEME.key) || 'null'); if (saved) themeApply(saved, true); } catch (e) {}
  const old = document.querySelector('#fileMenu [data-f="theme"]');
  if (old) { old.dataset.f = 'themes'; old.innerHTML = 'Themes'; old.title = 'Pick a look, make your own, share it'; }
  $('fileMenu').addEventListener('click', ev => { if (ev.target.closest('[data-f="themes"]')) openThemes('looks'); });
  const css = document.createElement('style');
  css.textContent = '.modal.th-modal{width:min(760px,94vw);max-width:760px;max-height:92vh;overflow-y:auto}.th-tabs{display:flex;gap:6px;margin:4px 0 12px;flex-wrap:wrap}.th-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}' +
    '.th-card{position:relative;display:flex;flex-direction:column;gap:4px;padding:10px;border-radius:14px;border:1px solid var(--border);background:var(--bg-surface);cursor:pointer;color:var(--text-primary)}.th-card.on{border-color:var(--fm-lime);box-shadow:0 0 0 1px var(--fm-lime)}.th-card b{font-size:13px}.th-card small{font-size:11px;color:var(--text-secondary)}' +
    '.th-prev{position:relative;height:74px;border-radius:9px;overflow:hidden;border:1px solid rgba(127,127,127,.25)}.th-prev i{position:absolute;left:8px;right:8px;height:16px;border-radius:5px}.th-prev i:nth-child(1){top:8px}.th-prev i:nth-child(2){top:30px;right:40px}.th-prev s{position:absolute;left:8px;top:54px;width:46px;height:10px;border-radius:5px}.th-prev u{position:absolute;right:10px;top:30px;width:22px;height:22px;border-radius:50%}' +
    '.th-swatches{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.th-sw{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:11px;color:var(--text-secondary);cursor:pointer}.th-sw input{width:100%;height:46px;border:1px solid var(--border);border-radius:10px;background:none;padding:2px;cursor:pointer}' +
    '.th-mode{display:flex;gap:8px;margin:14px 0}.th-save{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.th-save input[maxlength]{flex:1;min-width:160px;background:var(--bg-input);border:1px solid var(--border);color:var(--text-primary);border-radius:8px;padding:9px 11px;font:inherit;font-size:13px}' +
    '@media (max-width:600px){.th-swatches{grid-template-columns:repeat(4,1fr);gap:6px}.th-grid{grid-template-columns:repeat(2,1fr);gap:8px}.th-sw input{height:40px}}' +
    'html.fm-custom-theme .topbar{background:var(--gloss),linear-gradient(180deg,var(--bg-elevated),var(--bg-panel))!important}html.fm-custom-theme .sidebar{background:var(--gloss),linear-gradient(180deg,var(--bg-panel),var(--bg-surface))!important}html.fm-custom-theme .pf{background-color:var(--bg-surface)!important;background-image:radial-gradient(120% 90% at 20% 0%,color-mix(in srgb,var(--pf-accent) 16%,transparent),transparent 60%),linear-gradient(180deg,var(--bg-elevated),var(--bg-app))!important}html.fm-custom-theme .knob-dial,html.fm-custom-theme .mk{background:radial-gradient(circle at 30% 30%,var(--bg-elevated),var(--bg-input))!important}html.fm-custom-theme body{background:radial-gradient(1200px 600px at 50% -10%,color-mix(in srgb,var(--fm-lime) 7%,transparent),transparent 60%),var(--bg-app)}';
  document.head.appendChild(css);
}

/* ============================================================
   LOCKED PROJECT FILES: a saved project file only opens in FM Studio,
   for the producer who saved it and the producers on that project's team
============================================================ */
const LOCK_MAGIC = 'FMSTUDIO-LOCKED\n';
const b64e = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function lockPipe(data, stream) { if (typeof CompressionStream === 'undefined') return data; return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer()); }
async function lockedSave() {
  if (!requirePro('file')) return;
  if (!mytSignedIn()) { if (typeof requireSignIn === 'function') requireSignIn('save a project file'); return; }
  showToast('Locking your project file...');
  try {
    const audio = {};
    for (const id of Object.keys(project.samples)) if (runtime.blobs[id]) audio[id] = await blobToDataUrl(runtime.blobs[id]);
    const plain = new TextEncoder().encode(JSON.stringify({ app: 'FM Studio', version: FM_CONFIG.version, project: JSON.parse(snapshot()), audio }));
    const zipped = typeof CompressionStream !== 'undefined' ? await lockPipe(plain, new CompressionStream('gzip')) : plain;
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const raw = await crypto.subtle.exportKey('raw', key), iv = crypto.getRandomValues(new Uint8Array(12));
    const { data, error } = await fmDb.from('fm_studio_file_keys').insert({ title: (project.title || 'Project').slice(0, 120), key: b64e(raw), project_id: state.cloudId || null }).select('id').single();
    if (error || !data) throw error || new Error('no key row');
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, zipped);
    const head = JSON.stringify({ app: 'FM Studio', locked: 1, fid: data.id, iv: b64e(iv), gz: zipped !== plain ? 1 : 0, title: project.title || '' });
    downloadBlob(new Blob([LOCK_MAGIC, head, '\n', cipher], { type: 'application/octet-stream' }), exportName() + '.fmstudio');
    showToast('Project file saved. It opens in FM Studio for you and your project team.');
  } catch (e) { console.warn('[locked file]', e); showToast('The project file could not be saved. Check your connection and try again.'); }
}
async function lockedOpen(file, plainOpen) {
  const buf = new Uint8Array(await file.arrayBuffer()), magic = new TextEncoder().encode(LOCK_MAGIC);
  const isLocked = buf.length > magic.length && magic.every((c, i) => buf[i] === c);
  if (!isLocked) return plainOpen(file);
  if (!requirePro('file')) return;
  if (!mytSignedIn()) { if (typeof requireSignIn === 'function') requireSignIn('open this project file'); return; }
  try {
    let nl = magic.length; while (nl < buf.length && buf[nl] !== 10) nl++;
    const head = JSON.parse(new TextDecoder().decode(buf.subarray(magic.length, nl)));
    const { data: k } = await fmDb.rpc('fm_studio_file_key', { fid: head.fid });
    if (!k) { showToast('This project belongs to another producer. Ask them to add you to the project team.'); return; }
    const key = await crypto.subtle.importKey('raw', b64d(k), 'AES-GCM', false, ['decrypt']);
    let out = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(head.iv) }, key, buf.subarray(nl + 1)));
    if (head.gz) out = await lockPipe(out, new DecompressionStream('gzip'));
    return plainOpen(new File([out], file.name, { type: 'application/json' }));
  } catch (e) { console.warn('[locked open]', e); showToast('That file is not an FM Studio project'); }
}
function wireLockedFiles() {
  const plainOpen = window.openProjectFile;
  window.saveProjectFile = lockedSave;
  window.openProjectFile = file => lockedOpen(file, plainOpen);
  // the Publish window button was wired straight to the old function
  document.addEventListener('click', ev => { if (ev.target.closest('#pubFile')) { ev.stopImmediatePropagation(); ev.preventDefault(); lockedSave(); } }, true);
}


/* ---------- phones: the seeker is pinned at the front ----------
   On a phone the green seeker always sits just to the right of the track names. While the song plays, the song
   scrolls under it. Dragging the lanes moves through the song: let go and it lands on the nearest bar.
   Rules (tweak here): PIN.settle is how long after the last drag the seeker lands. */
const PIN = { drag: false, ours: false, t: 0, settle: 180 };
(function () {
  const phone = () => typeof isMobile === 'function' && isMobile();
  const sc = () => $('timelineScroll');
  const atX = () => BAR_W * (state.bar + state.step / stepsPerBar());
  const scrollTo = x => { const s = sc(); if (!s || Math.abs(s.scrollLeft - x) < 0.5) return; PIN.ours = true; s.scrollLeft = x; requestAnimationFrame(() => { PIN.ours = false; }); };
  const prev = window.updatePlayheadUI;
  window.updatePlayheadUI = function (follow) {
    const r = prev.apply(this, arguments);
    if (phone() && state.mode === 'song' && !PIN.drag) scrollTo(atX());
    return r;
  };
  const wire = () => {
    const s = sc(); if (!s) return;
    s.addEventListener('scroll', () => {
      if (!phone() || PIN.ours) return;
      // the finger is moving the song: the seeker stays put on screen while the song passes under it
      PIN.drag = true;
      const ph = $('playhead'); if (ph) ph.style.transform = 'translateX(' + s.scrollLeft + 'px)';
      const bar = Math.max(0, Math.round(s.scrollLeft / BAR_W)), br = $('barReadout'); if (br) br.textContent = 'Bar ' + (bar + 1) + ':1';
      clearTimeout(PIN.t);
      PIN.t = setTimeout(() => { PIN.drag = false; seekTo(Math.max(0, Math.round(s.scrollLeft / BAR_W))); scrollTo(BAR_W * state.bar); updatePlayheadUI(false); }, PIN.settle);
    }, { passive: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
