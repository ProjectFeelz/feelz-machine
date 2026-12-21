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
      '<label class="field"><span>What is in it</span><select id="subKind" title="How FM Studio files the sounds"><option value="auto">Let FM Studio sort it (short sounds, loops)</option><option value="One-Shots">One-shots</option><option value="Loops">Loops</option><option value="Stems">Stems (parts of a song)</option><option value="Construction Kit">Construction kit (loops and stems together)</option></select></label>' +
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
  let cover = null, files = [];
  $('subCover').onchange = ev => { cover = ev.target.files[0] || null; if (cover) { const u = URL.createObjectURL(cover); $('subCoverBox').style.backgroundImage = 'url(' + u + ')'; $('subCoverBox').classList.add('has'); } };
  const takeFiles = ev => {
    const all = Array.from(ev.target.files || []);
    files = all.filter(f => /^audio\//.test(f.type) || /\.(wav|mp3|flac|ogg|aif|aiff)$/i.test(f.name)).filter(f => f.size <= SUBMIT_LIMITS.fileMb * 1048576).slice(0, SUBMIT_LIMITS.files);
    $('subCount').textContent = files.length + ' sound' + (files.length === 1 ? '' : 's') + ' ready' + (all.length > files.length ? ' (' + (all.length - files.length) + ' skipped: too big or not audio)' : '');
  };
  $('subFiles').onchange = takeFiles; $('subFolder').onchange = takeFiles;
  $('subSend').onclick = async () => {
    const title = $('subTitle').value.trim();
    if (title.length < 2) { showToast('Give the pack a name'); return; }
    if (!files.length) { showToast('Add some sounds first'); return; }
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
      for (let i = 0; i < files.length; i++) {
        const f = files[i], path = uidv + '/' + pack.id + '/' + String(i + 1).padStart(2, '0') + '-' + f.name.replace(/[^A-Za-z0-9._ -]+/g, '').slice(-60);
        const up = await fmDb.storage.from('fm-studio-community').upload(path, f, { contentType: f.type || 'audio/wav' });
        if (up.error) throw up.error;
        let dur = null; try { dur = (await decodeToBuffer(await f.arrayBuffer())).duration; } catch (e) {}
        const kind = $('subKind').value, rel = (f.webkitRelativePath || '').split('/').slice(1, -1).join(' / ');
        const folder = (rel || (kind === 'auto' ? (dur && dur > 3 ? 'Loops' : 'One-Shots') : kind)).slice(0, 60);
        const ins = await fmDb.from('fm_studio_pack_sounds').insert({ pack_id: pack.id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 80), folder, path, bytes: f.size, duration: dur });
        if (ins.error) throw ins.error;
        $('subFill').style.width = ((i + 1) / files.length * 100) + '%';
      }
      showToast('Sent for review. You will see it here once it is approved.');
      openSubmit();
    } catch (e) { console.error(e); showToast('The upload stopped: ' + (e.message || 'please try again')); $('subSend').disabled = false; }
  };
}

/* ---- Review (admins) ---- */
async function openReview() {
  const m = submitModal(), box = m.querySelector('.modal');
  const { data } = await fmDb.from('fm_studio_packs').select('id,title,description,author_name,cover_path,status,created_at,fm_studio_pack_sounds(id,name,path,folder,duration)').eq('status', 'pending').order('created_at');
  const packs = data || [];
  box.innerHTML = '<div class="modal-head"><h3>Review submissions</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div>' +
    (packs.length ? packs.map(p => '<div class="rv-pack" data-id="' + p.id + '"><div class="rv-top"><span class="pack-cov big" data-cover="' + esc(p.cover_path || '') + '"></span><div><b>' + esc(p.title) + '</b><small>' + esc(p.author_name || 'Producer') + ' \u2022 ' + p.fm_studio_pack_sounds.length + ' sounds</small><p>' + esc(p.description || '') + '</p></div></div>' +
      '<div class="rv-sounds">' + p.fm_studio_pack_sounds.map(s => '<button class="xa" data-play="' + esc(s.path) + '">&#9654; ' + esc(s.name) + '</button>').join('') + '</div>' +
      '<input class="rv-note" placeholder="Note to the producer (shown if not approved)" maxlength="400"><div class="rv-acts"><button class="action-btn primary" data-ok>Approve</button><button class="action-btn ghost" data-no>Not approved</button></div></div>').join('')
      : '<div class="list-empty">Nothing waiting for review.</div>');
  box.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  box.querySelectorAll('[data-cover]').forEach(async el => { if (el.dataset.cover) { const { data: u } = await fmDb.storage.from('fm-studio-community').createSignedUrl(el.dataset.cover, 600); if (u) el.style.backgroundImage = 'url(' + u.signedUrl + ')'; } });
  box.querySelectorAll('[data-play]').forEach(b => b.onclick = async () => { const blob = (await fmDb.storage.from('fm-studio-community').download(b.dataset.play)).data; if (blob) previewBuffer(await decodeToBuffer(await blob.arrayBuffer())); });
  box.querySelectorAll('.rv-pack').forEach(el => {
    const decide = async st => { const note = el.querySelector('.rv-note').value.trim(); const { error } = await fmDb.rpc('fm_studio_review_pack', { p_id: el.dataset.id, p_status: st, p_note: note || null }); if (error) { showToast(error.message); return; } el.remove(); showToast(st === 'approved' ? 'Approved. It is live in Community Packs.' : 'Marked as not approved'); loadCommunityPacks(); };
    el.querySelector('[data-ok]').onclick = () => decide('approved');
    el.querySelector('[data-no]').onclick = () => decide('rejected');
  });
  m.classList.add('open');
}

/* ---- Community packs in the explorer ---- */
async function loadCommunityPacks() {
  if (!fmDb) return;
  try {
    const { data } = await fmDb.from('fm_studio_packs').select('id,title,author_name,cover_path,fm_studio_pack_sounds(id,name,path,folder,duration)').eq('status', 'approved').order('reviewed_at', { ascending: false }).limit(60);
    COMMUNITY.packs = data || [];
    const covers = COMMUNITY.packs.map(p => p.cover_path).filter(Boolean);
    if (covers.length) { const { data: urls } = await fmDb.storage.from('fm-studio-community').createSignedUrls(covers, 3600); (urls || []).forEach(u => { if (u.signedUrl) COMMUNITY.urls[u.path] = u.signedUrl; }); }
  } catch (e) { COMMUNITY.packs = []; }
  COMMUNITY.loaded = true;
  if (typeof renderSamples === 'function') renderSamples();
}
async function communityBlob(s) { const { data, error } = await fmDb.storage.from('fm-studio-community').download(s.path); if (error) throw error; return data; }

