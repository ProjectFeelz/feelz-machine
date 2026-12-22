/* FM Studio and the Novation FLkey: the keyboard works with FM Studio the way it works
   with FL Studio. FM Studio puts the FLkey in DAW mode (as FL does) and listens to its
   DAW port, so every button, knob and pad does its job:
   - Transport: Play, Stop, Record, Loop, Metronome, Pattern/Song.
   - Workflow: Undo (Shift: Redo), Quantise, Score Log (the last notes you played, into
     the piano roll), Page up/down, Channel Rack up/down, Mixer bank, Encoder bank.
   - Knobs: follow what's open, like FL's focus. A plugin face: its first eight settings.
     The Mixer or Channel Rack: eight channels' volume (Encoder bank: pan). Otherwise the
     selected channel's volume, pan, sends and FEEL.
   - Pads: the Pads panel open plays the 16 pads; the Channel Rack open turns them into the
     selected channel's 16 steps; otherwise they play your first 16 channels. Lit in colour.
   - Pitch wheel, mod wheel and sustain pedal reach every instrument.
   Plus, for any keyboard: right-click any knob in FM Studio, Link to controller, move a knob. */
'use strict';

const NOVA_RE = /FLkey|Launchkey/i;
const FLK = { in: null, out: null, midiIn: null, on: false, shift: false, mode: 'song', bank: 0, encBank: 0, seqPage: 0, lit: {}, score: [], held: {} };

/* What each control on the FLkey 2 37 sends in DAW mode (DAW port), read off a real FLkey 2 37.
   Keys are "c:<channel 1-16>:<cc>" for buttons and knobs, "n:<channel>:<note>" for pads. */
const FLK_PROFILE = {
  buttons: {
    'c:16:115': 'play',  'c:16:116': 'stop',   'c:16:117': 'record', 'c:16:77': 'loop',
    'c:16:118': 'scorelog',                    // Shift + Score Log = quantise
    'c:16:76': 'undo',                         // Shift + Undo = redo
    'c:16:75': 'metronome',
    'c:1:108': 'shift', 'c:16:108': 'shift',
    'c:1:104': 'rackup', 'c:1:105': 'rackdown',          // Channel Rack up / down
    'c:16:51': 'encup', 'c:16:52': 'encdown',            // what the 8 knobs control
    'c:16:102': 'mixright', 'c:16:103': 'mixleft',       // Mixer bank (Novation's standard codes)
    'c:16:106': 'pageup', 'c:16:107': 'pagedown'         // Pad page (Novation's standard codes)
  },
  encoders: ['c:16:21', 'c:16:22', 'c:16:23', 'c:16:24', 'c:16:25', 'c:16:26', 'c:16:27', 'c:16:28'],
  // 16 pads in DAW mode: top row notes 96-103, bottom row 112-119, channel 1
  pads: ['n:1:96', 'n:1:97', 'n:1:98', 'n:1:99', 'n:1:100', 'n:1:101', 'n:1:102', 'n:1:103',
         'n:1:112', 'n:1:113', 'n:1:114', 'n:1:115', 'n:1:116', 'n:1:117', 'n:1:118', 'n:1:119'],
  padLedStatus: 0x90   // pad light: Note On, channel 1 = steady colour
};
try { const saved = JSON.parse(localStorage.getItem('fm-flkey-profile') || 'null'); if (saved && saved.v === 2) Object.assign(FLK_PROFILE, saved.p); } catch (e) {}

