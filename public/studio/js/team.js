/* FM Studio Team projects and credits. Nobody is ever robbed:
   - A share link opens a copy. When it is saved it becomes the opener's own project,
     made by the database, which writes whose beat it started from. That credit can't
     be removed by anyone, and it follows the beat into copies and project files.
   - Team: the owner invites producers with a link. They open the same project in
     their own FM Studio. Their changes save as THEIR version and never touch the
     official project. The owner sees each change as a card (who, colour, what),
     listens to their version, and ticks what goes in. Every accepted change is
     credited to that producer for good, and the owner can undo one person's
     changes later without losing anyone else's.
   - Tracks carry a tag of who added or last changed them; changes you haven't seen
     glow in that producer's colour. Comments sit on tracks.
   - Releasing a song made together puts every credited producer on the release. */
'use strict';

const TEAM = { role: null, projectId: null, ownerId: null, ownerName: '', myName: '', myColor: '#8AA82C', members: [], version: null, base: null,
  pending: [], credits: [], comments: [], origin: null, forkCode: null, preview: null, tab: 'team', poll: 0 };
const TEAM_COLORS = ['#00E5FF', '#A855F7', '#FF9F0A', '#3B82F6', '#14B8A6', '#EF4444', '#FACC15', '#22C55E'];
const tmInitial = n => esc(((n || '?').trim()[0] || '?').toUpperCase());
const tmAv = (name, color, size) => '<span class="tm-av" style="--c:' + (color || '#8AA82C') + ';' + (size ? 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.45) + 'px' : '') + '" title="' + esc(name || '') + '">' + tmInitial(name) + '</span>';
const tmAgo = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
const myId = () => (session && session.user ? session.user.id : null);
async function nameOf(uidv) { try { const { data } = await fmDb.rpc('fm_studio_artist_name', { p_user: uidv }); return data || 'Producer'; } catch (e) { return 'Producer'; } }

function teamReset() {
  Object.assign(TEAM, { role: null, projectId: null, ownerId: null, ownerName: '', members: [], version: null, base: null, pending: [], credits: [], comments: [], origin: null, preview: null });
  syncTeamChip(); originChip();
}

/* ============================================================
   WHAT CHANGED: a version compared with what it started from
============================================================ */
const TM_SETTINGS = [['bpm', 'Tempo'], ['swing', 'Swing'], ['master', 'Master sound'], ['masterChain', 'Master effects'], ['pads', 'Pads'], ['buses', 'Buses'], ['tempoMap', 'Tempo changes']];
const TM_PARTS = [['notes', 'notes'], ['steps', 'pattern'], ['clips', 'arrangement'], ['chain', 'effects'], ['synth', 'sound'], ['instParams', 'sound'], ['instrument', 'sound'], ['sample', 'sound'], ['sound', 'sound'], ['name', 'name'], ['lanes', 'automation']];
const TM_MIX = ['vol', 'pan', 'muted', 'solo', 'sendRev', 'sendDel', 'mono', 'color'];
// Compares what matters: effect slot ids and empty-vs-missing don't count as a change.
const tmJ = v => (v === undefined || v === null || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) ? '' : JSON.stringify(v, (k, x) => k === 'uid' ? undefined : x);
const tmClean = t => { const c = Object.assign({}, t); delete c.by; delete c.edit; delete c.arm; delete c.view; delete c.lanesOpen; delete c.num; return tmJ(c); };
// Both sides go through the same tidy-up the studio does when it opens a project.
const tmNorm = d => normalizeProject(JSON.parse(typeof d === 'string' ? d : JSON.stringify(d)));
function tmTrackParts(a, b) {
  const out = new Set();
  TM_PARTS.forEach(([k, l]) => { if (tmJ(a[k]) !== tmJ(b[k])) out.add(l); });
  if (TM_MIX.some(k => tmJ(a[k]) !== tmJ(b[k]))) out.add('mix');
  return Array.from(out);
}
function teamDiff(base, mine) {
  base = tmNorm(base); mine = tmNorm(mine);
  const ch = [], bt = {}, mt = {};
  (base.tracks || []).forEach(t => { bt[t.id] = t; }); (mine.tracks || []).forEach(t => { mt[t.id] = t; });
  (mine.tracks || []).forEach(t => {
    if (!bt[t.id]) ch.push({ key: 'add:' + t.id, kind: 'add', track: t.id, label: 'Added ' + t.name, color: t.color });
    else if (tmClean(bt[t.id]) !== tmClean(t)) { const parts = tmTrackParts(bt[t.id], t); ch.push({ key: 'edit:' + t.id, kind: 'edit', track: t.id, label: 'Changed ' + t.name + (parts.length ? ': ' + parts.join(', ') : ''), color: t.color }); }
  });
  (base.tracks || []).forEach(t => { if (!mt[t.id]) ch.push({ key: 'del:' + t.id, kind: 'del', track: t.id, label: 'Removed ' + t.name, color: t.color }); });
  TM_SETTINGS.forEach(([k, l]) => { if (tmJ(base[k]) !== tmJ(mine[k])) ch.push({ key: 'set:' + k, kind: 'set', field: k, label: k === 'bpm' ? 'Tempo to ' + mine.bpm + ' BPM' : 'Changed ' + l.toLowerCase() }); });
  return ch;
}
/* Puts the chosen changes from `mine` into `target`. Each touched track is tagged with who did it. */
function teamApply(target, base, mine, keys, who) {
  target = JSON.parse(typeof target === 'string' ? target : JSON.stringify(target));
  base = tmNorm(base); mine = tmNorm(mine);
  const pick = new Set(keys), tag = { id: who.id, name: who.name, color: who.color, at: new Date().toISOString() };
  const before = { tracks: {}, settings: {}, order: (target.tracks || []).map(t => t.id) };
  target.samples = Object.assign({}, mine.samples || {}, target.samples || {});
  teamDiff(base, mine).forEach(c => {
    if (!pick.has(c.key)) return;
    const ti = (target.tracks || []).findIndex(t => t.id === c.track);
    if (c.kind === 'set') { before.settings[c.field] = target[c.field] === undefined ? null : JSON.parse(JSON.stringify(target[c.field])); target[c.field] = JSON.parse(JSON.stringify(mine[c.field])); return; }
    if (c.kind === 'del') { if (ti >= 0) { before.tracks[c.track] = target.tracks[ti]; target.tracks.splice(ti, 1); } return; }
    const t = JSON.parse(JSON.stringify(mine.tracks.find(x => x.id === c.track)));
    t.edit = tag; if (c.kind === 'add') t.by = tag; else if (ti >= 0 && target.tracks[ti].by) t.by = target.tracks[ti].by;
    if (ti >= 0) { before.tracks[c.track] = target.tracks[ti]; target.tracks[ti] = t; return; }
    before.tracks[c.track] = null;
    // New tracks go in after the track they sat under in the producer's version.
    const mi = mine.tracks.findIndex(x => x.id === c.track);
    let at = target.tracks.length;
    for (let k = mi - 1; k >= 0; k--) { const j = target.tracks.findIndex(x => x.id === mine.tracks[k].id); if (j >= 0) { at = j + 1; break; } }
    target.tracks.splice(at, 0, t);
  });
  (target.tracks || []).forEach((t, i) => { t.num = String(i + 1).padStart(2, '0'); });
  return { project: target, before };
}

