/* FM Studio pads.
   The FEEL pads live in the bottom panel. Each pad can be linked to a channel; a linked pad
   plays through that channel's mixer strip, so its knobs here ARE the channel's volume, pan
   and effect knobs: turn one here and the mixer, the plugin face and automation all follow.
   Pad mode records what you play into each pad's channel. Full screen puts the Chopper above
   the pads for making a beat the MPC way, no timeline needed. */
'use strict';

const padUi = { sel: 0, rec: false, full: false };

function padTrack(i) { const id = project.pads && project.pads[i]; return id ? trackById(id) : null; }
function padName(i) { const t = padTrack(i); return t ? t.name : PAD_DEFS[i].name; }

/* Every pad press goes through here: keyboard, mouse, touch and MIDI pads. */
function hitPad(i, vel) {
  if (i < 0 || i >= PAD_DEFS.length) return;
  const tr = padTrack(i), e = ensureAudio();
  if (tr) playDrum(e, tr, vel || 0.85, e.ctx.currentTime, 1); else firePad(PAD_DEFS[i].sound);
  document.querySelectorAll('.pad[data-pi="' + i + '"], .pad[data-key="' + PAD_DEFS[i].key.toLowerCase() + '"]').forEach(b => { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 130); });
  if (padUi.rec && state.isPlaying) recordPadHit(i);
  if (isPanelOpen('padsPanel') && padUi.sel !== i) { padUi.sel = i; renderPadSide(); markSelPad(); }
}

/* A pad without a channel gets one the first time it is recorded or linked. */
function ensurePadChannel(i) {
  let tr = padTrack(i); if (tr) return tr;
  const d = PAD_DEFS[i], n = project.tracks.length + 1;
  tr = newTrack({ num: String(n).padStart(2, '0'), name: d.name, group: 'Drums', type: 'drum', sound: d.sound, color: d.color, steps: mkSteps([]), bars: project.patBars });
  project.tracks.push(tr); project.pads = project.pads || []; project.pads[i] = tr.id;
  if (live) buildStrip(live.e, tr);
  return tr;
}
function recordPadHit(i) {
  const tr = ensurePadChannel(i), spb = stepsPerBar();
  if (state.mode === 'song' && !clipAt(tr, state.bar + state.step / spb)) { tr.clips.push({ start: state.bar, len: Math.min(tr.bars || project.patBars, TOTAL_BARS - state.bar), kind: 'pattern', offset: 0 }); tr.clips.sort((a, b) => a.start - b.start); }
  const s = relStepFor(tr, state.bar, state.step, state.mode); if (s < 0) return;
  tr.steps[s] = 1; markDirty();
  clearTimeout(recordPadHit.t); recordPadHit.t = setTimeout(() => { renderChannelRack(); renderPlaylist(); }, 250);
}