/* ---------- Finding the FLkey and putting it in DAW mode ---------- */
async function flkConnect() {
  if (!navigator.requestMIDIAccess) return;
  let acc; try { acc = await navigator.requestMIDIAccess({ sysex: false }); } catch (e) { return; }
  const pick = () => {
    const ins = Array.from(acc.inputs.values()), outs = Array.from(acc.outputs.values());
    // FLkey and Launchkey (MK3, Mini MK3) share Novation's DAW protocol and codes.
    const din = ins.find(i => NOVA_RE.test(i.name) && /MIDIIN2|DAW/i.test(i.name)), dout = outs.find(o => NOVA_RE.test(o.name) && /MIDIOUT2|DAW/i.test(o.name));
    if (din === FLK.in && dout === FLK.out) return;
    if (FLK.in) FLK.in.onmidimessage = null;
    FLK.in = din || null; FLK.out = dout || null; FLK.on = !!(din && dout);
    if (FLK.on) {
      FLK.in.onmidimessage = flkMessage;
      FLK.out.send([0x9F, 0x0C, 0x7F]);   // DAW mode on, the way FL Studio does it
      setTimeout(flkLightPads, 300);
      FLK.name = (/Launchkey Mini/i.test(din.name) ? 'Launchkey Mini' : /Launchkey/i.test(din.name) ? 'Launchkey' : /FLkey Mini/i.test(din.name) ? 'FLkey Mini' : 'FLkey');
      showToast(FLK.name + ' connected: its buttons, knobs and pads control FM Studio');
    }
    flkChip();
  };
  acc.addEventListener('statechange', () => setTimeout(pick, 200));
  pick();
  window.addEventListener('pagehide', () => { try { if (FLK.out) FLK.out.send([0x9F, 0x0C, 0x00]); } catch (e) {} });
}
function flkChip() {
  let c = $('flkChip');
  if (!c) { c = document.createElement('span'); c.id = 'flkChip'; c.className = 'flk-chip'; const t = document.querySelector('.transport-group'); if (t) t.appendChild(c); }
  c.hidden = !FLK.on;
  c.innerHTML = esc(FLK.name || 'FLkey') + ' <b>' + (FLK.mode === 'pattern' ? 'PAT' : 'SONG') + '</b>'; c.title = 'Your ' + (FLK.name || 'FLkey') + ' is controlling FM Studio';
}

/* ---------- Messages from the FLkey's DAW port ---------- */
function flkMessage(ev) {
  const [st, d1, d2] = ev.data; if (st >= 0xF0) return;
  const cmd = st & 0xF0, ch = (st & 0x0F) + 1;
  if (cmd === 0x90 && d1 === 0x0C && ch === 16) return;                 // the keyboard confirming DAW mode
  const key = (cmd === 0xB0 ? 'c:' : 'n:') + ch + ':' + d1;
  if (cmd === 0xB0 && typeof CTL !== 'undefined' && CTL.pending) { ctlLearn(ch, d1, 'flk'); return; }
  if (cmd === 0xB0 && ctlLinked(ch, d1, 'flk')) { ctlMove(ch, d1, d2, 'flk'); return; }
  const btn = FLK_PROFILE.buttons[key];
  if (btn) { if (btn === 'shift') { FLK.shift = d2 > 0; return; } if (d2 > 0) flkAction(btn); return; }
  const enc = FLK_PROFILE.encoders.indexOf(key);
  if (enc >= 0 && cmd === 0xB0) { flkEncoder(enc, d2); return; }
  const pad = FLK_PROFILE.pads.indexOf('n:' + ch + ':' + d1);
  if (pad >= 0 && (cmd === 0x90 || cmd === 0x80)) { if (cmd === 0x90 && d2 > 0) flkPad(pad, d2 / 127); return; }
}

