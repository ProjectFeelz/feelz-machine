/* FM Studio and Feelz Machine: access gate, tier funnel, cloud projects, audio
   storage, publish hand-off, sharing, community and suggested chains, votes,
   feedback, the Music Dev live pill, the app install, and start-up. */
'use strict';

const fmDb = (window.supabase && window.supabase.createClient)
  ? window.supabase.createClient(FM_CONFIG.supabase.url, FM_CONFIG.supabase.anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

let session = null;
let authorName = null;
const saving = { busy: false };

/* ============================================================
   ACCESS AND THE PRO FUNNEL
============================================================ */
async function loadAccess() {
  if (!fmDb) return { open: false, signed_in: false };
  const { data: s } = await fmDb.auth.getSession();
  session = s && s.session ? s.session : null;
  const { data, error } = await fmDb.rpc('fm_studio_my_access');
  if (error) throw error;
  return Object.assign({}, data, { user_id: session ? session.user.id : null });
}
/* ============================================================
   STAY IN THE STUDIO: Feelz Machine pages open inside the app
============================================================ */
let inappOnClose = null;
function openInApp(url, title, onClose) {
  stashRecovery();
  $('inappTitle').textContent = title || 'Feelz Machine';
  $('inappIframe').src = url + (url.includes('?') ? '&' : '?') + 'embed=studio';
  inappOnClose = onClose || refreshAccess;
  // Always on top of whatever opened it (Plugin Gallery, Pro page): closing it goes back there.
  document.body.appendChild($('inappModal'));
  $('inappModal').classList.add('open');
}
function closeInApp() {
  $('inappModal').classList.remove('open');
  const nt = document.querySelector('#inappModal [data-newtab]'); if (nt) nt.hidden = true;
  $('inappIframe').src = 'about:blank';
  const f = inappOnClose; inappOnClose = null; if (f) f();
}
async function refreshAccess() {
  try { state.access = await loadAccess(); applyAccessUI(); loadMySounds(); } catch (e) {}
}
/* Sign-in uses a small window, because Google sign-in cannot run inside a frame. */
function signInPopup(after) {
  stashRecovery();
  const w = window.open(FM_CONFIG.loginUrl + '?return=studio', 'fmlogin', 'width=480,height=760');
  if (!w) { openInApp(FM_CONFIG.loginUrl, 'Sign in to Feelz Machine', after); return; }
  const t = setInterval(async () => {
    let done = w.closed;
    if (!done && fmDb) { const { data } = await fmDb.auth.getSession(); if (data && data.session) { done = true; try { w.close(); } catch (e) {} } }
    if (done) { clearInterval(t); (after || refreshAccess)(); }
  }, 1200);
}

function applyAccessUI() {
  const a = state.access;
  $('signinBanner').classList.toggle('show', !a.signed_in);
  // FM Studio is free: there is no Pro button in the bar. Pro opens only when someone reaches for a Pro feature.
  $('goProBtn').hidden = true;
  document.querySelectorAll('.pro-tag').forEach(t => { t.style.display = a.pro ? 'none' : ''; });
  updateSaveState();
}
function requirePro(kind) { if (state.access.pro) return true; openUpgrade(kind); return false; }
function requireSignIn(what) {
  if (state.access.signed_in) return true;
  $('upgradeTitle').textContent = 'Sign in to ' + what;
  $('upgradeBody').innerHTML = '<p>Sign in to Feelz Machine to ' + what + '. It is free: cloud saves, publishing and every instrument in FM Studio.</p>';
  $('upgradeCta').textContent = 'Sign in to Feelz Machine'; $('upgradeCta').dataset.go = 'login';
  $('upgradeModal').classList.add('open');
  return false;
}

/* ============================================================
   SAVE STATE
============================================================ */
function updateSaveState() {
  const el = $('saveState'); if (!el || !project) return;
  el.className = 'save-state';
  if (saving.busy) { el.textContent = 'Saving...'; return; }
  if (!state.access.signed_in) { el.textContent = state.dirty ? 'Not saved' : ''; if (state.dirty) el.classList.add('dirty'); return; }
  if (state.dirty) { el.textContent = 'Unsaved'; el.classList.add('dirty'); }
  else if (state.lastSaved) { el.textContent = 'Saved'; el.classList.add('ok'); }
  else el.textContent = '';
}

/* ============================================================
   CLOUD PROJECTS (free)
============================================================ */
function extFor(type) { return /mpeg|mp3/.test(type) ? 'mp3' : /ogg/.test(type) ? 'ogg' : /webm/.test(type) ? 'webm' : /flac/.test(type) ? 'flac' : /mp4|m4a|aac/.test(type) ? 'm4a' : 'wav'; }
/* Only audio the song actually uses goes to the cloud. Sounds linked from a folder on
   your PC stay there and are found again when the project opens on that PC. */
function usedSampleIds() {
  const used = new Set();
  project.tracks.forEach(t => { if (t.sample) used.add(t.sample); t.clips.forEach(c => { if (c.sample) used.add(c.sample); }); });
  return used;
}
async function uploadSamples(projectId) {
  // Every sound the project uses goes up with it (linked folder files, takes,
  // stretched copies, pad sounds), so the project opens the same on any device.
  const used = usedSampleIds();
  const refs = JSON.stringify(Object.assign({}, project, { samples: null }));
  Object.keys(project.samples).forEach(id => { if (refs.indexOf('"' + id + '"') >= 0) used.add(id); });
  for (const id of Object.keys(project.samples)) {
    const s = project.samples[id];
    if (!used.has(id) || s.path) continue;
    let blob = runtime.blobs[id];
    if (!blob && runtime.buffers[id] && typeof encodeWav24 === 'function') { blob = encodeWav24(runtime.buffers[id]); runtime.blobs[id] = blob; }
    if (!blob) continue;
    const path = session.user.id + '/' + projectId + '/' + id + '.' + extFor(blob.type || s.type || '');
    const { error } = await fmDb.storage.from('fm-studio').upload(path, blob, { upsert: true, contentType: blob.type || 'audio/wav' });
    if (error) throw error;
    s.path = path;
  }
}
async function saveToCloud(silent) {
  if (!requireSignIn('save your projects')) return false;
  if (saving.busy) return false;
  saving.busy = true; updateSaveState();
  try {
    project.title = ($('projTitle').value || project.title).trim().slice(0, 80) || 'Untitled project';
    if (!state.cloudId) {
      const { data, error } = await fmDb.from('fm_studio_projects').insert({ title: project.title, data: JSON.parse(snapshot()), bpm: project.bpm }).select('id').single();
      if (error) throw error;
      state.cloudId = data.id;
      try { history.replaceState(null, '', location.pathname + '?p=' + data.id); } catch (e) {}
    }
    await uploadSamples(state.cloudId);
    const { error } = await fmDb.from('fm_studio_projects').update({ title: project.title, data: JSON.parse(snapshot()), bpm: project.bpm, updated_at: new Date().toISOString() }).eq('id', state.cloudId);
    if (error) throw error;
    state.dirty = false; state.lastSaved = new Date();
    try { sessionStorage.removeItem('fm-recover'); } catch (e) {}
    if (!silent) showToast('Saved to your cloud projects');
    return true;
  } catch (err) {
    console.warn('[FM Studio] save failed', err);
    if (!silent) showToast('Your project did not save. Check your connection and try again.');
    return false;
  } finally { saving.busy = false; updateSaveState(); }
}
async function saveCopy() {
  if (!requireSignIn('save your projects')) return;
  state.cloudId = null; state.shareCode = null;
  Object.keys(project.samples).forEach(id => { if (runtime.blobs[id]) project.samples[id].path = null; });
  project.title = (project.title || 'Untitled project') + ' (copy)'; $('projTitle').value = project.title;
  await saveToCloud();
}
async function loadSampleAudio() {
  const ids = Object.keys(project.samples).filter(id => !runtime.buffers[id] && project.samples[id].path);
  if (!ids.length || !fmDb) return;
  let missing = 0;
  for (const id of ids) {
    try {
      const { data, error } = await fmDb.storage.from('fm-studio').download(project.samples[id].path);
      if (error) throw error;
      runtime.blobs[id] = data;
      const buf = await decodeToBuffer(await data.arrayBuffer());
      runtime.buffers[id] = buf; runtime.peaks[id] = computePeaks(buf);
    } catch (e) { missing++; }
  }
  renderPlaylist(); renderSamples();
  if (typeof relinkProjectSamples === 'function') relinkProjectSamples();
  if (missing) showToast(missing + ' audio file' + (missing > 1 ? 's are' : ' is') + ' private to the project owner');
}
async function openCloudProject(id) {
  const { data, error } = await fmDb.from('fm_studio_projects').select('id,title,data,share_code,is_public').eq('id', id).single();
  if (error || !data) { showToast('That project could not be opened'); return; }
  setProject(Object.assign({}, data.data, { title: data.title }), { cloudId: data.id, shareCode: data.is_public ? data.share_code : null });
  state.lastSaved = new Date(); updateSaveState();
  try { history.replaceState(null, '', location.pathname + '?p=' + data.id); } catch (e) {}
  loadSampleAudio();
}
async function openShared(code) {
  const { data, error } = await fmDb.from('fm_studio_projects').select('title,data').eq('share_code', code).eq('is_public', true).maybeSingle();
  if (error || !data) { showToast('That shared project is not available'); return false; }
  setProject(Object.assign({}, data.data, { title: data.title + ' (shared)' }));
  state.dirty = true; updateSaveState();
  showToast('Opened a copy. Save it to keep your own version.');
  loadSampleAudio();
  return true;
}

function confirmDiscard() { return !state.dirty || confirm('You have unsaved changes. Continue without saving them?'); }
function newProject() {
  if (!confirmDiscard()) return;
  const p = blankProject('Untitled project'); project = p;
  p.tracks = [newTrack({ num: '01', name: 'Kick', sound: 'kick', bars: 4 }), newTrack({ num: '02', name: 'Keys', group: 'Instruments', type: 'synth', sound: null, color: '#A855F7', synth: Object.assign({ preset: 'Feelz Keys' }, SYNTH_PRESETS['Feelz Keys']), bars: 4 })];
  setProject(p);
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
}

async function openProjects(tab) {
  document.querySelectorAll('#projectsTabs .tab').forEach(t => t.classList.toggle('active', t.dataset.ptab === tab));
  const body = $('projectsBody');
  $('projectsModal').classList.add('open');
  if (tab === 'templates') {
    body.innerHTML = '<div class="tpl-grid">' + Object.keys(TEMPLATES).map(k => '<button class="tpl-card" data-tpl="' + k + '"><b>' + esc(TEMPLATES[k].name) + '</b><span>' + esc(TEMPLATES[k].sub) + '</span></button>').join('') + '</div>';
    body.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => { if (!confirmDiscard()) return; setProject(TEMPLATES[b.dataset.tpl].build()); $('projectsModal').classList.remove('open'); showToast(TEMPLATES[b.dataset.tpl].name + ' template loaded'); }));
    return;
  }
  if (!state.access.signed_in) { body.innerHTML = '<div class="upgrade-card"><p>Sign in to Feelz Machine to keep your projects in the cloud and open them on any device. It is free.</p><button class="action-btn primary" data-signin="1" style="justify-content:center;">Sign in</button></div>'; return; }
  body.innerHTML = '<div class="fx-note">Loading your projects...</div>';
  const { data, error } = await fmDb.from('fm_studio_projects').select('id,title,bpm,updated_at,is_public,origin_owner_name').eq('user_id', session.user.id).order('updated_at', { ascending: false }).limit(60);
  if (error) { body.innerHTML = '<div class="fx-note">Your projects could not be loaded right now.</div>'; return; }
  const { data: team } = await fmDb.rpc('fm_studio_my_team_projects');
  if (!data.length && !(team || []).length) { body.innerHTML = '<div class="fx-note">No cloud projects yet. Press Ctrl+S or choose Save to cloud from the Project menu.</div>'; return; }
  body.innerHTML = '<div class="proj-list">' + data.map(p => '<div class="proj-item"><div><b>' + esc(p.title) + '</b><div class="meta">' + (p.bpm || '') + ' BPM &bull; ' + new Date(p.updated_at).toLocaleString() + (p.is_public ? ' &bull; shared' : '') + (p.origin_owner_name ? ' &bull; &#127793; from ' + esc(p.origin_owner_name) : '') + '</div></div><div style="display:flex;gap:6px;"><button class="action-btn" data-open="' + p.id + '">Open</button><button class="mini-btn" data-del="' + p.id + '">Delete</button></div></div>').join('') +
    ((team || []).length ? '<div class="tm-sub">Beats you work on with other producers</div>' + team.map(p => '<div class="proj-item tm-proj" style="--c:' + (p.my_color || '#8AA82C') + '"><div><b>' + esc(p.title) + '</b><div class="meta">' + esc(p.owner_name) + '\'s project &bull; ' + (p.bpm || '') + ' BPM &bull; ' + new Date(p.updated_at).toLocaleString() + '</div></div><div style="display:flex;gap:6px;"><button class="action-btn" data-open="' + p.id + '">Open my version</button></div></div>').join('') : '') + '</div>';
  body.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { if (!confirmDiscard()) return; $('projectsModal').classList.remove('open'); openCloudProject(b.dataset.open); }));
  body.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Delete this project from the cloud?')) return;
    const id = b.dataset.del;
    const { data: files } = await fmDb.storage.from('fm-studio').list(session.user.id + '/' + id);
    if (files && files.length) await fmDb.storage.from('fm-studio').remove(files.map(f => session.user.id + '/' + id + '/' + f.name));
    await fmDb.from('fm_studio_projects').delete().eq('id', id);
    if (state.cloudId === id) state.cloudId = null;
    openProjects('cloud');
  }));
}