/* ============================================================
   OWNER AND MEMBER: opening a project
============================================================ */
async function teamLoadFor(id) {
  TEAM.projectId = id;
  const { data: meta } = await fmDb.from('fm_studio_projects').select('user_id,origin_owner_name,origin_title,origin_user_id,lineage,team_code').eq('id', id).maybeSingle();
  if (!meta) return;
  TEAM.ownerId = meta.user_id; TEAM.code = meta.team_code;
  TEAM.origin = meta.origin_owner_name ? { name: meta.origin_owner_name, title: meta.origin_title, user: meta.origin_user_id, lineage: meta.lineage || [] } : null;
  if (TEAM.origin) project.origin = { project_id: (meta.lineage && meta.lineage.length ? meta.lineage[meta.lineage.length - 1].project_id : null), name: meta.origin_owner_name, title: meta.origin_title };
  const { data: mem } = await fmDb.from('fm_studio_team').select('user_id,name,color,status,joined_at').eq('project_id', id).eq('status', 'active');
  TEAM.members = mem || [];
  const { data: cr } = await fmDb.from('fm_studio_credits').select('user_id,name,color,what,created_at').eq('project_id', id).order('created_at');
  TEAM.credits = cr || [];
  if (TEAM.role === 'owner') await teamLoadPending();
  teamLoadComments();
  syncTeamChip(); originChip(); renderPlaylist();
}
async function teamLoadPending() {
  if (!TEAM.projectId || TEAM.role !== 'owner') return;
  const { data } = await fmDb.from('fm_studio_versions').select('id,user_id,author_name,color,base,data,note,status,updated_at').eq('project_id', TEAM.projectId).eq('status', 'sent').order('updated_at');
  const had = TEAM.pending.length; TEAM.pending = data || [];
  if (TEAM.pending.length > had && had >= 0 && TEAM.poll) showToast(TEAM.pending[TEAM.pending.length - 1].author_name + ' sent you changes');
  syncTeamChip();
}
async function teamLoadComments() {
  if (!TEAM.projectId) return;
  const { data } = await fmDb.from('fm_studio_comments').select('id,user_id,name,color,track_id,body,created_at').eq('project_id', TEAM.projectId).order('created_at');
  TEAM.comments = data || []; decorateTeam();
}

async function openAsMember(meta) {
  const me = myId();
  const { data: vs } = await fmDb.from('fm_studio_versions').select('*').eq('project_id', meta.id).eq('user_id', me).order('updated_at', { ascending: false }).limit(1);
  const last = vs && vs[0];
  const open = last && (last.status === 'draft' || last.status === 'sent') ? last : null;
  const data = open ? open.data : meta.data;
  setProject(Object.assign({}, data, { title: meta.title }));
  TEAM.role = 'member'; TEAM.version = open; TEAM.base = JSON.stringify(tmNorm(open && open.base ? open.base : meta.data));
  TEAM.ownerName = await nameOf(meta.user_id);
  const { data: mine } = await fmDb.from('fm_studio_team').select('name,color').eq('project_id', meta.id).eq('user_id', me).maybeSingle();
  TEAM.myName = (mine && mine.name) || 'You'; TEAM.myColor = (mine && mine.color) || '#8AA82C';
  try { history.replaceState(null, '', location.pathname + '?p=' + meta.id); } catch (e) {}
  await teamLoadFor(meta.id);
  loadSampleAudio();
  if (last && !open && (last.status === 'accepted' || last.status === 'partial')) showToast(TEAM.ownerName + ' took your changes into the project' + (last.reply ? ': "' + last.reply + '"' : ''));
  else if (last && last.status === 'declined') showToast(TEAM.ownerName + ' kept the project as it was' + (last.reply ? ': "' + last.reply + '"' : ''));
  else showToast('You are working on ' + TEAM.ownerName + '\'s project. Your changes save as your own version.');
}