/* ---------- Buttons ---------- */
function flkAction(a) {
  const t = live ? live.ctx.currentTime : 0;
  switch (a) {
    case 'play': togglePlay(FLK.mode); break;
    case 'stop': stopTransport(); break;
    case 'record': $('btnRec') && $('btnRec').click(); break;
    case 'loop': $('btnLoop') && $('btnLoop').click(); break;
    case 'metronome': $('btnClick') && $('btnClick').click(); break;
    case 'undo': if (FLK.shift) redo(); else undo(); break;
    case 'quantise': if (state.pianoTrack && typeof quantizeNotes === 'function') quantizeNotes(QUANT.strength, QUANT.ends); else showToast('Open a piano roll to quantise'); break;
    case 'scorelog': if (FLK.shift && typeof quantizeNotes === 'function') { quantizeNotes(1, true); break; } flkScoreLog(); break;
    case 'patternsong': FLK.mode = FLK.mode === 'pattern' ? 'song' : 'pattern'; if (state.isPlaying) { stopTransport(); startTransport(FLK.mode); } showToast(FLK.mode === 'pattern' ? 'Pattern mode' : 'Song mode'); flkChip(); break;
    case 'pageup': case 'pagedown': {
      const d = a === 'pageup' ? -1 : 1;
      if (flkPadMode() === 'seq') { FLK.seqPage = Math.max(0, FLK.seqPage + d); flkLightPads(); showToast('Steps ' + (FLK.seqPage * 16 + 1) + '-' + (FLK.seqPage * 16 + 16)); }
      else setPadPage(padUi.page + d);
      break;
    }
    case 'rackup': case 'rackdown': {
      const i = project.tracks.findIndex(x => x.id === state.selected), n = clamp(i + (a === 'rackup' ? -1 : 1), 0, project.tracks.length - 1);
      if (project.tracks[n]) { selectTrack(project.tracks[n].id); showToast(project.tracks[n].num + ' ' + project.tracks[n].name); flkLightPads(); }
      break;
    }
    case 'mixleft': case 'mixright': {
      const step = FLK.shift ? 1 : 8, max = Math.max(0, project.tracks.length - 1);
      FLK.bank = clamp(FLK.bank + (a === 'mixright' ? step : -step), 0, max);
      showToast('Knobs on channels ' + (FLK.bank + 1) + '-' + Math.min(project.tracks.length, FLK.bank + 8)); break;
    }
    case 'encup': case 'encdown': FLK.encBank = a === 'encdown' ? 1 : 0; showToast(FLK.encBank ? 'Knobs: pan' : 'Knobs: volume'); break;
  }
}

/* ---------- Knobs: follow what's on screen ---------- */
function flkEncoder(i, v) {
  const n = v / 127;
  // A plugin or instrument face is open: its settings, in the order they sit on the face.
  if (isPanelOpen('facePanel') && typeof faceTargetInfo === 'function') {
    const info = faceTargetInfo(faceState.target); const ctl = info && faceState.layout.filter(c => c.param)[i];
    const p = ctl && info.def.params.find(x => x.key === ctl.param);
    if (p) { info.set(p.key, p.min + n * (p.max - p.min)); cancelAnimationFrame(flkEncoder.raf); flkEncoder.raf = requestAnimationFrame(() => renderFace()); flkShow(p.label, p.min + n * (p.max - p.min)); }
    return;
  }
  const many = isPanelOpen('mixerPanel') || !$('channelRackPanel').classList.contains('hidden');
  if (many) {
    const tr = project.tracks[FLK.bank + i]; if (!tr) return;
    ctlSet(tr.id, { t: 'mix', k: FLK.encBank ? 'pan' : 'vol' }, FLK.encBank ? n * 2 - 1 : n * 1.2);
    flkShow(tr.name + (FLK.encBank ? ' pan' : ' volume'), FLK.encBank ? n * 2 - 1 : n);
    return;
  }
  const tr = trackById(state.selected) || project.tracks[0]; if (!tr) return;
  const map = [['vol', 1.2], ['pan', 2], ['sendRev', 1], ['sendDel', 1], ['feel', 1], ['crush', 1], ['sat', 1]][i];
  if (!map) return;
  ctlSet(tr.id, { t: 'mix', k: map[0] }, map[0] === 'pan' ? n * 2 - 1 : n * map[1]);
  flkShow(tr.name + ': ' + MIX_TARGETS[map[0]].label, n);
}
function flkShow(label, v) { cancelAnimationFrame(flkShow.r); flkShow.r = requestAnimationFrame(() => showToast(label + ' ' + (Math.abs(v) <= 1.2 ? Math.round(v * 100) + '%' : v.toFixed(2)))); }

