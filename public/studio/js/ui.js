/* FM Studio UI: ruler, explorer, playlist and clip editing, channel rack,
   pads and knobs, transport readouts, shortcuts and the mobile layout. */
'use strict';

const PAD_DEFS = [
  { name: 'Kick', key: '1', color: '#00E5FF', sound: 'kick' }, { name: 'Clap', key: '2', color: '#A855F7', sound: 'clap' },
  { name: 'HiHat', key: '3', color: '#8AA82C', sound: 'hat' }, { name: 'Snare', key: '4', color: '#FF9F0A', sound: 'snare' },
  { name: '808 Bass', key: 'Q', color: '#3B82F6', sound: 'bass' }, { name: 'Chord C', key: 'W', color: '#A855F7', sound: 'chord' },
  { name: 'Chord F', key: 'E', color: '#A855F7', sound: 'chordF' }, { name: 'Chord G', key: 'R', color: '#A855F7', sound: 'chordG' },
  { name: 'Vox 1', key: 'A', color: '#00E5FF', sound: 'vox' }, { name: 'Vox 2', key: 'S', color: '#00E5FF', sound: 'vox2' },
  { name: 'Perc 1', key: 'D', color: '#8AA82C', sound: 'perc' }, { name: 'Perc 2', key: 'F', color: '#8AA82C', sound: 'perc2' },
  { name: 'Riser', key: 'Z', color: '#FF9F0A', sound: 'riser' }, { name: 'Stab', key: 'X', color: '#3B82F6', sound: 'stab' },
  { name: 'Sub Drop', key: 'C', color: '#00E5FF', sound: 'sub' }, { name: 'Crash', key: 'V', color: '#8AA82C', sound: 'crash' }
];
const ADD_CHANNEL_TYPES = [
  { label: 'Kick', sound: 'kick', group: 'Drums' }, { label: 'Clap', sound: 'clap', group: 'Drums' },
  { label: 'Hi-Hat', sound: 'hat', group: 'Drums' }, { label: 'Snare', sound: 'snare', group: 'Drums' },
  { label: 'Percussion', sound: 'perc', group: 'Drums' }, { label: 'Synth (piano roll)', type: 'synth', group: 'Instruments' },
  { label: '808 Sub (piano roll)', type: 'synth', preset: '808 Sub', group: 'Instruments' },
  { label: 'Vocal Chop', sound: 'vox', group: 'Voice' }, { label: 'Audio track', type: 'audio', group: 'Voice' }
];

/* ============================================================
   RULER
============================================================ */
function renderRuler() {
  const ruler = $('rulerBars');
  let html = '';
  for (let i = 1; i <= TOTAL_BARS; i++) html += '<div class="ruler-bar' + ((i - 1) % 4 === 0 ? ' major' : '') + '">' + i + '</div>';
  project.tempoMap.forEach(m => { html += '<span class="tempo-flag" style="left:' + (m.bar * BAR_W) + 'px">' + m.bpm + '</span>'; });
  html += '<span class="cursor-flag" id="cursorFlag" style="left:' + (state.cursorBar * BAR_W) + 'px"></span>';
  ruler.innerHTML = html;
  $('songLen').textContent = songBars() + ' BARS';
}
function setCursor(bar) {
  state.cursorBar = clamp(bar, 0, TOTAL_BARS - 1);
  if (!state.isPlaying) { state.bar = state.cursorBar; state.step = 0; }
  const f = $('cursorFlag'); if (f) f.style.left = (state.cursorBar * BAR_W) + 'px';
  updatePlayheadUI(); updateRackFooter();
}

/* ============================================================
   PLAYLIST
============================================================ */
function clipHtml(tr, c, ci, highlight) {
  const sel = (state.selClip && state.selClip.trackId === tr.id && state.selClip.index === ci) || (state.sel && state.sel.keys.includes(tr.id + '@' + c.start));
  const missing = c.kind === 'audio' && !runtime.buffers[c.sample];
  let label = c.kind === 'audio' ? ((project.samples[c.sample] || {}).name || 'Audio') : tr.name;
  let inner = '';
  if (c.kind === 'audio') inner = '<canvas class="wave" data-ti="' + tr.id + '" data-ci="' + ci + '"></canvas>';
  else if (tr.type === 'synth') {
    const ps = patSteps(), ns = tr.notes;
    const lo = ns.length ? Math.min(...ns.map(n => n.p)) : 48, hi = ns.length ? Math.max(...ns.map(n => n.p)) : 72, span = Math.max(12, hi - lo + 1);
    inner = '<div class="notes-mini">' + ns.map(n => '<i style="left:' + (n.s / ps * 100) + '%;width:' + Math.max(1, n.l / ps * 100) + '%;top:' + ((1 - (n.p - lo + 0.5) / span) * 100) + '%"></i>').join('') + '</div>';
  } else {
    inner = '<div class="pl-clip-bars">' + tr.steps.slice(0, patSteps()).map(on => '<div class="pl-step-pip' + (on ? ' on' : '') + '"></div>').join('') + '</div>';
  }
  return '<div class="pl-clip' + (sel ? ' selected' : '') + (highlight ? ' pulse-new' : '') + (missing ? ' missing' : '') + '" data-ti="' + tr.id + '" data-ci="' + ci + '" style="left:' + (c.start * BAR_W) + 'px;width:' + (c.len * BAR_W - 2) + 'px;">' +
    '<div class="pl-clip-head"><span style="overflow:hidden;text-overflow:ellipsis;">' + esc(label) + ' - ' + c.len + (missing ? ' - audio not loaded' : '') + '</span>' +
    '<span><button class="pl-clip-del" data-act="split" title="Split at the cursor" aria-label="Split clip">&#9986;</button><button class="pl-clip-del" data-act="delclip" title="Remove clip" aria-label="Remove clip">&#10005;</button></span></div>' +
    inner + '<span class="rz l"></span><span class="rz r"></span></div>';
}

function autoSvg(tr) {
  const ae = state.autoEdit && state.autoEdit.id === tr.id ? state.autoEdit.param : null;
  const param = ae || (tr.auto.vol.length ? 'vol' : tr.auto.pan.length ? 'pan' : null);
  if (!param) return '';
  const pts = tr.auto[param].slice().sort((a, b) => a.bar - b.bar);
  const W = TOTAL_BARS * BAR_W;
  const y = v => (1 - v) * 100;
  const line = pts.map(p => (p.bar * BAR_W) + ',' + y(param === 'vol' ? p.v / 1.2 : p.v)).join(' ');
  const col = param === 'vol' ? 'var(--trk-blue)' : 'var(--trk-amber)';
  return '<svg class="auto-svg" data-ti="' + tr.id + '" data-param="' + param + '" viewBox="0 0 ' + W + ' 100" preserveAspectRatio="none">' +
    (ae ? '<rect x="0" y="0" width="' + W + '" height="100" fill="transparent" data-auto-bg="1"></rect>' : '') +
    (pts.length > 1 ? '<polyline points="' + line + '" fill="none" stroke="' + col + '" stroke-width="2" vector-effect="non-scaling-stroke"></polyline>' : '') +
    pts.map((p, i) => '<circle data-pi="' + i + '" cx="' + (p.bar * BAR_W) + '" cy="' + y(param === 'vol' ? p.v / 1.2 : p.v) + '" r="4" fill="' + col + '" vector-effect="non-scaling-stroke" style="cursor:pointer"></circle>').join('') +
    '</svg>';
}