/* ============================================================
   OFFLINE PROJECT FILES AND WAV EXPORT (Pro and Premium)
============================================================ */
const blobToDataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
async function saveProjectFile() {
  if (!requirePro('file')) return;
  const audio = {};
  for (const id of Object.keys(project.samples)) if (runtime.blobs[id]) audio[id] = await blobToDataUrl(runtime.blobs[id]);
  const blob = new Blob([JSON.stringify({ app: 'FM Studio', version: FM_CONFIG.version, project: JSON.parse(snapshot()), audio })], { type: 'application/json' });
  downloadBlob(blob, exportName() + '.fmstudio');
  showToast('Project file saved');
}
async function openProjectFile(file) {
  if (!requirePro('file')) return;
  try {
    const json = JSON.parse(await file.text());
    if (!json.project) throw new Error('not a project');
    if (!confirmDiscard()) return;
    setProject(json.project);
    for (const id of Object.keys(json.audio || {})) {
      const blob = await (await fetch(json.audio[id])).blob();
      runtime.blobs[id] = blob;
      const buf = await decodeToBuffer(await blob.arrayBuffer());
      runtime.buffers[id] = buf; runtime.peaks[id] = computePeaks(buf);
      if (project.samples[id]) project.samples[id].path = null;
    }
    state.dirty = true; updateSaveState(); renderAll(); renderSamples();
    showToast('Opened ' + project.title);
  } catch (err) { showToast('That file is not an FM Studio project'); }
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
async function bounceWithProgress() {
  const bar = $('bounceProgress'), fill = $('bounceFill'), status = $('bounceStatus');
  bar.style.display = 'block'; status.style.display = 'block'; fill.style.width = '10%';
  status.textContent = 'Bouncing your song...';
  const buf = await renderSong(p => { fill.style.width = Math.round(p * 100) + '%'; });
  status.textContent = 'Encoding...';
  await new Promise(r => setTimeout(r, 30));
  const blob = encodeWavBits(buf);
  fill.style.width = '100%';
  return blob;
}
function resetPublishUI() { $('bounceProgress').style.display = 'none'; $('bounceStatus').style.display = 'none'; $('bounceFill').style.width = '0%'; }
async function exportWav() {
  if (!requirePro('wav')) return;
  if (!$('publishModal').classList.contains('open')) openPublish();
  setPublishBusy(true);
  try { const blob = await bounceWithProgress(); downloadBlob(blob, exportName() + '.wav'); $('bounceStatus').textContent = 'WAV saved to your device.'; showToast('WAV exported'); }
  catch (err) { console.error(err); $('bounceStatus').textContent = 'The bounce did not finish. Please try again.'; }
  finally { setPublishBusy(false); }
}

/* ============================================================
   PUBLISH
============================================================ */
function setPublishBusy(b) { ['pubRelease', 'pubShare', 'pubWav', 'pubFile', 'pubStems'].forEach(id => { const el = $(id); if (el) el.disabled = b; }); }
function tierCardHtml() {
  const a = state.access;
  if (!a.signed_in) return '<div class="tier-card"><span>Sign in to Feelz Machine to release this. It is free.</span><button class="action-btn primary" data-signin="1">Sign in</button></div>';
  if (a.pro) return '';
  // Free artists see no counter while they still have releases left; the limit only shows once it is reached.
  const used = a.singles_used || 0, lim = a.singles_limit || 2;
  if (!a.artist_id || used < lim) return '';
  return '<div class="tier-card"><span>You have released your free singles. Go Pro to keep releasing.</span><button class="action-btn go-pro" data-go-pro="1">Go Pro</button></div>';
}
function openPublish() {
  $('pubTitle').value = project.title;
  const secs = secondsBetween(0, songBars());
  $('pubSummary').textContent = songBars() + ' bars \u2022 ' + fmtTime(secs) + ' \u2022 ' + project.tracks.length + ' tracks \u2022 ' + project.bpm + ' BPM';
  $('tierCard').innerHTML = tierCardHtml();
  const gp = $('tierCard').querySelector('[data-go-pro]'); if (gp) gp.addEventListener('click', () => openUpgrade('release'));
  resetPublishUI();
  $('publishModal').classList.add('open');
}
function idbPut(value) {
  return new Promise((res, rej) => {
    const req = indexedDB.open('fm-studio-handoff', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('bounce');
    req.onerror = () => rej(req.error);
    req.onsuccess = () => { const tx = req.result.transaction('bounce', 'readwrite'); tx.objectStore('bounce').put(value, 'latest'); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); };
  });
}
async function releaseOnFeelzMachine() {
  const a = state.access;
  if (!requireSignIn('release your music')) return;
  if (a.artist_id && !a.pro && (a.singles_used || 0) >= (a.singles_limit || 2)) {
    if (a.signed_in && state.dirty) saveToCloud(true);
    openUpgrade('release', 'This song is saved in your projects. Go Pro and it can go out to your fans today.');
    return;
  }
  setPublishBusy(true);
  try {
    const title = ($('pubTitle').value || project.title).trim();
    const blob = await bounceWithProgress();
    $('bounceStatus').textContent = 'Taking you to the Feelz Machine upload...';
    await idbPut({ blob, title, bpm: project.bpm, at: Date.now(), name: safeName(title) + '.wav' });
    if (state.dirty && a.signed_in) await saveToCloud(true);
    $('publishModal').classList.remove('open'); setPublishBusy(false); resetPublishUI();
    openInApp('/dashboard?tab=upload&from=studio', 'Release on Feelz Machine', refreshAccess);
  } catch (err) {
    console.error(err);
    $('bounceStatus').textContent = 'The bounce did not finish. Please try again.';
    setPublishBusy(false);
  }
}

/* ============================================================
   SHARING
============================================================ */
async function shareProject() {
  if (!requireSignIn('share your projects')) return;
  if (!state.cloudId || state.dirty) { const ok = await saveToCloud(true); if (!ok) { showToast('Save the project first'); return; } }
  const code = state.shareCode || (Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6));
  const { error } = await fmDb.from('fm_studio_projects').update({ is_public: true, share_code: code }).eq('id', state.cloudId);
  if (error) { showToast('The share link could not be made'); return; }
  state.shareCode = code;
  const url = location.origin + '/studio/?share=' + code;
  $('shareUrl').textContent = url;
  $('publishModal').classList.remove('open');
  $('shareModal').classList.add('open');
}
async function stopSharing() {
  if (!state.cloudId) return;
  await fmDb.from('fm_studio_projects').update({ is_public: false }).eq('id', state.cloudId);
  state.shareCode = null; $('shareModal').classList.remove('open'); showToast('Sharing stopped');
}