/* ---------- Pads ---------- */
function flkPadMode() { if (isPanelOpen('padsPanel')) return 'pads'; if (!$('channelRackPanel').classList.contains('hidden')) return 'seq'; return 'rack'; }
function flkPad(i, vel) {
  const mode = flkPadMode();
  if (mode === 'pads') { hitPad(padUi.page * 16 + i, vel); return; }
  if (mode === 'seq') {
    const tr = trackById(state.selected); if (!tr || tr.type === 'audio') { showToast('Pick a drum channel first'); return; }
    const st = FLK.seqPage * 16 + i; if (st >= tr.steps.length) return;
    commit(); tr.steps[st] = tr.steps[st] ? 0 : 1; renderChannelRack(); renderPlaylist(); markDirty(); flkLightPads(); return;
  }
  const tr = project.tracks[i]; if (!tr) return;
  selectTrack(tr.id);
  if (tr.type === 'synth') { liveNoteOn(tr, 60, vel); setTimeout(() => liveNoteOff(60), 250); }
  else if (tr.type !== 'audio') { const e = ensureAudio(); if (!e.strips[tr.id]) buildStrip(e, tr); playDrum(e, tr, vel, e.ctx.currentTime); }
  flkLightPads();
}
/* Novation's colour palette, the handful of colours we use. */
const FLK_COLORS = [[0, 0, 0, 0], [3, 255, 255, 255], [5, 255, 0, 0], [9, 255, 128, 0], [13, 255, 255, 0], [21, 0, 255, 0], [29, 0, 255, 128], [33, 0, 255, 255], [37, 0, 160, 255], [45, 0, 0, 255], [49, 128, 0, 255], [53, 255, 0, 255], [57, 255, 0, 128]];
function flkColor(hex, dim) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0;
  const r = parseInt(m[1].slice(0, 2), 16), g = parseInt(m[1].slice(2, 4), 16), b = parseInt(m[1].slice(4), 16);
  let best = 3, bd = 1e9;
  FLK_COLORS.slice(1).forEach(([i, R, G, B]) => { const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (d < bd) { bd = d; best = i; } });
  return dim ? best + 2 : best;   // two steps on in the palette is the darker shade of the same colour
}
function flkLightPads() {
  if (!FLK.on || !FLK_PROFILE.pads.length) return;
  const mode = flkPadMode(), sel = trackById(state.selected);
  FLK_PROFILE.pads.forEach((k, i) => {
    const note = +k.split(':')[2];
    let col = 0;
    if (mode === 'seq') { const st = FLK.seqPage * 16 + i; col = sel && sel.steps && st < sel.steps.length ? (sel.steps[st] ? flkColor(sel.color) : flkColor(sel.color, true)) : 0; }
    else if (mode === 'pads') col = flkColor((project.pads[padUi.page * 16 + i] || {}).color || '#8AA82C', !(project.pads[padUi.page * 16 + i] || {}).sample);
    else { const t = project.tracks[i]; col = t ? flkColor(t.color, t.id !== state.selected) : 0; }
    if (FLK.lit[i] === col) return;
    FLK.lit[i] = col; try { FLK.out.send([FLK_PROFILE.padLedStatus, note, col]); } catch (e) {}
  });
}