/* ---- Member: save my version, send it, get the owner's latest ---- */
async function saveMyVersion(silent, send, note) {
  if (saving.busy) return false;
  saving.busy = true; updateSaveState();
  try {
    await uploadSamples(TEAM.projectId);
    const data = JSON.parse(snapshot()), summary = teamDiff(TEAM.base, data).map(c => c.label);
    const row = { data, summary, updated_at: new Date().toISOString() };
    if (send) { row.status = 'sent'; if (note != null) row.note = note.slice(0, 500); }
    if (TEAM.version) {
      const { data: v, error } = await fmDb.from('fm_studio_versions').update(row).eq('id', TEAM.version.id).select('*').single();
      if (error) throw error; TEAM.version = v;
    } else {
      const { data: v, error } = await fmDb.from('fm_studio_versions').insert(Object.assign(row, { project_id: TEAM.projectId, author_name: TEAM.myName, color: TEAM.myColor, base: JSON.parse(TEAM.base), status: send ? 'sent' : 'draft' })).select('*').single();
      if (error) throw error; TEAM.version = v;
    }
    state.dirty = false; state.lastSaved = new Date();
    if (!silent) showToast(send ? 'Sent to ' + TEAM.ownerName + '. You\'ll see their answer here.' : 'Saved as your version. ' + TEAM.ownerName + '\'s project is unchanged.');
    return true;
  } catch (e) { console.warn('[team] save', e); if (!silent) showToast('Your version did not save. Check your connection.'); return false; }
  finally { saving.busy = false; updateSaveState(); syncTeamChip(); }
}
async function getOwnersLatest() {
  const { data: meta } = await fmDb.from('fm_studio_projects').select('id,title,data').eq('id', TEAM.projectId).single();
  if (!meta) return;
  const mine = JSON.parse(snapshot()), changes = teamDiff(TEAM.base, mine);
  const me = { id: myId(), name: TEAM.myName, color: TEAM.myColor };
  const merged = teamApply(meta.data, TEAM.base, mine, changes.map(c => c.key), me).project;
  commit();
  setProject(Object.assign({}, merged, { title: meta.title }));
  TEAM.base = JSON.stringify(tmNorm(meta.data)); state.dirty = true; updateSaveState();
  loadSampleAudio();
  showToast(changes.length ? 'Got ' + TEAM.ownerName + '\'s latest, with your ' + changes.length + ' change' + (changes.length > 1 ? 's' : '') + ' on top' : 'You have ' + TEAM.ownerName + '\'s latest');
  if (TEAM.version) saveMyVersion(true);
}

