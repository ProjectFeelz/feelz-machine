/* FM Studio community sounds.
   Pro and Premium producers submit their own sound packs, with a cover. Every pack is
   reviewed before it goes public; approved packs appear for everyone under Community
   Packs in the Track Explorer. Admins review from the same screen.
   Also: Plugin Gallery, opened inside the studio. */
'use strict';

const SUBMIT_LIMITS = { files: 60, fileMb: 25 };
const COMMUNITY = { packs: [], loaded: false, urls: {} };

function submitModal() {
  let m = $('submitModal');
  if (!m) { m = document.createElement('div'); m.id = 'submitModal'; m.className = 'modal-backdrop'; m.innerHTML = '<div class="modal sub-modal" role="dialog" aria-label="Submit your sounds"></div>'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  return m;
}
async function openSubmit() {
  if (!requireSignIn('submit your sounds')) return;
  const m = submitModal(), box = m.querySelector('.modal');
  const isPro = state.access.pro, admin = state.access.is_admin;
  const mine = fmDb ? ((await fmDb.from('fm_studio_packs').select('id,title,status,review_note,created_at').eq('user_id', session.user.id).order('created_at', { ascending: false })).data || []) : [];
  box.innerHTML =
    '<div class="modal-head"><h3>Submit your sounds</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div>' +
    '<p class="fx-note">Your pack goes to review. Once it is approved, every producer in FM Studio can use it, with your name and cover on it.</p>' +
    (isPro ? '<div class="sub-form">' +
      '<label class="field"><span>Pack name</span><input id="subTitle" maxlength="60" placeholder="Late Night Keys"></label>' +
      '<label class="field"><span>About it</span><textarea id="subDesc" maxlength="400" rows="2" placeholder="What is in it and what it is good for"></textarea></label>' +
      '<div class="sub-row"><label class="sub-cover" id="subCoverBox"><input type="file" id="subCover" accept="image/png,image/jpeg,image/webp" hidden><span>Add a cover<br><small>Square, 1000 x 1000</small></span></label>' +
      '<div class="sub-drops"><label class="sub-drop"><input type="file" id="subFiles" accept="audio/*" multiple hidden><b>Add sounds</b><small>WAV, MP3, FLAC. Up to ' + SUBMIT_LIMITS.files + ' files, ' + SUBMIT_LIMITS.fileMb + ' MB each.</small><span id="subCount">None chosen</span></label>' +
      '<label class="sub-drop" title="Pick a whole folder: its sub-folders become the pack\'s folders"><input type="file" id="subFolder" webkitdirectory multiple hidden><b>Or add a folder</b><small>Sub-folders (Drums, Loops, Stems) are kept.</small></label></div></div>' +
      '<div class="sub-guide"><b>How your sounds are filed</b><ol><li>Name folders and files clearly: <em>Kicks</em>, <em>Snares</em>, <em>Hats</em>, <em>808</em> for one-shots; <em>Loops</em>, <em>Melodic</em>, <em>STEMS</em> for loops and stems.</li><li>Put the tempo and key in loop and stem names, like <em>Ascension - 144bpm C Minor</em>.</li><li>FM Studio fills in the table below from your names and each sound\'s length. Anything it is not sure of is marked <span class="sub-unsure-tag">Check</span> and must be set before you can send.</li></ol></div>' +
      '<div id="subTable" class="sub-table"></div>' +
      '<label class="sub-rights"><input type="checkbox" id="subRights"> I made these sounds and have the rights to share them. They contain no samples from other people\'s music.</label>' +
      '<button class="action-btn primary" id="subSend">Send for review</button><div class="progress-track" id="subProg" style="display:none"><div class="progress-fill" id="subFill"></div></div></div>'
      : '<div class="tier-card"><span>Submitting sounds to the FM Studio library is part of <b>Pro</b> and <b>Premium</b>.</span><button class="action-btn go-pro" data-pro>See Pro</button></div>') +
    (mine.length ? '<h4 class="sub-h">Your submissions</h4>' + mine.map(p => '<div class="sub-item"><b>' + esc(p.title) + '</b><span class="sub-st ' + p.status + '">' + (p.status === 'pending' ? 'In review' : p.status === 'approved' ? 'Live' : 'Not approved') + '</span>' + (p.review_note ? '<small>' + esc(p.review_note) + '</small>' : '') + '</div>').join('') : '') +
    (admin ? '<button class="action-btn" id="subReview">Review submissions</button>' : '');
  m.classList.add('open');
  box.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  const pro = box.querySelector('[data-pro]'); if (pro) pro.onclick = () => { m.classList.remove('open'); openUpgrade('general'); };
  const rv = $('subReview'); if (rv) rv.onclick = openReview;
  if (!isPro) return;
  let cover = null;
  $('subCover').onchange = ev => { cover = ev.target.files[0] || null; if (cover) { const u = URL.createObjectURL(cover); $('subCoverBox').style.backgroundImage = 'url(' + u + ')'; $('subCoverBox').classList.add('has'); } };
  // Every sound gets a row: type, BPM and key, filled in from its names and length.
  let rows = [];
  const KEYS = ['', 'C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'].flatMap(k => k ? [k + ' Major', k + ' Minor'] : ['']);
  const rowOk = r => r.kind && (r.kind === 'one-shot' || (r.bpm >= 40 && r.bpm <= 250));
  const drawTable = () => {
    const t = $('subTable'); if (!rows.length) { t.innerHTML = ''; return; }
    const bad = rows.filter(r => !rowOk(r)).length, folders = [...new Set(rows.map(r => r.folder))];
    t.innerHTML = '<div class="sub-t-head"><b>' + rows.length + ' sounds</b>' + (bad ? '<span class="sub-unsure-tag">' + bad + ' to check</span>' : '<span class="sub-ok-tag">All set</span>') + '</div>' +
      folders.map(f => '<div class="sub-t-folder"><span title="' + esc(f) + '">' + esc(f || 'Pack') + '</span><select data-all="' + esc(f) + '" title="Set every sound in this folder"><option value="">Set all in folder...</option><option value="one-shot">All one-shots</option><option value="loop">All loops</option><option value="stem">All stems</option></select></div>' +
        rows.map((r, i) => r.folder !== f ? '' : '<div class="sub-t-row' + (rowOk(r) ? '' : ' unsure') + '" data-i="' + i + '"><span class="sub-t-name" title="' + esc(r.file.name) + '">' + esc(r.name) + '<small>' + (r.dur ? r.dur.toFixed(1) + 's' : '') + '</small></span>' +
          '<select data-f="kind"><option value=""' + (r.kind ? '' : ' selected') + '>Check: type?</option><option value="one-shot"' + (r.kind === 'one-shot' ? ' selected' : '') + '>One-shot</option><option value="loop"' + (r.kind === 'loop' ? ' selected' : '') + '>Loop</option><option value="stem"' + (r.kind === 'stem' ? ' selected' : '') + '>Stem</option></select>' +
          '<input data-f="bpm" type="number" min="40" max="250" placeholder="' + (r.kind && r.kind !== 'one-shot' ? 'BPM?' : 'BPM') + '" value="' + (r.bpm || '') + '"' + (r.kind === 'one-shot' ? ' disabled' : '') + ' title="Tempo. Needed for loops and stems.">' +
          '<select data-f="key" title="Key"' + (r.kind === 'one-shot' && !r.key ? '' : '') + '>' + KEYS.map(k => '<option' + (k === r.key ? ' selected' : '') + ' value="' + k + '">' + (k || 'Key') + '</option>').join('') + '</select></div>').join('')).join('');
    t.querySelectorAll('.sub-t-row').forEach(el => {
      const r = rows[+el.dataset.i];
      el.querySelectorAll('[data-f]').forEach(inp => inp.onchange = () => { const v = inp.value; if (inp.dataset.f === 'bpm') r.bpm = +v || 0; else r[inp.dataset.f] = v; drawTable(); });
    });
    t.querySelectorAll('[data-all]').forEach(sel => sel.onchange = () => { if (!sel.value) return; rows.forEach(r => { if (r.folder === sel.dataset.all) r.kind = sel.value; }); drawTable(); });
  };
  const takeFiles = async ev => {
    const all = Array.from(ev.target.files || []);
    const files = all.filter(f => /^audio\//.test(f.type) || /\.(wav|mp3|flac|ogg|aif|aiff)$/i.test(f.name)).filter(f => f.size <= SUBMIT_LIMITS.fileMb * 1048576).slice(0, SUBMIT_LIMITS.files);
    $('subCount').textContent = 'Reading ' + files.length + ' sounds...';
    rows = [];
    for (const f of files) {
      const rel = f.webkitRelativePath || f.name, folder = rel.split('/').slice(1, -1).join(' / ');
      let dur = 0; try { dur = (await decodeToBuffer(await f.arrayBuffer())).duration; } catch (e) {}
      const tags = pathTags(rel);
      rows.push({ file: f, name: f.name.replace(/\.[^.]+$/, '').slice(0, 80), folder, dur, kind: guessKind(rel, dur) || '', bpm: tags.bpm || 0, key: tags.key || '' });
    }
    rows.sort((a, b) => LOCAL_SORT.compare(a.folder + '/' + a.name, b.folder + '/' + b.name));
    $('subCount').textContent = rows.length + ' sound' + (rows.length === 1 ? '' : 's') + ' ready' + (all.length > files.length ? ' (' + (all.length - files.length) + ' skipped: too big or not audio)' : '');
    drawTable();
  };
  $('subFiles').onchange = takeFiles; $('subFolder').onchange = takeFiles;
  $('subSend').onclick = async () => {
    const title = $('subTitle').value.trim();
    if (title.length < 2) { showToast('Give the pack a name'); return; }
    if (!rows.length) { showToast('Add some sounds first'); return; }
    const bad = rows.filter(r => !rowOk(r));
    if (bad.length) { showToast(bad.length + ' sound' + (bad.length > 1 ? 's need' : ' needs') + ' a type' + (bad.some(r => r.kind) ? ' or a BPM' : '') + '. They are marked Check.'); const el = $('subTable').querySelector('.unsure'); if (el) el.scrollIntoView({ block: 'center' }); return; }
    if (!$('subRights').checked) { showToast('Tick the box to confirm the sounds are yours'); return; }
    $('subSend').disabled = true; $('subProg').style.display = 'block';
    try {
      const uidv = session.user.id, packId = crypto.randomUUID();
      const { data: ar } = await fmDb.from('artists').select('artist_name').eq('user_id', uidv).maybeSingle();
      let coverPath = null;
      if (cover) { coverPath = uidv + '/' + packId + '/cover.' + (cover.type.split('/')[1] || 'jpg'); const up = await fmDb.storage.from('fm-studio-community').upload(coverPath, cover, { contentType: cover.type }); if (up.error) throw up.error; }
      const { error } = await fmDb.from('fm_studio_packs').insert({ id: packId, title, description: $('subDesc').value.trim() || null, author_name: (ar && ar.artist_name) || null, cover_path: coverPath, rights_confirmed: true });
      if (error) throw error;
      const pack = { id: packId };
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i], f = r.file, path = uidv + '/' + pack.id + '/' + String(i + 1).padStart(2, '0') + '-' + f.name.replace(/[^A-Za-z0-9._ -]+/g, '').slice(-60);
        const up = await fmDb.storage.from('fm-studio-community').upload(path, f, { contentType: f.type || 'audio/wav' });
        if (up.error) throw up.error;
        const folder = (r.folder || (r.kind === 'one-shot' ? 'One-Shots' : r.kind === 'stem' ? 'Stems' : 'Loops')).slice(0, 60);
        const ins = await fmDb.from('fm_studio_pack_sounds').insert({ pack_id: pack.id, name: r.name, folder, path, bytes: f.size, duration: r.dur || null, kind: r.kind, bpm: r.kind === 'one-shot' ? null : r.bpm, music_key: r.key || null });
        if (ins.error) throw ins.error;
        $('subFill').style.width = ((i + 1) / rows.length * 100) + '%';
      }
      showToast('Sent for review. You will see it here once it is approved.');
      openSubmit();
    } catch (e) { console.error(e); showToast('The upload stopped: ' + (e.message || 'please try again')); $('subSend').disabled = false; }
  };
}