/* ============================================================
   COMMUNITY AND SUGGESTED CHAINS
============================================================ */
async function loadCommunityChains() {
  if (!fmDb) return;
  const { data, error } = await fmDb.from('fm_studio_chains').select('id,name,author_name,steps,uses').eq('is_public', true).order('uses', { ascending: false }).limit(100);
  if (error || !data) return;
  FMStudio.removeChainsWhere(c => !!c.remoteId);
  data.forEach(r => {
    const steps = (Array.isArray(r.steps) ? r.steps : []).filter(s => s && typeof s.plugin === 'string').map(s => ({ plugin: s.plugin, params: s.params && typeof s.params === 'object' ? s.params : {} }));
    if (steps.length) FMStudio.registerChain({ id: 'cc-' + r.id, remoteId: r.id, name: r.name, author: r.author_name || 'Community', category: 'Community Chains', steps });
  });
}
function chainUsed(id) { if (fmDb && state.access.signed_in) fmDb.rpc('fm_studio_chain_used', { p_id: id }).then(() => {}, () => {}); }
async function shareChain(tr, name) {
  if (!requireSignIn('share your chains')) return;
  const steps = tr.chain.filter(i => i.enabled !== false && FMStudio.getPlugin(i.plugin)).map(i => ({ plugin: i.plugin, params: i.params || {} }));
  if (!steps.length) { showToast('Add some plugins to this track first'); return; }
  if (!name || name.length < 2) { showToast('Give your chain a name'); $('fxpChainName').focus(); return; }
  if (!authorName) {
    const { data } = await fmDb.from('artists').select('artist_name').eq('user_id', session.user.id).maybeSingle();
    authorName = (data && data.artist_name) || 'FM Studio producer';
  }
  const { error } = await fmDb.from('fm_studio_chains').insert({ name: name.slice(0, 60), author_name: authorName, steps });
  if (error) { showToast('The chain did not share: ' + error.message); return; }
  $('fxpChainName').value = '';
  showToast('Shared "' + name + '" to Community Chains');
  loadCommunityChains();
}
async function fetchSuggestedChains() {
  if (!fmDb) return [];
  const { data, error } = await fmDb.rpc('fm_studio_suggested_chains');
  return error ? [] : (data || []);
}

