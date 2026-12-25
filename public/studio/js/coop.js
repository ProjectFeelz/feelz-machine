/* FM Studio Jam: up to 4 producers in one project at the same time, with voice.
   No chat, nobody types: you make the beat together and talk over it.
   - The project syncs live: every change one producer makes shows up for the others.
   - The host's play and stop drive everyone's transport.
   - Voice is for producers who confirm they are 18 or older. It goes straight between
     the producers' browsers (WebRTC), through our relay when a network blocks the direct
     route, and is never recorded or stored.
   Audio you import syncs once the project is saved to the cloud, because it needs a home. */
'use strict';

const JAM = { ch: null, code: null, me: null, name: '', host: false, members: [], applying: false, sendT: 0, rev: 0, voice: false, mic: null, peers: {}, max: 4 };
let ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };
// Voice goes straight between browsers when it can. When a network blocks that (common on
// mobile data), it goes through our relay. The relay login comes from our server and lasts hours.
let ICE_AT = 0;
async function jamIce() {
  if (Date.now() - ICE_AT < 4 * 3600e3) return ICE;
  try {
    const { data } = await fmDb.auth.getSession();
    const tok = data && data.session && data.session.access_token;
    if (!tok) return ICE;
    const r = await fetch('/.netlify/functions/jam-ice', { method: 'POST', headers: { Authorization: 'Bearer ' + tok } });
    const j = await r.json();
    if (r.ok && Array.isArray(j.iceServers) && j.iceServers.length) { ICE = { iceServers: j.iceServers }; ICE_AT = Date.now(); }
  } catch (e) { console.warn('[jam] relay', e); }
  return ICE;
}

