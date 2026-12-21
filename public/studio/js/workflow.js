/* FM Studio workflow: pattern list, undo history panel, autosaved versions,
   take comping and reference A/B. Everything here wraps the core functions,
   so older projects open exactly as before. */
'use strict';

/* ---------------- PATTERN LIST ----------------
   project.patterns holds the names. Each channel keeps its own content for every
   pattern in tr.pats[i]; tr.steps / tr.notes are always the pattern being edited
   (project.pat). A playlist clip plays the pattern in clip.pat. */
function patMigrate(p) {
  if (!p) return p;
  if (!Array.isArray(p.patterns) || !p.patterns.length) p.patterns = [{ name: 'Pattern 1' }];
  if (!(p.pat >= 0 && p.pat < p.patterns.length)) p.pat = 0;
  (p.tracks || []).forEach(tr => {
    if (tr.type === 'audio') return;
    if (!Array.isArray(tr.pats)) tr.pats = [];
    (tr.clips || []).forEach(c => { if (c.kind !== 'audio' && !(c.pat >= 0)) c.pat = 0; });
  });
  return p;
}
const _normalizeProject = window.normalizeProject;
window.normalizeProject = function (p) { return patMigrate(_normalizeProject(p)); };

function patContent(tr, i) {
  if (i === project.pat) return { steps: tr.steps, notes: tr.notes };
  const c = tr.pats[i];
  return { steps: (c && c.steps) || mkSteps([]), notes: (c && c.notes) || [] };
}
function withPat(tr, i, fn) {
  if (tr.type === 'audio' || !(i >= 0) || i === project.pat) return fn();
  const keepS = tr.steps, keepN = tr.notes, c = patContent(tr, i);
  tr.steps = c.steps; tr.notes = c.notes;
  try { return fn(); } finally { tr.steps = keepS; tr.notes = keepN; }
}
function patName(i) { return (project.patterns[i] || {}).name || ('Pattern ' + (i + 1)); }
function setActivePattern(i) {
  if (i === project.pat || !project.patterns[i]) return;
  commit();
  project.tracks.forEach(tr => {
    if (tr.type === 'audio') return;
    tr.pats[project.pat] = { steps: tr.steps, notes: tr.notes };
    const c = tr.pats[i] || { steps: mkSteps([]), notes: [] };
    tr.steps = c.steps.slice ? c.steps : mkSteps([]); tr.notes = c.notes || [];
    tr.pats[i] = null;
  });
  project.pat = i;
  renderAll(); renderPatList(); showToast('Editing ' + patName(i) + '. New clips you place play it.');
}
function newPattern(clone) {
  commit();
  const i = project.patterns.length;
  project.patterns.push({ name: 'Pattern ' + (i + 1) });
  project.tracks.forEach(tr => { if (tr.type !== 'audio') tr.pats[i] = clone ? { steps: tr.steps.slice(), notes: tr.notes.map(n => Object.assign({}, n)) } : { steps: mkSteps([]), notes: [] }; });
  undoStack.undo.pop(); // one undo step for the whole action
  setActivePattern(i);
}
function deletePattern(i) {
  if (project.patterns.length < 2) return;
  if (project.tracks.some(tr => tr.clips.some(c => c.kind !== 'audio' && c.pat === i)) && !confirm(patName(i) + ' is placed in the playlist. Delete it and those clips?')) return;
  commit();
  if (i === project.pat) setActivePatternSilently(i === 0 ? 1 : 0);
  project.tracks.forEach(tr => {
    if (tr.type === 'audio') return;
    tr.clips = tr.clips.filter(c => c.kind === 'audio' || c.pat !== i);
    tr.clips.forEach(c => { if (c.kind !== 'audio' && c.pat > i) c.pat--; });
    tr.pats.splice(i, 1);
  });
  project.patterns.splice(i, 1);
  if (project.pat > i) project.pat--;
  renderAll(); renderPatList();
}
function setActivePatternSilently(i) {
  project.tracks.forEach(tr => { if (tr.type === 'audio') return; tr.pats[project.pat] = { steps: tr.steps, notes: tr.notes }; const c = tr.pats[i] || { steps: mkSteps([]), notes: [] }; tr.steps = c.steps; tr.notes = c.notes; tr.pats[i] = null; });
  project.pat = i;
}