function renderPlaylist(highlightId) {
  const container = $('tracksContainer'), playhead = $('playhead');
  container.innerHTML = ''; container.appendChild(playhead);
  if (!project.tracks.length) {
    const d = document.createElement('div'); d.className = 'timeline-empty';
    d.textContent = 'Add a track, import audio, or open a template from the Project menu to start.';
    container.appendChild(d);
  }
  project.tracks.forEach(tr => {
    const row = document.createElement('div');
    row.className = 'track-row ' + (tr.view === 'collapsed' ? 'collapsed' : tr.view === 'expanded' ? 'expanded' : '') + (tr.id === state.selected ? ' selected' : '');
    row.style.setProperty('--trk-color', tr.color);
    row.dataset.id = tr.id;
    const ae = state.autoEdit && state.autoEdit.id === tr.id ? state.autoEdit.param : null;
    const typeLbl = tr.type === 'synth' ? 'SYNTH' : tr.type === 'audio' ? 'AUDIO' : 'DRUM';
    row.innerHTML =
      '<div class="track-header">' +
        '<div class="th-top"><span class="th-name" title="Double-click to rename"><span class="type-chip">' + typeLbl + '</span>' + tr.num + ' ' + esc(tr.name) + '</span>' +
          '<div class="th-actions">' +
            '<button class="mini-btn mute' + (tr.muted ? ' active' : '') + '" data-act="mute" title="Mute">M</button>' +
            '<button class="mini-btn solo' + (tr.solo ? ' active' : '') + '" data-act="solo" title="Solo">S</button>' +
            '<button class="mini-btn fx' + (tr.fx ? ' active' : '') + '" data-act="fx" title="FX chain">FX</button>' +
            '<button class="mini-btn auto' + (ae ? ' active' : '') + '" data-act="auto" title="Automation: volume, then pan">' + (ae === 'pan' ? 'A:P' : ae === 'vol' ? 'A:V' : 'A') + '</button>' +
            '<button class="mini-btn" data-act="more" title="More">&#8942;</button>' +
          '</div></div>' +
        '<div class="th-controls"><span>Vol</span><input type="range" min="0" max="1.2" step="0.01" value="' + tr.vol + '" data-act="vol" data-vol-for="' + tr.id + '" aria-label="Volume" />' +
          '<span style="font-family:var(--font-mono);min-width:26px;" data-vol-lbl="' + tr.id + '">' + Math.round(tr.vol * 100) + '%</span></div>' +
      '</div>' +
      '<div class="track-lane' + (ae ? ' auto-edit' : '') + '" data-ti="' + tr.id + '">' +
        (state.sel && state.sel.trackIds.includes(tr.id) ? '<div class="range-hl" style="left:' + (state.sel.from * BAR_W) + 'px;width:' + ((state.sel.to - state.sel.from) * BAR_W) + 'px"></div>' : '') +
        tr.clips.map((c, ci) => clipHtml(tr, c, ci, highlightId === tr.id)).join('') + autoSvg(tr) + '</div>';
    wireTrackRow(row, tr);
    container.appendChild(row);
  });
  drawWaves();
  renderRuler();
}

function drawWaves() {
  document.querySelectorAll('canvas.wave').forEach(cv => {
    const tr = trackById(cv.dataset.ti); if (!tr) return;
    const c = tr.clips[+cv.dataset.ci]; if (!c) return;
    const pk = runtime.peaks[c.sample], buf = runtime.buffers[c.sample];
    const w = cv.clientWidth || 100, h = cv.clientHeight || 30;
    cv.width = w; cv.height = h;
    if (!pk || !buf) return;
    const g = cv.getContext('2d');
    g.fillStyle = getComputedStyle(cv.closest('.track-row')).getPropertyValue('--trk-color') || '#8AA82C';
    const clipSecs = secondsBetween(c.start, c.start + c.len);
    for (let x = 0; x < w; x++) {
      const t = (c.offset || 0) + (x / w) * clipSecs;
      if (t > buf.duration) break;
      const v = pk[Math.min(pk.length - 1, Math.floor(t / buf.duration * pk.length))] || 0;
      const bh = Math.max(1, v * h * 0.9);
      g.fillRect(x, (h - bh) / 2, 1, bh);
    }
  });
}

function wireTrackRow(row, tr) {
  row.querySelector('.track-header').addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]');
    if (!el) { selectTrack(tr.id); return; }
    const act = el.dataset.act;
    if (act === 'mute') { commit(); tr.muted = !tr.muted; applyMixAll(); renderAll(); }
    else if (act === 'solo') { commit(); tr.solo = !tr.solo; applyMixAll(); renderAll(); }
    else if (act === 'fx') { openFxPanel(tr.id); }
    else if (act === 'auto') {
      const cur = state.autoEdit && state.autoEdit.id === tr.id ? state.autoEdit.param : null;
      state.autoEdit = cur === null ? { id: tr.id, param: 'vol' } : cur === 'vol' ? { id: tr.id, param: 'pan' } : null;
      if (state.autoEdit) { tr.view = 'expanded'; showToast('Click the lane to add ' + (state.autoEdit.param === 'vol' ? 'volume' : 'pan') + ' points. Click a point to remove it.'); }
      renderPlaylist();
    }
    else if (act === 'more') openTrackMenu(tr, el);
  });
  row.querySelector('.th-name').addEventListener('dblclick', () => renameTrack(tr));
  const vol = row.querySelector('[data-act="vol"]');
  vol.addEventListener('pointerdown', () => commit(), { once: true });
  vol.addEventListener('input', ev => {
    tr.vol = parseFloat(ev.target.value);
    const lbl = row.querySelector('[data-vol-lbl]'); if (lbl) lbl.textContent = Math.round(tr.vol * 100) + '%';
    if (live) applyStripMix(live.e, tr); markDirty();
  });

  const lane = row.querySelector('.track-lane');
  lane.addEventListener('pointerdown', ev => {
    if ((ev.target !== lane && !ev.target.classList.contains('range-hl')) || ev.button !== 0) return;
    if (state.autoEdit && state.autoEdit.id === tr.id) return;
    startMarquee(ev);
  });
  // Clips: select, drag, resize, split, delete
  lane.querySelectorAll('.pl-clip').forEach(el => wireClip(el, tr));
  // Automation editing
  const svg = lane.querySelector('.auto-svg');
  if (svg && state.autoEdit && state.autoEdit.id === tr.id) {
    svg.addEventListener('click', ev => {
      const param = svg.dataset.param;
      const circ = ev.target.closest('circle');
      commit();
      const sorted = tr.auto[param].slice().sort((a, b) => a.bar - b.bar);
      if (circ) { sorted.splice(+circ.dataset.pi, 1); tr.auto[param] = sorted; }
      else {
        const r = lane.getBoundingClientRect();
        const bar = Math.round(((ev.clientX - r.left) / BAR_W) * 4) / 4;
        const v = clamp(1 - (ev.clientY - r.top) / r.height, 0, 1);
        tr.auto[param] = sorted.filter(p => Math.abs(p.bar - bar) > 0.01).concat([{ bar, v: param === 'vol' ? v * 1.2 : v }]);
      }
      renderPlaylist();
    });
  }
  // Audio drops onto this lane
  lane.addEventListener('dragover', ev => { if (hasFiles(ev)) { ev.preventDefault(); lane.classList.add('lane-drop'); } });
  lane.addEventListener('dragleave', () => lane.classList.remove('lane-drop'));
  lane.addEventListener('drop', ev => {
    if (!hasFiles(ev)) return;
    ev.preventDefault(); ev.stopPropagation(); lane.classList.remove('lane-drop');
    const r = lane.getBoundingClientRect();
    const bar = clamp(Math.floor((ev.clientX - r.left) / BAR_W), 0, TOTAL_BARS - 1);
    importFiles(ev.dataTransfer.files, tr.type === 'audio' ? tr : null, bar);
  });
  lane.addEventListener('dblclick', ev => {
    if (ev.target !== lane || tr.type === 'audio') return;
    const r = lane.getBoundingClientRect();
    state.cursorBar = clamp(Math.floor((ev.clientX - r.left) / BAR_W), 0, TOTAL_BARS - 1);
    sendToTrack(tr);
  });
}

function hasFiles(ev) { return ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('Files'); }

