/* FM Studio mixer.
   Every strip: insert slots with a + to add effects, M S and record arm, pan and the two
   sends, a real fader with stereo meters and peak hold. Click a strip to select it: its
   meters fill the big meter on the right. The drawers along the bottom scroll sideways,
   one per kind of effect, and add straight to the selected strip.
   Right-click any knob or fader to automate it. */
'use strict';

const FX_DRAWERS = [
  { id: 'EQ', label: 'EQ', icon: '<path d="M3 17c3 0 3-10 6-10s3 10 6 10 3-6 6-6"/>' },
  { id: 'Dynamics', label: 'Dynamics', icon: '<path d="M4 18h4V9H4zM10 18h4V5h-4zM16 18h4v-6h-4z"/>' },
  { id: 'Modulation', label: 'Modulation', icon: '<path d="M2 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/>' },
  { id: 'Reverb', label: 'Reverb', icon: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7" opacity=".6"/><circle cx="12" cy="12" r="10" opacity=".3"/>' },
  { id: 'Delay', label: 'Delay', icon: '<circle cx="5" cy="12" r="2.5"/><circle cx="12" cy="12" r="2" opacity=".7"/><circle cx="18" cy="12" r="1.5" opacity=".45"/>' },
  { id: 'Saturation', label: 'Saturation', icon: '<path d="M3 16c4 0 4-8 9-8s5 8 9 8"/><path d="M3 12h18" opacity=".4"/>' },
  { id: 'Vocal', label: 'Vocal', icon: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>' },
  { id: 'Lo-Fi', label: 'Lo-Fi', icon: '<path d="M3 18V14h4v-4h4V6h4v4h4v8"/>' },
  { id: 'Drops', label: 'Stream Drops', icon: '<path d="M12 3l3 6 6 1-4.5 4 1 6-5.5-3-5.5 3 1-6L3 10l6-1z"/>' }
];
function pluginType(def) { return def.category === 'Stream Drops' ? 'Drops' : def.type || 'Saturation'; }
const mixer = { sel: null, drawer: null, peaks: {} };
const dbOf = v => v <= 0.0001 ? '-inf' : (20 * Math.log10(v)).toFixed(1);
/* Fader travel: the top quarter is above 0 dB (unity sits at 0.83 of 1.2). */
const faderPos = v => Math.pow(v / 1.2, 0.5);
const faderVal = p => 1.2 * p * p;

function renderMixer() {
  const box = $('mixerStrips'); if (!box) return;
  box.innerHTML = '';
  if (!mixer.sel || (mixer.sel !== 'master' && !stripOwner(mixer.sel))) mixer.sel = state.selected && trackById(state.selected) ? state.selected : 'master';
  project.tracks.forEach(tr => box.appendChild(mixStrip(tr)));
  (project.buses || []).forEach(b => box.appendChild(mixStrip(b)));
  box.appendChild(mixStrip(null));
  renderMixerSide(); renderDrawers();
  $('mixerToggleBtn').classList.add('active');
}

function mixStrip(tr) {
  const isM = !tr, id = isM ? 'master' : tr.id;
  const d = document.createElement('div');
  d.className = 'mx2' + (isM ? ' master' : '') + (tr && tr.type === 'bus' ? ' bus' : '') + (tr && tr.type === 'send' ? ' send' : '') + (mixer.sel === id ? ' sel' : '');
  d.style.setProperty('--trk-color', isM ? 'var(--fm-lime)' : tr.color);
  d.dataset.id = id;
  const vol = isM ? project.master.vol : tr.vol;
  const chain = isM ? [] : tr.chain;
  const mchain = isM ? (project.masterChain || []) : chain;
  const slots = (isM ? mchain : chain).map((it, i) => { const def = FMStudio.getPlugin(it.plugin); return '<div class="mx2-slot' + (it.enabled === false ? ' off' : '') + '" data-slot="' + i + '"><button class="mx2-pow" data-pow="' + i + '" title="' + (it.enabled === false ? 'Turn this effect back on' : 'Turn this effect off') + '" aria-label="' + (it.enabled === false ? 'Turn on' : 'Turn off') + '">&#x23FB;</button><span data-open="' + i + '" title="Open">' + esc(def ? def.name : it.plugin) + '</span><button class="mx2-x" data-rm="' + i + '" title="Remove" aria-label="Remove">&#10005;</button></div>'; }).join('') +
    '<button class="mx2-add" data-add="1" title="' + (isM ? 'Add an effect to the whole mix (a master insert)' : 'Add an effect to this channel') + '">+ Add effect</button>';
  d.innerHTML =
    '<div class="mx2-name" title="' + esc(isM ? 'Master' : tr.name) + '">' + (isM ? 'MASTER' : tr.num + ' ' + esc(tr.name)) + '</div>' +
    '<div class="mx2-slots">' + slots + '</div>' +
    (isM ? '<div class="mx2-btns"></div>' : '<div class="mx2-btns"><button class="mini-btn mute' + (tr.muted ? ' active' : '') + '" data-m="mute" title="Mute">M</button><button class="mini-btn solo' + (tr.solo ? ' active' : '') + '" data-m="solo" title="Solo">S</button>' + (tr.type === 'bus' || tr.type === 'send' ? '<button class="mini-btn" data-m="rmbus" title="Remove this ' + tr.type + '">&#10005;</button>' : '<button class="arm-btn' + (tr.arm ? ' on' : '') + '" data-m="arm" title="Record arm" aria-label="Record arm"></button>') + '</div>') +
    (isM ? '' : routingHtml(tr)) +
    '<div class="mx2-knobs"></div>' +
    '<div class="mx2-fader-area"><div class="mx2-scale"><span>+1.6</span><span>0</span><span>-6</span><span>-12</span><span>-24</span><span>-inf</span></div>' +
      '<div class="mx2-fader" data-auto="' + (isM ? autoAttr('master', 'master', 'vol') : autoAttr(id, 'mix', 'vol')) + '" title="Drag to set the level. Double-click for 0 dB. Right-click to automate."><div class="mx2-groove"></div><div class="mx2-cap" style="bottom:calc(' + (faderPos(vol) * 100) + '% - 11px)"></div></div>' +
      '<div class="mx2-meters"><div class="mx2-m"><i data-ml="' + id + '"></i><b data-pl="' + id + '"></b></div><div class="mx2-m"><i data-mr="' + id + '"></i><b data-pr="' + id + '"></b></div></div></div>' +
    '<div class="mx2-db" data-db="' + id + '">' + dbOf(vol) + ' dB</div>';
  if (!isM) {
    const kn = d.querySelector('.mx2-knobs');
    [['Pan', 'pan', -1, 1, 0, 'pan'], ['Space', 'sendRev', 0, 1, 0.15, ''], ['Delay', 'sendDel', 0, 1, 0, '']].forEach(([lbl, key, mn, mx, df, cls]) => {
      const w = document.createElement('div'); w.className = 'mx2-k';
      w.appendChild(miniKnob({ value: tr[key], min: mn, max: mx, def: df, cls, auto: autoAttr(id, 'mix', key), title: lbl === 'Space' ? 'How much of this channel goes into the master Space (reverb)' : lbl === 'Delay' ? 'How much of this channel goes into the master Delay' : 'Pan: left or right', onStart: commit, onInput: v => { tr[key] = key === 'pan' && Math.abs(v) < 0.04 ? 0 : v; if (live) applyStripMix(live.e, tr); markDirty(); } }));
      w.insertAdjacentHTML('beforeend', '<span>' + lbl + '</span>'); kn.appendChild(w);
    });
  }
  wireFader(d.querySelector('.mx2-fader'), tr);
  if (!isM) wireRoutingStrip(d, tr);
  d.addEventListener('pointerdown', ev => { if (ev.button === 0 && mixer.sel !== id) { mixer.sel = id; if (!isM) state.selected = id; document.querySelectorAll('.mx2.sel').forEach(x => x.classList.remove('sel')); d.classList.add('sel'); renderMixerSide(); } });
  d.addEventListener('click', ev => {
    const b = ev.target.closest('[data-m],[data-add],[data-rm],[data-pow],[data-open]'); if (!b) return;
    if (isM) { masterSlotClick(b); return; }
    if (b.dataset.m === 'arm') { toggleArm(tr); renderMixer(); return; }
    if (b.dataset.m === 'rmbus') { removeBus(tr); return; }
    if (b.dataset.m) { commit(); const k = b.dataset.m === 'mute' ? 'muted' : 'solo'; tr[k] = !tr[k]; applyMixAll(); renderAll(); return; }
    if (b.dataset.add) { openAddFxMenu(tr, b); return; }
    if (b.dataset.rm != null) { commit(); tr.chain.splice(+b.dataset.rm, 1); tr.fx = tr.chain.length > 0; refreshStrip(tr); renderMixer(); renderPlaylist(); return; }
    if (b.dataset.pow != null) { commit(); const it = tr.chain[+b.dataset.pow]; it.enabled = it.enabled === false; refreshStrip(tr); renderMixer(); return; }
    if (b.dataset.open != null) openFace({ kind: 'fx', trackId: tr.id, index: +b.dataset.open });
  });
  return d;
}

/* Master inserts: effects on the whole mix, before the limiter. */
function masterSlotClick(b) {
  const mc = project.masterChain = project.masterChain || [];
  const rebuild = () => { if (live) buildMasterChain(live.e); renderMixer(); };
  if (b.dataset.add) {
    const items = FMStudio.listPlugins().map(p => ({ label: (p.type || 'Effect') + ': ' + p.name, run: () => { commit(); mc.push({ uid: uid('f'), plugin: p.id, params: {}, enabled: true }); rebuild(); openFace({ kind: 'mfx', index: mc.length - 1 }); } }));
    items.push({ sep: true }, { label: 'Find plugins on Plugin Gallery', icon: pgIcon(), run: () => openGallery() });
    const r = b.getBoundingClientRect(); openCtxMenu(r.left, r.bottom + 4, items).classList.add('scroll'); return;
  }
  if (b.dataset.rm != null) { commit(); mc.splice(+b.dataset.rm, 1); rebuild(); return; }
  if (b.dataset.pow != null) { commit(); const it = mc[+b.dataset.pow]; it.enabled = it.enabled === false; rebuild(); return; }
  if (b.dataset.open != null) openFace({ kind: 'mfx', index: +b.dataset.open });
}
function wireFader(el, tr) {
  const isM = !tr;
  const get = () => isM ? project.master.vol : tr.vol;
  const put = v => {
    v = clamp(v, 0, 1.2);
    if (isM) { project.master.vol = Math.max(0.0001, v); if (live) applyMaster(live.e); }
    else { tr.vol = v; if (live) applyStripMix(live.e, tr); const s = document.querySelector('[data-vol-for="' + tr.id + '"]'); if (s) s.value = v; const l = document.querySelector('[data-vol-lbl="' + tr.id + '"]'); if (l) l.textContent = Math.round(v * 100) + '%'; }
    el.querySelector('.mx2-cap').style.bottom = 'calc(' + (faderPos(v) * 100) + '% - 11px)';
    const db = document.querySelector('[data-db="' + (isM ? 'master' : tr.id) + '"]'); if (db) db.textContent = dbOf(v) + ' dB';
    markDirty();
  };
  el.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    ev.preventDefault(); commit(); el.setPointerCapture(ev.pointerId);
    const r = el.getBoundingClientRect(), onCap = ev.target.classList.contains('mx2-cap');
    const sy = ev.clientY, p0 = faderPos(get());
    const at = y => clamp(1 - (y - r.top) / r.height, 0, 1);
    if (!onCap) put(faderVal(at(ev.clientY)));
    const mv = e2 => put(faderVal(onCap ? clamp(p0 + (sy - e2.clientY) / r.height * (e2.shiftKey ? 0.25 : 1), 0, 1) : at(e2.clientY)));
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  });
  el.addEventListener('dblclick', () => { commit(); put(1); });
  el.addEventListener('wheel', ev => { ev.preventDefault(); put(faderVal(clamp(faderPos(get()) - Math.sign(ev.deltaY) * 0.02, 0, 1))); }, { passive: false });
}