/* ---- Owner: invite, review, accept, undo ---- */
async function teamInviteLink() {
  if (TEAM.role !== 'owner') return null;
  if (!TEAM.code) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
    const { error } = await fmDb.from('fm_studio_projects').update({ team_code: code }).eq('id', TEAM.projectId);
    if (error) { showToast('The invite link could not be made'); return null; }
    TEAM.code = code;
  }
  return location.origin + '/studio/?team=' + TEAM.code;
}
async function teamRemove(uidv) {
  const m = TEAM.members.find(x => x.user_id === uidv);
  if (!confirm('Take ' + (m ? m.name : 'this producer') + ' off the project? Their credits stay.')) return;
  await fmDb.from('fm_studio_team').update({ status: 'removed' }).eq('project_id', TEAM.projectId).eq('user_id', uidv);
  TEAM.members = TEAM.members.filter(x => x.user_id !== uidv); renderTeam();
}
async function teamNewInvite() {
  if (!confirm('Make a new invite link? The old link stops working. People already on the team stay.')) return;
  TEAM.code = null; await fmDb.from('fm_studio_projects').update({ team_code: null }).eq('id', TEAM.projectId);
  const link = await teamInviteLink(); if (link) { try { await navigator.clipboard.writeText(link); showToast('New invite link copied'); } catch (e) {} renderTeam(); }
}
function teamPreview(v) {
  if (TEAM.preview) teamPreviewEnd();
  TEAM.preview = { back: snapshot(), name: v.author_name, dirty: state.dirty };
  const keep = { cloudId: state.cloudId, shareCode: state.shareCode };
  setProject(Object.assign({}, v.data, { title: project.title }), keep);
  loadSampleAudio(); closeTeam(); syncTeamChip();
  showToast('Listening to ' + v.author_name + '\'s version. Nothing is changed.');
}
function teamPreviewEnd() {
  if (!TEAM.preview) return;
  const p = TEAM.preview; TEAM.preview = null;
  setProject(JSON.parse(p.back), { cloudId: state.cloudId, shareCode: state.shareCode });
  state.dirty = p.dirty; updateSaveState(); syncTeamChip();
}
async function teamDecide(v, keys, reply) {
  if (TEAM.preview) teamPreviewEnd();
  const changes = teamDiff(v.base, v.data), chosen = changes.filter(c => keys.includes(c.key));
  if (chosen.length) {
    const who = { id: v.user_id, name: v.author_name, color: v.color };
    const res = teamApply(JSON.parse(snapshot()), v.base, v.data, keys, who);
    commit();
    const p = res.project;
    p.teamUndo = (p.teamUndo || []).concat([{ id: v.id, user: v.user_id, name: v.author_name, color: v.color, at: new Date().toISOString(), what: chosen.map(c => c.label), before: res.before }]).slice(-6);
    p.activity = (p.activity || []).concat(chosen.map(c => ({ user: v.user_id, name: v.author_name, color: v.color, what: c.label, at: new Date().toISOString() }))).slice(-60);
    setProject(p, { cloudId: state.cloudId, shareCode: state.shareCode });
    state.dirty = true; loadSampleAudio();
    const ok = await saveToCloud(true);
    if (!ok) { showToast('The project did not save, so nothing was decided yet'); return; }
  }
  const status = !chosen.length ? 'declined' : chosen.length === changes.length ? 'accepted' : 'partial';
  const { error } = await fmDb.rpc('fm_studio_decide_version', { p_id: v.id, p_status: status, p_accepted: chosen.map(c => c.label), p_reply: reply || null });
  if (error) { showToast(error.message); return; }
  showToast(status === 'declined' ? 'Kept the project as it was. ' + v.author_name + ' will see that.' : 'Took ' + chosen.length + ' change' + (chosen.length > 1 ? 's' : '') + ' from ' + v.author_name + '. They are credited.');
  await teamLoadFor(TEAM.projectId); renderTeam();
}
function teamUndoPerson(entryId) {
  const list = project.teamUndo || [], i = list.findIndex(x => x.id === entryId); if (i < 0) return;
  const u = list[i];
  if (!confirm('Undo ' + u.name + '\'s changes from ' + tmAgo(u.at) + '? Everyone else\'s work stays. Their credit stays too.')) return;
  commit();
  Object.keys(u.before.tracks).forEach(tid => {
    const ti = project.tracks.findIndex(t => t.id === tid), old = u.before.tracks[tid];
    if (old === null) { if (ti >= 0) project.tracks.splice(ti, 1); }
    else if (ti >= 0) project.tracks[ti] = normalizeProject({ tracks: [old] }).tracks[0];
    else { const at = Math.min(project.tracks.length, u.before.order.indexOf(tid) >= 0 ? u.before.order.indexOf(tid) : project.tracks.length); project.tracks.splice(at, 0, normalizeProject({ tracks: [old] }).tracks[0]); }
  });
  Object.keys(u.before.settings).forEach(k => { if (u.before.settings[k] === null) delete project[k]; else project[k] = u.before.settings[k]; });
  list.splice(i, 1);
  renumber(); setProject(JSON.parse(snapshot()), { cloudId: state.cloudId, shareCode: state.shareCode }); state.dirty = true; updateSaveState();
  showToast(u.name + '\'s changes are undone. Ctrl+Z brings them back.');
  renderTeam();
}

/* ---- Comments ---- */
async function teamComment(trackId, body) {
  body = (body || '').trim(); if (!body || !TEAM.projectId) return;
  const me = TEAM.role === 'owner' ? { name: TEAM.myName || 'Owner', color: '#8AA82C' } : { name: TEAM.myName, color: TEAM.myColor };
  const { error } = await fmDb.from('fm_studio_comments').insert({ project_id: TEAM.projectId, track_id: trackId || null, body: body.slice(0, 500), name: me.name, color: me.color });
  if (error) { showToast('That comment did not post'); return; }
  await teamLoadComments(); renderTeam();
}