function wireClip(el, tr) {
  const ci = +el.dataset.ci;
  el.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    ev.stopPropagation();
    if (b.dataset.act === 'delclip') { commit(); tr.clips.splice(ci, 1); state.selClip = null; renderAll(); }
    else if (b.dataset.act === 'split') splitClip(tr, ci);
  });
  el.addEventListener('pointerdown', ev => {
    if (ev.target.closest('[data-act]')) return;
    ev.preventDefault();
    const c = tr.clips[ci];
    const key = tr.id + '@' + c.start;
    const multi = state.sel && state.sel.keys.length > 1 && state.sel.keys.includes(key);
    if (ev.shiftKey && state.sel) { if (!state.sel.keys.includes(key)) { state.sel.keys.push(key); if (!state.sel.trackIds.includes(tr.id)) state.sel.trackIds.push(tr.id); state.sel.from = Math.min(state.sel.from, c.start); state.sel.to = Math.max(state.sel.to, c.start + c.len); } el.classList.add('selected'); return; }
    state.selClip = { trackId: tr.id, index: ci }; state.selected = tr.id;
    if (!multi) {
      state.sel = { from: c.start, to: c.start + c.len, trackIds: [tr.id], keys: [key] };
      document.querySelectorAll('.pl-clip.selected').forEach(x => x.classList.remove('selected'));
      document.querySelectorAll('.range-hl').forEach(x => x.remove());
      el.classList.add('selected');
    }
    const mode = ev.target.classList.contains('r') ? 'r' : ev.target.classList.contains('l') ? 'l' : 'move';
    const sx = ev.clientX, orig = { start: c.start, len: c.len, offset: c.offset || 0 };
    let moved = false, dBars = 0, targetTrack = tr;
    el.setPointerCapture(ev.pointerId);
    el.classList.add('dragging');
    const onMove = e2 => {
      dBars = Math.round((e2.clientX - sx) / BAR_W);
      if (dBars !== 0) moved = true;
      if (mode === 'move' && multi) {
        document.querySelectorAll('.pl-clip.selected').forEach(x => { x.style.transform = 'translateX(' + (dBars * BAR_W) + 'px)'; });
      } else if (mode === 'move') {
        el.style.left = (clamp(orig.start + dBars, 0, TOTAL_BARS - orig.len) * BAR_W) + 'px';
        if (c.kind === 'audio') {
          const hit = document.elementFromPoint(e2.clientX, e2.clientY);
          const rowEl = hit && hit.closest('.track-row');
          const t2 = rowEl && trackById(rowEl.dataset.id);
          if (t2 && t2.type === 'audio') { targetTrack = t2; if (t2 !== tr) moved = true; }
        }
      } else if (mode === 'r') {
        el.style.width = (Math.max(1, orig.len + dBars) * BAR_W - 2) + 'px';
      } else {
        const d = clamp(dBars, -orig.start, orig.len - 1);
        el.style.left = ((orig.start + d) * BAR_W) + 'px'; el.style.width = ((orig.len - d) * BAR_W - 2) + 'px';
      }
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp);
      el.classList.remove('dragging');
      if (!moved) return;
      if (multi && mode === 'move') { moveSelection(dBars); return; }
      const next = Object.assign({}, c);
      if (mode === 'move') next.start = clamp(orig.start + dBars, 0, TOTAL_BARS - orig.len);
      else if (mode === 'r') next.len = clamp(orig.len + dBars, 1, TOTAL_BARS - orig.start);
      else {
        const d = clamp(dBars, -orig.start, orig.len - 1);
        next.start = orig.start + d; next.len = orig.len - d;
        next.offset = c.kind === 'audio' ? Math.max(0, orig.offset + (d >= 0 ? secondsBetween(orig.start, orig.start + d) : -secondsBetween(orig.start + d, orig.start))) : Math.max(0, orig.offset + d);
      }
      const others = (targetTrack === tr ? tr.clips.filter((_, i) => i !== ci) : targetTrack.clips);
      const overlap = others.some(o => next.start < o.start + o.len && o.start < next.start + next.len);
      if (overlap) { showToast('Clips cannot overlap on one track'); renderPlaylist(); return; }
      commit();
      if (targetTrack !== tr) { tr.clips.splice(ci, 1); targetTrack.clips.push(next); targetTrack.clips.sort((a, b) => a.start - b.start); state.selClip = null; }
      else { tr.clips[ci] = next; tr.clips.sort((a, b) => a.start - b.start); state.selClip = { trackId: tr.id, index: tr.clips.indexOf(next) }; }
      renderAll();
    };
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
  });
}

function splitClip(tr, ci) {
  const c = tr.clips[ci];
  if (c.len < 2) { showToast('A one-bar clip cannot be split'); return; }
  const at = state.cursorBar > c.start && state.cursorBar < c.start + c.len ? state.cursorBar : c.start + Math.floor(c.len / 2);
  commit();
  const leftLen = at - c.start;
  const right = Object.assign({}, c, { start: at, len: c.len - leftLen, offset: c.kind === 'audio' ? (c.offset || 0) + secondsBetween(c.start, at) : (c.offset || 0) + leftLen });
  c.len = leftLen;
  tr.clips.splice(ci + 1, 0, right);
  renderAll(); showToast('Split at bar ' + (at + 1));
}

function renameTrack(tr) {
  const name = prompt('Track name', tr.name);
  if (name && name.trim()) { commit(); tr.name = name.trim().slice(0, 40); renderAll(); }
}

function openTrackMenu(tr, anchor) {
  closeMenus();
  const m = document.createElement('div');
  m.className = 'drop-menu open'; m.id = 'trackMenu';
  m.style.position = 'fixed';
  const r = anchor.getBoundingClientRect();
  m.style.top = (r.bottom + 4) + 'px'; m.style.left = Math.min(window.innerWidth - 230, r.left) + 'px'; m.style.right = 'auto';
  const items = [['rename', 'Rename'], ['height', 'Change height'], ['dup', 'Duplicate track'], ['clearauto', 'Clear automation']];
  if (tr.type === 'synth') items.unshift(['roll', 'Open piano roll']);
  if (tr.type === 'audio') items.unshift(['arm', 'Record into this track']);
  items.push(['delete', 'Delete track']);
  m.innerHTML = items.map(([k, l]) => '<button data-k="' + k + '">' + l + '</button>').join('');
  m.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const k = b.dataset.k; m.remove();
    if (k === 'rename') renameTrack(tr);
    else if (k === 'height') { tr.view = tr.view === 'normal' ? 'expanded' : tr.view === 'expanded' ? 'collapsed' : 'normal'; renderPlaylist(); }
    else if (k === 'dup') { commit(); const copy = normalizeProject({ tracks: [JSON.parse(JSON.stringify(tr))] }).tracks[0]; copy.id = uid('t'); copy.name = tr.name + ' copy'; copy.num = String(project.tracks.length + 1).padStart(2, '0'); project.tracks.push(copy); if (live) buildStrip(live.e, copy); renderAll(); }
    else if (k === 'clearauto') { commit(); tr.auto = { vol: [], pan: [] }; applyMixAll(); renderPlaylist(); }
    else if (k === 'roll') openPianoRoll(tr.id);
    else if (k === 'arm') { state.selected = tr.id; armRecording(true); }
    else if (k === 'delete') { if (confirm('Delete ' + tr.name + '?')) { commit(); project.tracks = project.tracks.filter(t => t !== tr); if (live && live.e.strips[tr.id]) { disposeStrip(live.e.strips[tr.id]); delete live.e.strips[tr.id]; } renumber(); renderAll(); } }
  });
  document.body.appendChild(m);
  setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', off); } }), 0);
}
function renumber() { project.tracks.forEach((t, i) => { t.num = String(i + 1).padStart(2, '0'); }); }

function selectTrack(id) { state.selected = id; renderPlaylist(); renderChannelRack(); if (isPanelOpen('rollPanel')) { const t = trackById(id); if (t && t.type === 'synth') openPianoRoll(id); } }