function jamModal() {
  let m = $('jamModal');
  if (!m) { m = document.createElement('div'); m.id = 'jamModal'; m.className = 'modal-backdrop'; m.innerHTML = '<div class="modal jam-modal" role="dialog" aria-label="Jam"></div>'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  return m;
}
function openJam() {
  if (!requireSignIn('jam with other producers')) return;
  // Starting a Jam is Pro. Anyone signed in can join a jam a Pro producer invites them to.
  const m = jamModal(), box = m.querySelector('.modal');
  const inJam = !!JAM.ch;
  box.innerHTML = '<div class="modal-head"><h3>Jam</h3><button class="mini-btn" data-x title="Close" aria-label="Close">&#10005;</button></div>' +
    '<div class="jam-art" aria-hidden="true">' + [0, 1, 2, 3].map(i => '<span class="jam-av' + (JAM.members[i] ? ' on' : '') + '" style="--c:' + ['#00E5FF', '#A855F7', '#8AA82C', '#FF9F0A'][i] + '">' + (JAM.members[i] ? esc((JAM.members[i].name || '?').slice(0, 1).toUpperCase()) : '+') + '</span>').join('') + '</div>' +
    (inJam ?
      '<div class="jam-code" title="Share this code or link with up to 3 producers"><span>Jam code</span><b>' + JAM.code + '</b><button class="action-btn" id="jamCopy">Copy invite link</button></div>' +
      '<div class="jam-list">' + JAM.members.map(p => '<div class="jam-m"><span class="jam-dot" style="background:' + p.color + '"></span><b>' + esc(p.name) + (p.id === JAM.me ? ' (you)' : '') + (p.host ? ' &bull; host' : '') + '</b>' + (p.voice ? '<span class="jam-mic" title="Voice on">&#127908;</span>' : '') + '</div>').join('') + '</div>' +
      '<label class="jam-18"><input type="checkbox" id="jam18" ' + (localStorage.getItem('fm-voice-18') === 'yes' ? 'checked' : '') + '> I am 18 or older (needed for voice)</label>' +
      '<div class="jam-acts"><button class="action-btn ' + (JAM.voice ? 'primary' : '') + '" id="jamVoice" title="Talk to the producers in this jam">' + (JAM.voice ? 'Voice on' : 'Turn voice on') + '</button><button class="action-btn ghost" id="jamLeave">Leave the jam</button></div>'
    :
      '<p class="fx-note">Make a beat with up to 3 other producers at the same time. Everything you change shows up for everyone, and you can talk while you work.</p>' +
      (state.access.pro
        ? '<div class="jam-acts"><button class="action-btn primary" id="jamStart" title="Start a jam with this project">Start a jam with this project</button></div>'
        : '<div class="jam-acts"><button class="action-btn primary" id="jamGoPro" title="Starting a jam is part of Pro">Start a jam (Pro)</button></div><p class="fx-note">Got a code from a Pro producer? Join free below.</p>') +
      '<div class="jam-join"><input id="jamCodeIn" maxlength="6" placeholder="Code" title="The 6 letter code from the host"><button class="action-btn" id="jamJoin">Join</button></div>');
  m.classList.add('open');
  box.querySelector('[data-x]').onclick = () => m.classList.remove('open');
  const q = id => box.querySelector(id);
  if (q('#jamStart')) q('#jamStart').onclick = () => startJam(null);
  if (q('#jamGoPro')) q('#jamGoPro').onclick = () => { m.classList.remove('open'); openUpgrade('jam', 'Starting a jam is part of Pro. Anyone you invite can join free.'); };
  if (q('#jamJoin')) q('#jamJoin').onclick = () => { const c = q('#jamCodeIn').value.trim().toUpperCase(); if (c.length === 6) startJam(c); else showToast('Codes are 6 letters'); };
  if (q('#jamCopy')) q('#jamCopy').onclick = async () => { const link = location.origin + '/studio/?jam=' + JAM.code; try { await navigator.clipboard.writeText(link); showToast('Invite link copied'); } catch (e) { prompt('Copy this link', link); } };
  if (q('#jam18')) q('#jam18').onchange = ev => { try { localStorage.setItem('fm-voice-18', ev.target.checked ? 'yes' : 'no'); } catch (e) {} };
  if (q('#jamVoice')) q('#jamVoice').onclick = () => toggleVoice();
  if (q('#jamLeave')) q('#jamLeave').onclick = () => { leaveJam(); openJam(); };
}

async function startJam(code) {
  if (!fmDb || !session) return;
  const host = !code;
  if (host && !state.access.pro) { openJam(); return; }
  code = code || Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
  JAM.me = session.user.id; JAM.host = host; JAM.code = code;
  const { data: ar } = await fmDb.from('artists').select('artist_name').eq('user_id', JAM.me).maybeSingle();
  JAM.name = (ar && ar.artist_name) || 'Producer';
  const ch = fmDb.channel('fm-jam-' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: JAM.me } } });
  ch.on('presence', { event: 'sync' }, () => onPresence(ch));
  ch.on('broadcast', { event: 'project' }, ({ payload }) => applyRemoteProject(payload));
  ch.on('broadcast', { event: 'transport' }, ({ payload }) => applyRemoteTransport(payload));
  ch.on('broadcast', { event: 'hello' }, () => { if (JAM.host) sendProject(true); jamShareAudio(true); });
  ch.on('broadcast', { event: 'audio' }, ({ payload }) => jamGotAudio(payload));
  ch.on('broadcast', { event: 'rtc' }, ({ payload }) => onSignal(payload));
  ch.subscribe(async status => {
    if (status !== 'SUBSCRIBED') return;
    const count = Object.keys(ch.presenceState()).length;
    if (count >= JAM.max) { showToast('That jam is full: 4 producers is the most'); fmDb.removeChannel(ch); JAM.ch = null; return; }
    if (!host && !state.access.pro) {
      // A free account joins only a jam run by a Pro producer. The host's plan is checked on our server.
      const findHost = () => Object.keys(ch.presenceState()).find(k => (ch.presenceState()[k] || []).some(p => p.host));
      for (let i = 0; i < 20 && !findHost(); i++) await new Promise(r => setTimeout(r, 150));   // presence arrives just after joining
      const hostKey = findHost();
      let ok = false;
      if (hostKey) { const { data } = await fmDb.rpc('fm_studio_jam_host_ok', { p_host: hostKey }); ok = data === true; }
      if (!ok) { showToast(hostKey ? 'That jam needs a Pro host' : 'No jam with that code is running'); fmDb.removeChannel(ch); JAM.ch = null; return; }
    }
    await ch.track({ name: JAM.name, host, voice: false, at: Date.now() });
    if (!host) ch.send({ type: 'broadcast', event: 'hello', payload: {} });
    showToast(host ? 'Jam started. Code ' + code : 'Joined the jam');
    openJam();
  });
  JAM.ch = ch;
}
function leaveJam() {
  Object.values(JAM.peers).forEach(p => { try { p.pc.close(); } catch (e) {} if (p.audio) p.audio.remove(); });
  JAM.peers = {};
  if (JAM.mic) { JAM.mic.getTracks().forEach(t => t.stop()); JAM.mic = null; }
  JAM.voice = false;
  if (JAM.ch) { fmDb.removeChannel(JAM.ch); JAM.ch = null; }
  JAM.members = []; JAM.code = null; JAM.shared = {}; JAM.got = {}; syncJamChip();
}
function onPresence(ch) {
  const st = ch.presenceState(), colors = ['#00E5FF', '#A855F7', '#8AA82C', '#FF9F0A'];
  JAM.members = Object.keys(st).sort().slice(0, JAM.max).map((id, i) => Object.assign({ id, color: colors[i] }, st[id][0] || {}));
  syncJamChip();
  if ($('jamModal') && $('jamModal').classList.contains('open')) openJam();
  if (JAM.voice) JAM.members.forEach(p => { if (p.id !== JAM.me && p.voice && !JAM.peers[p.id] && JAM.me < p.id) callPeer(p.id); });
  Object.keys(JAM.peers).forEach(id => { if (!JAM.members.some(p => p.id === id)) { try { JAM.peers[id].pc.close(); } catch (e) {} if (JAM.peers[id].audio) JAM.peers[id].audio.remove(); delete JAM.peers[id]; } });
}
function syncJamChip() {
  let c = $('jamChip');
  if (!c) { c = document.createElement('button'); c.id = 'jamChip'; c.className = 'jam-chip'; c.title = 'Jam: producers making this beat with you'; c.onclick = openJam; const pub = document.querySelector('.actions-group'); if (pub) pub.prepend(c); }
  c.hidden = !JAM.ch;
  c.innerHTML = '<span>JAM</span>' + JAM.members.map(p => '<i style="--c:' + p.color + '">' + esc((p.name || '?').slice(0, 1).toUpperCase()) + '</i>').join('');
}

