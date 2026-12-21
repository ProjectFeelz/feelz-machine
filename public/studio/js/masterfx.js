/* FM Studio master Delay and Space.
   The Delay and Space knobs on the deck are the wet amounts. Right-click either one
   (or press its gear) to open the full unit: delay time synced to the tempo, feedback,
   ping-pong and tone; room size, damping, pre-delay and width. Every one of these
   can be automated on the Master row. */
'use strict';

const DELAY_DIVS = [
  { label: '1/16', beats: 0.25 }, { label: '1/8', beats: 0.5 }, { label: '1/8 dotted', beats: 0.75 }, { label: '1/4', beats: 1 },
  { label: '1/4 dotted', beats: 1.5 }, { label: '1/2', beats: 2 }, { label: '1 bar', beats: 4 }
];
const MASTER_FX_PARAMS = [
  { key: 'delayDiv', unit: 'delay', label: 'Time', min: 0, max: DELAY_DIVS.length - 1, def: 2, step: 1, fmt: v => DELAY_DIVS[Math.round(v)].label },
  { key: 'delayFeedback', unit: 'delay', label: 'Feedback', min: 0, max: 0.92, def: 0.32 },
  { key: 'delayPing', unit: 'delay', label: 'Ping-pong', min: 0, max: 1, def: 0.6 },
  { key: 'delayTone', unit: 'delay', label: 'Tone', min: 0, max: 1, def: 0.55, fmt: v => v < 0.33 ? 'Dark' : v < 0.7 ? 'Warm' : 'Bright' },
  { key: 'roomSize', unit: 'space', label: 'Room size', min: 0, max: 1, def: 0.45, fmt: v => (0.4 + v * 5.6).toFixed(1) + ' s' },
  { key: 'damping', unit: 'space', label: 'Damping', min: 0, max: 1, def: 0.4 },
  { key: 'preDelay', unit: 'space', label: 'Pre-delay', min: 0, max: 0.2, def: 0.012, fmt: v => Math.round(v * 1000) + ' ms' },
  { key: 'spaceWidth', unit: 'space', label: 'Width', min: 0, max: 1, def: 1 }
];
function masterFxValue(k) {
  const p = MASTER_FX_PARAMS.find(x => x.key === k);
  const v = project.masterFx && project.masterFx[k];
  return v == null ? p.def : v;
}

/* A room: stereo noise shaped by a decay curve, with damping rolling off the highs as it fades. */
function makeRoom(ctx, secs, damping, width) {
  const sr = ctx.sampleRate, len = Math.max(1, Math.floor(sr * secs));
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  let lpL = 0, lpR = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len, env = Math.pow(1 - t, 2.2 + damping * 1.5);
    const a = clamp(0.95 - damping * 0.85 * t, 0.05, 0.95); // more damping, darker tail
    const nL = Math.random() * 2 - 1, nS = Math.random() * 2 - 1;
    const nR = nL * (1 - width) + nS * width;
    lpL = lpL + a * (nL - lpL); lpR = lpR + a * (nR - lpR);
    L[i] = lpL * env; R[i] = lpR * env;
  }
  return buf;
}

function applyMasterFx(e, put, auto) {
  const v = k => { const a = auto && auto['fx:' + k]; return a != null ? a : masterFxValue(k); };
  const beats = DELAY_DIVS[clamp(Math.round(v('delayDiv')), 0, DELAY_DIVS.length - 1)].beats;
  const secs = Math.min(3.9, 60 / project.bpm * beats);
  const fb = v('delayFeedback'), ping = v('delayPing');
  put(e.dL.delayTime, secs); put(e.dR.delayTime, secs);
  put(e.fbLL.gain, fb * (1 - ping)); put(e.fbRR.gain, fb * (1 - ping));
  put(e.fbLR.gain, fb * ping); put(e.fbRL.gain, fb * ping);
  put(e.inR.gain, 1 - ping);
  put(e.dTone.frequency, 600 + Math.pow(v('delayTone'), 2) * 15000);
  put(e.preDelay.delayTime, v('preDelay'));
  // Rebuilding a room is heavier than moving a knob, so it only happens when the room really changes.
  const key = [v('roomSize'), v('damping'), v('spaceWidth')].map(x => x.toFixed(2)).join('|');
  if (e.roomKey !== key) {
    const now = performance.now();
    if (!e.roomKey || isOffline(e.ctx) || now - (e.roomAt || 0) > 220) {
      e.roomKey = key; e.roomAt = now;
      e.verb.buffer = makeRoom(e.ctx, 0.4 + v('roomSize') * 5.6, v('damping'), v('spaceWidth'));
    } else if (!e.roomTimer) {
      e.roomTimer = setTimeout(() => { e.roomTimer = null; applyMaster(e); }, 240);
    }
  }
}

/* ---------- The panel ---------- */
function openMasterFx(unit) {
  let m = $('masterFxModal');
  if (!m) {
    m = document.createElement('div'); m.id = 'masterFxModal'; m.className = 'mfx-pop';
    document.body.appendChild(m);
    document.addEventListener('pointerdown', ev => { if (m.classList.contains('open') && !m.contains(ev.target) && !ev.target.closest('.ctx-menu,[data-mfx-open]')) m.classList.remove('open'); });
  }
  const ps = MASTER_FX_PARAMS.filter(p => p.unit === unit);
  m.innerHTML = '<div class="mfx-head"><b>' + (unit === 'delay' ? 'DELAY' : 'SPACE') + '</b><span class="fx-note">Right-click a knob to automate it</span><button class="mini-btn" data-mfx-close aria-label="Close">&#10005;</button></div>' +
    '<div class="mfx-knobs"></div>' +
    '<div class="mfx-foot">' + (unit === 'delay' ? 'Wet amount is the Delay knob on the deck. Each track sends to it with its Dly knob.' : 'Wet amount is the Space knob on the deck. Each track sends to it with its Rev knob.') + '</div>';
  const box = m.querySelector('.mfx-knobs');
  ps.forEach(p => {
    const w = document.createElement('div'); w.className = 'mfx-k';
    const val = document.createElement('span'); val.className = 'mfx-v';
    const show = () => { const x = masterFxValue(p.key); val.textContent = p.fmt ? p.fmt(x) : Math.round((x - p.min) / (p.max - p.min) * 100) + '%'; };
    const k = miniKnob({ value: masterFxValue(p.key), min: p.min, max: p.max, def: p.def, title: p.label, cls: 'lg', onStart: commit,
      onInput: x => { project.masterFx[p.key] = p.step ? Math.round(x) : x; show(); if (live) applyMaster(live.e); markDirty(); } });
    setAutoAttr(k, 'master', 'mfx', p.key);
    w.appendChild(k); w.insertAdjacentHTML('beforeend', '<span class="mfx-l">' + p.label + '</span>'); w.appendChild(val); show();
    box.appendChild(w);
  });
  m.querySelector('[data-mfx-close]').onclick = () => m.classList.remove('open');
  const anchor = document.querySelector('[data-press="master-' + unit + '"]');
  const r = anchor ? anchor.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0 };
  m.classList.add('open');
  m.style.left = clamp(r.left + r.width / 2 - m.offsetWidth / 2, 8, window.innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = clamp(r.top - m.offsetHeight - 12, 60, window.innerHeight - m.offsetHeight - 8) + 'px';
}