/* ---- Audio import ---- */
async function importFiles(files, targetTrack, bar) {
  const list = Array.from(files || []).filter(f => /^audio\//.test(f.type) || /\.(wav|mp3|ogg|flac|m4a|aac|webm)$/i.test(f.name));
  if (!list.length) { showToast('Drop WAV, MP3, OGG or FLAC files'); return; }
  ensureAudio();
  let at = bar == null ? state.cursorBar : bar;
  for (const f of list) {
    try {
      showToast('Loading ' + f.name + '...');
      const id = await addSampleFromBlob(f, f.name.replace(/\.[^.]+$/, ''));
      commit();
      let tr = targetTrack;
      if (!tr) {
        tr = newTrack({ name: project.samples[id].name.slice(0, 24), type: 'audio', group: 'Voice', sound: null });
        project.tracks.push(tr); renumber();
        if (live) buildStrip(live.e, tr);
      }
      const len = Math.max(1, Math.ceil(project.samples[id].dur / secondsBetween(at, at + 1) - 0.02));
      const clip = placeAudioClip(tr, at, id, len, 0);
      if (!clip) { showToast('No room left on ' + tr.name); continue; }
      state.selected = tr.id;
      targetTrack = null; // each further file gets its own track
    } catch (err) { console.warn(err); showToast(f.name + ' could not be read'); }
  }
  renderAll(); renderSamples();
}
function addAudioToTimeline(sampleId) {
  if (!runtime.buffers[sampleId]) { showToast('That audio is not loaded on this device'); return; }
  commit();
  const tr = newTrack({ name: project.samples[sampleId].name.slice(0, 24), type: 'audio', group: 'Voice', sound: null });
  project.tracks.push(tr); renumber(); if (live) buildStrip(live.e, tr);
  placeAudioClip(tr, state.cursorBar, sampleId, Math.max(1, Math.ceil(project.samples[sampleId].dur / secondsBetween(state.cursorBar, state.cursorBar + 1))), 0);
  renderAll();
}

/* ============================================================
   CHANNEL RACK
============================================================ */
function rackTracks() { const f = $('crFilter').value; return project.tracks.filter(tr => tr.type !== 'audio' && (f === 'ALL' || tr.group === f)); }

function miniKnob({ value, min, max, def, title, cls, onInput, onStart }) {
  const el = document.createElement('div');
  el.className = 'mk ' + (cls || ''); el.title = title;
  el.innerHTML = '<div class="mk-ind"></div>';
  const ind = el.firstChild;
  let v = value;
  const sync = () => { ind.style.transform = 'rotate(' + (-135 + ((v - min) / (max - min)) * 270) + 'deg)'; };
  sync();
  let dragging = false, sy = 0, sv = 0;
  el.addEventListener('pointerdown', ev => { ev.stopPropagation(); dragging = true; sy = ev.clientY; sv = v; el.setPointerCapture(ev.pointerId); onStart && onStart(); });
  el.addEventListener('pointermove', ev => { if (!dragging) return; v = clamp(sv + ((sy - ev.clientY) / 110) * (max - min), min, max); sync(); onInput(v); });
  const end = () => { dragging = false; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('dblclick', () => { onStart && onStart(); v = def; sync(); onInput(v); });
  el.addEventListener('wheel', ev => { ev.preventDefault(); v = clamp(v - ev.deltaY * 0.001 * (max - min), min, max); sync(); onInput(v); }, { passive: false });
  return el;
}

function renderChannelRack() {
  const body = $('crBody'), chips = $('crChips'), vis = rackTracks();
  if (!vis.find(t => t.id === state.selected) && vis.length && (!trackById(state.selected) || trackById(state.selected).type !== 'audio')) state.selected = vis[0].id;
  body.innerHTML = ''; chips.innerHTML = '';
  const spb = stepsPerBar();
  state.barPage = clamp(state.barPage, 0, project.patBars - 1);
  const wide = state.wideRack && !isMobile() && project.patBars > 1;
  const first = wide ? Math.min(state.barPage, project.patBars - 2) : state.barPage;
  const count = wide ? spb * 2 : spb;
  if (!vis.length) body.innerHTML = '<div class="list-empty">No channels yet. Use Add Channel below.</div>';

  vis.forEach(tr => {
    const chip = document.createElement('button');
    chip.className = 'cr-chip' + (tr.id === state.selected ? ' selected' : '');
    chip.style.setProperty('--trk-color', tr.color);
    chip.textContent = 'TRK ' + tr.num + ' ' + tr.name;
    chip.addEventListener('click', () => selectTrack(tr.id));
    chips.appendChild(chip);

    const row = document.createElement('div');
    row.className = 'cr-row' + (tr.id === state.selected ? ' selected' : '');
    row.style.setProperty('--trk-color', tr.color);
    row.dataset.id = tr.id;
    let grid;
    if (tr.type === 'synth') {
      const ps = patSteps(), ns = tr.notes;
      const lo = ns.length ? Math.min(...ns.map(n => n.p)) : 48, hi = ns.length ? Math.max(...ns.map(n => n.p)) : 72, span = Math.max(12, hi - lo + 1);
      grid = '<div class="roll-preview" data-act="roll" title="Open the piano roll">' + ns.map(n => '<i style="left:' + (n.s / ps * 100) + '%;width:' + Math.max(0.8, n.l / ps * 100) + '%;top:' + (2 + (1 - (n.p - lo + 0.5) / span) * 22) + 'px"></i>').join('') + '<span>PIANO ROLL &#9656;</span></div>';
    } else {
      const pads = [];
      for (let i = 0; i < count; i++) {
        const idx = first * spb + i;
        pads.push('<button class="step-pad' + (tr.steps[idx] ? ' active' : '') + (i > 0 && i % 4 === 0 ? ' beat-start' : '') + '" data-step="' + i + '" aria-label="' + esc(tr.name) + ' step ' + (idx + 1) + '"></button>');
      }
      grid = '<div class="steps-grid' + (wide ? ' wide' : '') + '" style="grid-template-columns:repeat(' + count + ',1fr)">' + pads.join('') + '</div>';
    }
    row.innerHTML =
      '<div class="cr-leds"><button class="cr-led' + (tr.muted ? ' muted' : '') + '" data-act="mute" title="Mute" aria-label="Mute"></button><button class="cr-solo-dot' + (tr.solo ? ' on' : '') + '" data-act="solo" title="Solo" aria-label="Solo"></button></div>' +
      '<div class="cr-knobs"></div>' +
      '<div class="cr-badge" data-act="select" title="Linked to Playlist Track ' + tr.num + '">TRK ' + tr.num + ' &bull; ' + esc(tr.name) + '</div>' +
      '<div class="bars-stepper"><button class="bars-step-btn" data-act="bar-dec" aria-label="Fewer bars">&minus;</button><span class="bars-readout">' + tr.bars + ' BARS</span><button class="bars-step-btn" data-act="bar-inc" aria-label="More bars">+</button></div>' +
      '<button class="send-trk-btn" data-act="send" title="Place ' + tr.bars + ' bars on the linked playlist track"><span>SEND TO TRK</span><span>&#10140;</span></button>' + grid;
    const knobs = row.querySelector('.cr-knobs');
    knobs.appendChild(miniKnob({ value: tr.vol, min: 0, max: 1.2, def: 0.8, title: 'Volume (double-click to reset)', onStart: commit, onInput: v => {
      tr.vol = v; if (live) applyStripMix(live.e, tr);
      const s = document.querySelector('[data-vol-for="' + tr.id + '"]'); if (s) s.value = v;
      const l = document.querySelector('[data-vol-lbl="' + tr.id + '"]'); if (l) l.textContent = Math.round(v * 100) + '%';
    } }));
    knobs.appendChild(miniKnob({ value: tr.pan, min: -1, max: 1, def: 0, cls: 'pan', title: 'Pan (double-click to centre)', onStart: commit, onInput: v => { tr.pan = Math.abs(v) < 0.05 ? 0 : v; if (live) applyStripMix(live.e, tr); } }));
    row.addEventListener('click', ev => {
      const el = ev.target.closest('[data-act], .step-pad');
      if (!el) return;
      if (el.classList.contains('step-pad')) {
        const idx = first * spb + parseInt(el.dataset.step, 10);
        commit();
        tr.steps[idx] = tr.steps[idx] ? 0 : 1;
        el.classList.toggle('active', !!tr.steps[idx]);
        if (tr.steps[idx]) { const e = ensureAudio(); voice(e, tr.sound, 0.8, e.ctx.currentTime, stripDest(e, tr), pitchMult()); }
        renderPlaylist(); return;
      }
      const act = el.dataset.act;
      if (act === 'mute') { commit(); tr.muted = !tr.muted; applyMixAll(); renderAll(); }
      else if (act === 'solo') { commit(); tr.solo = !tr.solo; applyMixAll(); renderAll(); }
      else if (act === 'select') selectTrack(tr.id);
      else if (act === 'roll') openPianoRoll(tr.id);
      else if (act === 'bar-dec' || act === 'bar-inc') {
        const i = BAR_OPTIONS.indexOf(tr.bars);
        tr.bars = BAR_OPTIONS[clamp(i + (act === 'bar-inc' ? 1 : -1), 0, BAR_OPTIONS.length - 1)];
        state.selected = tr.id; markDirty(); renderChannelRack();
      }
      else if (act === 'send') sendToTrack(tr);
    });
    body.appendChild(row);
  });
  updateRackFooter();
}

function updateRackFooter() {
  const spb = stepsPerBar(), p = state.barPage;
  $('pageLabel').textContent = 'Bar ' + (p + 1) + '/' + project.patBars + ' \u2022 Steps ' + (p * spb + 1) + '-' + (p * spb + spb);
  $('cursorLabel').textContent = 'Bar ' + (state.cursorBar + 1);
  $('wideBtn').classList.toggle('active', state.wideRack);
}

function sendToTrack(tr) {
  let at = (state.isPlaying && state.mode === 'song') ? state.bar : state.cursorBar;
  const same = tr.clips.find(c => c.start === at);
  const nextStartAfter = (pos, self) => Math.min(TOTAL_BARS, ...tr.clips.filter(c => c !== self && c.start > pos).map(c => c.start));
  commit();
  let len;
  if (same) { len = Math.min(tr.bars, nextStartAfter(at, same) - at); same.len = len; }
  else {
    let inside;
    while ((inside = tr.clips.find(c => at > c.start && at < c.start + c.len))) at = inside.start + inside.len;
    if (at >= TOTAL_BARS) { undoStack.undo.pop(); showToast('No room left on TRK ' + tr.num); return; }
    len = Math.min(tr.bars, nextStartAfter(at, null) - at);
    tr.clips.push({ start: at, len, kind: 'pattern', offset: 0 });
    tr.clips.sort((a, b) => a.start - b.start);
  }
  state.selected = tr.id;
  renderPlaylist(tr.id); renderChannelRack();
  const btn = document.querySelector('.cr-row[data-id="' + tr.id + '"] [data-act="send"]');
  if (btn) { btn.classList.add('sent'); setTimeout(() => btn.classList.remove('sent'), 600); }
  showToast('Sent ' + len + ' bars to TRK ' + tr.num + ' at bar ' + (at + 1) + (len < tr.bars ? ' (trimmed to fit)' : ''));
  const lane = $('timelineScroll'), x = at * BAR_W;
  if (x < lane.scrollLeft || x > lane.scrollLeft + lane.clientWidth - 200) lane.scrollLeft = Math.max(0, x - 40);
}

function addLinkedTrack(t) {
  t = t || ADD_CHANNEL_TYPES[0];
  commit();
  const n = project.tracks.length + 1, num = String(n).padStart(2, '0');
  const base = { num, name: t.label.replace(/ \(.*\)/, '') + ' ' + num, group: t.group, color: TRACK_COLORS[(n - 1) % TRACK_COLORS.length] };
  let tr;
  if (t.type === 'synth') { const pr = t.preset || 'Feelz Keys'; tr = newTrack(Object.assign(base, { type: 'synth', sound: null, synth: Object.assign({ preset: pr }, SYNTH_PRESETS[pr]) })); }
  else if (t.type === 'audio') tr = newTrack(Object.assign(base, { type: 'audio', sound: null, name: 'Audio ' + num }));
  else tr = newTrack(Object.assign(base, { sound: t.sound, steps: mkSteps([1]) }));
  project.tracks.push(tr);
  state.selected = tr.id;
  if (live) buildStrip(live.e, tr);
  renderAll();
  showToast('Added TRK ' + num + ' to the Playlist' + (tr.type === 'audio' ? '' : ' and Channel Rack'));
  if (tr.type === 'synth') openPianoRoll(tr.id);
}

/* ============================================================
   PADS AND MASTER KNOBS
============================================================ */
function renderPads() {
  const grid = $('padsGrid'); grid.innerHTML = '';
  PAD_DEFS.forEach(p => {
    const btn = document.createElement('button');
    btn.className = 'pad'; btn.dataset.key = p.key.toLowerCase();
    btn.style.setProperty('--pad-color', p.color);
    btn.innerHTML = '<span class="pad-name">' + p.name + '</span><span class="pad-key">' + p.key + '</span>';
    btn.addEventListener('pointerdown', ev => { ev.preventDefault(); firePad(p.sound); btn.classList.add('hit'); setTimeout(() => btn.classList.remove('hit'), 130); });
    grid.appendChild(btn);
  });
}
const knobSyncers = [];
function createKnob(container, { label, key, large = false, fmt = v => Math.round(v * 100) + '%' }) {
  const el = document.createElement('div');
  el.className = 'knob-unit' + (large ? ' lg' : '');
  el.innerHTML = '<div class="knob-dial"><div class="knob-indicator"></div></div><span class="knob-label">' + label + '</span><span class="knob-val"></span>';
  const ind = el.querySelector('.knob-indicator'), val = el.querySelector('.knob-val');
  const sync = () => { const v = project.master[key]; ind.style.transform = 'rotate(' + (-135 + v * 270) + 'deg)'; val.textContent = fmt(v); };
  knobSyncers.push(sync); sync();
  let dragging = false, sy = 0, sv = 0;
  el.addEventListener('pointerdown', ev => { dragging = true; sy = ev.clientY; sv = project.master[key]; el.setPointerCapture(ev.pointerId); ensureAudio(); commit(); });
  el.addEventListener('pointermove', ev => { if (!dragging) return; project.master[key] = clamp(sv + (sy - ev.clientY) / 130, 0, 1); sync(); if (live) applyMaster(live.e); });
  const end = () => { dragging = false; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', ev => { ev.preventDefault(); project.master[key] = clamp(project.master[key] - ev.deltaY * 0.001, 0, 1); sync(); if (live) applyMaster(live.e); markDirty(); }, { passive: false });
  container.appendChild(el);
}
function renderKnobs() {
  const m = $('manipulatorKnobs'), fx = $('fxRackKnobs');
  m.innerHTML = ''; fx.innerHTML = ''; knobSyncers.length = 0;
  createKnob(m, { label: 'FEEL', key: 'feel', large: true });
  createKnob(m, { label: 'Resonance', key: 'resonance' });
  createKnob(m, { label: 'Pitch', key: 'pitch', fmt: v => Math.round((v - 0.5) * 12) + ' st' });
  createKnob(fx, { label: 'EQ', key: 'eq' });
  createKnob(fx, { label: 'Delay', key: 'delayMix' });
  createKnob(fx, { label: 'Space', key: 'reverbMix' });
  createKnob(fx, { label: 'Stereo', key: 'stereo', fmt: v => (Math.abs(v - 0.5) < 0.05 ? 'C' : v > 0.5 ? 'R' : 'L') });
}

/* ============================================================
   TRANSPORT READOUTS
============================================================ */
function updatePlayheadUI(follow) {
  const spb = stepsPerBar(), x = BAR_W * (state.bar + state.step / spb);
  $('playhead').style.left = 'calc(var(--head-w) + ' + x + 'px)';
  $('barReadout').textContent = 'Bar ' + (state.bar + 1) + ':' + (Math.floor(state.step / 4) + 1);
  if (follow && state.mode === 'song') {
    const sc = $('timelineScroll'), hw = isMobile() ? 150 : 240, px = hw + x;
    if (px > sc.scrollLeft + sc.clientWidth - 60 || px < sc.scrollLeft + hw) sc.scrollLeft = Math.max(0, px - 300);
  }
  document.querySelectorAll('.step-pad.playhead-col').forEach(p => p.classList.remove('playhead-col'));
  if (state.isPlaying) {
    const wide = state.wideRack && !isMobile() && project.patBars > 1;
    const first = wide ? Math.min(state.barPage, project.patBars - 2) : state.barPage;
    document.querySelectorAll('.cr-row').forEach(row => {
      const tr = trackById(row.dataset.id); if (!tr) return;
      const rel = relBarFor(tr, state.bar, state.mode); if (rel < 0) return;
      const pb = rel % project.patBars;
      const col = pb === first ? state.step : (wide && pb === first + 1 ? spb + state.step : -1);
      if (col < 0) return;
      const pad = row.querySelector('.step-pad[data-step="' + col + '"]'); if (pad) pad.classList.add('playhead-col');
    });
  }
  if (typeof drawRollPlayhead === 'function') drawRollPlayhead();
}
function syncPlayIcons() {
  const play = '<polygon points="6,4 20,12 6,20"/>', pause = '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>';
  const songOn = state.isPlaying && state.mode === 'song', patOn = state.isPlaying && state.mode === 'pattern';
  $('playIcon').innerHTML = songOn ? pause : play; $('crPlayIcon').innerHTML = patOn ? pause : play;
  $('btnPlay').classList.toggle('active', songOn); $('crPlayBtn').classList.toggle('active', patOn);
}
function syncRecButton() { $('btnRec').classList.toggle('active', state.armed || state.recording); $('btnRec').title = state.recording ? 'Recording' : state.armed ? 'Armed: press play to record' : 'Arm recording'; }
function syncUndoButtons() { $('undoBtn').disabled = !undoStack.undo.length; $('redoBtn').disabled = !undoStack.redo.length; }
function syncHeaderFromProject() {
  $('bpmInput').value = project.bpm; $('pubBpm').value = project.bpm;
  $('timeSig').value = String(project.beats);
  $('swingSlider').value = Math.round(project.swing * 100); $('swingVal').textContent = Math.round(project.swing * 100) + '%';
  $('patLenSelect').value = String(project.patBars);
  $('projTitle').value = project.title;
  knobSyncers.forEach(f => f());
}

/* ============================================================
   RENDER ALL / PROJECT SWAP
============================================================ */
function renderAll() {
  renderPlaylist(); renderChannelRack();
  if ($('fxPanel').classList.contains('open')) renderFxPanel();
  if (isPanelOpen('rollPanel')) renderPianoRoll();
  if (isPanelOpen('mixerPanel')) renderMixer();
  syncUndoButtons();
}
function afterProjectSwap() {
  state.selClip = null; state.sel = null; state.autoEdit = null;
  if (!trackById(state.selected)) state.selected = project.tracks[0] ? project.tracks[0].id : null;
  rebuildAllStrips(); syncHeaderFromProject(); renderAll(); renderSamples(); updatePlayheadUI();
}
function setProject(p, opts) {
  stopTransport();
  project = normalizeProject(p);
  undoStack.undo.length = 0; undoStack.redo.length = 0;
  state.cloudId = (opts && opts.cloudId) || null; state.shareCode = (opts && opts.shareCode) || null;
  state.dirty = false; state.cursorBar = 0; state.bar = 0; state.barPage = 0;
  afterProjectSwap(); updateSaveState();
}

/* ============================================================
   PANELS AND MENUS (generic helpers)
============================================================ */
function isPanelOpen(id) { return $(id).classList.contains('open'); }
function closeMenus() { document.querySelectorAll('.drop-menu.open, .pop-menu.open').forEach(m => m.classList.remove('open')); const tm = $('trackMenu'); if (tm) tm.remove(); }
function makeDraggable(panel, handle) {
  let dragging = false, ox = 0, oy = 0;
  handle.addEventListener('pointerdown', ev => {
    if (isMobile() || ev.target.closest('button, select, input, a, label')) return;
    const r = panel.getBoundingClientRect();
    panel.style.transform = 'none'; panel.style.left = r.left + 'px'; panel.style.top = r.top + 'px';
    ox = ev.clientX - r.left; oy = ev.clientY - r.top; dragging = true;
    handle.setPointerCapture(ev.pointerId);
  });
  handle.addEventListener('pointermove', ev => {
    if (!dragging) return;
    panel.style.left = clamp(ev.clientX - ox, 0, window.innerWidth - 120) + 'px';
    panel.style.top = clamp(ev.clientY - oy, 0, window.innerHeight - 40) + 'px';
  });
  const end = () => { dragging = false; };
  handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
}

/* ============================================================
   WIRING
============================================================ */
function wireUI() {
  $('btnPlay').addEventListener('click', () => togglePlay('song'));
  $('crPlayBtn').addEventListener('click', () => togglePlay('pattern'));
  $('btnStop').addEventListener('click', () => stopTransport());
  $('btnLoop').addEventListener('click', ev => { state.isLooping = !state.isLooping; ev.currentTarget.classList.toggle('active', state.isLooping); });
  $('btnRec').addEventListener('click', () => { if (state.recording) stopTransport(); else armRecording(!state.armed); });
  $('undoBtn').addEventListener('click', undo); $('redoBtn').addEventListener('click', redo);

  const setBpm = v => { project.bpm = clamp(Math.round(v), 40, 220); $('bpmInput').value = project.bpm; $('pubBpm').value = project.bpm; if (live) applyMaster(live.e); markDirty(); renderPlaylist(); };
  $('bpmUp').addEventListener('click', () => { commit(); setBpm(project.bpm + 1); });
  $('bpmDown').addEventListener('click', () => { commit(); setBpm(project.bpm - 1); });
  $('bpmInput').addEventListener('change', () => { commit(); setBpm(parseFloat($('bpmInput').value) || 124); });
  $('timeSig').addEventListener('change', ev => { commit(); project.beats = parseInt(ev.target.value, 10); renderAll(); showToast('Time signature ' + project.beats + '/4'); });
  $('projTitle').addEventListener('change', ev => { project.title = ev.target.value.trim().slice(0, 80) || 'Untitled project'; markDirty(); });

  $('swingSlider').addEventListener('pointerdown', () => commit());
  $('swingSlider').addEventListener('input', ev => { const v = parseInt(ev.target.value, 10); project.swing = v / 100; $('swingVal').textContent = v + '%'; markDirty(); });
  $('crFilter').addEventListener('change', renderChannelRack);
  $('patLenSelect').addEventListener('change', ev => { commit(); project.patBars = parseInt(ev.target.value, 10); state.barPage = Math.min(state.barPage, project.patBars - 1); renderAll(); });
  $('wideBtn').addEventListener('click', () => { state.wideRack = !state.wideRack; renderChannelRack(); });
  $('prevPageBtn').addEventListener('click', () => { state.barPage = Math.max(0, state.barPage - 1); renderChannelRack(); });
  $('nextPageBtn').addEventListener('click', () => { state.barPage = Math.min(project.patBars - 1, state.barPage + 1); renderChannelRack(); });
  $('cursorDec').addEventListener('click', () => setCursor(state.cursorBar - 1));
  $('cursorInc').addEventListener('click', () => setCursor(state.cursorBar + 1));
  $('rulerBars').addEventListener('click', ev => { const r = $('rulerBars').getBoundingClientRect(); setCursor(Math.floor((ev.clientX - r.left) / BAR_W)); });

  const rack = $('channelRackPanel');
  window.setRackOpen = open => {
    rack.classList.toggle('hidden', !open); $('rackToggleBtn').classList.toggle('active', open);
    if (open) { rack.classList.remove('minimized'); renderChannelRack(); }
  };
  $('rackToggleBtn').addEventListener('click', () => setRackOpen(rack.classList.contains('hidden')));
  $('crCloseBtn').addEventListener('click', () => { setRackOpen(false); if (isMobile()) setMobileTab('tracks'); });
  $('crMinBtn').addEventListener('click', () => rack.classList.toggle('minimized'));
  makeDraggable(rack, $('crDragHandle'));
  document.querySelectorAll('[data-drag]').forEach(h => makeDraggable($(h.dataset.drag), h));

  const menu = $('addMenu');
  menu.innerHTML = ADD_CHANNEL_TYPES.map((t, i) => '<button data-i="' + i + '">' + t.label + '</button>').join('');
  $('crAddChannelBtn').addEventListener('click', ev => { ev.stopPropagation(); menu.classList.toggle('open'); });
  menu.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; addLinkedTrack(ADD_CHANNEL_TYPES[+b.dataset.i]); menu.classList.remove('open'); });
  $('sidebarAddTrack').addEventListener('click', ev => {
    ev.stopPropagation();
    const r = ev.currentTarget.getBoundingClientRect();
    menu.classList.add('open');
    menu.style.position = 'fixed'; menu.style.left = r.left + 'px'; menu.style.top = (r.bottom + 4) + 'px'; menu.style.bottom = 'auto';
    setTimeout(() => document.addEventListener('click', function off() { menu.style.position = ''; menu.style.left = ''; menu.style.top = ''; menu.style.bottom = ''; document.removeEventListener('click', off); }), 0);
  });
  document.addEventListener('click', ev => { if (!ev.target.closest('.menu-wrap') && !ev.target.closest('.add-menu-wrap') && !ev.target.closest('#sidebarAddTrack')) document.querySelectorAll('.drop-menu.open, .pop-menu.open').forEach(m => m.classList.remove('open')); });

  $('importAudioBtn').addEventListener('click', () => $('audioFileInput').click());
  $('audioFileInput').addEventListener('change', ev => { importFiles(ev.target.files, null, state.cursorBar); ev.target.value = ''; });
  const tl = $('timelineScroll');
  tl.addEventListener('dragover', ev => { if (hasFiles(ev)) ev.preventDefault(); });
  tl.addEventListener('drop', ev => { if (!hasFiles(ev)) return; ev.preventDefault(); importFiles(ev.dataTransfer.files, null, state.cursorBar); });

  document.querySelectorAll('.cat-pill').forEach(p => p.addEventListener('click', () => {
    document.querySelectorAll('.cat-pill').forEach(x => x.classList.remove('active'));
    p.classList.add('active'); state.activeCat = p.dataset.cat; renderSamples();
  }));
  $('sampleSearch').addEventListener('input', renderSamples);
  FMStudio.onChange(() => { renderSamples(); if ($('fxPanel').classList.contains('open')) renderFxPanel(); });

  document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => $(btn.dataset.close).classList.remove('open')));
  document.querySelectorAll('.modal-backdrop').forEach(m => m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }));
  document.querySelectorAll('[data-close-panel]').forEach(b => b.addEventListener('click', () => closePanel(b.dataset.closePanel)));

  document.querySelectorAll('.m-nav-btn').forEach(btn => btn.addEventListener('click', () => setMobileTab(btn.dataset.tab)));
  const body = $('crBody'); let sx = 0, sy = 0;
  body.addEventListener('touchstart', ev => { sx = ev.touches[0].clientX; sy = ev.touches[0].clientY; }, { passive: true });
  body.addEventListener('touchend', ev => {
    if (!isMobile()) return;
    const dx = ev.changedTouches[0].clientX - sx, dy = ev.changedTouches[0].clientY - sy;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const vis = rackTracks(), i = vis.findIndex(t => t.id === state.selected);
    const next = vis[clamp(i + (dx < 0 ? 1 : -1), 0, vis.length - 1)];
    if (next && next.id !== state.selected) selectTrack(next.id);
  }, { passive: true });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('pointerup', ev => { const b = ev.target.closest && ev.target.closest('button'); if (b) setTimeout(() => b.blur(), 0); });
  window.addEventListener('resize', () => drawWaves());
}