function openAddFxMenu(tr, anchor) {
  const r = anchor.getBoundingClientRect();
  const items = [];
  FX_DRAWERS.forEach(dw => {
    const list = FMStudio.listPlugins().filter(p => pluginType(p) === dw.id);
    if (!list.length) return;
    items.push({ sep: !!items.length });
    list.forEach(p => items.push({ label: dw.label + ': ' + p.name, run: () => { addPluginToTrack(tr, p.id); renderMixer(); } }));
  });
  items.push({ sep: true }, { label: 'Find plugins on Plugin Gallery', icon: pgIcon(), cls: 'pg-item', run: () => openGallery() });
  const m = openCtxMenu(r.left, r.bottom + 4, items.filter(x => !(x.sep === false)));
  m.classList.add('scroll');
}

/* ---------- Selected channel: big meters ---------- */
function renderMixerSide() {
  const side = $('mixerSide'); if (!side) return;
  const tr = mixer.sel === 'master' ? null : stripOwner(mixer.sel);
  side.style.setProperty('--trk-color', tr ? tr.color : 'var(--fm-lime)');
  side.innerHTML = '<div class="ms-name">' + (tr ? 'TRK ' + tr.num + ' ' + esc(tr.name) : 'MASTER') + '</div>' +
    '<div class="ms-big"><div class="ms-col"><div class="ms-bar"><i id="msL"></i><b id="msPL"></b></div><span>L</span></div><div class="ms-col"><div class="ms-bar"><i id="msR"></i><b id="msPR"></b></div><span>R</span></div>' +
    '<div class="ms-scale"><span>0</span><span>-6</span><span>-12</span><span>-24</span><span>-48</span></div></div>' +
    '<div class="ms-read"><b id="msDb">-inf</b><span>peak dB</span></div>' +
    '<button class="action-btn ghost" id="msReset" title="Reset the peak hold">Reset peak</button>';
  $('msReset').onclick = () => { mixer.peaks = {}; };
}