/* ---- Project sync: the whole project travels, it is small because audio stays in storage ---- */
function sendProject(now) {
  if (!JAM.ch || JAM.applying) return;
  clearTimeout(JAM.sendT);
  JAM.sendT = setTimeout(() => { JAM.rev++; JAM.ch.send({ type: 'broadcast', event: 'project', payload: { from: JAM.me, rev: JAM.rev, at: Date.now(), data: snapshot() } }); jamShareAudio(); }, now ? 0 : 350);
}

/* ---- Audio in a jam: a take recorded on one computer or phone reaches everyone ----
   New audio (a vocal take, an imported file) is uploaded to the recorder's own folder,
   and the jam gets a private link to it that works for a day. */
async function jamShareAudio(resendAll) {
  if (!JAM.ch || !fmDb || !session) return;
  JAM.shared = JAM.shared || {};
  if (resendAll) { Object.keys(JAM.shared).forEach(id => JAM.ch.send({ type: 'broadcast', event: 'audio', payload: JAM.shared[id] })); return; }
  if (JAM.sharing) { JAM.shareAgain = true; return; }
  JAM.sharing = true;
  try {
    const refs = JSON.stringify(Object.assign({}, project, { samples: null }));
    for (const id of Object.keys(project.samples)) {
      if (JAM.shared[id] || (JAM.got && JAM.got[id]) || refs.indexOf('"' + id + '"') < 0) continue;
      const s = project.samples[id];
      let blob = runtime.blobs[id];
      if (!blob && runtime.buffers[id] && typeof encodeWav24 === 'function') blob = encodeWav24(runtime.buffers[id]);
      if (!blob && !s.path) continue;
      let path = s.path;
      if (!path) {
        if (blob.size > 45 * 1048576) { showToast('That take is too long to share live. Split it into shorter parts.'); JAM.shared[id] = { skip: true }; continue; }
        path = session.user.id + '/jam-' + JAM.code + '/' + id + '.' + extFor(blob.type || s.type || '');
        const { error } = await fmDb.storage.from('fm-studio').upload(path, blob, { upsert: true, contentType: blob.type || 'audio/wav' });
        if (error) { console.warn('[jam] audio upload', error); continue; }
      }
      const { data: su } = await fmDb.storage.from('fm-studio').createSignedUrl(path, 86400);
      if (!su || !su.signedUrl) continue;
      JAM.shared[id] = { from: JAM.me, id, url: su.signedUrl, meta: Object.assign({}, s, { path: null }) };
      JAM.ch.send({ type: 'broadcast', event: 'audio', payload: JAM.shared[id] });
    }
  } finally {
    JAM.sharing = false;
    if (JAM.shareAgain) { JAM.shareAgain = false; setTimeout(() => jamShareAudio(), 200); }
  }
}
async function jamGotAudio(msg) {
  if (!msg || !msg.url || msg.from === JAM.me) return;
  JAM.got = JAM.got || {};
  if (JAM.got[msg.id] || runtime.buffers[msg.id]) { JAM.got[msg.id] = true; return; }
  JAM.got[msg.id] = true;
  try {
    const res = await fetch(msg.url); if (!res.ok) throw new Error(res.status);
    const blob = await res.blob();
    const buf = await decodeToBuffer(await blob.arrayBuffer());
    if (!project.samples[msg.id]) project.samples[msg.id] = msg.meta || { name: 'Jam take' };
    runtime.blobs[msg.id] = blob; runtime.buffers[msg.id] = buf; runtime.peaks[msg.id] = computePeaks(buf);
    renderPlaylist(); renderSamples();
    showToast('New audio from the jam: ' + ((msg.meta && msg.meta.name) || 'take'));
  } catch (e) { JAM.got[msg.id] = false; console.warn('[jam] audio fetch', e); }
}
function applyRemoteProject(msg) {
  if (!msg || !msg.data || msg.from === JAM.me) return;
  JAM.applying = true;
  try {
    const keepCursor = state.cursorBar;
    project = normalizeProject(JSON.parse(msg.data));
    rebuildAllStrips(); renderAll(); syncHeaderFromProject(); renderSamples();
    state.cursorBar = keepCursor;
    if (typeof loadSampleAudio === 'function') loadSampleAudio();
  } finally { JAM.applying = false; }
}
function applyRemoteTransport(t) {
  if (!t || JAM.host) return;
  if (t.playing) { state.cursorBar = t.bar || 0; startTransport(t.mode || 'song'); } else stopTransport();
}
function wireCoop() {
  const md = window.markDirty;
  window.markDirty = function () { md.apply(this, arguments); if (JAM.ch && !JAM.applying) sendProject(false); };
  const st = window.startTransport, sp = window.stopTransport;
  window.startTransport = function (mode) { st.apply(this, arguments); if (JAM.ch && JAM.host) JAM.ch.send({ type: 'broadcast', event: 'transport', payload: { playing: true, mode, bar: state.cursorBar } }); };
  window.stopTransport = function () { sp.apply(this, arguments); if (JAM.ch && JAM.host) JAM.ch.send({ type: 'broadcast', event: 'transport', payload: { playing: false } }); };
  const qs = new URLSearchParams(location.search).get('jam');
  if (qs) setTimeout(() => { if (state.access.signed_in) startJam(qs.toUpperCase().slice(0, 6)); else openJam(); }, 2500);
  const b = $('jamBtn'); if (b) b.addEventListener('click', openJam);
}

