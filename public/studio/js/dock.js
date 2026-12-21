/* FM Studio dock: the Channel Rack, Piano Roll and Mixer share one panel.
   Clearly labelled tabs at the top left switch between them in place. The
   Piano Roll has instrument cards down the right: click Bass, Keys, Pad and play. */
'use strict';

const DOCK_TABS = [
  { id: 'rack', label: 'Channel Rack', key: 'F6', el: 'channelRackPanel', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="4" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="16" width="18" height="4" rx="1"/></svg>' },
  { id: 'roll', label: 'Piano Roll', key: 'F7', el: 'rollPanel', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v10M13 4v10M18 4v10"/></svg>' },
  { id: 'pads', label: 'Pads', key: 'F10', el: 'padsPanel', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2" opacity=".5"/></svg>' },
  { id: 'chop', label: 'Chopper', key: 'F11', el: 'chopPanel', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M2 12h3l2-6 3 12 3-9 2 5 2-2h5"/><path d="M9 3v18" stroke-dasharray="2 2"/></svg>' },
  { id: 'mixer', label: 'Mixer', key: 'F9', el: 'mixerPanel', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 3v18M12 3v18M18 3v18"/><rect x="3" y="12" width="6" height="4" rx="1" fill="currentColor"/><rect x="9" y="6" width="6" height="4" rx="1" fill="currentColor"/><rect x="15" y="14" width="6" height="4" rx="1" fill="currentColor"/></svg>' }
];
let dockTab = null;
const dockBase = {};

function dockVisible(t) { const el = $(t.el); return t.id === 'rack' ? !el.classList.contains('hidden') : el.classList.contains('open'); }
function currentDock() { return DOCK_TABS.find(dockVisible) || null; }
function hideDockEl(t) { const el = $(t.el); if (t.id === 'rack') el.classList.add('hidden'); else el.classList.remove('open'); }
function copyPos(from, to) {
  if (!from || !to || isMobile()) return;
  return; // the dock is fixed along the bottom, every view shares its place
}
function syncDockButtons() {
  const cur = currentDock();
  document.body.classList.toggle('dock-open', !!cur);
  document.querySelectorAll('.dock-tab').forEach(b => b.classList.toggle('active', !!cur && b.dataset.dock === cur.id));
  $('rackToggleBtn').classList.toggle('active', !!cur && cur.id === 'rack');
  $('rollToggleBtn').classList.toggle('active', !!cur && cur.id === 'roll');
  $('mixerToggleBtn').classList.toggle('active', !!cur && cur.id === 'mixer');
}
function showDock(id, trackId) {
  const prev = currentDock(), next = DOCK_TABS.find(t => t.id === id);
  if (!next) return;
  DOCK_TABS.forEach(t => { if (t !== next) hideDockEl(t); });
  copyPos(prev && $(prev.el), $(next.el));
  dockTab = id;
  if (id === 'rack') dockBase.setRackOpen(true);
  else if (id === 'roll') {
    const t = trackById(trackId || state.selected);
    const s = t && t.type === 'synth' ? t : (trackById(state.pianoTrack) || synthTracks()[0]);
    if (!s) { addLinkedTrack(ADD_CHANNEL_TYPES.find(x => x.type === 'synth')); return; }
    dockBase.openPianoRoll(s.id);
  } else if (id === 'mixer') { openPanel('mixerPanel'); renderMixer(); }
  else if (id === 'pads') { openPanel('padsPanel'); renderPadsPanel(); }
  else if (id === 'chop') { openPanel('chopPanel'); if (typeof renderChopEmpty === 'function') renderChopEmpty(); }
  syncDockButtons();
}
function closeDock() { DOCK_TABS.forEach(hideDockEl); syncDockButtons(); }

/* These replace the separate toggles from panels.js, so every shortcut and button uses the dock. */
function togglePianoRoll() { const c = currentDock(); if (c && c.id === 'roll') closeDock(); else showDock('roll'); }
function toggleMixer() { const c = currentDock(); if (c && c.id === 'mixer') closeDock(); else showDock('mixer'); }

function dockTabsHtml() {
  return '<div class="dock-tabs" role="tablist">' + DOCK_TABS.map(t => '<button class="dock-tab" data-dock="' + t.id + '" role="tab" title="' + t.label + ' (' + t.key + ')">' + t.icon + '<span>' + t.label + '</span></button>').join('') + '</div>';
}

/* ---- Instrument cards ---- */
const CARD_KIND = {
  'Feelz Keys': ['KEYS', '#3B82F6', 'keys'], 'Lead Saw': ['LEAD', '#FF9F0A', 'saw'], '808 Sub': ['BASS', '#A855F7', 'sub'],
  'Pluck': ['PLUCK', '#00E5FF', 'pluck'], 'Soft Pad': ['PAD', '#8AA82C', 'pad'], 'Log Drum': ['LOG DRUM', '#FF9F0A', 'drum'],
  'Wobble Bass': ['WOBBLE', '#A855F7', 'wobble'], 'Bright Bell': ['BELL', '#00E5FF', 'bell'], 'Air Lead': ['AIR', '#8AA82C', 'air']
};
function cardArt(kind, c) {
  const wave = fn => { let d = ''; for (let i = 0; i <= 60; i++) { const x = 8 + i * 2.4, y = 30 + fn(i / 60) * 16; d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); } return '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'; };
  const art = {
    keys: [0, 1, 2, 3, 4, 5, 6].map(i => '<rect x="' + (12 + i * 18) + '" y="12" width="16" height="36" rx="2" fill="#F5F5F5"/>').join('') + [0, 1, 3, 4, 5].map(i => '<rect x="' + (24 + i * 18) + '" y="12" width="9" height="22" rx="1.5" fill="#0a0a0a"/>').join(''),
    saw: wave(t => ((t * 4) % 1) * 2 - 1),
    sub: wave(t => Math.sin(t * Math.PI * 3) * 1.1),
    pluck: wave(t => Math.sin(t * 40) * Math.exp(-t * 5)),
    pad: wave(t => Math.sin(t * Math.PI * 4) * 0.6 + Math.sin(t * Math.PI * 9) * 0.25),
    drum: '<ellipse cx="80" cy="22" rx="46" ry="10" fill="none" stroke="' + c + '" stroke-width="3"/><path d="M34 22v18c0 6 20 11 46 11s46-5 46-11V22" fill="none" stroke="' + c + '" stroke-width="3"/><path d="M50 4l18 16M110 4L92 20" stroke="#F5F5F5" stroke-width="3" stroke-linecap="round"/>',
    wobble: wave(t => Math.sin(t * 30) * (0.3 + 0.7 * Math.abs(Math.sin(t * Math.PI * 3)))),
    bell: '<path d="M80 8c-16 0-24 12-24 26v8l-8 6h64l-8-6v-8c0-14-8-26-24-26z" fill="none" stroke="' + c + '" stroke-width="3" stroke-linejoin="round"/><circle cx="80" cy="52" r="4" fill="#F5F5F5"/>',
    air: wave(t => (Math.random() * 0.5 - 0.25) + Math.sin(t * Math.PI * 2) * 0.5),
    inst: '<rect x="36" y="10" width="88" height="40" rx="8" fill="none" stroke="' + c + '" stroke-width="3"/><circle cx="62" cy="30" r="9" fill="none" stroke="' + c + '" stroke-width="3"/><circle cx="98" cy="30" r="9" fill="none" stroke="' + c + '" stroke-width="3"/>'
  };
  return '<svg viewBox="0 0 160 60" aria-hidden="true">' + (art[kind] || art.inst) + '</svg>';
}
function renderInstCards(tr) {
  const box = $('instCards'); if (!box || !tr) return;
  const presets = Object.keys(SYNTH_PRESETS).map(n => ({ type: 'preset', name: n, kind: CARD_KIND[n] || [n.toUpperCase(), '#90AF2F', 'inst'] }));
  const insts = FMStudio.listInstruments().filter(d => d.id !== 'fm-synth').map(d => ({ type: 'inst', id: d.id, name: d.name, kind: [d.name.toUpperCase(), (d.face && d.face.accent) || '#90AF2F', 'inst'], drop: d.category === 'Stream Drops' }));
  const onFm = tr.instrument === 'fm-synth';
  box.innerHTML = '<div class="ic-head">Sounds</div>' + presets.concat(insts).map(c => {
    const sel = c.type === 'preset' ? (onFm && tr.synth.preset === c.name) : tr.instrument === c.id;
    return '<button class="inst-card' + (sel ? ' sel' : '') + '" style="--ic:' + c.kind[1] + '" data-ic-type="' + c.type + '" data-ic="' + esc(c.type === 'preset' ? c.name : c.id) + '">' +
      cardArt(c.kind[2], c.kind[1]) + '<b>' + esc(c.kind[0]) + '</b><span>' + esc(c.name) + (c.drop ? ' &bull; DROP' : '') + '</span></button>';
  }).join('');
}
function pickInstCard(btn) {
  const tr = trackById(state.pianoTrack); if (!tr) return;
  commit();
  if (btn.dataset.icType === 'preset') {
    tr.instrument = 'fm-synth';
    tr.synth = Object.assign({ preset: btn.dataset.ic }, SYNTH_PRESETS[btn.dataset.ic]);
  } else { tr.instrument = btn.dataset.ic; tr.instParams = {}; }
  refreshStrip(tr);
  renderPianoRoll();
  // A short taste of the new sound
  const e = ensureAudio(), t = e.ctx.currentTime + 0.02;
  [60, 64, 67].forEach((m, i) => synthNote(e, tr, m - (btn.dataset.ic === '808 Sub' || btn.dataset.ic === 'Wobble Bass' ? 24 : 0), t + i * 0.12, 0.35, 0.75));
  showToast(tr.name + ': ' + btn.querySelector('b').textContent.toLowerCase());
}

function wireDock() {
  dockBase.setRackOpen = window.setRackOpen;
  dockBase.openPianoRoll = window.openPianoRoll;
  window.setRackOpen = open => { if (open) showDock('rack'); else { dockBase.setRackOpen(false); syncDockButtons(); } };
  window.openPianoRoll = id => {
    DOCK_TABS.forEach(t => { if (t.id !== 'roll') hideDockEl(t); });
    dockBase.openPianoRoll(id); dockTab = 'roll'; syncDockButtons();
  };
  // Tabs at the top left of each dock view
  const rackTitle = document.querySelector('#crDragHandle .cr-title-group');
  rackTitle.innerHTML = dockTabsHtml() + '<span class="dock-sub">Pattern 1</span>';
  const rollTitle = document.querySelector('#rollPanel .fp-head .ttl');
  rollTitle.insertAdjacentHTML('afterbegin', dockTabsHtml());
  rollTitle.childNodes.forEach(n => { if (n.nodeType === 3 && /Piano Roll/.test(n.textContent)) n.textContent = ' '; });
  const mixTitle = document.querySelector('#mixerPanel .fp-head .ttl');
  mixTitle.innerHTML = dockTabsHtml();
  ['padsPanel', 'chopPanel'].forEach(id => { const t = document.querySelector('#' + id + ' .fp-head .ttl'); t.innerHTML = dockTabsHtml(); const c = document.querySelector('#' + id + ' .fp-head .ctl'); c.insertAdjacentHTML('beforeend', '<button class="mini-btn" data-dock-close title="Fold the panel down" aria-label="Close">&#10005;</button>'); });
  document.addEventListener('click', ev => { if (ev.target.closest('[data-dock-close]')) closeDock(); });
  // When the dock is folded, a slim bar of tabs stays along the bottom.
  const bar = document.createElement('div'); bar.id = 'dockBar'; bar.className = 'dock-bar'; bar.innerHTML = dockTabsHtml(); document.body.appendChild(bar);
  document.addEventListener('click', ev => { const b = ev.target.closest('.dock-tab'); if (b) showDock(b.dataset.dock); });
  $('instCards').addEventListener('click', ev => { const b = ev.target.closest('.inst-card'); if (b) pickInstCard(b); });
  // Dragging one view moves the dock: the next view opens in the same spot.
  DOCK_TABS.forEach(t => new MutationObserver(syncDockButtons).observe($(t.el), { attributes: true, attributeFilter: ['class'] }));
  syncDockButtons();
}
