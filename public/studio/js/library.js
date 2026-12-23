/* FM Studio sound library: the Track Explorer tree.
   Sounds and loops sit in folders. Loops are generated in the browser at your
   project's BPM, so they always fit the song and cost no storage. My Sounds are
   your own uploads, kept in your Feelz Machine cloud storage. */
'use strict';

const SOUND_LIBRARY = [
  { folder: 'Kicks', name: 'FM 808 Kick', meta: 'One-shot', sound: 'kick' },
  { folder: 'Snares and Claps', name: 'Crisp Clap', meta: 'One-shot', sound: 'clap' },
  { folder: 'Snares and Claps', name: 'Tight Snare', meta: 'One-shot', sound: 'snare' },
  { folder: 'Hats and Cymbals', name: 'Trap Hat', meta: 'One-shot', sound: 'hat' },
  { folder: 'Hats and Cymbals', name: 'Crash', meta: 'One-shot', sound: 'crash' },
  { folder: 'Percussion', name: 'Wood Perc', meta: 'One-shot', sound: 'perc' },
  { folder: 'Percussion', name: 'Bright Perc', meta: 'One-shot', sound: 'perc2' },
  { folder: '808 and Bass', name: 'Sub Bass', meta: 'One-shot', sound: 'bass' },
  { folder: 'Keys and Stabs', name: 'Rhodes Chord C', meta: 'One-shot', sound: 'chord' },
  { folder: 'Keys and Stabs', name: 'Rhodes Chord F', meta: 'One-shot', sound: 'chordF' },
  { folder: 'Keys and Stabs', name: 'Rhodes Chord G', meta: 'One-shot', sound: 'chordG' },
  { folder: 'Keys and Stabs', name: 'Saw Stab', meta: 'One-shot', sound: 'stab' },
  { folder: 'Vocal Chops', name: 'Vocal Chop Air', meta: 'One-shot', sound: 'vox' },
  { folder: 'Vocal Chops', name: 'Vocal Chop High', meta: 'One-shot', sound: 'vox2' },
  { folder: 'FX and Risers', name: 'Riser', meta: 'FX', sound: 'riser' },
  { folder: 'FX and Risers', name: 'Sub Drop', meta: 'FX', sound: 'sub' }
];
const SOUND_GROUP = { Kicks: 'Drums', 'Snares and Claps': 'Drums', 'Hats and Cymbals': 'Drums', Percussion: 'Drums', '808 and Bass': 'Instruments', 'Keys and Stabs': 'Instruments', 'Vocal Chops': 'Voice', 'FX and Risers': 'Drums' };

/* ---- Loops: tiny recipes rendered on demand ---- */
const chordAt = (root, iv, s, l, v) => iv.map(i => ({ s, l, p: root + i, v: v || 0.65 }));
const MAJ7 = [0, 4, 7, 11], MIN7 = [0, 3, 7, 10], DOM7 = [0, 4, 7, 10], MAJ = [0, 4, 7], MIN = [0, 3, 7];
const LOOP_LIBRARY = [
  { folder: 'Piano Loops', name: 'Neo Soul Chords', bars: 4, preset: 'Feelz Keys', notes: [].concat(chordAt(60, MAJ7, 0, 14), chordAt(57, MIN7, 16, 14), chordAt(62, MIN7, 32, 14), chordAt(55, DOM7, 48, 14)) },
  { folder: 'Piano Loops', name: 'Late Night Keys', bars: 4, preset: 'Feelz Keys', notes: [].concat(chordAt(57, MIN7, 0, 6), chordAt(57, MIN7, 10, 4), chordAt(53, MAJ7, 16, 14), chordAt(60, MAJ7, 32, 6), chordAt(60, MAJ7, 42, 4), chordAt(55, MAJ, 48, 14)) },
  { folder: 'Piano Loops', name: 'Gospel Lift', bars: 4, preset: 'Feelz Keys', notes: [].concat(chordAt(53, MAJ, 0, 3), chordAt(53, MAJ, 6, 3), chordAt(55, MAJ, 16, 3), chordAt(55, MAJ, 22, 3), chordAt(52, MIN, 32, 3), chordAt(52, MIN, 38, 3), chordAt(57, MIN, 48, 12)) },
  { folder: 'Drum Loops', name: 'Trap Groove', bars: 2, drums: { kick: [0, 10, 16, 23, 26], snare: [8, 24], hat: [0, 2, 4, 6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 27, 28, 29, 30, 31] } },
  { folder: 'Drum Loops', name: 'Amapiano Shaker Groove', bars: 2, drums: { kick: [0, 4, 8, 12, 16, 20, 24, 28], hat: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15, 17, 18, 19, 21, 22, 23, 25, 26, 27, 29, 30, 31], perc: [3, 6, 11, 13, 19, 22, 27] } },
  { folder: 'Drum Loops', name: 'Boom Bap Break', bars: 1, drums: { kick: [0, 7, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] } },
  { folder: 'Drum Loops', name: 'House Four', bars: 1, drums: { kick: [0, 4, 8, 12], clap: [4, 12], hat: [2, 6, 10, 14] } },
  { folder: 'Bass Loops', name: '808 Bounce', bars: 2, preset: '808 Sub', notes: [{ s: 0, l: 8, p: 36 }, { s: 10, l: 4, p: 36 }, { s: 16, l: 6, p: 39 }, { s: 23, l: 3, p: 34 }, { s: 26, l: 6, p: 36 }] },
  { folder: 'Bass Loops', name: 'Log Drum Walk', bars: 2, preset: 'Log Drum', notes: [{ s: 0, l: 2, p: 41 }, { s: 3, l: 2, p: 41 }, { s: 6, l: 2, p: 44 }, { s: 10, l: 2, p: 39 }, { s: 16, l: 2, p: 41 }, { s: 19, l: 2, p: 41 }, { s: 22, l: 3, p: 46 }, { s: 27, l: 2, p: 44 }] },
  { folder: 'Synth Loops', name: 'Pluck Arp', bars: 2, preset: 'Pluck', notes: [60, 64, 67, 72, 67, 64, 60, 64, 57, 60, 64, 69, 64, 60, 57, 60].map((p, i) => ({ s: i * 2, l: 2, p, v: 0.7 })) },
  { folder: 'Synth Loops', name: 'Pad Wash', bars: 4, preset: 'Soft Pad', notes: [].concat(chordAt(57, MIN7, 0, 30, 0.5), chordAt(53, MAJ7, 32, 30, 0.5)) }
];
const loopCache = new Map();
async function renderLoop(def) {
  const key = def.name + '@' + project.bpm;
  if (loopCache.has(key)) return loopCache.get(key);
  const sr = 44100, sd = 60 / project.bpm / 4, len = def.bars * 16 * sd;
  const ctx = new OfflineAudioContext(2, Math.ceil(len * sr), sr);
  const e = { ctx, noise: makeNoise(ctx) }, out = ctx.createGain();
  out.gain.value = 0.85; out.connect(ctx.destination);
  if (def.drums) Object.keys(def.drums).forEach(snd => def.drums[snd].forEach(s => voice(e, snd, 0.9, s * sd, out, 1)));
  if (def.notes) { const sy = SYNTH_PRESETS[def.preset] || SYNTH_PRESETS['Feelz Keys']; def.notes.forEach(n => synthVoice(e, sy, n.p, n.s * sd, n.v || 0.7, out).stop(n.s * sd + n.l * sd)); }
  const buf = await ctx.startRendering();
  loopCache.set(key, buf);
  return buf;
}
let previewSrc = null;
function stopPreview() { if (previewSrc) { try { previewSrc.stop(); } catch (e) {} previewSrc = null; } }
function previewBuffer(buf) {
  if (typeof exPrev !== 'undefined' && exPrev.it) { exPrev.buf = buf; drawExWave(); }
  const e = ensureAudio(); stopPreview();
  const src = e.ctx.createBufferSource(); src.buffer = buf; src.connect(e.master); src.start(); previewSrc = src;
}
async function addLoopToTimeline(def) {
  ensureAudio();
  const buf = await renderLoop(def);
  const blob = encodeWav24(buf);
  const id = await addSampleFromBlob(blob, def.name + ' ' + project.bpm);
  commit();
  const tr = newTrack({ name: def.name.slice(0, 24), type: 'audio', group: def.drums ? 'Drums' : 'Instruments', sound: null });
  project.tracks.push(tr); renumber(); if (live) buildStrip(live.e, tr);
  placeAudioClip(tr, state.cursorBar, id, def.bars, 0);
  state.selected = tr.id; renderAll(); renderSamples();
  showToast(def.name + ' added at bar ' + (state.cursorBar + 1) + ' (' + project.bpm + ' BPM)');
}

