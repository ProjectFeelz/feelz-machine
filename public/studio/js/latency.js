/* FM Studio latency: measure the real delay of whatever is plugged in, and take it off.
   Browsers guess the delay and often get it wrong (phones, USB-C interfaces, Bluetooth).
   So FM Studio measures it: it plays a few clicks and listens for them through the input.
   The measured round trip is saved per device pair (output + input), so plugging in a
   USB-C interface, wired headphones or going back to the phone speaker each use their
   own number. Recorded audio and recorded MIDI notes are lined up with it, and the
   playhead is drawn where you actually hear it. */
'use strict';

const LAT = { key: '', kind: 'built-in', outLabel: '', inLabel: '', profiles: {}, measuring: false };
try { LAT.profiles = JSON.parse(localStorage.getItem('fm-latency') || '{}') || {}; } catch (e) { LAT.profiles = {}; }
function latSave() { try { localStorage.setItem('fm-latency', JSON.stringify(LAT.profiles)); } catch (e) {} }

/* What kind of device is this, from its name. */
function latKind(label) {
  const s = (label || '').toLowerCase();
  if (/bluetooth|airpods|buds|\bbt\b|wh-1000|wf-1000|beats|jbl|bose|soundcore|hands-free/.test(s)) return 'bluetooth';
  if (/focusrite|scarlett|minifuse|arturia|audient|motu|presonus|steinberg|behringer|umc|irig|ssl|apogee|universal audio|volt|tascam|zoom|roland|yamaha|m-audio|native instruments|komplete|rode|shure mv|usb audio|usb-c|usb/.test(s)) return 'interface';
  if (/headphone|headset|earphone|wired|jack|3\.5/.test(s)) return 'headphones';
  return 'built-in';
}
const LAT_LOOK = {
  'interface':  { icon: '🎛️', name: 'Audio interface' },
  'headphones': { icon: '🎧', name: 'Wired headphones' },
  'bluetooth':  { icon: '📶', name: 'Bluetooth' },
  'built-in':   { icon: '🔊', name: 'Built-in sound' },
};

async function latRefreshDevice() {
  let devs = [];
  try { devs = await navigator.mediaDevices.enumerateDevices(); } catch (e) {}
  const pick = (kind, id) => devs.find(d => d.kind === kind && d.deviceId === (id || 'default')) || devs.find(d => d.kind === kind && d.deviceId === 'default') || devs.find(d => d.kind === kind);
  const out = pick('audiooutput', AUDIO_SET.outputId), inp = pick('audioinput', AUDIO_SET.inputId);
  LAT.outLabel = (out && out.label) || 'Default output';
  LAT.inLabel = (inp && inp.label) || 'Default input';
  LAT.key = LAT.outLabel + ' | ' + LAT.inLabel;
  const ko = latKind(LAT.outLabel), ki = latKind(LAT.inLabel);
  LAT.kind = ko === 'bluetooth' || ki === 'bluetooth' ? 'bluetooth' : ko === 'interface' || ki === 'interface' ? 'interface' : ko;
  return LAT;
}

/* The measured round trip for what is plugged in now, in seconds, or 0 if not measured. */
function measuredRoundTrip() { const p = LAT.profiles[LAT.key]; return p && p.rt > 0 ? p.rt : 0; }
/* How late you hear what the engine plays. */
function heardDelay() {
  if (!live) return 0;
  const p = LAT.profiles[LAT.key];
  if (p && p.out > 0) return p.out;
  return (live.ctx.outputLatency || 0) + (live.ctx.baseLatency || 0);
}