/* ============================================================
   PRESETS (your own, saved to the cloud for free)
============================================================ */
async function fetchUserPresets(pluginId) {
  if (!fmDb || !state.access.signed_in) return [];
  const { data, error } = await fmDb.from('fm_studio_presets').select('id,name,params,is_public').eq('plugin_id', pluginId).eq('user_id', session.user.id).order('created_at');
  return error ? [] : (data || []);
}
async function fetchCommunityPresets(pluginId) {
  if (!fmDb) return [];
  let q = fmDb.from('fm_studio_presets').select('id,name,params,author_name,uses').eq('plugin_id', pluginId).eq('is_public', true).order('uses', { ascending: false }).limit(40);
  if (session) q = q.neq('user_id', session.user.id);
  const { data, error } = await q;
  return error ? [] : (data || []);
}
async function saveUserPreset(pluginId, name, params, share) {
  if (!requireSignIn(share ? 'share your presets' : 'save your presets')) return false;
  const clean = {}; Object.keys(params).forEach(k => { if (typeof params[k] === 'number' || typeof params[k] === 'string') clean[k] = params[k]; });
  if (share && !authorName) { const { data } = await fmDb.from('artists').select('artist_name').eq('user_id', session.user.id).maybeSingle(); authorName = (data && data.artist_name) || 'FM Studio producer'; }
  const { error } = await fmDb.from('fm_studio_presets').insert({ plugin_id: pluginId, name, params: clean, is_public: !!share, author_name: share ? authorName : null });
  showToast(error ? 'The preset did not save' : share ? 'Shared: ' + name + '. The community can use it now.' : 'Preset saved: ' + name);
  return !error;
}
function presetUsed(id) { if (fmDb && state.access.signed_in) fmDb.rpc('fm_studio_preset_used', { p_id: id }).then(() => {}, () => {}); }

