/* FM Studio keyboards: knows the common MIDI keyboards by name.
   Novation FLkey and Launchkey (MK3, Mini MK3) are driven fully through their DAW port (flkey.js).
   Every other keyboard plays notes, pitch bend, mod wheel and sustain straight away, and its
   knobs are taught once in ten seconds: turn each knob, and from then on the knobs follow what
   is on screen (the open plugin, the mixer, or the selected channel), the same as on an FLkey. */
'use strict';

const KB_KNOWN = [
  { re: /MPK\s*mini/i, name: 'Akai MPK Mini', knobs: 8 },
  { re: /MPK/i, name: 'Akai MPK', knobs: 8 },
  { re: /LPK|APC\s*Key/i, name: 'Akai keyboard', knobs: 8 },
  { re: /MiniLab/i, name: 'Arturia MiniLab', knobs: 8 },
  { re: /KeyLab/i, name: 'Arturia KeyLab', knobs: 9 },
  { re: /KeyStep/i, name: 'Arturia KeyStep', knobs: 4 },
  { re: /Keystation/i, name: 'M-Audio Keystation', knobs: 0 },
  { re: /Oxygen/i, name: 'M-Audio Oxygen', knobs: 8 },
  { re: /Hammer/i, name: 'M-Audio Hammer', knobs: 8 },
  { re: /Komplete|Kontrol|KOMPLETE/i, name: 'NI Komplete Kontrol', knobs: 8 },
  { re: /micro\s*KEY|nano\s*KEY|Korg/i, name: 'Korg keyboard', knobs: 8 },
  { re: /Alesis|V\s*Mini|VI\d\d|Q\d\d/i, name: 'Alesis keyboard', knobs: 4 },
  { re: /Nektar|Impact|SE\d\d|GX\d\d|LX\d\d/i, name: 'Nektar keyboard', knobs: 8 },
  { re: /Roland|A-\d\d|A-PRO/i, name: 'Roland keyboard', knobs: 8 },
  { re: /Launchkey|FLkey/i, name: 'Novation keyboard', knobs: 8, novation: true },
  { re: /Novation|Impulse|SL\s*MkIII/i, name: 'Novation keyboard', knobs: 8 },
];
const KB = { maps: {}, learning: null };
try { KB.maps = JSON.parse(localStorage.getItem('fm-kb-knobs') || '{}') || {}; } catch (e) { KB.maps = {}; }
function kbSave() { try { localStorage.setItem('fm-kb-knobs', JSON.stringify(KB.maps)); } catch (e) {} }
function kbInfo(input) { const n = (input && input.name) || ''; return KB_KNOWN.find(k => k.re.test(n)) || null; }

/* Called for every knob or button move on the keys port. True = handled here. */
function kbKnob(input, ch, cc, val) {
  if (cc === 1 || cc === 64) return false;                 // mod wheel and sustain stay what they are
  const dk = devKey(input), key = ch + ':' + cc;
  if (KB.learning && KB.learning.dk === dk) { kbLearnStep(key); return true; }
  const m = KB.maps[dk]; if (!m) return false;
  const i = m.knobs.indexOf(key); if (i < 0) return false;
  if (typeof flkEncoder === 'function') flkEncoder(i, val);
  return true;
}