/* Play 8 sharp clicks, listen through the input, find each one. */
async function measureLatency() {
  if (LAT.measuring) return null;
  LAT.measuring = true;
  const e = ensureAudio(), ctx = e.ctx;
  let stream = null, src = null, tap = null, osc = [];
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    stream = await navigator.mediaDevices.getUserMedia(micConstraints());
    await latRefreshDevice();
    try { await ctx.audioWorklet.addModule('js/rec-worklet.js?v=5'); } catch (err) {}
    src = ctx.createMediaStreamSource(stream);
    tap = new AudioWorkletNode(ctx, 'fm-rec-tap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    const blocks = [];
    tap.port.onmessage = ev => blocks.push(ev.data);
    src.connect(tap);
    const N = 8, gap = 0.45, t0 = ctx.currentTime + 0.6, times = [];
    for (let i = 0; i < N; i++) {
      const t = t0 + i * gap, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = 2000;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t + 0.0005); g.gain.setValueAtTime(0.9, t + 0.004); g.gain.linearRampToValueAtTime(0, t + 0.006);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.01); osc.push(o); times.push(t);
    }
    await new Promise(r => setTimeout(r, (0.6 + N * gap + 0.5) * 1000));
    try { src.disconnect(); } catch (err) {}
    if (!blocks.length) throw new Error('nothing heard');
    const sr = ctx.sampleRate, start = blocks[0].t;
    const len = blocks.length * 4096, x = new Float32Array(len);
    blocks.forEach((b, i) => x.set(b.ch[0], i * 4096));
    // Noise floor from the quiet before the first click.
    const quietEnd = Math.max(1, Math.min(len, Math.round((t0 - 0.05 - start) * sr)));
    let floor = 0; for (let i = 0; i < quietEnd; i++) floor = Math.max(floor, Math.abs(x[i]));
    const found = [];
    times.forEach(t => {
      const a = Math.max(0, Math.round((t - start) * sr)), b = Math.min(len, a + Math.round(0.4 * sr));
      let peak = 0; for (let i = a; i < b; i++) peak = Math.max(peak, Math.abs(x[i]));
      if (peak < Math.max(0.01, floor * 4)) return;
      const th = Math.max(floor * 3, peak * 0.35);
      for (let i = a; i < b; i++) if (Math.abs(x[i]) >= th) { found.push((i / sr + start) - t); break; }
    });
    if (found.length < 5) throw new Error('quiet');
    found.sort((p, q) => p - q);
    const mid = found.slice(1, -1), med = mid[Math.floor(mid.length / 2)];
    const spread = mid[mid.length - 1] - mid[0];
    if (spread > 0.012) throw new Error('unsteady');
    // Output share of the round trip: what the browser says the output adds, never more than the whole.
    const outGuess = Math.min(med, (ctx.outputLatency || 0) + (ctx.baseLatency || 0));
    LAT.profiles[LAT.key] = { rt: med, out: outGuess, kind: LAT.kind, at: Date.now() };
    latSave(); latChip();
    return { rt: med, spread };
  } finally {
    LAT.measuring = false;
    try { if (tap) tap.port.onmessage = null; } catch (err) {}
    if (stream && stream !== rec.stream) stream.getTracks().forEach(t => t.stop());
  }
}

/* ---------- The delay card: in Audio settings, and when a new device shows up ---------- */
function latCardHtml() {
  const look = LAT_LOOK[LAT.kind] || LAT_LOOK['built-in'], p = LAT.profiles[LAT.key];
  const ms = p ? Math.round(p.rt * 1000) : null;
  const tip = {
    'interface': 'Hold the mic near a speaker or headphone, or plug an output into an input with a cable.',
    'headphones': 'Hold one earbud against your phone or laptop mic.',
    'bluetooth': 'Bluetooth adds a big delay. For playing live, plug in wired headphones or a USB-C interface.',
    'built-in': 'Turn the volume up a little. Keep the room quiet for 5 seconds.',
  }[LAT.kind];
  return '<div class="lat-card lat-' + LAT.kind + '">' +
    '<div class="lat-ico">' + look.icon + '</div>' +
    '<div class="lat-body"><b>' + look.name + '</b><span class="lat-dev">' + esc(LAT.outLabel) + '</span>' +
    '<span class="lat-tip">' + tip + '</span></div>' +
    '<div class="lat-num">' + (ms != null ? '<b>' + ms + '</b><small>ms lined up</small>' : '<b>?</b><small>not measured</small>') + '</div>' +
    '<button class="action-btn lat-go" data-lat-go>' + (ms != null ? 'Measure again' : 'Measure (5 sec)') + '</button>' +
    '</div>';
}
function latWireCard(root) {
  const b = root.querySelector('[data-lat-go]'); if (!b) return;
  b.onclick = async () => {
    b.disabled = true; b.textContent = 'Listening…';
    try { const r = await measureLatency(); showToast('Measured: ' + Math.round(r.rt * 1000) + ' ms. Recordings line up to the beat.'); }
    catch (err) {
      const m = String(err && err.message);
      showToast(m === 'quiet' ? 'Could not hear the clicks. Turn it up, or hold the mic closer.' : m === 'unsteady' ? 'The clicks came back uneven. Try again in a quieter spot.' : 'The input could not be opened');
    }
    const card = root.querySelector('.lat-card'); if (card) { card.outerHTML = latCardHtml(); latWireCard(root); }
  };
}