function setMobileTab(tab) {
  document.querySelectorAll('.m-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('workspace').dataset.mobileTab = (tab === 'rack' || tab === 'roll') ? 'tracks' : tab;
  if (!isMobile()) return;
  setRackOpen(tab === 'rack');
  if (tab === 'roll') { const t = trackById(state.selected); const s = t && t.type === 'synth' ? t : project.tracks.find(x => x.type === 'synth'); if (s) openPianoRoll(s.id); else { showToast('Add a synth channel to use the keys'); } }
  else closePanel('rollPanel');
}

/* ---- Keyboard (FL Studio style) ---- */
const KEY_NOTES = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14 };
let kbOctave = 4;
const heldKeys = new Set();
function typingTarget(t) { return t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox'); }
function onKeyDown(ev) {
  if (document.documentElement.classList.contains('fm-locked')) return;
  const ctrl = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
  if (ev.key === 'F1') { ev.preventDefault(); openHelp('keys'); return; }
  if (ev.key === 'F5') { ev.preventDefault(); $('timelineScroll').focus(); setMobileTab('tracks'); return; }
  if (ev.key === 'F6') { ev.preventDefault(); setRackOpen($('channelRackPanel').classList.contains('hidden')); return; }
  if (ev.key === 'F7') { ev.preventDefault(); togglePianoRoll(); return; }
  if (ev.key === 'F9') { ev.preventDefault(); toggleMixer(); return; }
  if (typingTarget(ev.target)) return;
  if (ctrl && k === 's') { ev.preventDefault(); if (ev.shiftKey) saveCopy(); else saveToCloud(); return; }
  if (ctrl && k === 'z' && !ev.shiftKey) { ev.preventDefault(); undo(); return; }
  if (ctrl && (k === 'y' || (k === 'z' && ev.shiftKey))) { ev.preventDefault(); redo(); return; }
  if (ctrl && k === 'r') { ev.preventDefault(); exportWav(); return; }
  if (ctrl && k === 'a') { ev.preventDefault(); selectAllClips(); return; }
  if (ctrl && k === 'c') { if (state.sel && state.sel.keys.length) { ev.preventDefault(); copySelection(); } else if (state.selClip) { ev.preventDefault(); copyClip(); } return; }
  if (ctrl && k === 'v') { if (state.clipboard) { ev.preventDefault(); if (state.clipboard.multi) pasteMulti(state.cursorBar); else pasteClip(); } return; }
  if (ctrl && k === 'b') { if (state.sel && state.sel.keys.length > 1) { ev.preventDefault(); if (copySelection()) pasteMulti(state.sel.to); } else if (state.selClip) { ev.preventDefault(); duplicateClip(); } return; }
  if (ctrl || ev.altKey || ev.repeat) return;
  if (ev.code === 'Space') { ev.preventDefault(); togglePlay(isPanelOpen('rollPanel') || (!$('channelRackPanel').classList.contains('hidden') && state.mode === 'pattern') ? state.mode : 'song'); return; }
  if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.sel && state.sel.keys.length > 1) { ev.preventDefault(); deleteSelection(); return; }
  if (ev.key === 'Escape' && state.sel) { state.sel = null; state.selClip = null; renderPlaylist(); return; }
  if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.selClip) {
    ev.preventDefault();
    const tr = trackById(state.selClip.trackId); if (tr) { commit(); tr.clips.splice(state.selClip.index, 1); state.selClip = null; renderAll(); } return;
  }
  // With the piano roll open the keyboard plays the synth.
  if (isPanelOpen('rollPanel')) {
    if (k === 'z') { kbOctave = Math.max(1, kbOctave - 1); showToast('Octave ' + kbOctave); return; }
    if (k === 'x') { kbOctave = Math.min(7, kbOctave + 1); showToast('Octave ' + kbOctave); return; }
    if (k in KEY_NOTES && !heldKeys.has(k)) { heldKeys.add(k); const m = 12 * (kbOctave + 1) + KEY_NOTES[k]; liveNoteOn(trackById(state.pianoTrack), m, 0.8); recordLiveNote(m); }
    return;
  }
  const pad = PAD_DEFS.find(p => p.key.toLowerCase() === k);
  if (pad) { firePad(pad.sound); const b = document.querySelector('.pad[data-key="' + k + '"]'); if (b) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 130); } }
}
function onKeyUp(ev) {
  const k = ev.key.toLowerCase();
  if (heldKeys.has(k)) { heldKeys.delete(k); liveNoteOff(12 * (kbOctave + 1) + KEY_NOTES[k]); }
}

