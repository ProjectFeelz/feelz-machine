/* FM Studio audio settings: your audio interface in and out, sample rate,
   latency, and the bit depth and sample rate of every export. Remembered on this device. */
'use strict';

const AUDIO_SET = Object.assign({ rate: 0, latency: 'interactive', exportRate: 44100, bits: 24, inputId: '', outputId: '', inputChannel: 'both', monitor: false },
  (() => { try { return JSON.parse(localStorage.getItem('fm-audio') || '{}'); } catch (e) { return {}; } })());
function saveAudioSet() { try { localStorage.setItem('fm-audio', JSON.stringify(AUDIO_SET)); } catch (e) {} }

/* Exports at the chosen bit depth: 16 and 24 bit PCM, or 32-bit float. */
function encodeWavBits(buf, bits) {
  bits = bits || AUDIO_SET.bits || 24;
  if (bits === 24) return encodeWav24(buf);
  const ch = 2, len = buf.length, sr = buf.sampleRate, L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const gain = peak > 0.98 ? 0.98 / peak : 1, bps = bits / 8, size = len * ch * bps;
  const ab = new ArrayBuffer(44 + size), dv = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + size, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, bits === 32 ? 3 : 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * bps, true); dv.setUint16(32, ch * bps, true); dv.setUint16(34, bits, true);
  str(36, 'data'); dv.setUint32(40, size, true);
  let o = 44;
  for (let i = 0; i < len; i++) for (const x of [L[i], R[i]]) {
    const v = Math.max(-1, Math.min(1, x * gain));
    if (bits === 32) { dv.setFloat32(o, v, true); o += 4; } else { dv.setInt16(o, Math.round(v * 32767), true); o += 2; }
  }
  return new Blob([ab], { type: 'audio/wav' });
}