/* ============================================================
   NEW DROPS, LIVE (no reload, nothing lost)
============================================================ */
let pendingDrops = [];
async function pollDrops() {
  const list = await FMStudio.readManifest(FM_CONFIG.drops.manifest);
  pendingDrops = list.filter(d => !FMStudio.isDropLoaded(d.id));
  if (!pendingDrops.length) { $('dropBanner').hidden = true; return; }
  $('dropBannerText').textContent = pendingDrops.length === 1 ? 'New drop: ' + (pendingDrops[0].name || pendingDrops[0].id) + ' is out' : pendingDrops.length + ' new drops are out';
  $('dropBanner').hidden = false;
}
async function loadPendingDrops() {
  const names = [];
  for (const d of pendingDrops) if (await FMStudio.loadDrop(d, FM_CONFIG.drops.manifest)) names.push(d.name || d.id);
  pendingDrops = []; $('dropBanner').hidden = true;
  if (names.length) {
    document.querySelectorAll('.cat-pill').forEach(x => x.classList.toggle('active', x.dataset.cat === 'STREAM'));
    state.activeCat = 'STREAM'; renderSamples();
    if (isMobile()) setMobileTab('explorer');
    showToast(names.join(', ') + ' added. Your project is untouched.');
  }
}

/* ============================================================
   RECOVERY: a refresh or crash in this tab picks up where you left off
============================================================ */
function stashRecovery() {
  if (!state.dirty || !project) return;
  try { sessionStorage.setItem('fm-recover', JSON.stringify({ at: Date.now(), uid: (session && session.user && session.user.id) || null, cloudId: state.cloudId, project: JSON.parse(snapshot()) })); } catch (e) {}
}
function takeRecovery() {
  try {
    const r = JSON.parse(sessionStorage.getItem('fm-recover') || 'null');
    if (!r || !r.project || Date.now() - r.at >= 6 * 3600 * 1000) return null;
    // Only the account that made the changes gets them back
    const me = (typeof session !== 'undefined' && session && session.user && session.user.id) || null;
    if (r.uid !== undefined && r.uid !== me) return null;
    return r;
  } catch (e) { return null; }
}

/* ============================================================
   FEEDBACK (lands in the Feelz Machine bug reports)
============================================================ */
async function submitFeedback() {
  const notes = $('bugNotes').value.trim();
  if (!notes) { showToast('Add a few details first'); return; }
  const type = $('bugType').value;
  const ctx = 'FM Studio ' + FM_CONFIG.version + ' | ' + window.innerWidth + 'x' + window.innerHeight + ' | ' + navigator.userAgent;
  let sent = false;
  if (fmDb && session) {
    const { error } = await fmDb.from('bug_reports').insert({ user_id: session.user.id, category: 'FM Studio: ' + type, description: notes + '\n\n' + ctx });
    sent = !error;
  }
  if (!sent && FM_CONFIG.feedback.endpoint) {
    try { const r = await fetch(FM_CONFIG.feedback.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, notes, ctx }) }); sent = r.ok; } catch (e) {}
  }
  if (!sent) { try { await navigator.clipboard.writeText('[' + type + '] ' + notes + '\n' + ctx); } catch (e) {} }
  $('bugModal').classList.remove('open'); $('bugNotes').value = '';
  showToast(sent ? 'Thanks! Sent for the next stream' : 'Copied to your clipboard. Sign in to send it straight to us.');
}