function renderPadsPanel() {
  const ctl = $('padsCtl');
  if (ctl && !ctl.dataset.done) {
    ctl.dataset.done = '1';
    ctl.insertAdjacentHTML('afterbegin',
      '<button class="t-btn play" id="padPlay" title="Play the pattern so you can play along" aria-label="Play">&#9654;</button>' +
      '<button class="pad-rec" id="padRec" title="Pad mode record: what you play lands in each pad\'s channel"><i></i><span>Record pads</span></button>' +
      '<button class="mini-btn" id="padFull" title="Full screen: Chopper on top, pads below, no timeline">Full screen</button>');
    $('padPlay').onclick = () => togglePlay(state.isPlaying ? state.mode : 'pattern');
    $('padRec').onclick = () => { padUi.rec = !padUi.rec; $('padRec').classList.toggle('on', padUi.rec); if (padUi.rec && !state.isPlaying) togglePlay('pattern'); showToast(padUi.rec ? 'Recording pads: play along, every hit lands in its channel' : 'Pad recording off'); };
    $('padFull').onclick = () => setPadFull(!padUi.full);
  }
  const grid = $('padsBig');
  grid.innerHTML = PAD_DEFS.map((d, i) => { const t = padTrack(i); return '<button class="pad big' + (i === padUi.sel ? ' sel' : '') + '" data-pi="' + i + '" style="--pad-color:' + (t ? t.color : d.color) + '" title="' + esc(padName(i)) + ': key ' + d.key + '. Drop a slice or a sound here to load it."><span class="pad-name">' + esc(padName(i)) + '</span><span class="pad-key">' + d.key + '</span>' + (t ? '<span class="pad-link" title="Linked to a channel with its own mixer strip">&#9679;</span>' : '') + '</button>'; }).join('');
  grid.querySelectorAll('.pad').forEach(b => {
    const i = +b.dataset.pi;
    b.addEventListener('pointerdown', ev => { ev.preventDefault(); hitPad(i, 0.6 + Math.min(0.4, (ev.pressure || 0.5) * 0.4)); if (typeof chopPadDown === 'function' && chop.stutter) chopPadDown(i); });
    b.addEventListener('pointerup', () => { if (typeof chopPadUp === 'function') chopPadUp(i); });
    b.addEventListener('dragover', ev => { ev.preventDefault(); b.classList.add('drop'); });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', ev => { ev.preventDefault(); b.classList.remove('drop'); dropOnPad(i, ev.dataTransfer.getData('text/fm-slice')); });
  });
  renderPadSide();
}
function markSelPad() { document.querySelectorAll('#padsBig .pad').forEach(b => b.classList.toggle('sel', +b.dataset.pi === padUi.sel)); }

/* The knobs on the right are the linked channel's own controls. */
function renderPadSide() {
  const side = $('padSide'); if (!side) return;
  const i = padUi.sel, tr = padTrack(i), d = PAD_DEFS[i];
  side.style.setProperty('--trk-color', tr ? tr.color : d.color);
  if (!tr) {
    side.innerHTML = '<div class="ps-name">' + esc(d.name) + '<small>Pad ' + d.key + '</small></div><p class="fx-note">This pad plays a built-in sound. Link it to a channel to give it its own volume, pan, effects and automation.</p>' +
      '<button class="action-btn primary" id="psLink" title="Make a channel for this pad">Give this pad a channel</button><button class="action-btn ghost" id="psChop" title="Open the Chopper to load a slice">Load a slice</button>';
    $('psLink').onclick = () => { commit(); ensurePadChannel(i); renderAll(); renderPadsPanel(); };
    $('psChop').onclick = () => showDock('chop');
    return;
  }
  side.innerHTML = '<div class="ps-name">' + esc(tr.name) + '<small>Pad ' + d.key + ' &bull; TRK ' + tr.num + '</small></div><div class="ps-knobs" id="psKnobs"></div><div class="ps-fx" id="psFx"></div>' +
    '<div class="ps-acts"><button class="mini-btn" id="psFxBtn" title="Add or change this channel\'s effects">+ Effects</button><button class="mini-btn" id="psMixer" title="See this channel in the mixer">Mixer</button><button class="mini-btn" id="psUnlink" title="Back to the built-in sound. The channel stays in the rack.">Unlink</button></div>';
  const box = $('psKnobs');
  const knob = (label, val, min, max, def, auto, on) => { const w = document.createElement('div'); w.className = 'ps-k'; const k = miniKnob({ value: val, min, max, def, title: label + ' (right-click to automate)', auto, onStart: commit, onInput: v => { on(v); markDirty(); } }); w.appendChild(k); w.insertAdjacentHTML('beforeend', '<span>' + label + '</span>'); box.appendChild(w); };
  knob('Volume', tr.vol, 0, 1.2, 0.8, autoAttr(tr.id, 'mix', 'vol'), v => { tr.vol = v; if (live) applyStripMix(live.e, tr); });
  knob('Pan', tr.pan, -1, 1, 0, autoAttr(tr.id, 'mix', 'pan'), v => { tr.pan = v; if (live) applyStripMix(live.e, tr); });
  knob('Tune', tr.tune || 0, -12, 12, 0, '', v => { tr.tune = Math.round(v); });
  knob('Space', tr.sendRev, 0, 1, 0.3, autoAttr(tr.id, 'mix', 'sendRev'), v => { tr.sendRev = v; if (live) applyStripMix(live.e, tr); });
  // Every effect on the channel shows its first knobs here, live-linked to the plugin itself.
  const fxBox = $('psFx');
  tr.chain.forEach((item, idx) => {
    const def = FMStudio.getPlugin(item.plugin); if (!def) return;
    const row = document.createElement('div'); row.className = 'ps-fxrow';
    row.innerHTML = '<button class="ps-fxname" title="Open ' + esc(def.name) + '">' + esc(def.name) + '</button>';
    row.querySelector('button').onclick = () => openFace({ kind: 'fx', trackId: tr.id, index: idx });
    const vals = Object.assign(FMStudio.defaults(def), item.params);
    def.params.slice(0, 4).forEach(p => {
      const w = document.createElement('div'); w.className = 'ps-k sm';
      w.appendChild(miniKnob({ value: vals[p.key], min: p.min, max: p.max, def: p.def, title: def.name + ': ' + p.label, auto: autoAttr(tr.id, 'fx', p.key, fxUid(item)), onStart: commit,
        onInput: v => { item.params[p.key] = v; markDirty(); if (live) { const s = live.e.strips[tr.id], hit = s && s.insts.find(x => x.item === item); if (hit) hit.inst.set(p.key, v); } } }));
      w.insertAdjacentHTML('beforeend', '<span>' + esc(p.label) + '</span>'); row.appendChild(w);
    });
    fxBox.appendChild(row);
  });
  $('psFxBtn').onclick = ev => openAddFxMenu(tr, ev.currentTarget);
  $('psMixer').onclick = () => { mixer.sel = tr.id; showDock('mixer'); };
  $('psUnlink').onclick = () => { commit(); project.pads[i] = null; renderPadsPanel(); };
}