// Playback and drawing read the clip's own pattern.
const _scheduleStep = window.scheduleStep;
window.scheduleStep = function (e, bar, step, time, mode, run) {
  if (mode !== 'song' || project.patterns.length < 2) return _scheduleStep(e, bar, step, time, mode, run);
  const spb = stepsPerBar(), pos = bar + step / spb, swapped = [];
  project.tracks.forEach(tr => {
    if (tr.type === 'audio') return;
    const c = tr.clips.find(cl => cl.kind !== 'audio' && pos + 1 / spb > cl.start + EPS && pos < cl.start + cl.len - EPS);
    if (c && c.pat !== project.pat && c.pat >= 0) { const pc = patContent(tr, c.pat); swapped.push([tr, tr.steps, tr.notes]); tr.steps = pc.steps; tr.notes = pc.notes; }
  });
  try { return _scheduleStep(e, bar, step, time, mode, run); }
  finally { swapped.forEach(([tr, s, n]) => { tr.steps = s; tr.notes = n; }); }
};
const _clipHtml = window.clipHtml;
window.clipHtml = function (tr, c, ci, highlight) {
  if (c.kind === 'audio') return takeBadge(_clipHtml(tr, c, ci, highlight), c);
  if (!(c.pat >= 0)) c.pat = project.pat; // a clip placed just now plays the pattern being edited
  let html = withPat(tr, c.pat, () => _clipHtml(tr, c, ci, highlight));
  if (project.patterns.length > 1) html = html.replace('<div class="pl-clip-head"><span style="overflow:hidden;text-overflow:ellipsis;" title="Double-click to edit, right-click to remove">', '$&<b class="pl-patname' + (c.pat === project.pat ? ' on' : '') + '">' + esc(patName(c.pat)) + '</b> ');
  return html;
};

function renderPatList() {
  if (!project) return;
  const btn = $('patListBtn'); if (btn) btn.innerHTML = '<span class="pl-dot"></span>' + esc(patName(project.pat)) + ' &#9662;';
  const pop = $('patPop'); if (!pop || !pop.classList.contains('open')) return;
  pop.innerHTML = '<div class="pp-head">Patterns <small>Click to edit. New clips play the one you are editing.</small></div>' +
    project.patterns.map((p, i) => {
      const hits = project.tracks.reduce((a, tr) => { if (tr.type === 'audio') return a; const c = patContent(tr, i); return a + c.steps.filter(Boolean).length + c.notes.length; }, 0);
      const used = project.tracks.reduce((a, tr) => a + tr.clips.filter(c => c.kind !== 'audio' && c.pat === i).length, 0);
      return '<div class="pp-row' + (i === project.pat ? ' on' : '') + '" data-i="' + i + '"><button class="pp-pick" data-i="' + i + '"><b>' + esc(p.name) + '</b><small>' + hits + ' hits · in ' + used + ' clip' + (used === 1 ? '' : 's') + '</small></button>' +
        '<button class="mini-btn" data-ren="' + i + '" title="Rename">&#9998;</button>' + (project.patterns.length > 1 ? '<button class="mini-btn" data-del="' + i + '" title="Delete">&#10005;</button>' : '') + '</div>';
    }).join('') +
    '<div class="pp-foot"><button class="mini-btn" id="ppNew">+ New empty</button><button class="mini-btn" id="ppClone">+ Copy of this one</button></div>';
  pop.querySelectorAll('.pp-pick').forEach(b => b.onclick = () => setActivePattern(+b.dataset.i));
  pop.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => { const i = +b.dataset.ren, n = prompt('Pattern name', patName(i)); if (n && n.trim()) { commit(); project.patterns[i].name = n.trim().slice(0, 32); renderPatList(); renderPlaylist(); } });
  pop.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deletePattern(+b.dataset.del));
  $('ppNew').onclick = () => newPattern(false); $('ppClone').onclick = () => newPattern(true);
}
function wirePatList() {
  const sel = $('patLenSelect'); if (!sel || $('patListBtn')) return;
  const b = document.createElement('button'); b.id = 'patListBtn'; b.className = 'mini-btn pat-list-btn'; b.title = 'Pattern list: pick, rename or delete a pattern';
  const add = document.createElement('button'); add.id = 'patAddBtn'; add.className = 'mini-btn pat-add-btn'; add.innerHTML = '+'; add.title = 'Add a pattern (Shift-click to copy this one)'; add.setAttribute('aria-label', 'Add a pattern');
  add.onclick = ev => { ev.stopPropagation(); newPattern(ev.shiftKey); };
  const sub = document.querySelector('#crDragHandle .dock-sub');
  if (sub) { sub.textContent = ''; sub.classList.add('pat-sub'); sub.append(b, add); }
  else { sel.parentElement.insertBefore(b, sel); b.after(add); }
  ['pointerdown', 'mousedown'].forEach(t => [b, add].forEach(x => x.addEventListener(t, ev => ev.stopPropagation())));
  const pop = document.createElement('div'); pop.id = 'patPop'; pop.className = 'pat-pop'; document.body.appendChild(pop);
  b.onclick = ev => { ev.stopPropagation(); const r = b.getBoundingClientRect(); pop.style.left = Math.min(r.left, innerWidth - 300) + 'px'; pop.style.bottom = (innerHeight - r.top + 6) + 'px'; pop.classList.toggle('open'); renderPatList(); };
  document.addEventListener('pointerdown', ev => { if (pop.classList.contains('open') && !pop.contains(ev.target) && ev.target !== b) pop.classList.remove('open'); });
  renderPatList();
}