/* ============================================================
   THE TEAM WINDOW (cards, not paragraphs)
============================================================ */
function teamModal() {
  let m = $('teamModal');
  if (!m) { m = document.createElement('div'); m.id = 'teamModal'; m.className = 'modal-backdrop'; m.innerHTML = '<div class="modal tm-modal" role="dialog" aria-label="Team"></div>'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) closeTeam(); }); }
  return m;
}
function closeTeam() { const m = $('teamModal'); if (m) m.classList.remove('open'); }
async function openTeam(tab) {
  if (!requireSignIn('make music with a team')) return;
  if (TEAM.preview) { teamPreviewEnd(); }
  if (!TEAM.role) {
    if (!state.cloudId) { const ok = await saveToCloud(true); if (!ok) { showToast('Save the project first'); return; } }
    TEAM.role = 'owner'; TEAM.myName = await nameOf(myId()); await teamLoadFor(state.cloudId);
  }
  if (tab) TEAM.tab = tab;
  teamModal().classList.add('open'); renderTeam();
  seenNow();
}
function renderTeam() {
  const m = $('teamModal'); if (!m || !m.classList.contains('open')) return;
  const box = m.querySelector('.modal'), owner = TEAM.role === 'owner';
  const tabs = owner ? [['team', 'Team'], ['wait', 'Waiting' + (TEAM.pending.length ? ' <b class="tm-badge">' + TEAM.pending.length + '</b>' : '')], ['chat', 'Comments'], ['credits', 'Credits']]
    : [['team', 'Team'], ['mine', 'My version'], ['chat', 'Comments'], ['credits', 'Credits']];
  if (!tabs.some(t => t[0] === TEAM.tab)) TEAM.tab = 'team';
  const people = [{ user_id: TEAM.ownerId, name: owner ? (TEAM.myName || 'You') : TEAM.ownerName, color: '#8AA82C', owner: true }].concat(TEAM.members);
  let body = '';
  if (TEAM.tab === 'team') {
    body = '<div class="tm-people">' + people.map(p => '<div class="tm-person">' + tmAv(p.name, p.color, 46) + '<b>' + esc(p.name || 'Producer') + (p.user_id === myId() ? ' (you)' : '') + '</b><span>' + (p.owner ? 'Owner' : 'Collaborator') + '</span>' + (owner && !p.owner ? '<button class="mini-btn" data-rm="' + p.user_id + '" title="Take off the project">&#10005;</button>' : '') + '</div>').join('') +
      (owner ? '<button class="tm-person tm-add" data-invite="1">' + '<span class="tm-av tm-plus">+</span><b>Invite a producer</b><span>Copies a link</span></button>' : '') + '</div>' +
      '<div class="tm-how">' + [['&#128101;', 'Same project', 'Each producer opens it in their own FM Studio'], ['&#128190;', 'Their own version', 'Their changes save for them, not into yours'], ['&#9989;', owner ? 'You decide' : TEAM.ownerName + ' decides', 'Tick what goes in, one change at a time'], ['&#127942;', 'Credited for good', 'Accepted changes are credited and go on the release']].map(([i, t, s]) => '<div class="tm-step"><i>' + i + '</i><b>' + t + '</b><span>' + esc(s) + '</span></div>').join('') + '</div>' +
      (owner && TEAM.code ? '<div class="tm-row"><button class="action-btn" data-invite="1">Copy invite link</button><button class="action-btn ghost" data-newinvite="1" title="Stops the old link working">New link</button></div>' : '') +
      (!owner ? '<div class="tm-row"><button class="action-btn" data-latest="1">Get ' + esc(TEAM.ownerName) + '\'s latest</button></div>' : '');
  } else if (TEAM.tab === 'wait') {
    body = TEAM.pending.length ? TEAM.pending.map(v => {
      const ch = teamDiff(v.base, v.data);
      return '<div class="tm-card" style="--c:' + v.color + '" data-v="' + v.id + '"><div class="tm-card-h">' + tmAv(v.author_name, v.color, 38) + '<div><b>' + esc(v.author_name) + '</b><span>' + ch.length + ' change' + (ch.length === 1 ? '' : 's') + ' &bull; ' + tmAgo(v.updated_at) + '</span></div><button class="action-btn" data-listen="' + v.id + '">&#9654; Listen</button></div>' +
        (v.note ? '<div class="tm-note">&ldquo;' + esc(v.note) + '&rdquo;</div>' : '') +
        '<div class="tm-chips">' + (ch.length ? ch.map(c => '<label class="tm-chip k-' + c.kind + '"><input type="checkbox" checked data-key="' + esc(c.key) + '"><i>' + ({ add: '+', edit: '&#9998;', del: '&minus;', set: '&#9881;' })[c.kind] + '</i>' + esc(c.label) + '</label>').join('') : '<span class="tm-none">No changes in this version</span>') + '</div>' +
        '<input class="tm-reply" maxlength="200" placeholder="Say something back (optional)">' +
        '<div class="tm-row"><button class="action-btn primary" data-take="' + v.id + '">Take ticked changes</button><button class="action-btn ghost" data-decline="' + v.id + '">Keep mine as it is</button></div></div>';
    }).join('') : '<div class="tm-empty"><i>&#128236;</i><b>Nothing waiting</b><span>When a producer sends you their version it shows up here.</span></div>';
    const undo = (project.teamUndo || []).slice().reverse();
    if (undo.length) body += '<div class="tm-sub">Taken in</div>' + undo.map(u => '<div class="tm-undo" style="--c:' + u.color + '">' + tmAv(u.name, u.color, 26) + '<span><b>' + esc(u.name) + '</b> ' + esc(u.what.slice(0, 3).join(', ')) + (u.what.length > 3 ? ' +' + (u.what.length - 3) : '') + ' <small>' + tmAgo(u.at) + '</small></span><button class="mini-btn" data-undo="' + u.id + '" title="Undo only this producer\'s changes">Undo</button></div>').join('');
  } else if (TEAM.tab === 'mine') {
    const ch = teamDiff(TEAM.base, JSON.parse(snapshot())), st = TEAM.version ? TEAM.version.status : 'draft';
    const stCard = { draft: ['&#9999;&#65039;', 'Working on it', 'Only you can see these changes'], sent: ['&#9203;', 'Waiting for ' + TEAM.ownerName, 'They can listen and tick what goes in'] }[st] || ['&#9999;&#65039;', 'Working on it', ''];
    body = '<div class="tm-status" style="--c:' + TEAM.myColor + '"><i>' + stCard[0] + '</i><div><b>' + esc(stCard[1]) + '</b><span>' + esc(stCard[2]) + '</span></div></div>' +
      '<div class="tm-chips">' + (ch.length ? ch.map(c => '<span class="tm-chip k-' + c.kind + '"><i>' + ({ add: '+', edit: '&#9998;', del: '&minus;', set: '&#9881;' })[c.kind] + '</i>' + esc(c.label) + '</span>').join('') : '<span class="tm-none">No changes yet. Make some, then send them.</span>') + '</div>' +
      '<input class="tm-reply" id="tmNote" maxlength="300" placeholder="A note for ' + esc(TEAM.ownerName) + ' (optional)" value="' + esc((TEAM.version && TEAM.version.note) || '') + '">' +
      '<div class="tm-row"><button class="action-btn primary" data-send="1"' + (ch.length ? '' : ' disabled') + '>Send to ' + esc(TEAM.ownerName) + '</button><button class="action-btn" data-latest="1">Get their latest</button></div>';
  } else if (TEAM.tab === 'chat') {
    const trs = project.tracks;
    body = '<div class="tm-chat">' + (TEAM.comments.length ? TEAM.comments.map(c => { const t = trs.find(x => x.id === c.track_id); return '<div class="tm-msg">' + tmAv(c.name, c.color, 28) + '<div><b>' + esc(c.name || 'Producer') + '</b>' + (t ? ' <span class="tm-on" style="--c:' + t.color + '">' + esc(t.name) + '</span>' : '') + ' <small>' + tmAgo(c.created_at) + '</small><p>' + esc(c.body) + '</p></div></div>'; }).join('') : '<div class="tm-empty"><i>&#128172;</i><b>No comments yet</b><span>Talk about a track, or the whole beat.</span></div>') + '</div>' +
      '<div class="tm-row"><select id="tmOn" class="cr-select"><option value="">Whole beat</option>' + trs.map(t => '<option value="' + t.id + '"' + (TEAM.commentOn === t.id ? ' selected' : '') + '>' + esc(t.num + ' ' + t.name) + '</option>').join('') + '</select><input class="tm-reply" id="tmMsg" maxlength="500" placeholder="Write a comment"><button class="action-btn primary" data-post="1">Post</button></div>';
  } else if (TEAM.tab === 'credits') {
    const by = {};
    TEAM.credits.forEach(c => { (by[c.user_id] = by[c.user_id] || { name: c.name, color: c.color, what: [] }).what.push(c.what); });
    const lin = TEAM.origin ? TEAM.origin.lineage || [] : [];
    body = '<div class="tm-credits">' +
      lin.map(l => '<div class="tm-credit" style="--c:#8AA82C">' + tmAv(l.name, '#8AA82C', 38) + '<div><b>' + esc(l.name) + '</b><span>Made the beat this started from: ' + esc(l.title || '') + '</span></div></div>').join('') +
      '<div class="tm-credit" style="--c:#8AA82C">' + tmAv(owner ? TEAM.myName : TEAM.ownerName, '#8AA82C', 38) + '<div><b>' + esc(owner ? (TEAM.myName || 'You') : TEAM.ownerName) + '</b><span>Owner of this project</span></div></div>' +
      Object.keys(by).map(k => '<div class="tm-credit" style="--c:' + by[k].color + '">' + tmAv(by[k].name, by[k].color, 38) + '<div><b>' + esc(by[k].name) + '</b><span>' + esc(by[k].what.slice(-4).join(' · ')) + (by[k].what.length > 4 ? ' +' + (by[k].what.length - 4) + ' more' : '') + '</span></div></div>').join('') +
      '</div><div class="tm-lock">&#128274; Credits are kept by Feelz Machine. Nobody can remove them, and they go on the release.</div>';
  }
  box.innerHTML = '<div class="modal-head"><h3>Team</h3><button class="mini-btn" data-x title="Close" aria-label="Close">&#10005;</button></div>' +
    '<div class="tm-tabs">' + tabs.map(([k, l]) => '<button class="tab' + (TEAM.tab === k ? ' active' : '') + '" data-tab="' + k + '">' + l + '</button>').join('') + '</div><div class="tm-body">' + body + '</div>';
  box.onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.x != null) return closeTeam();
    if (d.tab) { TEAM.tab = d.tab; return renderTeam(); }
    if (d.invite) { const link = await teamInviteLink(); if (!link) return; try { await navigator.clipboard.writeText(link); showToast('Invite link copied. Send it to the producers you want on this beat.'); } catch (e) { prompt('Copy this link', link); } return renderTeam(); }
    if (d.newinvite) return teamNewInvite();
    if (d.rm) return teamRemove(d.rm);
    if (d.latest) { closeTeam(); return getOwnersLatest(); }
    if (d.send) { const ok = await saveMyVersion(false, true, $('tmNote') ? $('tmNote').value : null); if (ok) renderTeam(); return; }
    if (d.listen) { const v = TEAM.pending.find(x => x.id === d.listen); if (v) teamPreview(v); return; }
    if (d.take || d.decline) {
      const id = d.take || d.decline, v = TEAM.pending.find(x => x.id === id); if (!v) return;
      const card = b.closest('.tm-card'), keys = d.take ? Array.from(card.querySelectorAll('input[data-key]:checked')).map(i => i.dataset.key) : [];
      b.disabled = true; return teamDecide(v, keys, card.querySelector('.tm-reply').value.trim());
    }
    if (d.undo) return teamUndoPerson(d.undo);
    if (d.post) { TEAM.commentOn = $('tmOn').value; return teamComment($('tmOn').value, $('tmMsg').value); }
  };
}

