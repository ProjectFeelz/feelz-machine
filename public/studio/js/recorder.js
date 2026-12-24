/* FM Studio vocal recording.
   Records the raw input inside the audio engine (no MediaRecorder compression), so
   a take is lined up to the beat by the clock rather than guessed: the input,
   base and output delay are measured and taken off. Pick which input of your
   interface to record (input 1, input 2 or both), and choose whether to hear
   yourself through FM Studio or through your interface's direct monitor (zero delay). */
'use strict';

const REC = { ctx: null, src: null, tap: null, split: null, mon: null, blocks: [], on: false, t0: 0, stream: null };

function inputChannelCount() { try { const t = rec.stream && rec.stream.getAudioTracks()[0]; return (t && t.getSettings().channelCount) || 2; } catch (e) { return 2; } }
function inputLatency() { try { const t = rec.stream && rec.stream.getAudioTracks()[0]; return (t && t.getSettings().latency) || 0; } catch (e) { return 0; } }

/* Build (or rebuild after an engine restart) the input chain. */
async function ensureRecChain() {
  const e = ensureAudio(), ctx = e.ctx;
  if (!rec.stream) rec.stream = await navigator.mediaDevices.getUserMedia(micConstraints());
  if (REC.ctx === ctx && REC.stream === rec.stream && REC.tap) return REC;
  try { if (REC.src) REC.src.disconnect(); } catch (err) {}
  if (REC.ctx !== ctx || !REC.loaded) { await ctx.audioWorklet.addModule('js/rec-worklet.js?v=5'); REC.loaded = true; }
  REC.ctx = ctx; REC.stream = rec.stream;
  REC.src = ctx.createMediaStreamSource(rec.stream);
  const n = Math.max(1, Math.min(8, inputChannelCount()));
  REC.tap = new AudioWorkletNode(ctx, 'fm-rec-tap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: n, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
  REC.tap.port.onmessage = ev => { if (REC.on) REC.blocks.push(ev.data); };
  REC.src.connect(REC.tap);
  // Monitor path: the picked input, through the armed track's own channel (its FX and level).
  REC.split = ctx.createChannelSplitter(n); REC.mon = ctx.createGain(); REC.mon.gain.value = 0;
  REC.src.connect(REC.split);
  const pick = AUDIO_SET.inputChannel;
  if (pick === 'both' || pick == null || n === 1) { REC.split.connect(REC.mon, 0); if (n > 1) REC.split.connect(REC.mon, 1); }
  else REC.split.connect(REC.mon, Math.min(n - 1, +pick));
  syncMonitor();
  return REC;
}
/* Hear yourself through FM Studio while a track is armed (only when you turn it on). */
function syncMonitor() {
  if (!REC.mon || !live) return;
  try { REC.mon.disconnect(); } catch (err) {}
  const tr = project.tracks.find(t => t.arm && t.type === 'audio');
  const s = tr && live.e.strips[tr.id];
  if (AUDIO_SET.monitor && s) { REC.mon.connect(s.input); REC.mon.gain.value = 1; } else REC.mon.gain.value = 0;
}

window.startRecording = function (startBar, when) {
  state.recording = true; syncRecButton();
  const tr = project.tracks.find(t => t.arm && t.type === 'audio');
  if (!tr) return;
  rec.trackId = tr.id; rec.startBar = startBar;
  ensureRecChain().then(() => { REC.blocks = []; REC.t0 = when != null ? when : REC.ctx.currentTime; REC.on = true; })
    .catch(err => { console.warn(err); showToast('The microphone could not be opened'); });
};
window.stopRecording = function () {
  const was = REC.on; REC.on = false;
  state.recording = false; state.armed = project.tracks.some(t => t.arm); syncRecButton();
  if (was) setTimeout(finishTake, 120);  // let the last block arrive
  if (typeof renderPlaylist === 'function') renderPlaylist();
};
async function finishTake() {
  const blocks = REC.blocks; REC.blocks = [];
  if (!blocks.length) return;
  const ctx = REC.ctx, sr = ctx.sampleRate;
  // What you sang at clock time T was heard by you as the beat at T minus the round trip.
  // The measured round trip for this device when there is one; the browser's guess otherwise.
  const lat = (typeof measuredRoundTrip === 'function' && measuredRoundTrip()) || (inputLatency() + (ctx.baseLatency || 0) + (ctx.outputLatency || 0));
  // Slow plugins hold the whole mix back by the same amount, so you sang to a later beat too.
  const lat2 = lat + (typeof PDC !== 'undefined' && PDC.sec ? PDC.sec : 0);
  const from = REC.t0 + lat2;
  const chs = blocks[0].ch.length, pick = AUDIO_SET.inputChannel;
  const useCh = pick === 'both' || pick == null || chs === 1 ? null : Math.min(chs - 1, +pick);
  const first = Math.max(0, Math.round((from - blocks[0].t) * sr));
  const total = blocks.length * 4096 - first;
  if (total <= sr * 0.05) return;
  const out = ctx.createBuffer(2, total, sr);
  const L = out.getChannelData(0), R = out.getChannelData(1);
  let w = -first;
  blocks.forEach(b => {
    const a = useCh == null ? b.ch[0] : b.ch[useCh], c = useCh == null ? (b.ch[1] || b.ch[0]) : a;
    for (let i = 0; i < 4096; i++, w++) if (w >= 0 && w < total) { L[w] = a[i]; R[w] = c[i]; }
  });
  const tr = trackById(rec.trackId); if (!tr) return;
  commit();
  const blob = encodeWav24(out), id = uid('s');
  runtime.buffers[id] = out; runtime.blobs[id] = blob; runtime.peaks[id] = computePeaks(out);
  project.samples[id] = { name: tr.name + ' take', dur: out.duration, path: null, type: 'audio/wav' };
  const bars = Math.max(1, Math.ceil(out.duration / secondsBetween(rec.startBar, rec.startBar + 1)));
  placeAudioClip(tr, rec.startBar, id, bars, 0);
  renderAll(); markDirty();
  showToast('Take added to ' + tr.name + ' (lined up, ' + Math.round(lat2 * 1000) + ' ms taken off)');
}

/* Arming opens the input chain straight away, so the first word of the take is not lost. */
const _toggleArm = window.toggleArm;
window.toggleArm = async function (tr) {
  await _toggleArm(tr);
  if (tr.arm && tr.type === 'audio') { try { await ensureRecChain(); } catch (err) {} }
  syncMonitor();
};