/* ---------- Effect drawers ---------- */
function renderDrawers() {
  const box = $('mixerDrawers'); if (!box) return;
  box.innerHTML = '<div class="dw-row">' + FX_DRAWERS.map(dw => {
    const n = FMStudio.listPlugins().filter(p => pluginType(p) === dw.id).length;
    return '<button class="dw' + (mixer.drawer === dw.id ? ' open' : '') + '" data-dw="' + dw.id + '"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + dw.icon + '</svg><b>' + dw.label + '</b><small>' + (n ? n + (n === 1 ? ' effect' : ' effects') : 'Coming') + '</small></button>';
  }).join('') + '<button class="dw pg" data-pg="" title="Search Plugin Gallery for third-party plugins">' + pgIcon(22) + '<b>Plugin Gallery</b><small>Find more plugins</small></button></div>' + (mixer.drawer ? drawerPanel(mixer.drawer) : '');
  const row = box.querySelector('.dw-row');
  row.addEventListener('wheel', ev => { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) { ev.preventDefault(); row.scrollLeft += ev.deltaY; } }, { passive: false });
  box.querySelectorAll('[data-dw]').forEach(b => b.addEventListener('click', () => { mixer.drawer = mixer.drawer === b.dataset.dw ? null : b.dataset.dw; renderDrawers(); }));
  box.querySelectorAll('[data-dwadd]').forEach(b => b.addEventListener('click', () => {
    const tr = mixer.sel !== 'master' && stripOwner(mixer.sel);
    if (!tr) { showToast('Select a channel strip first, then add the effect'); return; }
    addPluginToTrack(tr, b.dataset.dwadd); renderMixer();
  }));
}
function drawerPanel(id) {
  const list = FMStudio.listPlugins().filter(p => pluginType(p) === id);
  const tr = mixer.sel !== 'master' && stripOwner(mixer.sel);
  return '<div class="dw-panel"><div class="dw-head">' + esc((FX_DRAWERS.find(d => d.id === id) || {}).label || id) + ' <span class="fx-note">' + (tr ? 'Adds to TRK ' + tr.num + ' ' + esc(tr.name) : 'Select a channel strip to add to it') + '</span></div><div class="dw-list">' +
    (list.length ? list.map(p => '<button class="dw-item" data-dwadd="' + p.id + '"><b>' + esc(p.name) + '</b><small>' + esc(p.alternativeTo ? 'Free alternative to ' + p.alternativeTo : p.params.map(x => x.label).slice(0, 4).join(', ')) + '</small><span>+ Add</span></button>').join('') : '<div class="list-empty">More of these arrive as Stream Drops.</div>') + '</div></div>';
}