function latChip() {
  let c = $('latChip');
  const top = document.querySelector('.transport-group'); if (!top) return;
  if (!c) { c = document.createElement('button'); c.id = 'latChip'; c.className = 'lat-chip'; c.title = 'Sound delay: tap to measure'; c.onclick = () => openAudioSettings(); top.appendChild(c); }
  const p = LAT.profiles[LAT.key], look = LAT_LOOK[LAT.kind] || LAT_LOOK['built-in'];
  c.innerHTML = look.icon + ' ' + (p ? Math.round(p.rt * 1000) + ' ms' : 'Measure');
  c.classList.toggle('lat-need', !p);
  c.classList.toggle('lat-bt', LAT.kind === 'bluetooth');
}

/* A new device with no measurement: show a card to measure it. */
function latPrompt() {
  if (measuredRoundTrip() || $('latPrompt')) return;
  const d = document.createElement('div'); d.id = 'latPrompt'; d.className = 'lat-prompt';
  d.innerHTML = '<button class="lat-x" aria-label="Close">&#10005;</button><div class="lat-h">New sound device</div>' + latCardHtml();
  document.body.appendChild(d);
  d.querySelector('.lat-x').onclick = () => d.remove();
  latWireCard(d);
  const go = d.querySelector('[data-lat-go]'), old = go.onclick;
  go.onclick = async () => { await old(); if (measuredRoundTrip()) setTimeout(() => d.remove(), 1600); };
}

/* ---------- MIDI notes land where you heard them ---------- */
const LAT_HIST = [];
function latHeardStep() {
  if (!live || !LAT_HIST.length) return null;
  const t = live.ctx.currentTime - heardDelay();
  let i = LAT_HIST.length - 1; while (i > 0 && LAT_HIST[i].time > t) i--;
  const a = LAT_HIST[i], b = LAT_HIST[i + 1];
  if (!a || a.time > t) return null;
  const dur = b ? b.time - a.time : 60 / project.bpm / 4;
  // Nearest step: a note played a hair early still lands on its beat.
  return (t - a.time) / dur > 0.5 && b ? b : a;
}