/* ---------- Score Log: what you just played, into the piano roll ---------- */
function flkScoreLog() {
  const now = performance.now(), notes = FLK.score.filter(x => now - x.t0 < 5 * 60 * 1000 && x.t1);
  if (!notes.length) { showToast('Play something first, then press Score Log'); return; }
  const tr = armedSynth() || trackById(state.pianoTrack) || (trackById(state.selected) && trackById(state.selected).type === 'synth' ? trackById(state.selected) : synthTracks()[0]);
  if (!tr) { showToast('Add an instrument channel first'); return; }
  // Keep the last phrase: everything after the last gap of more than two bars.
  const stepMs = 60000 / project.bpm / 4, gap = stepsPerBar() * 2 * stepMs;
  let from = 0; for (let k = notes.length - 1; k > 0; k--) if (notes[k].t0 - notes[k - 1].t1 > gap) { from = k; break; }
  const phrase = notes.slice(from), t0 = phrase[0].t0, lenSteps = Math.ceil((phrase[phrase.length - 1].t1 - t0) / stepMs) + 1;
  commit();
  const bars = Math.min(16, Math.max(project.patBars || 2, Math.ceil(lenSteps / stepsPerBar())));
  if (bars > (project.patBars || 2)) project.patBars = bars;
  tr.notes = phrase.map(x => ({ s: Math.round((x.t0 - t0) / stepMs), l: Math.max(1, Math.round((x.t1 - x.t0) / stepMs)), p: x.midi, v: x.vel })).filter(nn => nn.s < patSteps());
  openPianoRoll(tr.id); renderPlaylist(); markDirty();
  showToast('Score Log: ' + tr.notes.length + ' notes you played are in ' + tr.name);
}

/* ---------- Sustain pedal ---------- */
const SUS = { down: false, held: new Set() };
function setSustain(on) {
  SUS.down = on;
  if (!on) { const ids = Array.from(SUS.held); SUS.held.clear(); ids.forEach(m => { if (!FLK.held[m]) flkRealOff(m); }); }
}
let flkRealOff = null;

/* ---------- Link to controller: any knob in FM Studio, any knob on any keyboard ---------- */
const CTL = { pending: null };
function ctlLinks() { return project.links = project.links || []; }
function ctlLinked(ch, cc, port) { return ctlLinks().some(l => l.ch === ch && l.cc === cc && (l.port || 'midi') === (port || 'midi')); }
function ctlLearn(ch, cc, port) {
  const p = CTL.pending; CTL.pending = null;
  const list = ctlLinks().filter(l => !(l.ch === ch && l.cc === cc && (l.port || 'midi') === (port || 'midi')) && !(l.owner === p.owner && sameTarget(l.tg, p.tg)));
  list.push({ ch, cc, port: port || 'midi', owner: p.owner, tg: p.tg, label: p.label });
  project.links = list; markDirty();
  showToast('Linked: that knob now moves ' + p.label);
}
function ctlMove(ch, cc, v, port) {
  ctlLinks().forEach(l => { if (l.ch === ch && l.cc === cc && (l.port || 'midi') === (port || 'midi')) { const info = targetInfo(laneOwner(l.owner), l.tg); if (info) ctlSet(l.owner, l.tg, denorm(info, v / 127)); } });
}
function startCtlLink(owner, tg, label) { CTL.pending = { owner, tg, label }; showToast('Move a knob, fader or wheel on your keyboard to link it to ' + label); }
function removeCtlLink(owner, tg) { project.links = ctlLinks().filter(l => !(l.owner === owner && sameTarget(l.tg, tg))); markDirty(); showToast('Controller link removed'); }
function hasCtlLink(owner, tg) { return ctlLinks().some(l => l.owner === owner && sameTarget(l.tg, tg)); }