/* ---- Voice (18+), browser to browser ---- */
async function toggleVoice() {
  if (JAM.voice) {
    JAM.voice = false; if (JAM.mic) { JAM.mic.getTracks().forEach(t => t.stop()); JAM.mic = null; }
    Object.values(JAM.peers).forEach(p => { try { p.pc.close(); } catch (e) {} if (p.audio) p.audio.remove(); }); JAM.peers = {};
    if (JAM.ch) JAM.ch.track({ name: JAM.name, host: JAM.host, voice: false });
    openJam(); return;
  }
  if (localStorage.getItem('fm-voice-18') !== 'yes') { showToast('Voice is for producers who are 18 or older. Tick the box first.'); return; }
  try { JAM.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { showToast('Microphone access was not allowed'); return; }
  await jamIce();
  JAM.voice = true;
  await JAM.ch.track({ name: JAM.name, host: JAM.host, voice: true });
  JAM.members.forEach(p => { if (p.id !== JAM.me && p.voice && JAM.me < p.id) callPeer(p.id); });
  openJam();
}
function peerFor(id) {
  if (JAM.peers[id]) return JAM.peers[id];
  const pc = new RTCPeerConnection(ICE), p = { pc, audio: null };
  if (JAM.mic) JAM.mic.getTracks().forEach(t => pc.addTrack(t, JAM.mic));
  pc.onicecandidate = ev => { if (ev.candidate) JAM.ch.send({ type: 'broadcast', event: 'rtc', payload: { to: id, from: JAM.me, cand: ev.candidate } }); };
  pc.ontrack = ev => { if (!p.audio) { p.audio = document.createElement('audio'); p.audio.autoplay = true; document.body.appendChild(p.audio); } p.audio.srcObject = ev.streams[0]; };
  JAM.peers[id] = p; return p;
}
async function callPeer(id) {
  const p = peerFor(id);
  const offer = await p.pc.createOffer(); await p.pc.setLocalDescription(offer);
  JAM.ch.send({ type: 'broadcast', event: 'rtc', payload: { to: id, from: JAM.me, desc: p.pc.localDescription } });
}
async function onSignal(m) {
  if (!m || m.to !== JAM.me || !JAM.voice) return;
  if (!JAM.peers[m.from]) await jamIce();
  const p = peerFor(m.from);
  try {
    if (m.desc) {
      await p.pc.setRemoteDescription(m.desc);
      if (m.desc.type === 'offer') { const ans = await p.pc.createAnswer(); await p.pc.setLocalDescription(ans); JAM.ch.send({ type: 'broadcast', event: 'rtc', payload: { to: m.from, from: JAM.me, desc: p.pc.localDescription } }); }
    } else if (m.cand) await p.pc.addIceCandidate(m.cand);
  } catch (e) { console.warn('[jam] voice', e); }
}