function wireLatency() {
  // Remember the last steps the scheduler queued, with their clock times.
  const tick = window.schedulerTick;
  if (typeof tick === 'function') window.schedulerTick = function () {
    const before = sched.queue.length; tick.apply(this, arguments);
    for (let i = before; i < sched.queue.length; i++) { const q = sched.queue[i]; if (!q.stop) { LAT_HIST.push(q); if (LAT_HIST.length > 96) LAT_HIST.shift(); } }
  };
  const st = window.stopTransport;
  if (typeof st === 'function') window.stopTransport = function () { LAT_HIST.length = 0; return st.apply(this, arguments); };

  const rln = window.recordLiveNote;
  if (typeof rln === 'function') window.recordLiveNote = function (midi, vel) {
    const h = state.isPlaying && state.recording ? latHeardStep() : null;
    if (!h) return rln.apply(this, arguments);
    const sb = state.bar, ss = state.step;
    state.bar = h.bar; state.step = h.step;
    try { return rln.apply(this, arguments); } finally { state.bar = sb; state.step = ss; }
  };

  const oas = window.openAudioSettings;
  if (typeof oas === 'function') window.openAudioSettings = async function () {
    const r = await oas.apply(this, arguments);
    await latRefreshDevice();
    const m = $('audioModal'), note = m && m.querySelector('.fx-note');
    if (note && !m.querySelector('.lat-card')) { note.insertAdjacentHTML('beforebegin', latCardHtml()); latWireCard(m); }
    return r;
  };

  const onDev = async () => { const k = LAT.key; await latRefreshDevice(); latChip(); if (LAT.key !== k && (state.armed || measuredRoundTrip() === 0)) latPrompt(); };
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => setTimeout(onDev, 400));

  // Arming a track to record on a device that has never been measured: offer to measure.
  const arm = window.armRecording;
  if (typeof arm === 'function') window.armRecording = function (on) { const r = arm.apply(this, arguments); if (on) latRefreshDevice().then(() => { latChip(); latPrompt(); }); return r; };

  latRefreshDevice().then(latChip);
  wireToolsMenu();
}

/* ---------- One Tools button for the extras next to the transport ----------
   REF, CATCH, the FLkey chip and the sound delay chip live in a list under one button. */
const TOOL_IDS = ['refBtn', 'catchBtn', 'flkChip', 'kbBtn', 'latChip'];
const TOOL_LABEL = { refBtn: 'Reference song (A/B)', catchBtn: 'Catch: what you just played', flkChip: 'Keyboard', kbBtn: 'Keyboard knobs', latChip: 'Sound delay' };
function wireToolsMenu() {
  const top = document.querySelector('.transport-group'); if (!top || $('extrasBtn')) return;
  const wrap = document.createElement('div'); wrap.className = 'xtra-wrap';
  wrap.innerHTML = '<button class="icon-btn xtra-btn" id="extrasBtn" title="REF, Catch, FLkey and sound delay" aria-haspopup="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg><span class="xtra-dot" hidden></span></button><div class="xtra-pop" id="extrasPop" hidden></div>';
  top.appendChild(wrap);
  const pop = wrap.querySelector('#extrasPop'), btn = wrap.querySelector('#extrasBtn');
  const adopt = () => {
    TOOL_IDS.forEach(id => {
      const el = $(id); if (!el || el.closest('#extrasPop')) return;
      const row = document.createElement('div'); row.className = 'xtra-row'; row.dataset.for = id;
      row.innerHTML = '<span class="xtra-lbl">' + TOOL_LABEL[id] + '</span>';
      row.appendChild(el); pop.appendChild(row);
      const rows = [...pop.children], sorted = rows.slice().sort((a, b) => TOOL_IDS.indexOf(a.dataset.for) - TOOL_IDS.indexOf(b.dataset.for));
      if (sorted.some((r, i) => r !== rows[i])) sorted.forEach(r => pop.appendChild(r));
    });
    // Only touch what changed, so the watcher below never reacts to its own edits.
    pop.querySelectorAll('.xtra-row').forEach(r => { const el = $(r.dataset.for), h = !el || el.hidden; if (r.hidden !== h) r.hidden = h; });
    const need = !!($('latChip') && $('latChip').classList.contains('lat-need')), dot = wrap.querySelector('.xtra-dot');
    if (dot.hidden !== !need) dot.hidden = !need;
  };
  adopt();
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; adopt(); }); })
    .observe(top, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  btn.onclick = ev => { ev.stopPropagation(); adopt(); pop.hidden = !pop.hidden; btn.classList.toggle('on', !pop.hidden); };
  document.addEventListener('pointerdown', ev => { if (!pop.hidden && !wrap.contains(ev.target)) { pop.hidden = true; btn.classList.remove('on'); } });
}