/* ---- My Sounds: your own uploads ---- */
const mySounds = { list: [], status: null, blobs: {} };
const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';
async function loadMySounds() {
  if (typeof fmDb === 'undefined' || !fmDb || !state.access.signed_in) { mySounds.list = []; mySounds.status = null; renderSamples(); return; }
  const [{ data }, { data: st }] = await Promise.all([
    fmDb.from('fm_studio_sounds').select('id,name,folder,path,bytes,duration').order('created_at', { ascending: false }),
    fmDb.rpc('fm_studio_storage_status')
  ]);
  mySounds.list = data || []; mySounds.status = st || null;
  renderSamples();
}
async function uploadMySounds(files) {
  if (!requireSignIn('upload your own sounds')) return;
  await loadMySounds();
  const st = mySounds.status || { used: 0, total: 100 * 1048576, file: 20 * 1048576 };
  let used = st.used || 0, added = 0;
  for (const f of Array.from(files || [])) {
    if (!/^audio\//.test(f.type) && !/\.(wav|mp3|ogg|flac|m4a|aac)$/i.test(f.name)) { showToast(f.name + ' is not an audio file'); continue; }
    if (f.size > st.file) { openUpgrade('storage', f.name + ' is ' + mb(f.size) + '. Your plan takes files up to ' + mb(st.file) + '.'); break; }
    if (used + f.size > st.total) { openUpgrade('storage', 'Your sound storage is full: ' + mb(used) + ' of ' + mb(st.total) + ' used.'); break; }
    try {
      showToast('Uploading ' + f.name + '...');
      const buf = await decodeToBuffer(await f.arrayBuffer());
      const ext = extFor(f.type || '') || 'wav';
      const path = session.user.id + '/sounds/' + uid('snd') + '.' + ext;
      const { error: upErr } = await fmDb.storage.from('fm-studio').upload(path, f, { contentType: f.type || 'audio/wav' });
      if (upErr) throw upErr;
      const name = f.name.replace(/\.[^.]+$/, '').slice(0, 60);
      const { error } = await fmDb.from('fm_studio_sounds').insert({ name, folder: buf.duration > 1.5 ? 'My Loops' : 'My One-Shots', path, bytes: f.size, duration: buf.duration });
      if (error) { await fmDb.storage.from('fm-studio').remove([path]); throw error; }
      mySounds.blobs[path] = f; used += f.size; added++;
    } catch (err) {
      console.warn(err);
      const full = String(err && (err.message || err.error || '')).match(/row-level security|policy/i);
      if (full) { openUpgrade('storage', 'Your sound storage is full.'); break; }
      showToast(f.name + ' did not upload');
    }
  }
  if (added) showToast(added + ' sound' + (added > 1 ? 's' : '') + ' added to My Sounds');
  loadMySounds();
}
async function mySoundBlob(s) {
  if (mySounds.blobs[s.path]) return mySounds.blobs[s.path];
  const { data, error } = await fmDb.storage.from('fm-studio').download(s.path);
  if (error) throw error;
  return (mySounds.blobs[s.path] = data);
}
async function previewMySound(s) { try { previewBuffer(await decodeToBuffer(await (await mySoundBlob(s)).arrayBuffer())); } catch (e) { showToast('That sound could not play'); } }
async function addMySound(s) {
  try {
    const id = await addSampleFromBlob(await mySoundBlob(s), s.name);
    project.samples[id].path = s.path;   // already in your storage, so it is not uploaded twice
    commit();
    const tr = newTrack({ name: s.name.slice(0, 24), type: 'audio', group: 'Voice', sound: null });
    project.tracks.push(tr); renumber(); if (live) buildStrip(live.e, tr);
    placeAudioClip(tr, state.cursorBar, id, Math.max(1, Math.ceil(project.samples[id].dur / secondsBetween(state.cursorBar, state.cursorBar + 1) - 0.02)), 0);
    state.selected = tr.id; renderAll();
  } catch (e) { showToast('That sound could not be added'); }
}
async function deleteMySound(s) {
  if (!confirm('Delete ' + s.name + ' from My Sounds? Projects that use it will lose this audio.')) return;
  await fmDb.storage.from('fm-studio').remove([s.path]);
  await fmDb.from('fm_studio_sounds').delete().eq('id', s.id);
  loadMySounds();
}

/* ============================================================
   EXPLORER TREE
============================================================ */
const openFolders = new Set(['Sounds', 'Kicks']);
const closedFolders = new Set();
function explorerTree() {
  const byFolder = (list, key) => { const m = {}; list.forEach(x => { (m[x[key]] = m[x[key]] || []).push(x); }); return m; };
  const sf = byFolder(SOUND_LIBRARY, 'folder'), lf = byFolder(LOOP_LIBRARY, 'folder');
  // Your uploads sit in the same folders as the built-in sounds (marked as yours);
  // only the ones FM Studio can't place stay in My Sounds.
  const minePlaced = { sounds: {}, loops: {} }, mineLoose = [];
  mySounds.list.forEach(snd => { const f = mineFolder(snd); if (f) (minePlaced[f.lib][f.folder] = minePlaced[f.lib][f.folder] || []).push({ kind: 'mine', s: snd }); else mineLoose.push({ kind: 'mine', s: snd }); });
  // Sounds from folders you linked on this PC join the same folders too (they also stay under On this PC).
  const pcNodesAll = localNodes();
  const walkPc = n => { (n.items || []).forEach(it => { const f = mineFolder({ name: it.f.path, duration: 0 }, true); if (f) (minePlaced[f.lib][f.folder] = minePlaced[f.lib][f.folder] || []).push(it); }); (n.children || []).forEach(walkPc); };
  pcNodesAll.forEach(walkPc);
  const merge = (lib, base, kindKey) => { const names = Object.keys(base); Object.keys(minePlaced[lib]).forEach(f => { if (!names.includes(f)) names.push(f); }); return names.map(f => ({ id: f, items: (base[f] || []).map(x => kindKey === 'sound' ? { kind: 'sound', s: x } : { kind: 'loop', l: x }).concat(minePlaced[lib][f] || []) })); };
  const drops = FMStudio.listPlugins().filter(p => p.category === 'Stream Drops').map(p => ({ kind: 'plugin', p })).concat(FMStudio.listInstruments().filter(i => i.category === 'Stream Drops').map(i => ({ kind: 'inst', i })));
  const packs = PACKS.list.map(pk => ({ id: 'pack:' + pk.id, label: pk.name, pack: pk, items: pk.presets.map(pr => ({ kind: 'preset', pk, pr })) }));
  const pcNodes = pcNodesAll;
  return [
    { id: 'Sound Packs', pill: 'SOUNDS', children: packs, packs: true, empty: 'Loading packs...' },
    { id: 'Feelz Packs', pill: 'SOUNDS', children: COMMUNITY.packs.filter(pk => pk.is_official).map(pk => {
        // Each official pack opens into its own folders (Kicks, Hats, Loops...).
        const byF = {}; pk.fm_studio_pack_sounds.forEach(snd => { const f = snd.folder || 'Sounds'; (byF[f] = byF[f] || []).push({ kind: 'comm', s: snd, pk }); });
        const names = Object.keys(byF).sort((a, b) => LOCAL_SORT.compare(a, b));
        return { id: 'fpack:' + pk.id, label: pk.title, pack: { name: pk.title, by: 'Feelz Machine', color: '#8AA82C', coverUrl: COMMUNITY.urls[pk.cover_path] }, children: names.length > 1 ? names.map(f => ({ id: 'fpack:' + pk.id + ':' + f, label: f, items: byF[f].sort((a, b) => LOCAL_SORT.compare(a.s.name, b.s.name)) })) : undefined, items: names.length > 1 ? [] : (byF[names[0]] || []) };
      }), empty: COMMUNITY.loaded ? 'The Feelz packs did not load. Check your connection and reopen FM Studio.' : 'Loading the Feelz packs...' },
    { id: 'Community Packs', pill: 'SOUNDS', children: COMMUNITY.packs.filter(pk => !pk.is_official).map(pk => ({ id: 'cpack:' + pk.id, label: pk.title, pack: { name: pk.title, by: pk.author_name || 'Producer', color: '#8AA82C', coverUrl: COMMUNITY.urls[pk.cover_path] }, items: pk.fm_studio_pack_sounds.map(snd => ({ kind: 'comm', s: snd, pk })) })), empty: 'Approved producer packs show up here. Pro producers can submit theirs from the Project menu.' },
    { id: 'On this PC', pill: 'MINE', pc: true, children: pcNodes },
    { id: 'Sounds', pill: 'SOUNDS', children: merge('sounds', sf, 'sound') },
    { id: 'Loops', pill: 'LOOPS', note: 'Loops play at your BPM', children: merge('loops', lf, 'loop') },
    { id: 'My Sounds', pill: 'MINE', mine: true, items: mineLoose, empty: mySounds.list.length ? 'Your uploads are sorted into Sounds and Loops, marked YOURS.' : '' },
    { id: 'Project Audio', pill: 'SOUNDS', items: Object.keys(project.samples).map(id => ({ kind: 'audio', id, s: project.samples[id] })) },
    { id: 'Instruments', pill: 'PLUGINS', items: FMStudio.listInstruments().filter(i => i.category !== 'Stream Drops').map(i => ({ kind: 'inst', i })) },
    { id: 'Plugins', pill: 'PLUGINS', items: FMStudio.listPlugins().filter(p => p.category !== 'Stream Drops').map(p => ({ kind: 'plugin', p })) },
    { id: 'Stream Drops', pill: 'STREAM', items: drops, empty: 'The first drop lands on the next Music Dev stream.' },
    { id: 'Community Chains', pill: 'CHAINS', items: FMStudio.listChains().map(c => ({ kind: 'chain', c })) }
  ];
}
/* Where an uploaded sound belongs, from its name and length. */
function mineFolder(snd, byNameOnly) {
  const n = (snd.name || '').toLowerCase(), d = snd.duration || 0;
  const kind = guessKind(n, d) || (byNameOnly ? null : (d > 1.5 ? 'loop' : 'one-shot'));
  if (!kind) return null;
  if (kind === 'one-shot') {
    if (/kick|bd\b|bassdrum/.test(n)) return { lib: 'sounds', folder: 'Kicks' };
    if (/snare|clap|rim|snap/.test(n)) return { lib: 'sounds', folder: 'Snares and Claps' };
    if (/hat|hh\b|cymbal|crash|ride|open/.test(n)) return { lib: 'sounds', folder: 'Hats and Cymbals' };
    if (/808|bass|sub\b/.test(n)) return { lib: 'sounds', folder: '808 and Bass' };
    if (/perc|shaker|tom|conga|bongo|log|wood|tamb|cowbell|block/.test(n)) return { lib: 'sounds', folder: 'Percussion' };
    if (/vox|vocal|chop|adlib|voice|chant/.test(n)) return { lib: 'sounds', folder: 'Vocal Chops' };
    if (/fx|riser|rise|impact|sweep|noise|transition|whoosh|reverse|uplift|down/.test(n)) return { lib: 'sounds', folder: 'FX and Risers' };
    if (/key|piano|stab|chord|pluck|synth|rhodes|organ|bell|guitar/.test(n)) return { lib: 'sounds', folder: 'Keys and Stabs' };
    return null;
  }
  if (/drum|beat|break|perc|top|hat|kick|groove|shaker|snare|log/.test(n)) return { lib: 'loops', folder: 'Drum Loops' };
  if (/bass|808|sub\b/.test(n)) return { lib: 'loops', folder: 'Bass Loops' };
  if (/piano|keys|rhodes|chord|organ/.test(n)) return { lib: 'loops', folder: 'Piano Loops' };
  if (/synth|pad|lead|pluck|arp|melod/.test(n)) return { lib: 'loops', folder: 'Synth Loops' };
  if (/vox|vocal|acapella|voice/.test(n)) return { lib: 'loops', folder: 'Vocal Loops' };
  return null;
}
function itemText(it) {
  if (it.kind === 'preset') return [it.pr.name, it.pk.kind === 'synth' ? 'FM Synth sound' : 'FM Sampler instrument'];
  if (it.kind === 'local') { const t = pathTags(it.f.path); return [it.f.name, [(it.f.path.match(/\.([^.]+)$/) || ['', ''])[1].toUpperCase(), t.bpm ? t.bpm + ' BPM' : '', t.key || ''].filter(Boolean).join(' \u2022 '), it.f.folder]; }
  if (it.kind === 'comm') return [it.s.name, [it.pk.author_name || 'Producer', it.s.kind === 'one-shot' ? 'One-shot' : it.s.kind === 'stem' ? 'Stem' : it.s.kind === 'loop' ? 'Loop' : '', it.s.bpm ? it.s.bpm + ' BPM' : '', it.s.music_key || ''].filter(Boolean).join(' \u2022 '), it.s.folder];
  if (it.kind === 'sound') return [it.s.name, it.s.meta];
  if (it.kind === 'loop') return [it.l.name, it.l.bars + ' bars'];
  if (it.kind === 'mine') return [it.s.name, fmtTime(it.s.duration || 0) + ' \u2022 ' + mb(it.s.bytes || 0)];
  if (it.kind === 'audio') return [it.s.name, 'Audio ' + fmtTime(it.s.dur || 0) + (runtime.buffers[it.id] ? '' : ' (not loaded)')];
  if (it.kind === 'inst') return [it.i.name, it.i.alternativeTo ? 'Free alternative to ' + it.i.alternativeTo : 'Instrument'];
  if (it.kind === 'plugin') return [it.p.name, it.p.alternativeTo ? 'Free alternative to ' + it.p.alternativeTo : 'Effect'];
  return [it.c.name, it.c.steps.length + ' steps' + (it.c.author ? ' \u2022 ' + it.c.author : '')];
}
function itemActions(it) {
  if (it.kind === 'preset') return '<button class="xa" data-x="preset" title="Add a track with this instrument">+TRK</button>';
  if (it.kind === 'comm' && isMidiPath(it.s.path)) return '<button class="xa" data-x="midi" title="Open the MIDI: hear each part and add it as instruments">OPEN MIDI</button>';
  if (it.kind === 'local' || it.kind === 'comm') return '<button class="xa" data-x="chop" title="Chop it onto the pads">CHOP</button><button class="xa" data-x="chan" title="Load into a channel">+CH</button><button class="xa" data-x="trk" title="Add to the playlist at the cursor">+TRK</button>';
  if (it.kind === 'sound') return '<button class="xa" data-x="chan" title="Add as a channel">+CH</button>';
  if (it.kind === 'audio') return '<button class="xa" data-x="chop" title="Chop it onto the pads">CHOP</button><button class="xa" data-x="trk" title="Add to the playlist at the cursor">+TRK</button>';
  if (it.kind === 'loop') return '<button class="xa" data-x="trk" title="Add to the playlist at the cursor">+TRK</button>';
  if (it.kind === 'mine') return '<button class="xa" data-x="chop" title="Chop it onto the pads">CHOP</button><button class="xa" data-x="chan" title="Load into a channel">+CH</button><button class="xa" data-x="trk" title="Add to the playlist at the cursor">+TRK</button><button class="xa" data-x="del" title="Delete">&#10005;</button>';
  if (it.kind === 'inst') return '<button class="xa" data-x="inst" title="Add a track with this instrument">+TRK</button>';
  return '<button class="xa" data-x="fx" title="Add to the selected track">+FX</button>';
}
async function itemPrimary(it, row) {
  row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 240);
  exPrev.it = it; exPrev.buf = null; renderExPreview();
  if (it.kind === 'sound') firePad(it.s.sound);
  else if (it.kind === 'preset') previewPackPreset(it.pk, it.pr);
  else if (it.kind === 'local') previewLocal(it);
  else if (it.kind === 'comm' && isMidiPath(it.s.path)) openPackMidi(it);
  else if (it.kind === 'comm') { try { previewBuffer(await decodeToBuffer(await (await communityBlob(it.s)).arrayBuffer())); } catch (e) { showToast('That sound could not play'); } }
  else if (it.kind === 'loop') { showToast('Previewing ' + it.l.name); previewBuffer(await renderLoop(it.l)); }
  else if (it.kind === 'mine') previewMySound(it.s);
  else if (it.kind === 'audio' && runtime.buffers[it.id]) previewBuffer(runtime.buffers[it.id]);
  else if (it.kind === 'plugin' || it.kind === 'chain' || it.kind === 'inst') itemAction(it, it.kind === 'inst' ? 'inst' : 'fx');
}
async function itemAction(it, x) {
  if (x === 'midi') { openPackMidi(it); return; }
  if (x === 'preset') { addPackPresetTrack(it.pk, it.pr); return; }
  if (x === 'chop') {
    try {
      const id = it.kind === 'audio' ? it.id : it.kind === 'local' ? await localSampleId(it) : it.kind === 'comm' ? await addSampleFromBlob(await communityBlob(it.s), it.s.name) : await addSampleFromBlob(await mySoundBlob(it.s), it.s.name);
      openChopper(null, -1, id);
    } catch (e) { showToast('That sound could not be opened'); }
    return;
  }
  if (x === 'chan') {
    // A channel waiting for a sound (from Add Channel > Sample) takes it; otherwise a new channel is made.
    let target = state.loadInto && trackById(state.loadInto);
    if (it.kind === 'sound') {
      if (target) { commit(); target.sound = it.s.sound; target.sample = null; target.name = it.s.name.slice(0, 24); state.loadInto = null; renderAll(); firePad(it.s.sound); return; }
      addLinkedTrack({ label: it.s.name, sound: it.s.sound, group: SOUND_GROUP[it.s.folder] || 'Drums' }); return;
    }
    try {
      const id = it.kind === 'local' ? await localSampleId(it) : it.kind === 'comm' ? await addSampleFromBlob(await communityBlob(it.s), it.s.name) : await addSampleFromBlob(await mySoundBlob(it.s), it.s.name);
      if (it.kind === 'mine') project.samples[id].path = it.s.path;
      if (!target) { addLinkedTrack({ label: 'Sample', sound: null, group: 'Drums' }); target = trackById(state.selected); target.steps = mkSteps([1]); }
      loadIntoChannel(target, id, (it.f || it.s).name);
    } catch (e) { showToast('That sound could not be loaded'); }
    return;
  }
  if (x === 'trk' && it.kind === 'comm') { try { addAudioToTimeline(await itemSampleId(it)); } catch (e) { showToast('That sound could not be added'); } return; }
  if (x === 'trk' && it.kind === 'local') { try { const id = await itemSampleId(it); addAudioToTimeline(id); } catch (e) { showToast('That file could not be read'); } return; }
  else if (x === 'trk' && it.kind === 'loop') addLoopToTimeline(it.l);
  else if (x === 'trk' && it.kind === 'mine') addMySound(it.s);
  else if (x === 'trk' && it.kind === 'audio') addAudioToTimeline(it.id);
  else if (x === 'del') deleteMySound(it.s);
  else if (x === 'inst') {
    commit();
    const n = project.tracks.length + 1;
    const tr = newTrack({ num: String(n).padStart(2, '0'), name: it.i.name.slice(0, 20), group: 'Instruments', type: 'synth', sound: null, instrument: it.i.id, synth: Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']), bars: 4 });
    project.tracks.push(tr); state.selected = tr.id; if (live) buildStrip(live.e, tr); renderAll(); openPianoRoll(tr.id);
  }
  else if (x === 'fx') {
    const tr = trackById(state.selected) || project.tracks[0];
    if (!tr) { showToast('Add a track first'); return; }
    if (it.kind === 'plugin') addPluginToTrack(tr, it.p.id); else addChainToTrack(tr, it.c.id);
  }
}

function renderSamples() {
  const list = $('sampleList'); if (!list || !project) return;
  const q = $('sampleSearch').value.trim().toLowerCase(), pill = state.activeCat;
  const tree = explorerTree().filter(n => pill === 'ALL' || n.pill === pill);
  let html = '', count = 0;
  const match = it => !q || itemText(it).join(' ').toLowerCase().includes(q);
  const itemsHtml = (items, depth) => items.filter(match).map(it => { count++; const [a, b] = itemText(it); const k = 'i' + (window.__xi = (window.__xi || 0) + 1); itemRefs[k] = it;
    return '<div class="sample-item xi' + (it.kind === 'mine' || it.kind === 'local' ? ' is-mine' : '') + '" draggable="true" data-k="' + k + '" style="margin-left:' + (depth * 10) + 'px"><div style="min-width:0"><div class="sample-name" title="' + esc(a) + '">' + (it.kind === 'mine' ? '' : '') + esc(a) + '</div><div class="sample-meta">' + (it.kind === 'mine' || it.kind === 'local' ? '<span class="mine-tag">YOURS</span>' : '') + esc(b) + '</div></div><span class="xacts">' + itemActions(it) + '</span></div>'; }).join('');
  itemRefs = {};
  tree.forEach(node => {
    const open = q || openFolders.has(node.id) || (pill !== 'ALL' && !closedFolders.has(node.id));
    let inner = '';
    if (node.mine) {
      const st = mySounds.status;
      inner += '<div class="mine-bar" style="margin-left:10px"><button class="add-track-btn" data-upload="1">+ Upload sounds</button>' +
        (st ? '<div class="sample-meta">' + mb(st.used || 0) + ' of ' + mb(st.total) + ' used \u2022 files up to ' + mb(st.file) + (state.access.pro ? '' : ' \u2022 <a href="#" data-more="1">More with Pro</a>') + '</div><div class="tier-bar"><div style="width:' + Math.min(100, (st.used || 0) / st.total * 100) + '%"></div></div>' : '<div class="sample-meta">' + (state.access.signed_in ? 'Loading...' : 'Sign in to keep your own sounds') + '</div>') + '</div>';
    }
    if (node.pc) {
      inner += '<div class="mine-bar" style="margin-left:10px"><button class="add-track-btn" data-link="1">' + (LOCAL.canLink ? '+ Link a folder on this PC' : '+ Import a folder') + '</button><div class="sample-meta">' + (LOCAL.canLink ? 'Sounds stay on your PC and load only when used.' : 'This browser imports the folder into the project.') + '</div></div>';
      const dirHtml = (d, depth) => {
        let sub = d.children.map(c => dirHtml(c, depth + 1)).join('') + itemsHtml(d.items, depth + 1);
        if (q && !sub) return '';
        const o = q || openFolders.has(d.id);
        return '<button class="folder sub" style="margin-left:' + (depth * 10) + 'px" data-f="' + esc(d.id) + '" title="' + esc(d.label) + '"><span>' + (o ? '&#9662;' : '&#9656;') + ' ' + esc(d.label) + '</span><span>' + d.total + '</span></button>' + (o ? sub : '');
      };
      node.children.forEach(ch => {
        const r = ch.root, o = q || openFolders.has(ch.id);
        let sub = '';
        if (!r.ok) sub = '<div class="list-empty" style="margin-left:20px"><button class="xa" data-reconnect="' + r.id + '">Allow access again</button></div>';
        else sub = ch.children.map(c => dirHtml(c, 2)).join('') + itemsHtml(ch.items, 2);
        if (q && !sub) return;
        inner += '<button class="folder sub" data-f="' + esc(ch.id) + '"><span>' + (o ? '&#9662;' : '&#9656;') + ' ' + esc(ch.label) + '</span><span>' + ch.total + ' <span class="xa" role="button" data-unlink="' + r.id + '" title="Unlink this folder">&#10005;</span></span></button>' + (o ? sub : '');
      });
    } else if (node.children) node.children.forEach(ch => {
      // A pack can open into its own folders (Kicks, Hats, Loops...).
      const kids = (ch.children || []).map(k => { const ks = itemsHtml(k.items, 3); if (q && !ks) return ''; const ko = q || openFolders.has(k.id); return '<button class="folder sub" style="margin-left:20px" data-f="' + esc(k.id) + '"><span>' + (ko ? '&#9662;' : '&#9656;') + ' ' + esc(k.label) + '</span><span>' + k.items.length + '</span></button>' + (ko ? ks : ''); }).join('');
      ch.items = ch.items || [];
      const sub = kids + itemsHtml(ch.items, 2); if (q && !sub) return;
      const o = q || openFolders.has(ch.id);
      const cu = ch.pack && (ch.pack.coverUrl || (ch.pack.cover ? 'library/' + ch.pack.dir + '/' + ch.pack.cover : ''));
      const cover = ch.pack ? '<span class="pack-cov" style="--pc:' + (ch.pack.color || '#8AA82C') + (cu ? ';background-image:url(\'' + cu.replace(/'/g, '%27') + '\')' : '') + '">' + (cu ? '' : esc(ch.pack.name.slice(0, 2).toUpperCase())) + '</span>' : '';
      inner += '<button class="folder sub' + (ch.pack ? ' pack' : '') + '" data-f="' + esc(ch.id) + '"><span>' + cover + (o ? '&#9662;' : '&#9656;') + ' ' + esc(ch.label || ch.id) + (ch.pack ? '<em>' + esc(ch.pack.by || '') + '</em>' : '') + '</span><span>' + (ch.items.length + (ch.children || []).reduce((a, k) => a + k.items.length, 0)) + '</span></button>' + (o ? sub : '');
    });
    if (node.items) { const sub = itemsHtml(node.items, 1); inner += sub || (!q && node.empty ? '<div class="list-empty" style="margin-left:10px">' + esc(node.empty) + '</div>' : ''); }
    if (node.id === 'Plugins' || node.id === 'Instruments') inner += '<div style="margin-left:10px">' + pgButtonHtml(node.id === 'Plugins' ? 'Find more plugins on Plugin Gallery' : 'Find instruments on Plugin Gallery', '') + '</div>';
    if (q && !inner) return;
    if (node.id === 'Project Audio' && !node.items.length) return;
    const total = node.pc ? node.children.reduce((a, c) => a + c.total, 0) : node.children ? node.children.reduce((a, c) => a + (c.items || []).length + (c.children || []).reduce((b, k) => b + k.items.length, 0), 0) : node.items.length;
    if (node.pc && !LOCAL.canLink && !node.children.length && pill === 'ALL' && !q) { html += '<button class="folder" data-link="1"><span>&#9656; ' + esc(node.id) + '</span><span>+</span></button>'; return; }
    html += '<button class="folder" data-f="' + esc(node.id) + '"><span>' + (open ? '&#9662;' : '&#9656;') + ' ' + esc(node.id) + (node.note && open ? ' <em>' + esc(node.note) + '</em>' : '') + '</span><span>' + total + '</span></button>' + (open ? inner : '');
  });
  $('sampleCount').textContent = count;
  list.innerHTML = html || '<div class="list-empty">Nothing matches that search.</div>';
}
let itemRefs = {};
function wireExplorer() {
  const list = $('sampleList');
  list.addEventListener('click', ev => {
    const f = ev.target.closest('.folder');
    if (f && !ev.target.closest('[data-unlink],[data-link]')) { const id = f.dataset.f, wasOpen = f.querySelector('span').textContent.includes('\u25BE'); if (wasOpen) { openFolders.delete(id); closedFolders.add(id); } else { openFolders.add(id); closedFolders.delete(id); } renderSamples(); return; }
    if (ev.target.closest('[data-upload]')) { $('soundFileInput').click(); return; }
    if (ev.target.closest('[data-link]')) { linkFolder(); return; }
    const rc = ev.target.closest('[data-reconnect]'); if (rc) { const r = LOCAL.roots.find(x => x.id === rc.dataset.reconnect); if (r) reconnectRoot(r); return; }
    const ul = ev.target.closest('[data-unlink]'); if (ul) { ev.stopPropagation(); const r = LOCAL.roots.find(x => x.id === ul.dataset.unlink); if (r && confirm('Unlink ' + r.handle.name + '? Nothing on your PC is deleted.')) unlinkRoot(r); return; }
    if (ev.target.closest('[data-more]')) { ev.preventDefault(); openUpgrade('storage'); return; }
    const row = ev.target.closest('.xi'); if (!row) return;
    const it = itemRefs[row.dataset.k]; if (!it) return;
    const a = ev.target.closest('[data-x]');
    if (a) itemAction(it, a.dataset.x); else itemPrimary(it, row);
  });
  $('soundFileInput').addEventListener('change', ev => { uploadMySounds(ev.target.files); ev.target.value = ''; });
  wireExPreview();
  // Drag anything from the explorer into the playlist or the Channel Rack.
  list.addEventListener('dragstart', ev => {
    const row = ev.target.closest && ev.target.closest('.xi'); if (!row) return;
    ev.dataTransfer.setData('text/fm-item', row.dataset.k); ev.dataTransfer.effectAllowed = 'copy';
    document.body.classList.add('dragging-item');
  });
  list.addEventListener('dragend', () => { document.body.classList.remove('dragging-item'); document.querySelectorAll('.lane-drop').forEach(l => l.classList.remove('lane-drop')); });
  const rack = $('channelRackPanel');
  if (rack) {
    // Drop on a channel: that channel's sound is swapped. Drop on empty space: a new channel.
    const rowAt = ev => { const r = ev.target.closest && ev.target.closest('.cr-row[data-id]'); const t = r && trackById(r.dataset.id); return t && t.type !== 'synth' && t.type !== 'audio' ? r : null; };
    rack.addEventListener('dragover', ev => { if (!isItemDrag(ev)) return; ev.preventDefault(); rack.querySelectorAll('.cr-row.drop-target').forEach(x => x.classList.remove('drop-target')); const r = rowAt(ev); if (r) r.classList.add('drop-target'); });
    rack.addEventListener('dragleave', ev => { if (!rack.contains(ev.relatedTarget)) rack.querySelectorAll('.cr-row.drop-target').forEach(x => x.classList.remove('drop-target')); });
    rack.addEventListener('drop', ev => { if (!isItemDrag(ev)) return; ev.preventDefault(); rack.querySelectorAll('.cr-row.drop-target').forEach(x => x.classList.remove('drop-target'));
      const it = itemRefs[ev.dataTransfer.getData('text/fm-item')]; if (!it) return;
      const r = rowAt(ev);
      if (['sound', 'local', 'comm', 'mine', 'audio'].includes(it.kind)) { state.loadInto = r ? r.dataset.id : null; if (it.kind === 'audio') { const t = r ? trackById(r.dataset.id) : null; if (t) loadIntoChannel(t, it.id, it.s.name); else { addLinkedTrack({ label: 'Sample', sound: null, group: 'Drums' }); const n = trackById(state.selected); n.steps = mkSteps([1]); loadIntoChannel(n, it.id, it.s.name); } return; } itemAction(it, 'chan'); }
      else dropExplorerItem(it, null, state.cursorBar); });
  }
}
function isItemDrag(ev) { return ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('text/fm-item'); }
async function itemSampleId(it) {
  if (it.kind === 'audio') return it.id;
  if (it.kind === 'local') { const id = await localSampleId(it); const b = pathTags(it.f.path).bpm; if (b) project.samples[id].bpm = b; return id; }
  if (it.kind === 'comm') { const id = await addSampleFromBlob(await communityBlob(it.s), it.s.name); if (it.s.bpm && it.s.kind !== 'one-shot') project.samples[id].bpm = it.s.bpm; return id; }
  const id = await addSampleFromBlob(await mySoundBlob(it.s), it.s.name); project.samples[id].path = it.s.path; return id;
}
/* What a sound is, read from its folders and name the way the library is laid out
   (Kicks, Loops, STEMS, "144bpm C Minor"). If that and its length still leave it unclear,
   it asks you once and remembers your answer for that folder. */
function pathTags(path) {
  const bpm = (path.match(/(\d{2,3})\s*bpm/i) || path.match(/(?:^|[\s_\-])(\d{2,3})\s+[A-G](?:#|b)?\s*(?:maj(?:or)?|min(?:or)?|m)\b/i) || [])[1];
  const k = path.match(/(?:^|[\s_\-\/(])([A-G](?:#|b)?)\s*(maj(?:or)?|min(?:or)?|m)(?=$|[\s_\-)\/.])/i);
  return { bpm: bpm ? +bpm : 0, key: k ? k[1][0].toUpperCase() + k[1].slice(1).toLowerCase() + (/^maj/i.test(k[2]) ? ' Major' : ' Minor') : '' };
}
const KIND_MEMO = (() => { try { return JSON.parse(localStorage.getItem('fm-kind') || '{}'); } catch (e) { return {}; } })();
/* Same rules as the pack upload form: names first, then length. Returns 'one-shot', 'loop', 'stem' or null (not sure). */
function guessKind(path, dur) {
  path = (path || '').toLowerCase();
  if (/stem/.test(path)) return 'stem';
  if (/loop|melod|construction|bpm|break|groove|phrase|acapella/.test(path)) return 'loop';
  if (/kick|snare|clap|hat|hihat|cymbal|crash|ride|perc|rim|tom|shot|stab|hit|808|snap|shaker|impact/.test(path)) return dur > 4 ? 'loop' : 'one-shot';
  if (dur && dur < 1.5) return 'one-shot';
  if (dur && dur > 4) return 'loop';
  return null;
}
async function soundKind(it, dur) {
  if (it.s && it.s.kind) return it.s.kind === 'one-shot' ? 'shot' : 'loop';   // set by the producer on upload
  const path = it.f ? it.f.path : (it.s && (it.s.folder || '') + '/' + it.s.name) || '';
  const g = guessKind(path, dur);
  if (g) return g === 'one-shot' ? 'shot' : 'loop';
  const memoKey = it.f ? it.r.id + ':' + it.f.folder : '';
  if (memoKey && KIND_MEMO[memoKey]) return KIND_MEMO[memoKey];
  const ans = await askSoundKind(itemText(it)[0], dur);
  if (memoKey && ans) { KIND_MEMO[memoKey] = ans; try { localStorage.setItem('fm-kind', JSON.stringify(KIND_MEMO)); } catch (e) {} }
  return ans || 'loop';
}
function askSoundKind(name, dur) {
  return new Promise(res => {
    const d = document.createElement('div'); d.className = 'kind-ask';
    d.innerHTML = '<div class="kind-box"><b>What is ' + esc(name) + '?</b><p>It is ' + dur.toFixed(1) + ' seconds long, so FM Studio is not sure. Your answer is remembered for this folder.</p>' +
      '<div class="kind-btns"><button data-k="shot">One-shot<small>a hit on a pad or channel</small></button><button data-k="loop">Loop or stem<small>an audio track in the playlist</small></button></div></div>';
    d.addEventListener('click', ev => { const b = ev.target.closest('[data-k]'); if (b || ev.target === d) { d.remove(); res(b ? b.dataset.k : null); } });
    document.body.appendChild(d);
  });
}
/* Dropped into the playlist: each kind of sound gets the channel it belongs in.
   One-shots become a sample channel with a hit at that bar.
   Loops, stems and longer audio become an audio track (or land on the audio track you dropped on). */
async function dropExplorerItem(it, tr, bar) {
  setCursor(bar);
  try {
    if (it.kind === 'sound') { addLinkedTrack({ label: it.s.name, sound: it.s.sound, group: SOUND_GROUP[it.s.folder] || 'Drums' }); const t = trackById(state.selected); if (t) { t.name = it.s.name.slice(0, 24); t.bars = 1; sendToTrack(t); renderAll(); } return; }
    if (it.kind === 'loop') { await addLoopToTimeline(it.l); return; }
    if (it.kind === 'preset') { addPackPresetTrack(it.pk, it.pr); return; }
    if (it.kind === 'inst') { itemAction(it, 'inst'); return; }
    if (it.kind === 'plugin' || it.kind === 'chain') { if (tr) state.selected = tr.id; itemAction(it, 'fx'); return; }
    showToast('Loading ' + itemText(it)[0] + '...');
    const id = await itemSampleId(it), dur = project.samples[id].dur;
    if (tr && tr.type === 'audio') {
      commit();
      const clip = placeAudioClip(tr, bar, id, Math.max(1, Math.ceil(dur / secondsBetween(bar, bar + 1) - 0.02)), 0);
      if (!clip) { undoStack.undo.pop(); showToast('No room on TRK ' + tr.num + ' there'); return; }
      tempoMatchClip(tr, clip, sampleBpm(id));
      state.selected = tr.id; renderAll(); return;
    }
    if ((await soundKind(it, dur)) === 'shot') {
      addLinkedTrack({ label: 'Sample', sound: null, group: 'Drums' });
      const t = trackById(state.selected); t.steps = mkSteps([1]); t.bars = 1;   // one sound dropped = one hit; stretch the clip or add steps for more
      await loadIntoChannel(t, id, project.samples[id].name);
      sendToTrack(t); renderAll(); return;
    }
    addAudioToTimeline(id);
    const t = project.tracks[project.tracks.length - 1]; if (t) state.selected = t.id;
    showToast(project.samples[id].name + ' added at bar ' + (bar + 1));
  } catch (e) { console.warn(e); showToast('That sound could not be added'); }
}

/* The preview card pinned to the bottom of the Track Explorer. The list scrolls behind it. */
const exPrev = { it: null, buf: null };
function exThumb(it) {
  let url = '', color = '#8AA82C', label = '';
  if (it.kind === 'preset' && it.pk) { url = it.pk.cover ? 'library/' + it.pk.dir + '/' + it.pk.cover : ''; color = it.pk.color || color; }
  else if (it.kind === 'comm' && it.pk) url = COMMUNITY.urls[it.pk.cover_path] || '';
  const ic = { sound: '<path d="M8 34V14M16 38V10M24 30V18M32 36V12M40 28V20"/>', loop: '<path d="M10 24a14 14 0 0 1 24-10l4-4v12H26l5-5a9 9 0 1 0 2 9"/>', local: '<path d="M8 12h12l4 5h16v21H8z"/>', inst: '<rect x="6" y="12" width="36" height="24" rx="3"/><path d="M15 12v14M24 12v14M33 12v14"/>', plugin: '<circle cx="24" cy="24" r="12"/><path d="M24 12v8"/>', chain: '<path d="M18 30l12-12M14 22l-4 4a6 6 0 0 0 8 8l4-4M34 26l4-4a6 6 0 0 0-8-8l-4 4"/>' };
  const cols = { sound: '#00E5FF', loop: '#8AA82C', local: '#FF9F0A', mine: '#A855F7', comm: '#14B8A6', audio: '#3B82F6', inst: '#A855F7', plugin: '#3B82F6', chain: '#14B8A6', preset: '#A855F7' };
  color = url ? color : (cols[it.kind] || color);
  const icon = ic[it.kind] || ic.sound;
  return '<div class="exp-thumb" style="--c:' + color + (url ? ';background-image:url(\'' + url.replace(/'/g, '%27') + '\')' : '') + '">' + (url ? '' : '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg>') + '</div>';
}
function renderExPreview() {
  const box = $('exPreview'); if (!box) return;
  const it = exPrev.it;
  if (!it) { box.innerHTML = '<div class="exp-empty"><svg viewBox="0 0 48 48" width="28" height="28" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M8 26h5l3-9 4 18 4-24 4 28 4-16 3 7h5"/></svg><span>Click a sound to hear it here. Drag it into the playlist, a channel, the Chopper or a pad.</span></div>'; return; }
  const [name, meta] = itemText(it);
  box.innerHTML = exThumb(it) + '<div class="exp-info"><b title="' + esc(name) + '">' + esc(name) + '</b><small>' + esc(meta || '') + '</small><canvas id="exWave" class="exp-wave"></canvas><div class="exp-acts"><button class="exp-play" id="exPlay" title="Play">&#9654;</button><button class="exp-play stop" id="exStop" title="Stop">&#9632;</button><span class="xacts">' + itemActions(it) + '</span></div></div>';
  box.draggable = true;
  $('exPlay').onclick = () => { const k = 'i' + (window.__xi = (window.__xi || 0) + 1); itemRefs[k] = it; itemPrimary(it, box); };
  $('exStop').onclick = () => { stopAllPreviews(); };
  box.querySelectorAll('[data-x]').forEach(a => a.onclick = () => itemAction(it, a.dataset.x));
  drawExWave();
}
function drawExWave() {
  const cv = $('exWave'); if (!cv) return;
  const buf = exPrev.buf, w = cv.clientWidth || 160, h = cv.clientHeight || 26;
  cv.width = w * devicePixelRatio; cv.height = h * devicePixelRatio;
  const g = cv.getContext('2d'); g.scale(devicePixelRatio, devicePixelRatio); g.clearRect(0, 0, w, h);
  if (!buf) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, h / 2, w, 1); return; }
  const d = buf.getChannelData(0), per = Math.max(1, Math.floor(d.length / w));
  g.fillStyle = getComputedStyle($('exPreview')).getPropertyValue('--fm-lime') || '#8AA82C';
  for (let x = 0; x < w; x++) { let mx = 0; for (let j = x * per, e = Math.min(d.length, j + per); j < e; j += 8) { const a = Math.abs(d[j]); if (a > mx) mx = a; } g.fillRect(x, h / 2 - mx * h / 2, 1, Math.max(1, mx * h)); }
}
function wireExPreview() {
  const box = $('exPreview'); if (!box) return;
  box.addEventListener('dragstart', ev => { if (!exPrev.it) { ev.preventDefault(); return; } const k = 'i' + (window.__xi = (window.__xi || 0) + 1); itemRefs[k] = exPrev.it; ev.dataTransfer.setData('text/fm-item', k); ev.dataTransfer.effectAllowed = 'copy'; });
  renderExPreview();
}

/* MIDI files in packs: open them in the MIDI import window (hear each part, add as instruments). */
function isMidiPath(p) { return /\.midi?$/i.test(p || ''); }
async function openPackMidi(it) {
  try {
    const blob = await communityBlob(it.s);
    openMidiImport(new File([blob], (it.s.name || 'Pack MIDI') + '.mid', { type: 'audio/midi' }));
  } catch (e) { showToast('That MIDI file could not be opened'); }
}