/* ---- Review (admins) ---- */
async function openReview() {
  const m = submitModal(), box = m.querySelector('.modal');
  const { data } = await fmDb.from('fm_studio_packs').select('id,title,description,author_name,cover_path,status,created_at,fm_studio_pack_sounds(id,name,path,folder,duration,kind,bpm,music_key)').eq('status', 'pending').order('created_at');
  const packs = data || [];
  box.innerHTML = '<div class="modal-head"><h3>Review submissions</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div>' +
    (packs.length ? packs.map(p => '<div class="rv-pack" data-id="' + p.id + '"><div class="rv-top"><span class="pack-cov big" data-cover="' + esc(p.cover_path || '') + '"></span><div><b>' + esc(p.title) + '</b><small>' + esc(p.author_name || 'Producer') + ' \u2022 ' + p.fm_studio_pack_sounds.length + ' sounds</small><p>' + esc(p.description || '') + '</p></div></div>' +
      '<div class="rv-sum">' + (() => { const c = { 'one-shot': 0, loop: 0, stem: 0, none: 0 }; p.fm_studio_pack_sounds.forEach(x => { c[x.kind || 'none']++; }); return [['one-shot', 'one-shot'], ['loop', 'loop'], ['stem', 'stem'], ['none', 'without a type']].filter(([k]) => c[k]).map(([k, l]) => '<span class="rv-chip ' + k + '">' + c[k] + ' ' + l + (k !== 'none' && c[k] !== 1 ? 's' : '') + '</span>').join(''); })() + '</div>' +
      '<div class="rv-sounds">' + [...new Set(p.fm_studio_pack_sounds.map(x => x.folder))].sort((a, b) => LOCAL_SORT.compare(a, b)).map(f => '<div class="sub-t-folder"><span>' + esc(f) + '</span></div>' +
        p.fm_studio_pack_sounds.filter(x => x.folder === f).sort((a, b) => LOCAL_SORT.compare(a.name, b.name)).map(x => '<div class="sub-t-row rv-row' + (x.kind ? '' : ' unsure') + '" data-sid="' + x.id + '"><span class="sub-t-name"><button class="rv-play" data-play="' + esc(x.path) + '" title="Play" aria-label="Play">&#9654;</button>' + esc(x.name) + '<small>' + (x.duration ? (+x.duration).toFixed(1) + 's' : '') + '</small></span>' +
          '<select data-f="kind" title="Fix the type if the producer got it wrong"><option value="">Type?</option>' + [['one-shot', 'One-shot'], ['loop', 'Loop'], ['stem', 'Stem']].map(([v, l]) => '<option value="' + v + '"' + (x.kind === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
          '<input data-f="bpm" type="number" min="40" max="250" value="' + (x.bpm || '') + '" placeholder="BPM" title="Tempo">' +
          '<input data-f="music_key" maxlength="12" value="' + esc(x.music_key || '') + '" placeholder="Key" title="Key, like C Minor"></div>').join('')).join('') + '</div>' +
      '<input class="rv-note" placeholder="Note to the producer (shown if not approved)" maxlength="400"><div class="rv-acts"><button class="action-btn primary" data-ok>Approve</button><button class="action-btn ghost" data-no>Not approved</button></div></div>').join('')
      : '<div class="list-empty">Nothing waiting for review.</div>');
  box.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  box.querySelectorAll('[data-cover]').forEach(async el => { if (el.dataset.cover) { const { data: u } = await fmDb.storage.from('fm-studio-community').createSignedUrl(el.dataset.cover, 600); if (u) el.style.backgroundImage = 'url(' + u.signedUrl + ')'; } });
  box.querySelectorAll('.rv-row [data-f]').forEach(inp => inp.onchange = async () => {
    const row = inp.closest('.rv-row'), f = inp.dataset.f, v = f === 'bpm' ? (+inp.value || null) : (inp.value.trim() || null);
    const { error } = await fmDb.from('fm_studio_pack_sounds').update({ [f]: v }).eq('id', row.dataset.sid);
    if (error) { showToast(error.message); return; }
    if (f === 'kind') row.classList.toggle('unsure', !v);
    showToast('Saved');
  });
  box.querySelectorAll('[data-play]').forEach(b => b.onclick = async () => { const blob = (await fmDb.storage.from('fm-studio-community').download(b.dataset.play)).data; if (blob) previewBuffer(await decodeToBuffer(await blob.arrayBuffer())); });
  box.querySelectorAll('.rv-pack').forEach(el => {
    const decide = async st => { const note = el.querySelector('.rv-note').value.trim(); const { error } = await fmDb.rpc('fm_studio_review_pack', { p_id: el.dataset.id, p_status: st, p_note: note || null }); if (error) { showToast(error.message); return; } el.remove(); showToast(st === 'approved' ? 'Approved. It is live in Community Packs.' : 'Marked as not approved'); loadCommunityPacks(); };
    el.querySelector('[data-ok]').onclick = () => decide('approved');
    el.querySelector('[data-no]').onclick = () => decide('rejected');
  });
  m.classList.add('open');
}

/* ---- Community packs in the explorer ----
   A phone on a slow connection, or a sign-in that is still refreshing, can bring the packs back empty.
   So errors are caught, the load tries again, and it reloads once the sign-in is ready. */
let packsWatch = false;
async function loadCommunityPacks(tries = 4) {
  if (!fmDb) return;
  if (!packsWatch) {
    packsWatch = true;
    fmDb.auth.onAuthStateChange(ev => { if ((ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED') && !COMMUNITY.packs.some(p => p.is_official)) loadCommunityPacks(2); });
  }
  let ok = false;
  try {
    const { data, error } = await fmDb.from('fm_studio_packs').select('id,title,author_name,cover_path,is_official,sort,fm_studio_pack_sounds(id,name,path,folder,duration,kind,bpm,music_key)').eq('status', 'approved').order('is_official', { ascending: false }).order('sort', { ascending: true, nullsFirst: false }).order('reviewed_at', { ascending: false }).limit(80);
    if (error) throw error;
    COMMUNITY.packs = data || [];
    // Official Feelz Packs keep their covers with the app (library/feelz-packs), so no signing is needed.
    COMMUNITY.packs.forEach(p => { if (p.cover_path && p.cover_path.startsWith('library/')) COMMUNITY.urls[p.cover_path] = p.cover_path; });
    const covers = COMMUNITY.packs.map(p => p.cover_path).filter(c => c && !c.startsWith('library/'));
    if (covers.length) { const { data: urls } = await fmDb.storage.from('fm-studio-community').createSignedUrls(covers, 3600); (urls || []).forEach(u => { if (u.signedUrl) COMMUNITY.urls[u.path] = u.signedUrl; }); }
    ok = true;
    COMMUNITY.error = null;
  } catch (e) {
    console.warn('[FM Studio] sound packs did not load', e);
    COMMUNITY.error = (e && e.message) || 'did not load';
  }
  const gotOfficial = COMMUNITY.packs.some(p => p.is_official);
  if (!gotOfficial && tries > 1) { setTimeout(() => loadCommunityPacks(tries - 1), 3000); }
  COMMUNITY.loaded = ok || tries <= 1;
  if (typeof renderSamples === 'function') renderSamples();
}
async function communityBlob(s) { const { data, error } = await fmDb.storage.from('fm-studio-community').download(s.path); if (error) throw error; return data; }