async function listDevices() {
  try { return await navigator.mediaDevices.enumerateDevices(); } catch (e) { return []; }
}
async function openAudioSettings() {
  let m = $('audioModal');
  if (!m) { m = document.createElement('div'); m.id = 'audioModal'; m.className = 'modal-backdrop'; m.innerHTML = '<div class="modal" role="dialog" aria-label="Audio settings"></div>'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  const devs = await listDevices();
  const ins = devs.filter(d => d.kind === 'audioinput'), outs = devs.filter(d => d.kind === 'audiooutput');
  const named = ins.some(d => d.label);
  const opt = (list, cur, def) => '<option value="">' + def + '</option>' + list.map(d => '<option value="' + esc(d.deviceId) + '"' + (d.deviceId === cur ? ' selected' : '') + '>' + esc(d.label || 'Device ' + d.deviceId.slice(0, 6)) + '</option>').join('');
  const sinkOk = live && typeof live.ctx.setSinkId === 'function' || typeof AudioContext.prototype.setSinkId === 'function';
  m.querySelector('.modal').innerHTML =
    '<div class="modal-head"><h3>Audio settings</h3><button class="mini-btn" data-x title="Close" aria-label="Close">&#10005;</button></div>' +
    '<div class="aset">' +
      '<label class="field"><span>Input: your mic or audio interface</span><select id="asIn" title="What armed audio tracks record from">' + opt(ins, AUDIO_SET.inputId, 'Default input') + '</select></label>' +
      '<div class="aset-row"><label class="field"><span>Record from</span><select id="asCh" title="Which input of your interface the armed track records">' + inputChannelOptions() + '</select></label>' +
      '<label class="field"><span>Hear yourself</span><select id="asMon" title="Your interface\'s direct monitor has zero delay. Through FM Studio you hear your effects, with a small delay.">' + [['0', 'Interface (zero delay)'], ['1', 'FM Studio (with effects)']].map(([v, l]) => '<option value="' + v + '"' + ((AUDIO_SET.monitor ? '1' : '0') === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></div>' +
      (named ? '' : '<button class="action-btn ghost" id="asAsk" title="Chrome only shows device names after you allow the microphone once">Show my interface names</button>') +
      '<label class="field"><span>Output: speakers or interface</span><select id="asOut"' + (sinkOk ? '' : ' disabled') + ' title="Where FM Studio plays">' + opt(outs, AUDIO_SET.outputId, 'Default output') + '</select></label>' +
      '<label class="field"><span>Sample rate while you work</span><select id="asRate" title="Match your interface. Changing it restarts the audio engine.">' + [[0, 'Match my device'], [44100, '44.1 kHz'], [48000, '48 kHz'], [88200, '88.2 kHz'], [96000, '96 kHz']].map(([v, l]) => '<option value="' + v + '"' + (+AUDIO_SET.rate === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
      '<label class="field"><span>Latency</span><select id="asLat" title="Lowest is best for playing live and recording; Safe stops crackles on slower computers">' + [['0.003', 'Ultra low (recording, fast PC)'], ['interactive', 'Lowest (playing live)'], ['balanced', 'Balanced'], ['playback', 'Safe (no crackles)']].map(([v, l]) => '<option value="' + v + '"' + (AUDIO_SET.latency === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
      '<div class="aset-row"><label class="field"><span>Export sample rate</span><select id="asExR">' + [44100, 48000, 96000].map(v => '<option value="' + v + '"' + (+AUDIO_SET.exportRate === v ? ' selected' : '') + '>' + (v / 1000) + ' kHz</option>').join('') + '</select></label>' +
      '<label class="field"><span>Export bit depth</span><select id="asBits">' + [[16, '16-bit (CD)'], [24, '24-bit (studio)'], [32, '32-bit float']].map(([v, l]) => '<option value="' + v + '"' + (+AUDIO_SET.bits === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></div>' +
      '<div class="fx-note">Running at ' + (live ? Math.round(live.ctx.sampleRate / 100) / 10 + ' kHz, about ' + Math.round(((live.ctx.baseLatency || 0) + (live.ctx.outputLatency || 0)) * 1000) + ' ms of delay' : 'the engine starts with your first sound') + '. For zero delay while you sing, keep Hear yourself on Interface and turn on your interface\'s direct monitor. Takes are lined up to the beat automatically. MIDI keyboards are picked in the Piano Roll.</div>' +
    '</div>';
  m.classList.add('open');
  const q = id => m.querySelector(id);
  q('[data-x]').onclick = () => m.classList.remove('open');
  const ask = q('#asAsk'); if (ask) ask.onclick = async () => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); } catch (e) {} openAudioSettings(); };
  q('#asIn').onchange = ev => { AUDIO_SET.inputId = ev.target.value; saveAudioSet(); resetInput(); showToast('Armed tracks now record from this input'); openAudioSettings(); };
  q('#asCh').onchange = ev => { AUDIO_SET.inputChannel = ev.target.value; saveAudioSet(); resetInput(); if (project.tracks.some(t => t.arm && t.type === 'audio') && typeof ensureRecChain === 'function') ensureRecChain().catch(() => {}); showToast(ev.target.value === 'both' ? 'Recording both inputs (stereo)' : 'Recording input ' + (+ev.target.value + 1)); };
  q('#asMon').onchange = ev => { AUDIO_SET.monitor = ev.target.value === '1'; saveAudioSet(); if (typeof syncMonitor === 'function') syncMonitor(); };
  q('#asOut').onchange = async ev => { AUDIO_SET.outputId = ev.target.value; saveAudioSet(); await applyOutput(); };
  q('#asRate').onchange = ev => { AUDIO_SET.rate = +ev.target.value; saveAudioSet(); restartEngine(); };
  q('#asLat').onchange = ev => { AUDIO_SET.latency = ev.target.value; saveAudioSet(); restartEngine(); resetInput(); };
  q('#asExR').onchange = ev => { AUDIO_SET.exportRate = +ev.target.value; saveAudioSet(); };
  q('#asBits').onchange = ev => { AUDIO_SET.bits = +ev.target.value; saveAudioSet(); };
}
async function applyOutput() {
  if (!live || typeof live.ctx.setSinkId !== 'function') return;
  try { await live.ctx.setSinkId(AUDIO_SET.outputId || ''); showToast('Playing through the chosen output'); } catch (e) { showToast('That output could not be used'); }
}
/* Inputs 1, 2 and so on, as many as the interface gives the browser. */
function inputChannelOptions() {
  let n = 2; try { const t = rec.stream && rec.stream.getAudioTracks()[0]; n = (t && t.getSettings().channelCount) || 2; } catch (e) {}
  const opts = [['both', n > 2 ? 'Inputs 1 and 2 (stereo)' : 'Both inputs (stereo)']].concat(Array.from({ length: Math.min(8, n) }, (_, i) => [String(i), 'Input ' + (i + 1) + (i === 0 ? ' (usually the mic)' : '') + ' only']));
  return opts.map(([v, l]) => '<option value="' + v + '"' + (String(AUDIO_SET.inputChannel) === v ? ' selected' : '') + '>' + l + '</option>').join('');
}
function restartEngine() {
  stopTransport();
  if (live) { try { live.ctx.close(); } catch (e) {} live = null; }
  ensureAudio(); applyOutput();
  showToast('Audio engine restarted at ' + Math.round(live.ctx.sampleRate / 100) / 10 + ' kHz');
}
/* Raw input for recording: no echo cancelling, noise removal or level riding (each adds delay and
   colours the voice), the lowest latency the device offers, and all of its channels. */
function micConstraints() { const c = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: { ideal: 0 }, channelCount: { ideal: 8 } }; if (AUDIO_SET.inputId) c.deviceId = { exact: AUDIO_SET.inputId }; return { audio: c }; }
function resetInput() { if (rec.stream) { rec.stream.getTracks().forEach(t => t.stop()); rec.stream = null; } if (typeof REC !== 'undefined') { REC.tap = null; REC.stream = null; } }
function wireAudioSettings() {
  navigator.mediaDevices && navigator.mediaDevices.addEventListener && navigator.mediaDevices.addEventListener('devicechange', () => { if ($('audioModal') && $('audioModal').classList.contains('open')) openAudioSettings(); showToast('Audio device change detected'); });
}