/* ---- Clipboard ---- */
function copyClip() { const tr = trackById(state.selClip.trackId); if (!tr) return; state.clipboard = { type: tr.type, clip: Object.assign({}, tr.clips[state.selClip.index]), trackId: tr.id }; showToast('Clip copied'); }
function pasteClip() {
  const cb = state.clipboard;
  let tr = trackById(state.selected);
  if (!tr || tr.type !== cb.type || (cb.clip.kind === 'pattern' && tr.id !== cb.trackId)) tr = trackById(cb.trackId);
  if (!tr) return;
  const c = Object.assign({}, cb.clip, { start: state.cursorBar });
  if (tr.clips.some(o => c.start < o.start + o.len && o.start < c.start + c.len)) { showToast('No room at bar ' + (state.cursorBar + 1)); return; }
  commit(); tr.clips.push(c); tr.clips.sort((a, b) => a.start - b.start);
  state.selClip = { trackId: tr.id, index: tr.clips.indexOf(c) };
  setCursor(c.start + c.len); renderAll();
}
function duplicateClip() {
  const tr = trackById(state.selClip.trackId); if (!tr) return;
  const c = tr.clips[state.selClip.index];
  const d = Object.assign({}, c, { start: c.start + c.len });
  if (d.start + d.len > TOTAL_BARS || tr.clips.some(o => d.start < o.start + o.len && o.start < d.start + d.len)) { showToast('No room to duplicate here'); return; }
  commit(); tr.clips.push(d); tr.clips.sort((a, b) => a.start - b.start);
  state.selClip = { trackId: tr.id, index: tr.clips.indexOf(d) }; renderAll();
}