/* ============================================================
   MUSIC DEV LIVE PILL
============================================================ */
let liveHidden = false;
async function checkLive() {
  if (!fmDb) return;
  try {
    const { data: hosts } = await fmDb.rpc('platform_host_artist_ids');
    const ids = (hosts || []).map(h => h.artist_id).filter(Boolean);
    let isLive = false;
    if (ids.length) {
      const { data } = await fmDb.from('listening_sessions').select('id').eq('status', 'live').eq('live_kind', FM_CONFIG.live.kind).in('artist_id', ids).limit(1);
      isLive = !!(data && data.length);
    }
    $('liveBtn').hidden = !isLive || liveHidden;
  } catch (e) { $('liveBtn').hidden = true; }
}

/* ============================================================
   INSTALL AND OFFLINE APP SHELL
============================================================ */
let installEvt = null;
window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); installEvt = ev; $('installMenuBtn').hidden = false; });
window.addEventListener('appinstalled', () => { const b = document.getElementById('fmInstallBar'); if (b) b.remove(); });

/* Phones: a bar offering FM Studio as its own app, so it opens full screen from the home screen.
   Shown only in a browser tab (not once installed) and until it is closed. */
function wireInstallBar() {
  const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  const ua = navigator.userAgent, android = /Android/i.test(ua), ios = /iPhone|iPad|iPod/i.test(ua);
  if (standalone || (!android && !ios)) return;
  try { if (localStorage.getItem('fm-installbar-off')) return; } catch (e) {}
  const bar = document.createElement('div'); bar.id = 'fmInstallBar'; bar.className = 'fm-installbar';
  bar.innerHTML = '<img src="/studio-icon-192.png?v=2" alt="" width="40" height="40"><div class="fm-ib-text"><b>Get the FM Studio app</b><span>Full screen, straight from your home screen</span></div>'
    + '<button class="fm-ib-go" type="button">' + (ios ? 'How' : 'Install') + '</button><button class="fm-ib-x" type="button" aria-label="Close">&times;</button><p class="fm-ib-help" hidden></p>';
  document.body.appendChild(bar);
  const help = bar.querySelector('.fm-ib-help');
  bar.querySelector('.fm-ib-x').addEventListener('click', () => { try { localStorage.setItem('fm-installbar-off', '1'); } catch (e) {} bar.remove(); });
  bar.querySelector('.fm-ib-go').addEventListener('click', ev => {
    if (installEvt) { installEvt.prompt(); installEvt.userChoice.then(c => { if (c && c.outcome === 'accepted') bar.remove(); }).catch(() => {}); installEvt = null; $('installMenuBtn').hidden = true; return; }
    if (ios) { help.hidden = false; help.textContent = 'Tap the Share button in Safari, then Add to Home Screen.'; return; }
    // Inside another app's browser window the install option is missing, so open this page in Chrome itself
    if (ev.currentTarget.dataset.tried) { help.hidden = false; help.textContent = 'In Chrome, tap the three dots at the top, then Install app.'; return; }
    ev.currentTarget.dataset.tried = '1'; ev.currentTarget.textContent = 'Open in Chrome';
    help.hidden = false; help.textContent = 'Open this page in Chrome, then tap the three dots and Install app.';
    ev.currentTarget.onclick = () => { location.href = 'intent://' + location.host + location.pathname + location.search + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(location.href) + ';end'; };
  });
}
function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
}

