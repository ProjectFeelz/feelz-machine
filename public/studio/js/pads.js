/* FM Studio pads.
   The FEEL pads live in the bottom panel. Each pad can be linked to a channel; a linked pad
   plays through that channel's mixer strip, so its knobs here ARE the channel's volume, pan
   and effect knobs: turn one here and the mixer, the plugin face and automation all follow.
   Pad mode records what you play into each pad's channel. Full screen puts the Chopper above
   the pads for making a beat the MPC way, no timeline needed. */
'use strict';

const padUi = { sel: 0, rec: false, full: false, page: 0 };
/* Four pages of 16 pads (A to D). Page A has the built-in kit; B to D start empty for your own sounds. */
const PAD_PAGES = 4, PAD_TOTAL = 64;
function padDef(i) { if (i < 16) return PAD_DEFS[i]; const b = PAD_DEFS[i % 16]; return { name: 'Pad ' + 'ABCD'[Math.floor(i / 16)] + ((i % 16) + 1), sound: null, color: b.color, key: b.key }; }
function setPadPage(p) { padUi.page = (p + PAD_PAGES) % PAD_PAGES; padUi.sel = padUi.page * 16 + (padUi.sel % 16); if (isPanelOpen('padsPanel')) renderPadsPanel(); if (typeof renderChopPads === 'function') renderChopPads(); showToast('Pad page ' + 'ABCD'[padUi.page]); }

function padTrack(i) { const id = project.pads && project.pads[i]; return id ? trackById(id) : null; }
function padName(i) { const t = padTrack(i); return t ? t.name : padDef(i).name; }

/* Every pad press goes through here: keyboard, mouse, touch and MIDI pads. */
/* Each pad's own Volume, Pitch and Glitch, kept with the project. */
function padTweak(i) { return Object.assign({ vol: 1, pitch: 0, glitch: 0 }, (project.padTweaks || {})[i]); }
function setPadTweak(i, k, v) { project.padTweaks = project.padTweaks || {}; project.padTweaks[i] = Object.assign(padTweak(i), { [k]: v }); markDirty(); }
function hitPad(i, vel) {
  if (i < 0 || i >= PAD_TOTAL) return;
  const tr = padTrack(i), e = ensureAudio(), d = padDef(i), tw = padTweak(i);
  // Glitch repeats the hit in quick 1/32 bursts, each a little quieter.
  const reps = Math.round((tw.glitch || 0) * 6), gap = 60 / project.bpm / 8, now = e.ctx.currentTime;
  for (let k = 0; k <= reps; k++) {
    const at = now + k * gap, v = (vel || 0.85) * Math.pow(0.78, k);
    if (tr) playDrum(e, tr, v, at, 1);
    else if (d.sound) voice(e, d.sound, v * tw.vol, at, e.master, pitchMult() * Math.pow(2, (tw.pitch || 0) / 12));
  }
  document.querySelectorAll('.pad[data-pi="' + i + '"]' + (i < 16 ? ', .pad[data-key="' + d.key.toLowerCase() + '"]' : '')).forEach(b => { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 130); });
  if (padUi.rec && state.isPlaying) recordPadHit(i);
  if (isPanelOpen('padsPanel') && padUi.sel !== i) { padUi.sel = i; renderPadSide(); markSelPad(); }
}