/* ---- The Team chip in the top bar, the origin credit by the title ---- */
function syncTeamChip() {
  let c = $('teamChip');
  if (!c) { c = document.createElement('button'); c.id = 'teamChip'; c.className = 'tm-chipbar'; c.onclick = () => TEAM.preview ? teamPreviewEnd() : openTeam(); const g = document.querySelector('.actions-group'); if (g) g.prepend(c); }
  const show = TEAM.role && (TEAM.members.length || TEAM.role === 'member' || TEAM.pending.length || TEAM.preview);
  c.hidden = !show; if (!show) return;
  if (TEAM.preview) { c.className = 'tm-chipbar preview'; c.innerHTML = '&#9654; Listening to ' + esc(TEAM.preview.name) + ' &bull; <b>Back to mine</b>'; c.title = 'Go back to your project'; return; }
  c.className = 'tm-chipbar';
  const ppl = [{ name: TEAM.role === 'owner' ? TEAM.myName : TEAM.ownerName, color: '#8AA82C' }].concat(TEAM.members.map(m => ({ name: m.name, color: m.color })));
  c.title = TEAM.role === 'member' ? 'You are working on ' + TEAM.ownerName + '\'s project. Your changes are your own version until they take them.' : 'Your team';
  c.innerHTML = '<span>' + (TEAM.role === 'member' ? 'MY VERSION' : 'TEAM') + '</span>' + ppl.slice(0, 5).map(p => tmAv(p.name, p.color, 20)).join('') + (TEAM.pending.length ? '<b class="tm-badge">' + TEAM.pending.length + '</b>' : '');
}
function originChip() {
  let c = $('originChip');
  const host = $('projTitle'); if (!host) return;
  if (!c) { c = document.createElement('button'); c.id = 'originChip'; c.className = 'tm-origin'; c.onclick = () => openTeam('credits'); host.insertAdjacentElement('afterend', c); }
  const o = TEAM.origin || (TEAM.forkCode && TEAM.forkFrom ? { name: TEAM.forkFrom.name, title: TEAM.forkFrom.title } : null);
  c.hidden = !o; if (!o) return;
  c.innerHTML = '&#127793; from <b>' + esc(o.name) + '</b>'; c.title = 'This beat started from ' + o.name + '\'s project "' + (o.title || '') + '". That credit stays on it.';
}