/* ---------- The ten-second knob setup ---------- */
function kbStartLearn(input) {
  const dk = devKey(input), info = kbInfo(input), n = (info && info.knobs) || 8;
  if (!n) { showToast((info ? info.name : dk) + ' has no knobs to set up. Its keys, pitch and mod work already.'); return; }
  KB.learning = { dk, n, got: [] };
  kbCard();
}
function kbLearnStep(key) {
  const L = KB.learning; if (!L) return;
  if (L.got.includes(key)) return;                         // the same knob still turning
  L.got.push(key);
  if (L.got.length >= L.n) kbFinish(); else kbCard();
}
function kbFinish() {
  const L = KB.learning; if (!L) return;
  KB.learning = null;
  if (L.got.length) { KB.maps[L.dk] = { knobs: L.got, at: Date.now() }; kbSave(); showToast(L.got.length + ' knobs set up on ' + L.dk + '. They follow what is on screen.'); }
  const c = $('kbCard'); if (c) c.remove();
  kbChip();
}
function kbCard() {
  const L = KB.learning; let c = $('kbCard');
  if (!c) { c = document.createElement('div'); c.id = 'kbCard'; c.className = 'kb-card'; document.body.appendChild(c); }
  if (!L) { c.remove(); return; }
  c.innerHTML = '<div class="kb-h">' + esc(L.dk) + '</div>' +
    '<div class="kb-big">Turn knob <b>' + (L.got.length + 1) + '</b></div>' +
    '<div class="kb-dots">' + Array.from({ length: L.n }, (_, i) => '<span class="kb-dot' + (i < L.got.length ? ' done' : i === L.got.length ? ' now' : '') + '">' + (i + 1) + '</span>').join('') + '</div>' +
    '<div class="kb-acts"><button class="action-btn ghost" data-kb-skip>' + (L.got.length ? 'Done, that is all my knobs' : 'Cancel') + '</button></div>';
  c.querySelector('[data-kb-skip]').onclick = () => { if (L.got.length) kbFinish(); else { KB.learning = null; c.remove(); } };
}

/* ---------- Spotting keyboards as they are plugged in ---------- */
function kbOffer(input) {
  const dk = devKey(input), info = kbInfo(input);
  if (!info || info.novation || KB.maps[dk] || !info.knobs) return;
  let seen = {}; try { seen = JSON.parse(localStorage.getItem('fm-kb-seen') || '{}'); } catch (e) {}
  if (seen[dk]) return;
  seen[dk] = 1; try { localStorage.setItem('fm-kb-seen', JSON.stringify(seen)); } catch (e) {}
  const c = document.createElement('div'); c.className = 'kb-card'; c.id = 'kbOffer';
  c.innerHTML = '<div class="kb-h">' + esc(info.name) + ' connected</div><div class="kb-row">🎹 Keys, pitch wheel, mod wheel and sustain work now.</div><div class="kb-row">🎛️ Set up your knobs in 10 seconds?</div>' +
    '<div class="kb-acts"><button class="action-btn primary" data-go>Set up knobs</button><button class="action-btn ghost" data-no>Later</button></div>';
  document.body.appendChild(c);
  c.querySelector('[data-go]').onclick = () => { c.remove(); kbStartLearn(input); };
  c.querySelector('[data-no]').onclick = () => c.remove();
}
function kbScan() {
  if (typeof midiInputs !== 'function') return;
  midiInputs().filter(i => !/MIDIIN2|DAW/i.test(i.name || '') && i.state !== 'disconnected').forEach(i => kbOffer(i));
  kbChip();
}

/* The Keyboard row in the Tools list. */
function kbChip() {
  let b = $('kbBtn');
  const top = document.querySelector('.transport-group'); if (!top) return;
  if (!b) { b = document.createElement('button'); b.id = 'kbBtn'; b.className = 'icon-btn ref-btn kb-btn'; top.appendChild(b); b.onclick = () => { const i = typeof midiIn !== 'undefined' && midiIn; if (i) kbStartLearn(i); else showToast('Plug in a MIDI keyboard first'); }; }
  const i = typeof midiIn !== 'undefined' && midiIn;
  const set = i && KB.maps[devKey(i)];
  b.textContent = set ? 'Redo knobs' : 'Set up knobs';
  b.title = i ? (kbInfo(i) ? kbInfo(i).name : devKey(i)) + ': teach FM Studio your knobs' : 'Plug in a MIDI keyboard';
  b.hidden = !i || (typeof FLK !== 'undefined' && FLK.on && NOVA_RE.test(i.name || ''));
}

function wireKeyboards() {
  const cm = window.connectMidi;
  if (typeof cm === 'function') window.connectMidi = async function () { const r = await cm.apply(this, arguments); setTimeout(kbScan, 300); if (!KB.listening && typeof midiAccess !== 'undefined' && midiAccess) { KB.listening = true; midiAccess.addEventListener('statechange', () => setTimeout(kbScan, 400)); } return r; };
  const um = window.useMidiInput;
  if (typeof um === 'function') window.useMidiInput = function () { const r = um.apply(this, arguments); setTimeout(kbChip, 50); return r; };
  setTimeout(kbScan, 2500);
}