/* ---------------- TAKE COMPING ----------------
   Recording again from the same bar stacks the new take on the clip instead of
   pushing it later. Split the clip anywhere and pick a take for each piece. */
let COMP_REC = false;
const _finishTake = window.finishTake;
if (_finishTake) window.finishTake = function () { COMP_REC = true; try { return _finishTake.apply(this, arguments); } finally { COMP_REC = false; } };
const _placeAudioClip = window.placeAudioClip;
window.placeAudioClip = function (tr, start, sampleId, len, offset) {
  if (COMP_REC) {
    const c = tr.clips.find(cl => cl.kind === 'audio' && Math.abs(cl.start - start) < 1e-6);
    if (c) {
      if (!c.takes) c.takes = [{ sample: c.sample, offset: c.offset || 0 }];
      c.takes.push({ sample: sampleId, offset: offset || 0 });
      c.take = c.takes.length - 1; c.sample = sampleId; c.offset = offset || 0;
      const next = Math.min(TOTAL_BARS, ...tr.clips.filter(x => x.start > c.start).map(x => x.start));
      c.len = Math.max(c.len, Math.min(len, next - c.start));
      return c;
    }
  }
  return _placeAudioClip(tr, start, sampleId, len, offset);
};
function takeBadge(html, c) {
  if (!c.takes || c.takes.length < 2) return html;
  return html.replace('<span><button class="pl-clip-del" data-act="split"', '<span><button class="pl-take" title="Pick a take for this piece (split the clip to comp)">Take ' + ((c.take || 0) + 1) + '/' + c.takes.length + ' &#9662;</button><button class="pl-clip-del" data-act="split"');
}
function wireTakes() {
  document.addEventListener('pointerdown', ev => {
    const b = ev.target.closest('.pl-take'); if (!b) return;
    ev.stopPropagation(); ev.preventDefault();
    const el = b.closest('.pl-clip'), tr = trackById(el.dataset.ti), c = tr && tr.clips[+el.dataset.ci]; if (!c || !c.takes) return;
    let m = $('takeMenu'); if (!m) { m = document.createElement('div'); m.id = 'takeMenu'; m.className = 'pat-pop take-menu'; document.body.appendChild(m); document.addEventListener('pointerdown', e2 => { if (!m.contains(e2.target) && !e2.target.closest('.pl-take')) m.classList.remove('open'); }); }
    m.innerHTML = '<div class="pp-head">Takes <small>Split the clip, then pick the best take for each piece.</small></div>' + c.takes.map((t, i) => '<div class="pp-row' + (i === (c.take || 0) ? ' on' : '') + '"><button class="pp-pick" data-t="' + i + '"><b>Take ' + (i + 1) + '</b><small>' + esc((project.samples[t.sample] || {}).name || '') + '</small></button><button class="mini-btn" data-hear="' + i + '" title="Listen">&#9654;</button></div>').join('');
    const r = b.getBoundingClientRect(); m.style.left = Math.min(r.left, innerWidth - 300) + 'px'; m.style.top = (r.bottom + 4) + 'px'; m.style.bottom = 'auto'; m.classList.add('open');
    m.querySelectorAll('[data-t]').forEach(x => x.onclick = () => { commit(); const t = c.takes[+x.dataset.t]; c.take = +x.dataset.t; c.sample = t.sample; m.classList.remove('open'); renderPlaylist(); showToast('Take ' + (c.take + 1) + ' plays here'); });
    m.querySelectorAll('[data-hear]').forEach(x => x.onclick = () => { const t = c.takes[+x.dataset.hear], buf = runtime.buffers[t.sample]; if (!buf) return; const e = ensureAudio(); if (typeof stopAllPreviews === 'function') stopAllPreviews(); const s = e.ctx.createBufferSource(); s.buffer = buf; s.connect(e.ctx.destination); s.start(e.ctx.currentTime, 0, Math.min(buf.duration, 8)); (window.PREVIEWS = window.PREVIEWS || []).push(s); });
  }, true);
}