/* ---- Who did what, on the tracks ---- */
const seenKey = () => 'fm-team-seen-' + TEAM.projectId;
function seenAt() { try { return +localStorage.getItem(seenKey()) || 0; } catch (e) { return 0; } }
function seenNow() { if (!TEAM.projectId) return; try { localStorage.setItem(seenKey(), String(Date.now())); } catch (e) {} setTimeout(decorateTeam, 0); }
function decorateTeam() {
  if (!TEAM.role && !project.tracks.some(t => t.by || t.edit)) return;
  const seen = seenAt(), me = myId();
  project.tracks.forEach(tr => {
    const row = document.querySelector('.track-row[data-id="' + tr.id + '"]'); if (!row) return;
    const nm = row.querySelector('.th-name'); if (!nm || nm.querySelector('.tm-tag')) return;
    const who = tr.edit || tr.by;
    if (who) {
      nm.insertAdjacentHTML('beforeend', '<i class="tm-tag" style="--c:' + who.color + '" title="' + esc((tr.by && tr.by !== tr.edit ? 'Added by ' + tr.by.name + '. ' : '') + (tr.edit ? (tr.by && tr.by.at === tr.edit.at ? 'Added' : 'Changed') + ' by ' + tr.edit.name + ', ' + tmAgo(tr.edit.at) : '')) + '">' + tmInitial(who.name) + '</i>');
      if (TEAM.projectId && tr.edit && tr.edit.id !== me && new Date(tr.edit.at) > seen) { row.classList.add('tm-new'); row.style.setProperty('--tm-c', tr.edit.color); }
    }
    const n = TEAM.comments.filter(c => c.track_id === tr.id).length;
    if (n) { const b = document.createElement('button'); b.className = 'tm-cm'; b.title = n + ' comment' + (n > 1 ? 's' : ''); b.innerHTML = '&#128172;' + n; b.onclick = ev => { ev.stopPropagation(); TEAM.commentOn = tr.id; openTeam('chat'); }; nm.appendChild(b); }
  });
}

/* ---- Releasing a song made together: everyone credited goes on it ---- */
async function teamReleaseCredits() {
  const ids = new Set();
  TEAM.credits.forEach(c => ids.add(c.user_id));
  if (TEAM.origin) (TEAM.origin.lineage || []).forEach(l => l.user_id && ids.add(l.user_id));
  if (TEAM.role === 'owner') ids.delete(myId());
  if (!ids.size) return [];
  const { data } = await fmDb.from('artists').select('id,artist_name,profile_image_url,user_id').in('user_id', Array.from(ids));
  const roleOf = u => TEAM.credits.some(c => c.user_id === u) ? 'co_producer' : 'producer';
  return (data || []).map(a => ({ artist_id: a.id, artist_name: a.artist_name, profile_image_url: a.profile_image_url, role: roleOf(a.user_id), split_percent: 0, message: 'Made together in FM Studio', locked: true }));
}

