/* FM Studio stems and rendering.
   Render to audio: a pattern or instrument track becomes an audio track you can
   chop, fade and resample, with the original muted. Export stems: one WAV per track,
   bundled in a single zip (Pro, like WAV export). */
'use strict';

async function renderOnlyTracks(ids, onProgress) {
  renderOnly = new Set(ids);
  try { return await renderSong(onProgress); } finally { renderOnly = null; }
}
function trimBuffer(buf, secs) {
  const len = Math.min(buf.length, Math.ceil(secs * buf.sampleRate));
  const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: Math.max(1, len), sampleRate: buf.sampleRate });
  for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(0, len), c);
  return out;
}
async function renderTrackToAudio(tr) {
  showToast('Rendering ' + tr.name + ' to audio...');
  try {
    const bars = songBars(), buf = await renderOnlyTracks([tr.id]);
    const tail = trimBuffer(buf, secondsBetween(0, bars) + 2);
    const blob = encodeWav24(tail);
    const id = await addSampleFromBlob(blob, tr.name + ' (audio)');
    commit();
    const at = project.tracks.indexOf(tr) + 1;
    const nt = newTrack({ name: (tr.name + ' audio').slice(0, 24), type: 'audio', group: 'Voice', sound: null, color: tr.color, vol: 0.8 });
    project.tracks.splice(at, 0, nt); renumber();
    nt.clips.push({ start: 0, len: bars, kind: 'audio', sample: id, offset: 0, gain: 1 });
    tr.muted = true;
    if (live) buildStrip(live.e, nt);
    applyMixAll(); renderAll(); renderSamples();
    showToast(tr.name + ' is now audio on TRK ' + nt.num + '. The original is muted, not deleted.');
  } catch (e) { console.error(e); showToast('That render did not finish'); }
}

/* ---- Stems ---- */
async function exportStems(ids) {
  if (!requirePro('wav')) return;
  const tracks = (ids || project.tracks.map(t => t.id)).map(trackById).filter(t => t && t.clips.length);
  if (!tracks.length) { showToast('Nothing on the playlist to export yet'); return; }
  const bars = songBars(), secs = secondsBetween(0, bars) + 2, files = [];
  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    showToast('Stem ' + (i + 1) + ' of ' + tracks.length + ': ' + tr.name);
    const buf = trimBuffer(await renderOnlyTracks([tr.id]), secs);
    files.push({ name: tr.num + ' ' + safeName(tr.name) + '.wav', data: new Uint8Array(await encodeWavBits(buf).arrayBuffer()) });
  }
  const zip = files.length === 1 ? new Blob([files[0].data], { type: 'audio/wav' }) : makeZip(files);
  downloadBlob(zip, files.length === 1 ? exportName(files[0].name.replace(/\.wav$/, '')) + '.wav' : exportName('stems') + '.zip');
  showToast(files.length + ' stem' + (files.length > 1 ? 's' : '') + ' exported at ' + project.bpm + ' BPM, all starting at bar 1');
}
/* A plain zip (stored, no compression: WAV barely compresses anyway). */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
  files.forEach(f => {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true); h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  });
  const cSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cSize, true); end.setUint32(16, offset, true);
  return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
}

/* A pattern clip dragged onto an audio track is bounced there, in place. */
async function renderClipToAudio(tr, clip, target, at) {
  showToast('Bouncing ' + tr.name + ' to audio...');
  try {
    const keep = tr.clips; tr.clips = [Object.assign({}, clip, { start: 0 })];
    let buf;
    try { buf = await renderOnlyTracks([tr.id]); } finally { tr.clips = keep; }
    const secs = secondsBetween(0, clip.len);
    const id = await addSampleFromBlob(encodeWav24(trimBuffer(buf, secs + 0.05)), tr.name + ' bounce');
    commit();
    const placed = placeAudioClip(target, at, id, clip.len, 0);
    if (!placed) { showToast('No room on ' + target.name + ' there'); return; }
    renderAll(); renderSamples();
    showToast(tr.name + ' bounced onto ' + target.name + '. The pattern clip stays where it was.');
  } catch (e) { console.error(e); showToast('That bounce did not finish'); }
}