/* Sets any automatable control for good (the value is saved), live, and redraws what shows it. */
function ctlSet(owner, tg, v) {
  const o = laneOwner(owner), info = o && targetInfo(o, tg); if (!info) return;
  v = clamp(v, info.min, info.max);
  const e = live && live.e;
  if (o === 'master') {
    if (tg.t === 'mfx') { project.masterFx = project.masterFx || {}; project.masterFx[tg.k] = v; }
    else project.master[tg.k] = v;
    if (e) applyMaster(e);
  } else if (tg.t === 'mix') {
    o[tg.k] = v;
    if (e && e.strips[o.id]) { if (tg.k === 'feel' || tg.k === 'crush' || tg.k === 'sat') setStripColour(e.strips[o.id], tg.k, v); else applyStripMix(e, o); }
  } else if (tg.t === 'inst') {
    const def = FMStudio.getInstrument(o.instrument) || FMStudio.getInstrument('fm-synth');
    const store = def.id === 'fm-synth' ? (o.synth = o.synth || {}) : (o.instParams = o.instParams || {});
    store[tg.k] = v; const s = e && e.strips[o.id]; if (s && s.instr && s.instr.set) s.instr.set(tg.k, v);
  } else if (tg.t === 'fx') {
    const item = o.chain.find(x => fxUid(x) === tg.id); if (!item) return;
    item.params[tg.k] = v; const hit = e && stripHitFx(e.strips[o.id], tg.id); if (hit && hit.inst.set) hit.inst.set(tg.k, v);
  }
  markDirty();
  clearTimeout(ctlSet.t); ctlSet.t = setTimeout(() => {
    if (isPanelOpen('mixerPanel') && typeof renderMixer === 'function') renderMixer();
    if (isPanelOpen('facePanel') && typeof renderFace === 'function') renderFace();
    if (!$('channelRackPanel').classList.contains('hidden') && typeof renderChannelRack === 'function') renderChannelRack();
    if (o !== 'master' && tg.t === 'mix' && tg.k === 'vol') { const s = document.querySelector('[data-vol-for="' + o.id + '"]'); if (s) s.value = v; const l = document.querySelector('[data-vol-lbl="' + o.id + '"]'); if (l) l.textContent = Math.round(v * 100) + '%'; }
    if (typeof renderKnobs === 'function' && o === 'master') renderKnobs();
  }, 60);
}

function wireFlkey() {
  // Notes you play are kept for Score Log; the sustain pedal holds them.
  const on = window.liveNoteOn, off = window.liveNoteOff;
  flkRealOff = m => off(m);
  window.liveNoteOn = function (tr, midi, vel) { FLK.held[midi] = true; SUS.held.delete(midi); FLK.score.push({ midi, vel: vel || 0.8, t0: performance.now(), t1: 0 }); if (FLK.score.length > 4000) FLK.score.splice(0, 1000); return on.apply(this, arguments); };
  window.liveNoteOff = function (midi) {
    if (FLK.held[midi]) { FLK.held[midi] = false; for (let k = FLK.score.length - 1; k >= 0; k--) if (FLK.score[k].midi === midi && !FLK.score[k].t1) { FLK.score[k].t1 = performance.now(); break; } }
    if (SUS.down) { SUS.held.add(midi); return; }
    return off.apply(this, arguments);
  };
  // Any keyboard's knobs (the main MIDI port) can be linked too.
  const om = window.onMidi;
  window.onMidi = function (msg, input) {
    const [st, d1, d2] = msg.data, cmd = st & 0xF0, ch = (st & 0x0F) + 1;
    // The FLkey's DAW port is handled above, never as keyboard notes or knobs.
    if (input && NOVA_RE.test(input.name || '') && /MIDIIN2|DAW/i.test(input.name || '')) return;
    if (cmd === 0xB0 && typeof kbKnob === 'function' && kbKnob(input, ch, d1, d2)) return;
    if (cmd === 0xB0 && CTL.pending) { ctlLearn(ch, d1, 'midi'); return; }
    if (cmd === 0xB0 && ctlLinked(ch, d1, 'midi')) { ctlMove(ch, d1, d2, 'midi'); return; }
    return om.apply(this, arguments);
  };
  // Pads re-light when what they control changes.
  ['selectTrack', 'showDock', 'closeDock', 'renderChannelRack'].forEach(fn => { const f = window[fn]; if (typeof f !== 'function') return; window[fn] = function () { const r = f.apply(this, arguments); clearTimeout(flkLightPads.t); flkLightPads.t = setTimeout(flkLightPads, 50); return r; }; });
  flkConnect();
}