/* ============================================================
   WIRING: wraps around saving, opening and sharing
============================================================ */
function wireTeam() {
  const btn = document.createElement('button');
  btn.className = 'action-btn hide-sm'; btn.id = 'teamBtn'; btn.textContent = 'Team';
  btn.title = 'Invite producers to this beat. They send you their changes, you choose what goes in, everyone is credited.';
  btn.onclick = () => openTeam();
  const jb = $('jamBtn'); if (jb) jb.insertAdjacentElement('beforebegin', btn);
  const fm = $('fileMenu'); if (fm) fm.addEventListener('click', ev => { const b = ev.target.closest('[data-f="team"]'); if (b) { fm.classList.remove('open'); openTeam(); } });

  const save = window.saveToCloud;
  window.saveToCloud = async function (silent) {
    if (TEAM.preview) { if (!silent) showToast('You are listening to ' + TEAM.preview.name + '\'s version. Go back to yours to save.'); return false; }
    if (TEAM.role === 'member') return saveMyVersion(silent);
    if (TEAM.forkCode && !state.cloudId) {
      if (!requireSignIn('save your own version')) return false;
      const { data, error } = await fmDb.rpc('fm_studio_fork_shared', { p_code: TEAM.forkCode });
      if (error || !data) { if (!silent) showToast('Your version could not be made. Try again.'); return false; }
      state.cloudId = data; TEAM.forkCode = null;
      // Its sounds get copied into your own storage, so the beat stays yours even if the original goes.
      const me = myId(); Object.keys(project.samples).forEach(id => { const s = project.samples[id]; if (s.path && s.path.indexOf(me + '/') !== 0 && runtime.blobs[id]) s.path = null; });
      project.title = (project.title || '').replace(/ \(shared\)$/, '') + ' (my version)'; if ($('projTitle')) $('projTitle').value = project.title;
      try { history.replaceState(null, '', location.pathname + '?p=' + data); } catch (e) {}
      const ok = await save.apply(this, arguments);
      TEAM.role = 'owner'; TEAM.myName = await nameOf(me); teamLoadFor(data);
      return ok;
    }
    const isNew = !state.cloudId;
    const ok = await save.apply(this, arguments);
    // A copy or an opened project file keeps the credit of the beat it came from.
    if (ok && isNew && project.origin && project.origin.project_id) { await fmDb.rpc('fm_studio_credit_origin', { p_project: state.cloudId, p_source: project.origin.project_id }); TEAM.role = 'owner'; teamLoadFor(state.cloudId); }
    return ok;
  };
  const sc = window.saveCopy;
  window.saveCopy = async function () {
    if (TEAM.role === 'member') { showToast('This is ' + TEAM.ownerName + '\'s project. Send them your version from Team.'); return; }
    const from = state.cloudId;
    if (from && !project.origin) project.origin = { project_id: from, own: true };
    const r = await sc.apply(this, arguments);
    if (project.origin && project.origin.own) delete project.origin;
    return r;
  };
  const oc = window.openCloudProject;
  window.openCloudProject = async function (id) {
    if (TEAM.preview) teamPreviewEnd();
    teamReset();
    const { data } = await fmDb.from('fm_studio_projects').select('id,user_id,title,data').eq('id', id).maybeSingle();
    if (data && data.user_id !== myId()) return openAsMember(data);
    const r = await oc.apply(this, arguments);
    if (data) { TEAM.role = 'owner'; TEAM.myName = await nameOf(myId()); await teamLoadFor(id); }
    return r;
  };
  const os = window.openShared;
  window.openShared = async function (code) {
    teamReset();
    const ok = await os.apply(this, arguments);
    if (ok) {
      TEAM.forkCode = code;
      try { const { data } = await fmDb.from('fm_studio_projects').select('id,user_id,title,lineage').eq('share_code', code).maybeSingle(); if (data) { TEAM.forkFrom = { name: await nameOf(data.user_id), title: data.title }; project.origin = { project_id: data.id, name: TEAM.forkFrom.name, title: data.title }; } } catch (e) {}
      originChip();
    }
    return ok;
  };
  const np = window.newProject;
  window.newProject = function () { const before = project; const r = np.apply(this, arguments); if (project !== before) { teamReset(); TEAM.forkCode = null; } return r; };
  const sp = window.shareProject;
  window.shareProject = function () { if (TEAM.role === 'member') { showToast('Only ' + TEAM.ownerName + ' can share this project'); return; } return sp.apply(this, arguments); };
  const rel = window.releaseOnFeelzMachine;
  window.releaseOnFeelzMachine = function () { if (TEAM.role === 'member') { showToast('Only ' + TEAM.ownerName + ' releases this song. You will be credited on it.'); return; } return rel.apply(this, arguments); };
  const put = window.idbPut;
  window.idbPut = async function (value) { try { value.credits = await teamReleaseCredits(); } catch (e) { value.credits = []; } return put.call(this, value); };
  const rp = window.renderPlaylist;
  window.renderPlaylist = function () { const r = rp.apply(this, arguments); decorateTeam(); return r; };
  document.addEventListener('pointerdown', ev => { const row = ev.target.closest && ev.target.closest('.track-row.tm-new'); if (row) { row.classList.remove('tm-new'); } });

  const qs = new URLSearchParams(location.search).get('team');
  if (qs) setTimeout(async () => {
    if (!state.access.signed_in) { requireSignIn('join this beat'); return; }
    const { data, error } = await fmDb.rpc('fm_studio_join_team', { p_code: qs.slice(0, 20) });
    if (error || !data) { showToast((error && error.message) || 'That invite is not working any more'); return; }
    window.openCloudProject(data);
  }, 2600);
  TEAM.poll = setInterval(() => { if (TEAM.role === 'owner' && !document.hidden) teamLoadPending(); }, 60000);
}