/* ============================================================
   WIRING
============================================================ */
function wireCloudUI() {
  $('fileBtn').addEventListener('click', ev => { ev.stopPropagation(); $('fileMenu').classList.toggle('open'); });
  // Second layer: tap or hover a group to open it.
  $('fileMenu').querySelectorAll('.sub-trig').forEach(t => t.addEventListener('click', ev => { ev.stopPropagation(); const w = t.parentElement, was = w.classList.contains('open'); $('fileMenu').querySelectorAll('.sub-wrap.open').forEach(x => x.classList.remove('open')); w.classList.toggle('open', !was); }));
  $('fileMenu').addEventListener('click', ev => {
    const b = ev.target.closest('[data-f]'); if (!b) return;
    $('fileMenu').classList.remove('open'); $('fileMenu').querySelectorAll('.sub-wrap.open').forEach(x => x.classList.remove('open'));
    const f = b.dataset.f;
    if (f === 'new') newProject();
    else if (f === 'open') openProjects('cloud');
    else if (f === 'save') saveToCloud();
    else if (f === 'saveas') saveCopy();
    else if (f === 'share') shareProject();
    else if (f === 'templates') openTemplateCards();
    else if (f === 'versions') openVersions();
    else if (f === 'helper') openHelperPanel();
    else if (f === 'midi') openMidiSettings();
    else if (f === 'tempo') { renderTempoList(); $('tempoModal').classList.add('open'); }
    else if (f === 'import') $('audioFileInput').click();
    else if (f === 'export') exportWav();
    else if (f === 'stems') exportStems();
    else if (f === 'folder') linkFolder();
    else if (f === 'submit') openSubmit();
    else if (f === 'gallery') openGallery();
    else if (f === 'stats') openInApp('/dashboard?tab=analytics', 'My stats');
    else if (f === 'audio') openAudioSettings();
    else if (f === 'savefile') saveProjectFile();
    else if (f === 'openfile') { if (requirePro('file')) $('projFileInput').click(); }
    else if (f === 'install' && installEvt) { installEvt.prompt(); installEvt = null; $('installMenuBtn').hidden = true; }
    else if (f === 'bug') $('bugModal').classList.add('open');
    else if (f === 'side') { const ws = $('workspace'); ws.classList.toggle('explorer-left'); try { localStorage.setItem('fm-explorer-side', ws.classList.contains('explorer-left') ? 'left' : 'right'); } catch (e) {} drawWaves(); }
    else if (f === 'theme') { state.theme = state.theme === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', state.theme); if (isPanelOpen('rollPanel')) renderPianoRoll(); }
  });
  $('projFileInput').addEventListener('change', ev => { if (ev.target.files[0]) openProjectFile(ev.target.files[0]); ev.target.value = ''; });
  document.querySelectorAll('#projectsTabs .tab').forEach(t => t.addEventListener('click', () => openProjects(t.dataset.ptab)));

  $('publishBtn').addEventListener('click', openPublish);
  $('pubRelease').addEventListener('click', releaseOnFeelzMachine);
  $('pubShare').addEventListener('click', shareProject);
  $('pubWav').addEventListener('click', exportWav);
  $('pubFile').addEventListener('click', saveProjectFile);
  $('pubStems').addEventListener('click', () => exportStems());
  $('goProBtn').addEventListener('click', () => openUpgrade('general'));
  $('copyShareBtn').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('shareUrl').textContent); showToast('Link copied'); } catch (e) { showToast('Copy the link above'); } });
  $('stopShareBtn').addEventListener('click', stopSharing);
  $('submitBugBtn').addEventListener('click', submitFeedback);

  $('liveBtn').addEventListener('click', () => $('liveModal').classList.add('open'));
  $('joinLiveBtn').addEventListener('click', () => { $('liveModal').classList.remove('open'); openInApp(FM_CONFIG.live.url, 'Music Dev: Live'); });
  $('hideLiveBtn').addEventListener('click', () => { liveHidden = true; $('liveBtn').hidden = true; $('liveModal').classList.remove('open'); });

  $('buildsBtn').addEventListener('click', () => {
    if (isPanelOpen('trackerPanel')) { closePanel('trackerPanel'); return; }
    openPanel('trackerPanel');
    if (fmDb) renderTracker($('trackerBody'), { db: fmDb, access: state.access, toast: showToast, onSignIn: () => requireSignIn('vote on the next drop'), onLoadBuild: tryBuild });
  });

  $('upgradeCta').addEventListener('click', ev => {
    ev.preventDefault(); $('upgradeModal').classList.remove('open');
    if (ev.currentTarget.dataset.go === 'login') signInPopup(); else openInApp(FM_CONFIG.upgradeUrl, 'Pro and Premium');
  });
  $('signinLink').addEventListener('click', ev => { ev.preventDefault(); signInPopup(); });
  document.addEventListener('click', ev => { const b = ev.target.closest('[data-signin]'); if (b) { ev.preventDefault(); signInPopup(); } });
  $('inappClose').addEventListener('click', closeInApp);
  window.addEventListener('beforeunload', ev => { if (state.dirty && project && project.tracks.length) { ev.preventDefault(); ev.returnValue = ''; } });
  setInterval(() => { if (state.access.signed_in && state.dirty && !saving.busy && project.tracks.length) saveToCloud(true); }, 45000);
  setInterval(stashRecovery, 8000);
  window.addEventListener('pagehide', stashRecovery);
  $('dropBannerBtn').addEventListener('click', loadPendingDrops);
  $('dropBannerClose').addEventListener('click', () => { $('dropBanner').hidden = true; });
}

/* Try a drop that is still being built, in place. Nothing reloads and the project stays. */
async function tryBuild(id) {
  if (!confirm('Load the work-in-progress ' + id + ' build into FM Studio? Your project stays exactly as it is.')) return;
  stashRecovery();
  const ok = await FMStudio.loadDrop({ id, module: id + '/drop.js', version: Date.now() });
  showToast(ok ? 'The ' + id + ' build is loaded. Find it under Stream Drops in the Track Explorer.' : 'The ' + id + ' build did not load yet.');
  if (ok) { openFolders.add('Stream Drops'); renderSamples(); }
}

/* Before launch: Coming soon, with the waiting list (join_app_waitlist).
   Early-access accounts sign in from the button underneath. */
function showComingSoon(msg, link) {
  const form = $('fmGateForm'), input = $('fmGateEmail'), btn = $('fmGateBtn'), done = $('fmGateDone');
  $('fmGateSoon').hidden = false;
  msg.textContent = 'A free DAW in your browser. Make beats, record and release on Feelz Machine. Get an email on launch day.';
  let joined = false;
  try { joined = !!localStorage.getItem('fm-studio-waitlist'); } catch (e) {}
  if (joined) { done.hidden = false; msg.hidden = true; }
  else {
    form.hidden = false;
    if (fmDb) fmDb.auth.getSession().then(({ data }) => { const em = data && data.session && data.session.user && data.session.user.email; if (em && !input.value) input.value = em; }).catch(() => {});
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      btn.disabled = true; btn.textContent = '...';
      const src = (new URLSearchParams(location.search).get('ref') || 'studio').replace(/[^a-z0-9_-]/gi, '').slice(0, 30);
      const { error } = fmDb ? await fmDb.rpc('join_app_waitlist', { p_app: 'studio', p_email: input.value, p_source: src === 'studio' ? 'studio' : 'studio_' + src }) : { error: { message: 'offline' } };
      btn.disabled = false; btn.textContent = 'Notify me';
      if (error) { msg.textContent = /valid email/i.test(error.message) ? 'Enter a valid email address.' : 'That did not go through. Try again in a moment.'; return; }
      try { localStorage.setItem('fm-studio-waitlist', '1'); } catch (e) {}
      form.hidden = true; msg.hidden = true; done.hidden = false;
    });
  }
  link.hidden = false; link.className = 'fm-gate-signin';
  if (state.access.signed_in) { link.textContent = 'Back to Feelz Machine'; link.href = '/'; }
  else {
    link.textContent = 'I have early access: Sign in'; link.href = FM_CONFIG.loginUrl;
    link.addEventListener('click', ev => { ev.preventDefault(); signInPopup(() => location.reload()); });
  }
}