/* ---------- Meters ---------- */
function levelOf(an) {
  if (!an) return 0;
  const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d);
  let p = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
  return p;
}
const meterPct = p => clamp((20 * Math.log10(p || 1e-6) + 48) / 48, 0, 1) * 100;
let meterLast = 0;
const MXEL = {};   // meter elements, looked up once instead of every frame
function meterLoop(ts) {
  meterRaf = requestAnimationFrame(meterLoop);
  // Meters are the only constant animation, so they rest when nothing is playing or the tab is hidden,
  // and run at 30 frames a second on phones.
  if (document.hidden || !live || (live.ctx.state !== 'running')) return;
  if (ts - meterLast < (PERF.lite || PERF.lowCpu ? 33 : 16)) return;
  meterLast = ts;
  if (!state.isPlaying && !heldNotes.size && !PERF.metersAlways && (ts - (PERF.lastSound || 0) > 2500)) return;
  if (live) {
    const e = live.e;
    // Meters move by transform only: the browser slides them without re-measuring or repainting the page
    const mm = $('masterMeter'); if (mm) { const v = Math.round(meterLevel(e.meter) * 100) / 100; if (v !== mm._v) { mm._v = v; mm.style.transform = 'scaleX(' + v + ')'; } }
    if (isPanelOpen('mixerPanel')) {
      const now = performance.now();
      const ids = allStrips().map(t => t.id).concat(['master']);
      ids.forEach(id => {
        const s = id === 'master' ? e : e.strips[id]; if (!s) return;
        const l = levelOf(s.mL), r = levelOf(s.mR);
        const pk = mixer.peaks[id] || (mixer.peaks[id] = { l: 0, r: 0, t: 0 });
        if (l > pk.l || r > pk.r || now - pk.t > 1500) { pk.l = Math.max(l, now - pk.t > 1500 ? 0 : pk.l); pk.r = Math.max(r, now - pk.t > 1500 ? 0 : pk.r); pk.t = now; }
        const set = (sel, pct, prop) => {
          let el = MXEL[sel]; if (!el || !el.isConnected) el = MXEL[sel] = document.querySelector(sel); if (!el) return;
          const v = Math.round(pct * 2) / 2; if (el._v === v) return; el._v = v;
          if (prop === 'bottom') el.style.bottom = v + '%'; else el.style.transform = 'scaleY(' + (v / 100) + ')';
        };
        set('[data-ml="' + id + '"]', 100 - meterPct(l)); set('[data-mr="' + id + '"]', 100 - meterPct(r));
        set('[data-pl="' + id + '"]', meterPct(pk.l), 'bottom'); set('[data-pr="' + id + '"]', meterPct(pk.r), 'bottom');
        if (id === mixer.sel) {
          set('#msL', 100 - meterPct(l)); set('#msR', 100 - meterPct(r)); set('#msPL', meterPct(pk.l), 'bottom'); set('#msPR', meterPct(pk.r), 'bottom');
          const db = $('msDb'); if (db) { const p = Math.max(pk.l, pk.r); db.textContent = p > 0.00002 ? (20 * Math.log10(p)).toFixed(1) : '-inf'; db.classList.toggle('hot', p > 0.98); }
        }
      });
    }
  }
}