/* A pad without a channel gets one the first time it is recorded or linked. */
function ensurePadChannel(i) {
  let tr = padTrack(i); if (tr) return tr;
  const d = padDef(i), n = project.tracks.length + 1;
  const tw = padTweak(i);
  tr = newTrack({ num: String(n).padStart(2, '0'), name: d.name, group: 'Drums', type: 'drum', sound: d.sound, color: d.color, steps: mkSteps([]), bars: project.patBars, vol: clamp(0.8 * tw.vol, 0, 1.2), tune: tw.pitch || 0 });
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
      '<span class="pad-pages" id="padPages" title="Pad pages. Your controller\'s page buttons switch them too once mapped."></span>' +
      '<button class="mini-btn" id="padMidi" title="Map your controller\'s pads and page buttons">Map controller</button>' +
      '<button class="mini-btn" id="padFull" title="Full screen: Chopper on top, pads below, no timeline">Full screen</button>');
    $('padMidi').onclick = () => openMidiSettings();
    $('padPlay').onclick = () => togglePlay(state.isPlaying ? state.mode : 'pattern');
    $('padRec').onclick = () => { padUi.rec = !padUi.rec; $('padRec').classList.toggle('on', padUi.rec); if (padUi.rec && !state.isPlaying) togglePlay('pattern'); showToast(padUi.rec ? 'Recording pads: play along, every hit lands in its channel' : 'Pad recording off'); };
    $('padFull').onclick = () => setPadFull(!padUi.full);
  }
  const pg = $('padPages');
  if (pg) { pg.innerHTML = Array.from({ length: PAD_PAGES }, (_, p) => '<button class="' + (p === padUi.page ? 'on' : '') + '" data-pp="' + p + '">' + 'ABCD'[p] + '</button>').join(''); pg.querySelectorAll('[data-pp]').forEach(b => b.onclick = () => setPadPage(+b.dataset.pp)); }
  const grid = $('padsBig'), base = padUi.page * 16;
  grid.innerHTML = Array.from({ length: 16 }, (_, k) => base + k).map(i => { const d = padDef(i); const t = padTrack(i); return '<button class="pad big' + (i === padUi.sel ? ' sel' : '') + '" data-pi="' + i + '" style="--pad-color:' + (t ? t.color : d.color) + '" title="' + esc(padName(i)) + ': key ' + d.key + '. Drop a slice or a sound here to load it."><span class="pad-name">' + esc(padName(i)) + '</span><span class="pad-key">' + d.key + '</span>' + (t ? '<span class="pad-link" title="Linked to a channel with its own mixer strip">&#9679;</span>' : '') + '</button>'; }).join('');
  grid.querySelectorAll('.pad').forEach(b => {
    const i = +b.dataset.pi;
    b.addEventListener('pointerdown', ev => { ev.preventDefault(); hitPad(i, 0.6 + Math.min(0.4, (ev.pressure || 0.5) * 0.4)); if (typeof chopPadDown === 'function' && chop.stutter) chopPadDown(i); });
    b.addEventListener('pointerup', () => { if (typeof chopPadUp === 'function') chopPadUp(i); });
    b.addEventListener('dragover', ev => { ev.preventDefault(); b.classList.add('drop'); });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', ev => { ev.preventDefault(); b.classList.remove('drop'); dropOnPad(i, ev.dataTransfer); });
  });
  renderPadSide();
}
function markSelPad() { document.querySelectorAll('#padsBig .pad').forEach(b => b.classList.toggle('sel', +b.dataset.pi === padUi.sel)); }