/* ============================================================
   START-UP
============================================================ */
(async function boot() {
  wireUI(); wirePianoRoll(); wireFxPanel(); wireTempo(); wireHelp(); wireFaces(); wireExplorer(); wireMidi(); wirePro(); wireDock(); wireCloudUI();
  wireAutomationMenus(); wireRollPresets(); wireResize(); wirePads(); wireRouting(); wireRollKeys(); wireAudioSettings(); wireStretch(); wireRollTools(); wireWorkflow(); wireHelper(); wireAnalytics(); wireMobile(); wireSync(); wireVstHost(); wireMyVst(); wireTouchPan(); wireMicSampler(); wireBeyond(); wireBeyond2(); wireAudioPanel(); wireTouch(); wireCoop(); wireJamLog(); wireTeam(); wireEditMore(); wireAudio2(); wireFlkey(); wireKeyboards(); wireLatency(); wireDaw2(); wireDaw3(); wireJamView(); wirePluginFolders(); wirePastePattern(); wireTooltips(); wireInstallBar();
  const rb = $('roadmapBtn'); if (rb) rb.addEventListener('click', () => openInApp('/studio/roadmap.html', 'Public roadmap')); wireLocalFiles(); wirePerformance(); loadPacks();
  setProject(TEMPLATES.starter.build());
  renderPads(); renderKnobs(); syncHeaderFromProject(); renderSamples();
  setRackOpen(!isMobile());
  try { if (localStorage.getItem('fm-explorer-side') === 'left') $('workspace').classList.add('explorer-left'); } catch (e) {}
  meterLoop();
  registerServiceWorker();
  const topbar = document.querySelector('.topbar');
  const setTopH = () => document.documentElement.style.setProperty('--top-h', topbar.offsetHeight + 'px');
  if (window.ResizeObserver) new ResizeObserver(setTopH).observe(topbar); setTopH();

  const msg = $('fmGateMsg'), link = $('fmGateLink');
  try {
    state.access = await loadAccess();
  } catch (err) {
    console.warn('[FM Studio] access check failed', err);
    msg.textContent = 'FM Studio could not reach Feelz Machine. Check your connection and reload.';
    link.hidden = false; link.textContent = 'Back to Feelz Machine'; link.href = '/';
    return;
  }
  if (!state.access.open) { showComingSoon(msg, link); return; }
  document.documentElement.classList.remove('fm-locked');
  applyAccessUI();
  loadMySounds();
  await FMStudio.loadDrops(FM_CONFIG.drops.manifest);
  setInterval(pollDrops, 45000);
  if (state.access.stream_live && !state.access.launched && !state.access.is_admin) showToast('FM Studio is open while the Music Dev stream is live');
  loadCommunityChains(); loadCommunityPacks();
  checkLive(); setInterval(checkLive, 60000);

  const qs = new URLSearchParams(location.search);
  // Admins can load a drop that is still being built: /studio/?drop=pitch-fix
  if (qs.get('drop') && state.access.is_admin) {
    const id = qs.get('drop').replace(/[^a-z0-9-]/g, '');
    const ok = await FMStudio.loadDrop({ id, module: id + '/drop.js', version: Date.now() });
    showToast(ok ? 'Loaded the ' + id + ' build' : 'The ' + id + ' build did not load. Check the console.');
  }
  const rec = takeRecovery();
  if (qs.get('share')) await openShared(qs.get('share'));
  else if (rec && (!qs.get('p') || qs.get('p') === rec.cloudId)) {
    setProject(rec.project, { cloudId: rec.cloudId });
    state.dirty = true; updateSaveState();
    showToast('Picked up where you left off');
    loadSampleAudio();
  }
  else if (qs.get('p') && state.access.signed_in) await openCloudProject(qs.get('p'));
  if (qs.get('builds') === '1') $('buildsBtn').click();
})();

/* New from a template: the templates as big cards, like Add a track. */
function openTemplateCards() {
  let m = $('tplModal');
  if (!m) { m = document.createElement('div'); m.id = 'tplModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  const look = { starter: ['#8AA82C', '124'], trap: ['#A855F7', '140'], amapiano: ['#14B8A6', '113'], boombap: ['#FF9F0A', '90'], house: ['#3B82F6', '124'] };
  m.innerHTML = '<div class="modal at-modal" role="dialog" aria-label="New from a template"><div class="modal-head"><h3>New from a template</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div><div class="at-grid">' +
    Object.keys(TEMPLATES).map(k => { const [c, bpm] = look[k] || ['#00E5FF', '']; return '<button class="at-card tpl" style="--c:' + c + '" data-tpl="' + k + '"><span class="tpl-bpm">' + bpm + '<small>BPM</small></span><b>' + esc(TEMPLATES[k].name) + '</b><small>' + esc(TEMPLATES[k].sub) + '</small></button>'; }).join('') +
    '</div><p class="fx-note">Your current project stays saved in the cloud if you saved it. Unsaved changes will ask first.</p></div>';
  m.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  m.querySelectorAll('[data-tpl]').forEach(b => b.onclick = () => { if (!confirmDiscard()) return; setProject(TEMPLATES[b.dataset.tpl].build()); m.classList.remove('open'); showToast(TEMPLATES[b.dataset.tpl].name + ' is ready'); });
  m.classList.add('open');
}
