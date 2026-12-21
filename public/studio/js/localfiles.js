/* FM Studio: sample folders on your PC.
   Chrome and Edge on a computer can link a folder without uploading anything. The
   folder shows up in the Track Explorer under On this PC; a sound is read from your
   disk into memory only when you play or use it, so there is no lag and no storage
   cost. Other browsers (and phones) import a folder into the project instead. */
'use strict';

const LOCAL = { roots: [], tree: {}, canLink: typeof window.showDirectoryPicker === 'function', busy: false };
const AUDIO_RE = /\.(wav|mp3|ogg|flac|m4a|aac|aif|aiff|webm)$/i;

function localDb() {
  return new Promise((res, rej) => { const r = indexedDB.open('fm-local', 1); r.onupgradeneeded = () => r.result.createObjectStore('roots'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function localPut(key, val) { const db = await localDb(); return new Promise(r => { const tx = db.transaction('roots', 'readwrite'); if (val === undefined) tx.objectStore('roots').delete(key); else tx.objectStore('roots').put(val, key); tx.oncomplete = r; }); }
async function localAll() { const db = await localDb(); return new Promise(r => { const out = []; const tx = db.transaction('roots'); tx.objectStore('roots').openCursor().onsuccess = ev => { const c = ev.target.result; if (c) { out.push({ id: c.key, handle: c.value }); c.continue(); } else r(out); }; }); }

async function loadLocalRoots() {
  if (!LOCAL.canLink) return;
  try { LOCAL.roots = await localAll(); } catch (e) { LOCAL.roots = []; }
  for (const r of LOCAL.roots) { r.ok = (await r.handle.queryPermission({ mode: 'read' })) === 'granted'; if (r.ok) await scanRoot(r); }
  if (typeof renderSamples === 'function') renderSamples();
}
async function linkFolder() {
  if (!LOCAL.canLink) { $('folderInput').click(); return; }
  try {
    const h = await window.showDirectoryPicker({ id: 'fm-samples', mode: 'read' });
    const id = 'r' + Date.now().toString(36);
    await localPut(id, h);
    const r = { id, handle: h, ok: true }; LOCAL.roots.push(r);
    showToast('Reading ' + h.name + '...');
    await scanRoot(r); openFolders.add('On this PC'); openFolders.add(id);
    renderSamples(); showToast(h.name + ' is linked. Its sounds stay on your PC.');
  } catch (e) { if (e && e.name !== 'AbortError') showToast('That folder could not be linked'); }
}
async function reconnectRoot(r) {
  try { if ((await r.handle.requestPermission({ mode: 'read' })) === 'granted') { r.ok = true; await scanRoot(r); renderSamples(); } } catch (e) { showToast('Chrome did not allow that folder'); }
}
async function unlinkRoot(r) { await localPut(r.id, undefined); LOCAL.roots = LOCAL.roots.filter(x => x !== r); delete LOCAL.tree[r.id]; renderSamples(); }

/* Walk the folder (up to 6 levels and 4000 sounds, so a huge library stays quick). */
async function scanRoot(r) {
  const files = []; let count = 0;
  const walk = async (dir, path, depth) => {
    if (depth > 6 || count > 4000) return;
    for await (const [name, h] of dir.entries()) {
      if (name.startsWith('.')) continue;
      if (h.kind === 'directory') await walk(h, path.concat(name), depth + 1);
      else if (AUDIO_RE.test(name)) { files.push({ name: name.replace(/\.[^.]+$/, ''), path: path.concat(name).join('/'), folder: path.join(' / ') || r.handle.name, h }); count++; }
    }
  };
  await walk(r.handle, [], 0);
  files.sort((a, b) => a.path.localeCompare(b.path));
  LOCAL.tree[r.id] = files;
}
/* The linked folder shows exactly as it is on your PC: the same sub-folders, nested the
   same way, sorted the way Windows Explorer sorts them (Kick 2 before Kick 10). */
const LOCAL_SORT = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function localNodes() {
  if (!LOCAL.canLink && !LOCAL.roots.length) return [];
  return LOCAL.roots.map(r => {
    const top = { id: r.id, label: r.handle.name, dirs: {}, items: [] };
    (LOCAL.tree[r.id] || []).forEach(f => {
      const parts = f.path.split('/'); parts.pop();
      let n = top;
      parts.forEach((p, i) => { n = n.dirs[p] = n.dirs[p] || { id: r.id + ':' + parts.slice(0, i + 1).join('/'), label: p, dirs: {}, items: [] }; });
      n.items.push({ kind: 'local', f, r });
    });
    const fin = n => { n.children = Object.values(n.dirs).sort((a, b) => LOCAL_SORT.compare(a.label, b.label)).map(fin); n.items.sort((a, b) => LOCAL_SORT.compare(a.f.name, b.f.name)); n.total = n.items.length + n.children.reduce((a, c) => a + c.total, 0); delete n.dirs; return n; };
    fin(top); top.root = r;
    // A download often wraps everything in a folder with the same name as the one you linked. Skip that extra level.
    while (top.items.length === 0 && top.children.length === 1 && LOCAL_SORT.compare(top.children[0].label, top.label) === 0) { const only = top.children[0]; top.children = only.children; top.items = only.items; }
    return top;
  });
}
async function localBlob(f) { const file = await f.h.getFile(); return file; }
const localSampleIds = new Map();
async function localSampleId(it) {
  const key = it.r.id + '/' + it.f.path;
  if (localSampleIds.has(key) && runtime.buffers[localSampleIds.get(key)]) return localSampleIds.get(key);
  const id = await addSampleFromBlob(await localBlob(it.f), it.f.name);
  project.samples[id].local = { root: it.r.id, path: it.f.path };
  localSampleIds.set(key, id);
  return id;
}
async function previewLocal(it) { try { const f = await localBlob(it.f); previewBuffer(await decodeToBuffer(await f.arrayBuffer())); } catch (e) { showToast('That file could not play'); } }

/* Projects that use linked sounds find them again on this PC when they open. */
async function relinkProjectSamples() {
  const missing = Object.keys(project.samples).filter(id => !runtime.buffers[id] && project.samples[id].local);
  if (!missing.length || !LOCAL.canLink) return 0;
  let n = 0;
  for (const id of missing) {
    const loc = project.samples[id].local, r = LOCAL.roots.find(x => x.id === loc.root);
    if (!r || !r.ok) continue;
    try {
      let h = r.handle; const parts = loc.path.split('/');
      for (let i = 0; i < parts.length - 1; i++) h = await h.getDirectoryHandle(parts[i]);
      const file = await (await h.getFileHandle(parts[parts.length - 1])).getFile();
      const buf = await decodeToBuffer(await file.arrayBuffer());
      runtime.buffers[id] = buf; runtime.blobs[id] = file; runtime.peaks[id] = computePeaks(buf); n++;
    } catch (e) {}
  }
  if (n) { renderAll(); showToast(n + ' sound' + (n > 1 ? 's' : '') + ' found on this PC'); }
  return n;
}

/* Import a whole folder (any browser): every sound joins this project's audio. */
async function importFolder(files) {
  const list = Array.from(files || []).filter(f => AUDIO_RE.test(f.name));
  if (!list.length) { showToast('No audio files in that folder'); return; }
  showToast('Importing ' + list.length + ' sounds...');
  let n = 0;
  for (const f of list.slice(0, 300)) { try { await addSampleFromBlob(f, f.name.replace(/\.[^.]+$/, '')); n++; } catch (e) {} }
  openFolders.add('Project Audio'); renderSamples();
  showToast(n + ' sounds imported. Find them under Project Audio.');
}
function wireLocalFiles() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.id = 'folderInput'; inp.hidden = true; inp.multiple = true;
  inp.setAttribute('webkitdirectory', ''); inp.setAttribute('directory', '');
  inp.addEventListener('change', ev => { importFolder(ev.target.files); ev.target.value = ''; });
  document.body.appendChild(inp);
  loadLocalRoots();
}