/* The knobs on the right are the linked channel's own controls. */
/* Set MIDI key: the next key, pad or button you press on your controller plays this pad. */
function padMidiKeyName(i) {
  const slot = i % 16, names = [];
  Object.keys(MIDI_MAPS).forEach(dk => { const m = MIDI_MAPS[dk]; Object.keys(m.pads || {}).forEach(k => { if (m.pads[k] === slot) { const [t, , n] = k.split(':'); names.push((t === 'cc' ? 'Button ' + n : noteName(+n))); } }); });
  return names[0] || '';
}
function noteName(n) { return ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12] + (Math.floor(n / 12) - 1); }
function padMidiBtn(i) {
  const listening = midiLearn.on && midiLearn.single === i, now = padMidiKeyName(i);
  return '<button class="action-btn ghost ps-midi' + (listening ? ' listening' : '') + '" id="psMidiKey" title="Press a key or pad on your MIDI controller to play this pad">' +
    (listening ? 'Press a key or pad now...' : 'Set MIDI key' + (now ? ' <b>' + now + '</b>' : '')) + '</button>';
}
function wirePadMidiBtn(i) {
  const b = $('psMidiKey'); if (!b) return;
  b.onclick = () => {
    if (midiLearn.on && midiLearn.single === i) { midiLearn.on = false; midiLearn.single = null; renderPadSide(); return; }
    if (!midiIn && typeof connectMidi === 'function') connectMidi(true);
    midiLearn.on = true; midiLearn.single = i; midiLearn.step = 99; renderPadSide();
  };
}
function renderPadSide() {
  const side = $('padSide'); if (!side) return;
  const i = padUi.sel, tr = padTrack(i), d = padDef(i);
  side.style.setProperty('--trk-color', tr ? tr.color : d.color);
  if (!tr) {
    const tw = padTweak(i);
    side.innerHTML = '<div class="ps-name">' + esc(d.name) + '<small>Pad ' + d.key + '</small></div>' +
      '<div class="ps-knobs" id="psKnobs"></div>' +
      '<button class="action-btn primary" id="psLink" title="Make a channel for this pad: pan, effects and automation">Give this pad a channel</button><button class="action-btn ghost" id="psChop" title="Open the Chopper to load a slice">Load a slice</button>' + padMidiBtn(i);
    const box = $('psKnobs');
    const tk = (label, key, min, max, def, round) => { const w = document.createElement('div'); w.className = 'ps-k';
      w.appendChild(miniKnob({ value: tw[key], min, max, def, title: label, onStart: commit, onInput: v => { setPadTweak(i, key, round ? Math.round(v) : v); } }));
      w.insertAdjacentHTML('beforeend', '<span>' + label + '</span>'); box.appendChild(w); };
    tk('Volume', 'vol', 0, 1.5, 1); tk('Pitch', 'pitch', -12, 12, 0, true); tk('Glitch', 'glitch', 0, 1, 0);
    // Let go of a knob and you hear the pad as it is now.
    box.addEventListener('pointerup', () => hitPad(i));
    $('psLink').onclick = () => { commit(); ensurePadChannel(i); renderAll(); renderPadsPanel(); };
    $('psChop').onclick = () => showDock('chop');
    wirePadMidiBtn(i);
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
  knob('Glitch', padTweak(i).glitch, 0, 1, 0, '', v => setPadTweak(i, 'glitch', v));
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
  side.insertAdjacentHTML('beforeend', padMidiBtn(i)); wirePadMidiBtn(i);
}

/* Slices are dragged from the Chopper onto a pad. */
function dropOnPad(i, payload) {
  // A sound from the Track Explorer dropped on a pad loads the whole sound.
  if (payload && typeof payload === 'object' && payload.getData) {
    const dt = payload, k = dt.getData('text/fm-item');
    if (k && itemRefs[k]) { const it = itemRefs[k];
      if (it.kind === 'sound') { commit(); const tr = ensurePadChannel(i); tr.sound = it.s.sound; tr.sample = null; tr.name = it.s.name.slice(0, 20); renderAll(); renderPadsPanel(); if (typeof renderChopPads === 'function') renderChopPads(); hitPad(i, 0.85); return; }
      if (['local', 'comm', 'mine', 'audio'].includes(it.kind)) { itemSampleId(it).then(id => { commit(); const tr = ensurePadChannel(i); tr.sample = id; tr.sound = null; tr.sliceStart = 0; tr.sliceEnd = 0; tr.name = project.samples[id].name.slice(0, 20); renderAll(); renderPadsPanel(); if (typeof renderChopPads === 'function') renderChopPads(); hitPad(i, 0.85); }).catch(() => showToast('That sound could not be loaded')); return; }
      showToast('Drop a sound on a pad'); return; }
    payload = dt.getData('text/fm-slice');
  }
  if (!payload) return;
  try {
    const { sample, from, to } = JSON.parse(payload);
    commit();
    const tr = ensurePadChannel(i);
    tr.sample = sample; tr.sound = null; tr.sliceStart = from; tr.sliceEnd = to; tr.name = (project.samples[sample] || {}).name ? project.samples[sample].name.slice(0, 14) + ' ' + padDef(i).key : tr.name;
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
  // Drop sounds, loops and files straight onto the Chopper.
  const cp = $('chopPanel');
  if (cp) {
    cp.addEventListener('dragover', ev => { const ty = Array.from(ev.dataTransfer.types || []); if (ty.includes('text/fm-item') || ty.includes('Files')) { if (ev.target.closest('.ch-pad')) return; ev.preventDefault(); cp.classList.add('ch-dropping'); } });
    cp.addEventListener('dragleave', ev => { if (!cp.contains(ev.relatedTarget)) cp.classList.remove('ch-dropping'); });
    cp.addEventListener('drop', ev => { if (ev.target.closest('.ch-pad')) return; const ty = Array.from(ev.dataTransfer.types || []); if (!ty.includes('text/fm-item') && !ty.includes('Files')) return; ev.preventDefault(); cp.classList.remove('ch-dropping'); chopDrop(ev); });
  }
  // The master knobs (FEEL, Resonance, Pitch, EQ, Delay, Space, Stereo) move into the mixer.
  const mm = $('mixerMaster');
  document.querySelectorAll('.bottom-deck .deck-fx').forEach(c => mm.appendChild(c));
  // Phones: the Pads and FX tabs open the matching panels.
  const orig = window.setMobileTab;
  window.setMobileTab = tab => { if (tab === 'pads') { orig('tracks'); showDock('pads'); return; } if (tab === 'fx') { orig('tracks'); showDock('mixer'); return; } orig(tab); };
  document.querySelectorAll('.m-nav-btn').forEach(btn => { const c = btn.cloneNode(true); btn.replaceWith(c); c.addEventListener('click', () => window.setMobileTab(c.dataset.tab)); });
}