/* ---------------- REFERENCE A/B ----------------
   Load a song you like. A plays your mix, B plays the reference in time with the
   playhead, matched to your mix's loudness so you compare sound, not volume. */
const REF = { buf: null, name: '', on: false, src: null, gRef: null, gMix: null, rms: 0, mixRms: 0, match: true, tap: null };
function refRms(buf) { const d = buf.getChannelData(0); let s = 0, n = 0; for (let i = 0; i < d.length; i += 64) { s += d[i] * d[i]; n++; } return Math.sqrt(s / Math.max(1, n)) || 1e-4; }
function refChain() {
  const e = ensureAudio();
  if (REF.gMix) return e;
  REF.gMix = e.ctx.createGain(); REF.gRef = e.ctx.createGain(); REF.gRef.gain.value = 0;
  try { e.meter.disconnect(); } catch (x) {}
  e.meter.connect(REF.gMix).connect(e.ctx.destination); REF.gRef.connect(e.ctx.destination);
  REF.tap = e.ctx.createAnalyser(); REF.tap.fftSize = 2048; e.meter.connect(REF.tap);
  const tb = new Float32Array(2048);
  setInterval(() => { if (!state.isPlaying || REF.on) return; REF.tap.getFloatTimeDomainData(tb); let s = 0; for (let i = 0; i < tb.length; i++) s += tb[i] * tb[i]; const r = Math.sqrt(s / tb.length); if (r > 1e-3) REF.mixRms = REF.mixRms ? REF.mixRms * 0.9 + r * 0.1 : r; }, 120);
  return e;
}
function refGain() { return REF.match && REF.mixRms ? clamp(REF.mixRms / REF.rms, 0.05, 4) : 0.8; }
function refApply() {
  if (!REF.gMix) return; const t = live.ctx.currentTime;
  REF.gMix.gain.setTargetAtTime(REF.on ? 0 : 1, t, 0.01); REF.gRef.gain.setTargetAtTime(REF.on ? refGain() : 0, t, 0.01);
  const b = $('refBtn'); if (b) { b.classList.toggle('ref-b', REF.on); b.innerHTML = REF.buf ? (REF.on ? '<b>B</b> Ref' : '<b>A</b> Mix') : 'REF'; b.title = REF.buf ? 'A/B: ' + (REF.on ? 'hearing ' + REF.name : 'hearing your mix') + '. Click to switch, right-click to change the reference.' : 'Load a reference song to compare your mix against'; }
}
function refStart(startBar, when) {
  refStop(); if (!REF.buf || state.mode !== 'song') return;
  const e = refChain(), off = secondsBetween(0, startBar);
  if (off >= REF.buf.duration) return;
  const s = e.ctx.createBufferSource(); s.buffer = REF.buf; s.connect(REF.gRef); s.start(when, off); REF.src = s;
}
function refStop() { if (REF.src) { try { REF.src.stop(); } catch (x) {} REF.src = null; } }
function pickRef() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'audio/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try { const e = refChain(); REF.buf = await e.ctx.decodeAudioData(await f.arrayBuffer()); REF.name = f.name.replace(/\.[^.]+$/, ''); REF.rms = refRms(REF.buf); REF.on = false; refApply(); showToast('Reference ready: ' + REF.name + '. Press play, then click A/B to switch.'); if (state.isPlaying) refStart(state.bar, live.ctx.currentTime + 0.02); }
    catch (err) { showToast('That file could not be read as audio'); }
  };
  inp.click();
}
const _startTransport = window.startTransport, _stopTransport = window.stopTransport;
window.startTransport = function (mode) { _startTransport(mode); if (REF.buf && mode === 'song') refStart(sched.nextBar, sched.nextTime); };
window.stopTransport = function (keep) { refStop(); return _stopTransport(keep); };
function wireRef() {
  const anchor = $('redoBtn'); if (!anchor || $('refBtn')) return;
  const b = document.createElement('button'); b.id = 'refBtn'; b.className = 'icon-btn ref-btn'; b.textContent = 'REF';
  const h = document.createElement('button'); h.id = 'histBtn'; h.className = 'icon-btn'; h.title = 'Undo history: jump back to any step'; h.setAttribute('aria-label', 'Undo history'); h.innerHTML = '&#9776;';
  anchor.after(h); h.after(b);
  b.onclick = () => { if (!REF.buf) return pickRef(); REF.on = !REF.on; refApply(); };
  b.oncontextmenu = ev => { ev.preventDefault(); pickRef(); };
  h.onclick = openHistory;
  refApply();
}