/* Slices are dragged from the Chopper onto a pad. */
function dropOnPad(i, payload) {
  if (!payload) return;
  try {
    const { sample, from, to } = JSON.parse(payload);
    commit();
    const tr = ensurePadChannel(i);
    tr.sample = sample; tr.sound = null; tr.sliceStart = from; tr.sliceEnd = to; tr.name = (project.samples[sample] || {}).name ? project.samples[sample].name.slice(0, 14) + ' ' + PAD_DEFS[i].key : tr.name;
    renderAll(); renderPadsPanel(); hitPad(i, 0.85);
  } catch (e) {}
}

function setPadFull(on) {
  padUi.full = on;
  document.body.classList.toggle('pads-full', on);
  const slot = $('padsChopSlot'), page = $('chopperPage');
  if (on && page) slot.appendChild(page); else if (page) $('chopBody').appendChild(page);
  $('padFull').textContent = on ? 'Exit full screen' : 'Full screen';
  if (typeof drawChop === 'function' && page) setTimeout(drawChop, 50);
}

function wirePads() {
  // The master knobs (FEEL, Resonance, Pitch, EQ, Delay, Space, Stereo) move into the mixer.
  const mm = $('mixerMaster');
  document.querySelectorAll('.bottom-deck .deck-fx').forEach(c => mm.appendChild(c));
  // Phones: the Pads and FX tabs open the matching panels.
  const orig = window.setMobileTab;
  window.setMobileTab = tab => { if (tab === 'pads') { orig('tracks'); showDock('pads'); return; } if (tab === 'fx') { orig('tracks'); showDock('mixer'); return; } orig(tab); };
  document.querySelectorAll('.m-nav-btn').forEach(btn => { const c = btn.cloneNode(true); btn.replaceWith(c); c.addEventListener('click', () => window.setMobileTab(c.dataset.tab)); });
}