/* ============================================================
   SELECTION: drag a box across the playlist to highlight bars and clips
============================================================ */
function selectedClipRefs() {
  if (!state.sel) return [];
  const out = [];
  project.tracks.forEach(tr => tr.clips.forEach(c => { if (state.sel.keys.includes(tr.id + '@' + c.start)) out.push({ tr, c }); }));
  return out;
}
function startMarquee(ev) {
  const cont = $('tracksContainer'), cr = cont.getBoundingClientRect();
  const hw = cont.querySelector('.track-header') ? cont.querySelector('.track-header').getBoundingClientRect().width : 215;
  const x0 = ev.clientX - cr.left, y0 = ev.clientY - cr.top;
  const box = document.createElement('div'); box.className = 'marquee'; cont.appendChild(box);
  let moved = false;
  const bar = x => clamp((x - hw) / BAR_W, 0, TOTAL_BARS);
  const mv = e2 => {
    const x1 = e2.clientX - cr.left, y1 = e2.clientY - cr.top;
    if (Math.abs(x1 - x0) + Math.abs(y1 - y0) > 4) moved = true;
    box.style.left = Math.min(x0, x1) + 'px'; box.style.top = Math.min(y0, y1) + 'px';
    box.style.width = Math.abs(x1 - x0) + 'px'; box.style.height = Math.abs(y1 - y0) + 'px';
  };
  const up = e2 => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    box.remove();
    const x1 = e2.clientX - cr.left, y1 = e2.clientY - cr.top;
    if (!moved) {
      state.sel = null; state.selClip = null;
      setCursor(Math.floor(bar(x0))); renderPlaylist(); return;
    }
    const from = Math.floor(bar(Math.min(x0, x1))), to = Math.max(from + 1, Math.ceil(bar(Math.max(x0, x1))));
    const top = Math.min(y0, y1) + cr.top, bottom = Math.max(y0, y1) + cr.top;
    const trackIds = [];
    cont.querySelectorAll('.track-row').forEach(r => { const rr = r.getBoundingClientRect(); if (rr.bottom > top && rr.top < bottom) trackIds.push(r.dataset.id); });
    const keys = [];
    project.tracks.forEach(tr => { if (trackIds.includes(tr.id)) tr.clips.forEach(c => { if (c.start < to && c.start + c.len > from) keys.push(tr.id + '@' + c.start); }); });
    state.sel = { from, to, trackIds, keys }; state.selClip = null;
    if (trackIds.length) state.selected = trackIds[0];
    setCursor(from); renderPlaylist();
    showToast(keys.length ? keys.length + ' clip' + (keys.length > 1 ? 's' : '') + ' selected, bars ' + (from + 1) + ' to ' + to : 'Bars ' + (from + 1) + ' to ' + to + ' highlighted');
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function moveSelection(d) {
  const refs = selectedClipRefs(); if (!refs.length || !d) { renderPlaylist(); return; }
  const ok = refs.every(({ tr, c }) => {
    const ns = c.start + d; if (ns < 0 || ns + c.len > TOTAL_BARS) return false;
    return !tr.clips.some(o => !refs.some(r => r.c === o) && ns < o.start + o.len && o.start < ns + c.len);
  });
  if (!ok) { showToast('That move would overlap other clips'); renderPlaylist(); return; }
  commit();
  refs.forEach(({ tr, c }) => { c.start += d; tr.clips.sort((a, b) => a.start - b.start); });
  state.sel.from += d; state.sel.to += d; state.sel.keys = refs.map(({ tr, c }) => tr.id + '@' + c.start);
  state.selClip = null; renderAll();
}
function deleteSelection() {
  const refs = selectedClipRefs(); if (!refs.length) return false;
  commit(); refs.forEach(({ tr, c }) => { tr.clips = tr.clips.filter(x => x !== c); });
  state.sel.keys = []; state.selClip = null; renderAll(); showToast(refs.length + ' clip' + (refs.length > 1 ? 's' : '') + ' removed');
  return true;
}
function copySelection() {
  const refs = selectedClipRefs(); if (!refs.length) return false;
  const from = Math.min(...refs.map(r => r.c.start));
  state.clipboard = { multi: refs.map(({ tr, c }) => ({ trackId: tr.id, clip: Object.assign({}, c, { start: c.start - from }) })), span: Math.max(...refs.map(r => r.c.start + r.c.len)) - from };
  showToast(refs.length + ' clip' + (refs.length > 1 ? 's' : '') + ' copied'); return true;
}
function pasteMulti(at) {
  const cb = state.clipboard;
  const placed = cb.multi.map(m => ({ tr: trackById(m.trackId), c: Object.assign({}, m.clip, { start: m.clip.start + at }) })).filter(x => x.tr);
  if (placed.some(({ tr, c }) => c.start + c.len > TOTAL_BARS || tr.clips.some(o => c.start < o.start + o.len && o.start < c.start + c.len))) { showToast('No room at bar ' + (at + 1)); return; }
  commit(); placed.forEach(({ tr, c }) => { tr.clips.push(c); tr.clips.sort((a, b) => a.start - b.start); });
  state.sel = { from: at, to: at + cb.span, trackIds: [...new Set(placed.map(p => p.tr.id))], keys: placed.map(({ tr, c }) => tr.id + '@' + c.start) };
  setCursor(at + cb.span); renderAll();
}
function selectAllClips() {
  const keys = [], ids = [];
  project.tracks.forEach(tr => tr.clips.forEach(c => { keys.push(tr.id + '@' + c.start); if (!ids.includes(tr.id)) ids.push(tr.id); }));
  state.sel = { from: 0, to: songBars(), trackIds: ids, keys }; renderPlaylist();
}