/* ---------------- UNDO HISTORY PANEL ---------------- */
function describeChange(a, b) {
  try {
    const A = JSON.parse(a), B = JSON.parse(b);
    if (A.tracks.length !== B.tracks.length) return B.tracks.length > A.tracks.length ? 'Added a channel' : 'Removed a channel';
    if (A.bpm !== B.bpm) return 'Tempo ' + B.bpm;
    if ((A.patterns || []).length !== (B.patterns || []).length) return 'Patterns changed';
    for (let i = 0; i < B.tracks.length; i++) {
      const x = A.tracks[i], y = B.tracks[i], nm = y.name;
      if (x.clips.length !== y.clips.length) return (y.clips.length > x.clips.length ? 'Placed a clip on ' : 'Removed a clip from ') + nm;
      if (JSON.stringify(x.clips) !== JSON.stringify(y.clips)) return 'Moved clips on ' + nm;
      if ((x.notes || []).length !== (y.notes || []).length) return (y.notes.length > x.notes.length ? 'Added notes to ' : 'Removed notes from ') + nm;
      if (JSON.stringify(x.notes) !== JSON.stringify(y.notes)) return 'Edited notes on ' + nm;
      if (JSON.stringify(x.steps) !== JSON.stringify(y.steps)) return 'Steps on ' + nm;
      if (JSON.stringify(x.chain) !== JSON.stringify(y.chain)) return 'Effects on ' + nm;
      if (x.vol !== y.vol || x.pan !== y.pan) return 'Mix on ' + nm;
      if (JSON.stringify(x) !== JSON.stringify(y)) return 'Changed ' + nm;
    }
    if (JSON.stringify(A.master) !== JSON.stringify(B.master) || JSON.stringify(A.masterChain) !== JSON.stringify(B.masterChain)) return 'Master';
    return 'Edit';
  } catch (e) { return 'Edit'; }
}
function openHistory() {
  let m = $('histModal');
  if (!m) { m = document.createElement('div'); m.id = 'histModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  const states = undoStack.undo.concat([snapshot()]), rows = [];
  for (let i = states.length - 1; i >= 0; i--) rows.push('<button class="hist-row' + (i === states.length - 1 ? ' on' : '') + '" data-h="' + i + '"><span class="hist-n">' + (i + 1) + '</span>' + esc(i === 0 ? 'Start of this session' : describeChange(states[i - 1], states[i])) + (i === states.length - 1 ? '<small>now</small>' : '') + '</button>');
  m.innerHTML = '<div class="modal hist-modal" role="dialog" aria-label="Undo history"><div class="modal-head"><h3>Undo history</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div><div class="hist-list">' + rows.join('') + '</div>' +
    (undoStack.redo.length ? '<p class="fx-note">' + undoStack.redo.length + ' step' + (undoStack.redo.length > 1 ? 's' : '') + ' you undid can still be redone with Ctrl+Y.</p>' : '<p class="fx-note">Click a step to go back to it. You can redo forward again.</p>') + '</div>';
  m.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  m.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { const back = states.length - 1 - (+b.dataset.h); for (let k = 0; k < back; k++) undo(); openHistory(); });
  m.classList.add('open');
}

