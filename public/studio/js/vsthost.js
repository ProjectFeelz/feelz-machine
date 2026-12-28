/* Your own VST3 plugins inside FM Studio. The FM Studio Helper (Windows) runs
   the plugin; this file talks to it over ws://127.0.0.1:47800/ws, streams each
   track's audio and MIDI to it, and plays back what comes out. The plugin's own
   window opens on the PC. A VST in a project is remembered by its file path
   and its saved settings, so it comes back when the project opens on that PC. */
'use strict';

const VSTH = { ws: null, up: false, wanted: false, nextId: 1, pending: new Map(), slots: new Map(), block: 256, latency: 1024, timer: null, modReady: new WeakMap() };

function vstIdFor(path) { return 'vst:' + btoa(unescape(encodeURIComponent(path))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function vstPathOf(id) { try { let b = id.slice(4).replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '='; return decodeURIComponent(escape(atob(b))); } catch (e) { return ''; } }
function vstNameOf(path) { if (String(path).includes('::')) return String(path).split('::').pop() || 'VST'; return (path.split(/[\\/]/).pop() || 'VST').replace(/\.vst3$/i, ''); }

/* ---------- connection ---------- */
function vstConnect() {
  if (VSTH.ws && (VSTH.ws.readyState === 0 || VSTH.ws.readyState === 1)) return;
  let ws; try { ws = new WebSocket('ws://127.0.0.1:47800/ws'); } catch (e) { return; }
  ws.binaryType = 'arraybuffer'; VSTH.ws = ws;
  ws.onopen = async () => {
    VSTH.up = true;
    const e = typeof live !== 'undefined' && live ? live : null;
    await vstCall({ op: 'prepare', sampleRate: e ? e.ctx.sampleRate : 48000, block: VSTH.block }).catch(() => {});
    for (const s of VSTH.slots.values()) vstOpenSlot(s);
    vstStatus();
  };
  ws.onclose = () => {
    VSTH.up = false; VSTH.ws = null;
    VSTH.pending.forEach(p => p.reject(new Error('closed'))); VSTH.pending.clear();
    for (const s of VSTH.slots.values()) { s.slot = 0; s.node && s.node.port.postMessage({ type: 'ready', on: false }); }
    vstStatus();
  };
  ws.onerror = () => {};
  ws.onmessage = ev => {
    if (typeof ev.data === 'string') {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      const p = VSTH.pending.get(m.id); if (p) { VSTH.pending.delete(m.id); m.ok ? p.resolve(m) : p.reject(new Error(m.error || 'failed')); }
      return;
    }
    const dv = new DataView(ev.data);
    if (dv.getUint32(0, true) !== 0x52534d46) return; // "FMSR"
    const slot = dv.getUint32(4, true), frames = dv.getUint32(12, true), ch = dv.getUint32(16, true);
    const s = [...VSTH.slots.values()].find(x => x.slot === slot); if (!s || !s.node) return;
    s.plat = dv.getUint32(20, true);
    const f0 = s.frames.get(dv.getUint32(8, true)); s.frames.delete(dv.getUint32(8, true));
    if (f0 == null) return;
    const data = []; for (let c = 0; c < 2; c++) data.push(new Float32Array(ev.data.slice(24 + Math.min(c, ch - 1) * frames * 4, 24 + (Math.min(c, ch - 1) + 1) * frames * 4)));
    s.node.port.postMessage({ type: 'out', frame: f0, frames, data }, [data[0].buffer, data[1].buffer]);
  };
}
function vstCall(msg) {
  return new Promise((resolve, reject) => {
    if (!VSTH.ws || VSTH.ws.readyState !== 1) return reject(new Error('The FM Studio Helper is not running'));
    const id = VSTH.nextId++; msg.id = id; VSTH.pending.set(id, { resolve, reject });
    VSTH.ws.send(JSON.stringify(msg));
    setTimeout(() => { if (VSTH.pending.has(id)) { VSTH.pending.delete(id); reject(new Error('The helper did not answer')); } }, 20000);
  });
}
function vstWant() {
  VSTH.wanted = true; vstConnect();
  // Retries slow down while the helper is closed (4 s, then up to a minute), so the console stays quiet.
  if (!VSTH.timer) { let wait = 4000; const tick = () => { if (VSTH.up) wait = 4000; else if (VSTH.wanted && VSTH.slots.size) { vstConnect(); wait = Math.min(60000, wait * 1.6); } VSTH.timer = setTimeout(tick, wait); }; VSTH.timer = setTimeout(tick, wait); }
}
function vstStatus() { const el = $('vstFaceStatus'); if (el) el.textContent = VSTH.up ? 'Running in the FM Studio Helper' : 'Start the FM Studio Helper on this PC to hear this plugin'; }

/* ---------- one running plugin ---------- */
/* Where the song is at a given audio frame. */
const VSTT = { t0: 0, bar0: 0 };
function vstTransportAt(frame) {
  const sr = live ? live.ctx.sampleRate : 48000, bpm = (project && project.bpm) || 120, barSec = 240 / bpm;
  if (!state.isPlaying) return { playing: false, pos: Math.max(0, (state.cursorBar || 0) * barSec * sr), bpm };
  return { playing: true, pos: Math.max(0, (VSTT.bar0 * barSec + (frame / sr - VSTT.t0)) * sr), bpm };
}
(function () {
  const st = window.startTransport;
  if (typeof st === 'function') window.startTransport = function (mode) { const r = st.apply(this, arguments); if (live) VSTT.t0 = live.ctx.currentTime + 0.06; VSTT.bar0 = mode === 'song' ? Math.min(state.cursorBar || 0, Math.max(0, songBars() - 1)) : 0; return r; };
})();
function vstSendBlock(s, m) {
  if (!VSTH.up || !s.slot || VSTH.ws.bufferedAmount > 1 << 20) return;
  s.frames.set(m.seq, m.frame);
  if (s.frames.size > 256) { const k = s.frames.keys().next().value; s.frames.delete(k); }
  const ch = m.ch, frames = m.frames, nm = m.midi.length;
  const audioEnd = 24 + nm * 8 + ch * frames * 4;
  const buf = new ArrayBuffer(audioEnd + 24), dv = new DataView(buf);
  // Song position for plugins that follow the timeline (WaveTune, tempo-synced delays): "FMTP" flags pos bpm
  const tp = vstTransportAt(m.frame);
  dv.setUint32(audioEnd, 0x50544d46, true); dv.setUint32(audioEnd + 4, tp.playing ? 1 : 0, true);
  dv.setFloat64(audioEnd + 8, tp.pos, true); dv.setFloat64(audioEnd + 16, tp.bpm, true);
  dv.setUint32(0, 0x50534d46, true); // "FMSP"
  dv.setUint32(4, s.slot, true); dv.setUint32(8, m.seq, true); dv.setUint32(12, frames, true); dv.setUint32(16, ch, true); dv.setUint32(20, nm, true);
  m.midi.forEach((e, i) => { const o = 24 + i * 8; dv.setUint32(o, e[0], true); dv.setUint8(o + 4, e[1]); dv.setUint8(o + 5, e[2]); dv.setUint8(o + 6, e[3]); });
  const f = new Float32Array(buf, 24 + nm * 8); for (let c = 0; c < ch; c++) f.set(m.data[c], c * frames);
  VSTH.ws.send(buf);
}
async function vstOpenSlot(s) {
  if (!VSTH.up || s.opening) return;
  s.opening = true;
  try {
    const r = await vstCall({ op: 'load', path: s.path, state: s.params.__state || '' });
    s.slot = r.slot; s.info = r;
    if (r.instrument !== s.instrument) showToast(r.name + (r.instrument ? ' is an instrument. Add it with Instrument.' : ' is an effect. Add it with Effect.'));
    s.node && s.node.port.postMessage({ type: 'ready', on: true, latency: VSTH.latency });
  } catch (e) { showToast(vstNameOf(s.path) + ': ' + e.message); }
  s.opening = false;
}
function vstNode(ctx, s) {
  const node = new AudioWorkletNode(ctx, 'fm-vst-bridge', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { block: VSTH.block, latency: VSTH.latency, instrument: s.instrument } });
  node.port.onmessage = ev => {
    const m = ev.data;
    if (m.type === 'block') vstSendBlock(s, m);
    else if (m.type === 'late' && VSTH.latency < 6144 && Date.now() - (VSTH.lateAt || 0) > 250) {
      // One step up at a time (at most four a second) until blocks arrive on time.
      VSTH.lateAt = Date.now(); VSTH.latency += VSTH.block * 2;
      VSTH.slots.forEach(x => x.node && x.node.port.postMessage({ type: 'latency', latency: VSTH.latency }));
    }
  };
  return node;
}
const VST_PARKED = new Map();
function vstMakeSlot(ctx, path, params, instrument) {
  // A strip being rebuilt gets the plugin it already had (no reload, nothing lost).
  const pk = params.__iid || params;
  const parked = VST_PARKED.get(pk);
  if (parked && parked.path === path && parked.ctx === ctx) {
    VST_PARKED.delete(pk); clearTimeout(parked.unloadTimer);
    parked.params = params; VSTH.slots.set(parked.key, parked);
    if (vstModuleReady(ctx)) { parked.node = vstNode(ctx, parked); if (parked.slot) parked.node.port.postMessage({ type: 'ready', on: true, latency: VSTH.latency }); }
    return parked;
  }
  const s = { path, params, instrument, slot: 0, frames: new Map(), node: null, key: uid('vs'), ctx, pk };
  VSTH.slots.set(s.key, s);
  vstWant();
  if (!vstModuleReady(ctx)) return s;
  s.node = vstNode(ctx, s);
  if (VSTH.up) vstOpenSlot(s);
  return s;
}
function vstDispose(s) {
  VSTH.slots.delete(s.key);
  try { s.node && s.node.disconnect(); } catch (e) {}
  s.node = null; s.frames.clear();
  VST_PARKED.set(s.pk, s);
  s.unloadTimer = setTimeout(() => {
    if (VST_PARKED.get(s.pk) !== s) return;
    VST_PARKED.delete(s.pk);
    if (s.slot && VSTH.up) vstCall({ op: 'unload', slot: s.slot }).catch(() => {});
  }, 4000);
}
function vstModuleReady(ctx) {
  if (VSTH.modReady.get(ctx) === true) return true;
  if (!VSTH.modReady.has(ctx)) {
    VSTH.modReady.set(ctx, false);
    ctx.audioWorklet.addModule('js/vst-worklet.js?v=6').then(() => {
      VSTH.modReady.set(ctx, true);
      // Tracks built before the bridge loaded get rebuilt with it.
      if (typeof project !== 'undefined' && project) project.tracks.forEach(tr => { if (String(tr.instrument || '').startsWith('vst:') || (tr.chain || []).some(c => String(c.plugin).startsWith('vst:'))) refreshStrip(tr); });
    }).catch(err => console.warn('[FM Studio] VST bridge failed to load', err));
  }
  return false;
}

/* ---------- FM Studio plugin and instrument definitions ---------- */
function vstEffectDef(id) {
  const path = vstPathOf(id);
  return {
    id, type: 'VST', name: vstNameOf(path), category: 'Plugins', isVst: true, params: [],
    create(ctx, p) {
      const input = ctx.createGain(), output = ctx.createGain();
      const s = vstMakeSlot(ctx, path, p, false);
      if (s.node) { input.connect(s.node); s.node.connect(output); } else input.connect(output);
      return { input, output, set() {}, dispose() { vstDispose(s); try { input.disconnect(); output.disconnect(); } catch (e) {} }, vst: s };
    }
  };
}
function vstInstrumentDef(id) {
  const path = vstPathOf(id);
  return {
    id, type: 'VST', name: vstNameOf(path), category: 'Instruments', isVst: true, params: [],
    create(ctx, p) {
      const output = ctx.createGain();
      const s = vstMakeSlot(ctx, path, p, true);
      if (s.node) s.node.connect(output);
      const send = (frame, b0, b1, b2) => s.node && s.node.port.postMessage({ type: 'midi', frame, b0, b1, b2 });
      const frameAt = t => Math.max(0, Math.round(t * ctx.sampleRate) - VSTH.latency);
      return {
        output, vst: s,
        noteOn(midi, vel, t) {
          const n = Math.max(0, Math.min(127, Math.round(midi))), v = Math.max(1, Math.min(127, Math.round((vel || 0.8) * 127)));
          send(frameAt(t), 0x90, n, v);
          let off = false;
          return { stop(at) { if (off) return; off = true; send(frameAt(Math.max(at, t + 0.005)), 0x80, n, 0); } };
        },
        set() {}, dispose() { vstDispose(s); try { output.disconnect(); } catch (e) {} }
      };
    }
  };
}
// Any "vst:" id asked for is created on the spot, so saved projects find their plugins.
(function () {
  const gp = FMStudio.getPlugin.bind(FMStudio), gi = FMStudio.getInstrument.bind(FMStudio);
  FMStudio.getPlugin = function (id) { const d = gp(id); if (d || !String(id || '').startsWith('vst:')) return d; FMStudio.registerPlugin(vstEffectDef(id)); return gp(id); };
  FMStudio.getInstrument = function (id) { const d = gi(id); if (d || !String(id || '').startsWith('vst:')) return d; FMStudio.registerInstrument(vstInstrumentDef(id)); return gi(id); };
})();

/* Keep each plugin's own settings in the project (every 8 seconds while it runs). */
setInterval(async () => {
  if (!VSTH.up || typeof project === 'undefined' || !project) return;
  for (const s of VSTH.slots.values()) {
    if (!s.slot) continue;
    try {
      const r = await vstCall({ op: 'getState', slot: s.slot });
      if (r.state && r.state !== s.params.__state) {
        s.params.__state = r.state;
        if (!s.instrument && s.params.__iid) project.tracks.concat(project.master ? [{ chain: project.masterChain || [] }] : []).forEach(tr => (tr.chain || []).forEach(it => { if (it.params && it.params.__iid === s.params.__iid) it.params.__state = r.state; }));
        state.dirty = true; if (typeof updateSaveState === 'function') updateSaveState();
      }
    } catch (e) {}
  }
}, 8000);

/* ---------- adding one ---------- */
function vstTargetTrack() { const tr = trackById(state.selected); return tr && tr.id !== 'master' ? tr : project.tracks.find(t => t.type !== 'audio') || project.tracks[0]; }
function addVstEffect(path) {
  const tr = vstTargetTrack(); if (!tr) return showToast('Add a track first');
  ensureAudio(); const id = vstIdFor(path); FMStudio.getPlugin(id);
  commit(); tr.chain.push({ uid: uid('f'), plugin: id, params: { __iid: uid('vi'), __path: path }, enabled: true }); tr.fx = true;
  refreshStrip(tr); renderPlaylist();
  showToast('Added ' + vstNameOf(path) + ' to TRK ' + tr.num + '. Its window opens on your PC.');
  setTimeout(() => vstOpenWindowFor(path), 1200);
}
function addVstInstrument(path) {
  const e = ensureAudio(); const id = vstIdFor(path); FMStudio.getInstrument(id);
  commit();
  const tr = newTrack({ name: vstNameOf(path).slice(0, 24), type: 'synth', group: 'Instruments', instrument: id, instParams: { __path: path, __iid: uid('vi') } });
  tr.synth = Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']);
  project.tracks.push(tr); renumber(); if (live) buildStrip(e, tr); state.selected = tr.id; renderAll();
  showToast(vstNameOf(path) + ' is on a new channel. Play it from the Keys or your MIDI keyboard.');
  setTimeout(() => vstOpenWindowFor(path), 1200);
}
function vstOpenWindowFor(path) {
  const s = [...VSTH.slots.values()].reverse().find(x => x.path === path && x.slot);
  if (!s) { if (!VSTH.up) showToast('Start the FM Studio Helper on this PC first'); return; }
  vstCall({ op: 'editor', slot: s.slot }).catch(err => showToast(err.message));
}

/* ---------- the plugin's face in FM Studio: open its own window ---------- */
(function () {
  const _render = window.renderFace;
  if (typeof _render !== 'function') return;
  window.renderFace = function () {
    _render.apply(this, arguments);
    const info = typeof faceTargetInfo === 'function' ? faceTargetInfo(faceState.target) : null;
    if (!info || !info.def || !info.def.isVst) return;
    const path = vstPathOf(info.def.id), host = $('faceHost'); if (!host) return;
    host.innerHTML = '<div class="vst-face"><div class="vst-cta-art"><span>VST</span></div><h3>' + esc(info.def.name) + '</h3>' +
      '<p id="vstFaceStatus"></p><button class="action-btn primary" id="vstOpenWin">Open ' + esc(info.def.name) + '</button>' +
      '<p class="fx-note">The plugin\'s own window opens on your PC. Everything you change there is saved with this project.</p></div>';
    vstStatus();
    $('vstOpenWin').onclick = () => { vstWant(); vstOpenWindowFor(path); };
  };
})();

/* ---------- clicking a PC plugin opens its own window straight away ----------
   With the FM Studio Helper running, opening a PC plugin (from the mixer, the FX rack or the channel) goes straight
   to the plugin's own window. Shift and click still opens FM Studio's panel for it, which has the automation picker.
   Without the Helper the panel opens as before, and says to start it. */
(function () {
  const _open = window.openFace;
  if (typeof _open !== 'function') return;
  window.openFace = function (target) {
    const info = typeof faceTargetInfo === 'function' ? faceTargetInfo(target) : null;
    const shift = !!(window.event && window.event.shiftKey);
    if (info && info.def && info.def.isVst && VSTH.up && !shift) {
      const path = vstPathOf(info.def.id), s = [...VSTH.slots.values()].reverse().find(x => x.path === path && x.slot);
      if (s) { vstWant(); vstOpenWindowFor(path); return; }
    }
    return _open.apply(this, arguments);
  };
})();

/* ---------- add buttons in Plugins on this PC ---------- */
(function () {
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-vstadd]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const path = b.dataset.path;
    if (b.dataset.vstadd === 'inst') addVstInstrument(path); else addVstEffect(path);
    const m = $('helperModal'); if (m) m.classList.remove('open');
  }, true);
})();

function wireVstHost() {
  const _ea = window.ensureAudio;
  window.ensureAudio = function () { const e = _ea.apply(this, arguments); if (e && e.ctx) vstModuleReady(e.ctx); return e; };
  if (typeof live !== 'undefined' && live) vstModuleReady(live.ctx);
  // Projects that already use a VST start the connection straight away.
  setTimeout(() => { if (typeof project !== 'undefined' && project && JSON.stringify(project.tracks).includes('"vst:')) vstWant(); }, 2000);
}