/* ---------------- AUTOSAVED VERSIONS ----------------
   Every two minutes of changes, a copy of the arrangement is kept on this device
   (the last 25). Restore any of them from Project, Autosaved versions. */
const VER = { db: null, last: '' };
function verDb() { if (VER.db) return Promise.resolve(VER.db); return new Promise((res, rej) => { const r = indexedDB.open('fm-versions', 1); r.onupgradeneeded = () => r.result.createObjectStore('v', { keyPath: 't' }); r.onsuccess = () => { VER.db = r.result; res(VER.db); }; r.onerror = () => rej(r.error); }); }
async function verSave(reason) {
  try {
    const s = snapshot(); if (s === VER.last || !project.tracks.length) return; VER.last = s;
    const db = await verDb(), tx = db.transaction('v', 'readwrite'), st = tx.objectStore('v');
    st.put({ t: Date.now(), title: project.title, reason: reason || 'Autosave', tracks: project.tracks.length, data: s });
    const all = await new Promise(r => { const q = st.getAllKeys(); q.onsuccess = () => r(q.result); });
    all.sort((a, b) => a - b).slice(0, Math.max(0, all.length - 25)).forEach(k => st.delete(k));
  } catch (e) {}
}
async function verList() { try { const db = await verDb(); return await new Promise(r => { const q = db.transaction('v').objectStore('v').getAll(); q.onsuccess = () => r(q.result.sort((a, b) => b.t - a.t)); }); } catch (e) { return []; } }
async function openVersions() {
  let m = $('verModal');
  if (!m) { m = document.createElement('div'); m.id = 'verModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  const list = await verList();
  const when = t => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return (today ? 'Today ' : d.toLocaleDateString() + ' ') + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  m.innerHTML = '<div class="modal hist-modal" role="dialog" aria-label="Autosaved versions"><div class="modal-head"><h3>Autosaved versions</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div><div class="hist-list">' +
    (list.length ? list.map(v => '<button class="hist-row" data-t="' + v.t + '"><span class="hist-n">&#9719;</span>' + esc(v.title) + '<small>' + when(v.t) + ' · ' + v.tracks + ' channels · ' + esc(v.reason) + '</small></button>').join('') : '<p class="fx-note">Nothing yet. FM Studio keeps a copy every two minutes while you work.</p>') +
    '</div><p class="fx-note">Kept on this device. Restoring is one step you can undo. Recorded audio comes back while this session is open; save to the cloud to keep it for good.</p></div>';
  m.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  m.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { const v = list.find(x => String(x.t) === b.dataset.t); if (!v) return; verSave('Before restoring'); commit(); project = normalizeProject(JSON.parse(v.data)); afterProjectSwap(); markDirty(); renderPatList(); m.classList.remove('open'); showToast('Restored ' + when(v.t) + '. Ctrl+Z takes you back.'); });
  m.classList.add('open');
}

function wireWorkflow() {
  if (project) patMigrate(project); wirePatList(); wireTakes(); wireRef();
  setInterval(() => { if (state.dirty) verSave(); }, 120000);
  addEventListener('beforeunload', () => { if (state.dirty) verSave('When you closed FM Studio'); });
  const _ra = window.renderAll; window.renderAll = function () { if (project) patMigrate(project); const r = _ra.apply(this, arguments); renderPatList(); return r; };
}
