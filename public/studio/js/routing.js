/* FM Studio routing: buses, send channels, sidechain ducking and mixer presets.
   - A bus groups channels (backing choir, ad-libs, drums) so they share one set of effects.
   - A send channel (teal) is an effect you feed a little of many channels into, like a
     shared reverb or delay. Link a channel to it with + Send.
   - Duck makes a channel dip every time another one plays (the 808 under the kick).
   - Save one channel's state as a preset, or the whole mixer. */
'use strict';

const BUS_COLOR = '#A855F7', SEND_COLOR = '#14B8A6';
function busesOf(type) { return (project.buses || []).filter(b => !type || b.type === type); }

function addBus(type) {
  const name = prompt(type === 'send' ? 'Name this send channel (for example Vocal Reverb)' : 'Name this bus (for example Backing Choir)');
  if (!name || !name.trim()) return;
  commit();
  project.buses = project.buses || [];
  const b = newTrack({ id: uid(type === 'send' ? 's' : 'b'), name: name.trim().slice(0, 24), type, group: 'Mix', color: type === 'send' ? SEND_COLOR : BUS_COLOR, sound: null, vol: type === 'send' ? 0.8 : 0.9, sendRev: 0, sendDel: 0, clips: [] });
  b.num = type === 'send' ? 'S' + (busesOf('send').length + 1) : 'B' + (busesOf('bus').length + 1);
  project.buses.push(b);
  if (live) buildStrip(live.e, b);
  renderMixer();
  showToast(type === 'send' ? name + ' is ready. On any channel, press + Send to feed it.' : name + ' is ready. Set a channel\'s Out to ' + name + ' to group it.');
}
function removeBus(b) {
  if (!confirm('Remove ' + b.name + '? Channels going into it go back to the master.')) return;
  commit();
  project.tracks.concat(project.buses).forEach(t => { if (t.out === b.id) t.out = null; if (t.sends) delete t.sends[b.id]; });
  project.buses = project.buses.filter(x => x !== b);
  if (live && live.e.strips[b.id]) { disposeStrip(live.e.strips[b.id]); delete live.e.strips[b.id]; }
  rebuildAllStrips(); renderMixer();
}
function setOut(tr, busId) { commit(); tr.out = busId || null; refreshStrip(tr); renderMixer(); renderPlaylist(); }
function linkSend(tr, sendId) { commit(); tr.sends = tr.sends || {}; tr.sends[sendId] = 0.35; refreshStrip(tr); renderMixer(); }
function unlinkSend(tr, sendId) { commit(); delete tr.sends[sendId]; refreshStrip(tr); renderMixer(); }
function setSendAmount(tr, sendId, v) { tr.sends[sendId] = v; markDirty(); if (live) { const s = live.e.strips[tr.id]; if (s && s.sendGains && s.sendGains[sendId]) s.sendGains[sendId].gain.setTargetAtTime(v, live.ctx.currentTime, 0.02); } }

/* The routing part of a channel strip: Out, Sends and Duck. */
function routingHtml(tr) {
  if (tr.type === 'send') return '<div class="rt"><span class="rt-tag send">SEND</span></div>';
  const outs = busesOf('bus').filter(b => b !== tr);
  const sends = busesOf('send');
  const linked = Object.keys(tr.sends || {}).map(id => sends.find(s => s.id === id)).filter(Boolean);
  return '<div class="rt">' +
    (tr.type === 'bus' ? '<span class="rt-tag bus">BUS</span>' : '') +
    '<label class="rt-row" title="Where this channel goes: the master, or a bus that groups it with others"><span>Out</span><select data-rt="out"><option value="">Master</option>' + outs.map(b => '<option value="' + b.id + '"' + (tr.out === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') + '<option value="__new">+ New bus</option></select></label>' +
    '<div class="rt-sends" data-rt-sends="' + tr.id + '"></div>' +
    '<button class="mx2-add" data-rt="send" title="Feed some of this channel into a send channel (a shared reverb or delay)">+ Send</button>' +
    (tr.type !== 'bus' ? '<label class="rt-row" title="Duck: dip this channel every time another one plays, like an 808 under the kick"><span>Duck</span><select data-rt="duck"><option value="">Off</option>' + project.tracks.filter(t => t !== tr && t.type !== 'audio').map(t => '<option value="' + t.id + '"' + (tr.duck && tr.duck.from === t.id ? ' selected' : '') + '>Under ' + esc(t.name) + '</option>').join('') + '</select></label>' : '') +
  '</div>';
}
function wireRoutingStrip(d, tr) {
  const out = d.querySelector('[data-rt="out"]');
  if (out) out.addEventListener('change', ev => { if (ev.target.value === '__new') { addBus('bus'); const nb = busesOf('bus').slice(-1)[0]; if (nb) setOut(tr, nb.id); } else setOut(tr, ev.target.value); });
  const sb = d.querySelector('[data-rt="send"]');
  if (sb) sb.addEventListener('click', ev => {
    const sends = busesOf('send').filter(s => !(tr.sends && tr.sends[s.id] != null));
    const items = sends.map(s => ({ label: 'Send to ' + s.name, run: () => linkSend(tr, s.id) }));
    items.push({ sep: !!items.length }, { label: '+ New send channel', run: () => { addBus('send'); const ns = busesOf('send').slice(-1)[0]; if (ns) linkSend(tr, ns.id); } });
    openCtxMenu(ev.clientX, ev.clientY, items.filter(x => x.sep !== false));
  });
  const box = d.querySelector('[data-rt-sends]');
  if (box) Object.keys(tr.sends || {}).forEach(sid => {
    const snd = (project.buses || []).find(b => b.id === sid); if (!snd) return;
    const w = document.createElement('div'); w.className = 'rt-send'; w.style.setProperty('--trk-color', SEND_COLOR);
    w.appendChild(miniKnob({ value: tr.sends[sid], min: 0, max: 1, def: 0.35, title: 'How much goes to ' + snd.name, onStart: commit, onInput: v => setSendAmount(tr, sid, v) }));
    w.insertAdjacentHTML('beforeend', '<span title="' + esc(snd.name) + '">' + esc(snd.name) + '</span><button class="mx2-x" title="Stop sending to ' + esc(snd.name) + '" aria-label="Remove send">&#10005;</button>');
    w.querySelector('.mx2-x').onclick = () => unlinkSend(tr, sid);
    box.appendChild(w);
  });
  const dk = d.querySelector('[data-rt="duck"]');
  if (dk) dk.addEventListener('change', ev => { commit(); tr.duck = ev.target.value ? { from: ev.target.value, amount: (tr.duck && tr.duck.amount) || 0.6, release: 0.18 } : null; renderMixer(); showToast(tr.duck ? tr.name + ' now dips under ' + trackById(tr.duck.from).name : 'Duck off'); });
}

/* Track header pills: where the track goes (Out) and what it feeds (Sends).
   Both open one menu listing every bus and send channel to link to. */
function routePillHtml(tr) {
  const b = tr.out && busesOf('bus').find(x => x.id === tr.out);
  return '<button class="route-pill out' + (b ? ' on' : '') + '" data-act="route" title="Send this track to a bus or a send channel">' +
    '<span>OUT</span>' + esc(b ? b.name : 'Master') + '</button>';
}
function sendPillHtml(tr) {
  const n = Object.keys(tr.sends || {}).filter(id => busesOf('send').some(s => s.id === id)).length;
  return '<button class="route-pill sends' + (n ? ' on' : '') + '" data-act="route" title="Link this track to buses and send channels">' +
    (n ? 'SENDS ' + n : '+ SEND') + '</button>';
}
function openRouteMenu(tr, anchor) {
  const r = anchor.getBoundingClientRect();
  const tick = on => on ? '\u2713  ' : '\u00a0\u00a0\u00a0 ';
  const items = [{ label: 'OUT: where this track goes', cls: 'rt-head', run: () => {} },
    { label: tick(!tr.out) + 'Master', run: () => setOut(tr, null) }];
  busesOf('bus').filter(b => b !== tr).forEach(b => items.push({ label: tick(tr.out === b.id) + b.name, run: () => setOut(tr, b.id) }));
  items.push({ label: '+ New bus', run: () => { addBus('bus'); const nb = busesOf('bus').slice(-1)[0]; if (nb) setOut(tr, nb.id); } });
  items.push({ sep: true }, { label: 'SENDS: shared reverb, delay', cls: 'rt-head', run: () => {} });
  busesOf('send').forEach(s => { const on = tr.sends && tr.sends[s.id] != null;
    items.push({ label: tick(on) + s.name, title: on ? 'Stop sending to ' + s.name : 'Send to ' + s.name, run: () => { on ? unlinkSend(tr, s.id) : linkSend(tr, s.id); renderPlaylist(); } }); });
  items.push({ label: '+ New send channel', run: () => { addBus('send'); const ns = busesOf('send').slice(-1)[0]; if (ns) { linkSend(tr, ns.id); renderPlaylist(); } } });
  items.push({ sep: true }, { label: 'Set send amounts in the Mixer', run: () => toggleMixer() });
  const m = openCtxMenu(r.left, r.bottom + 4, items);
  m.classList.add('route-menu');
}

/* ---------- Mixer presets ---------- */
const channelState = tr => ({ vol: tr.vol, pan: tr.pan, sendRev: tr.sendRev, sendDel: tr.sendDel, fx: tr.fx, chain: JSON.parse(JSON.stringify(tr.chain)) });
async function saveChannelPreset(tr) {
  if (!requireSignIn('save mixer presets')) return;
  const name = prompt('Name this channel preset (for example Lead Vocal)', tr.name); if (!name) return;
  if (await saveUserPreset('mixer-channel', name.trim().slice(0, 40), channelState(tr), false)) showToast('Channel preset saved');
}
async function saveMixerPreset() {
  if (!requireSignIn('save mixer presets')) return;
  const name = prompt('Name this whole mixer (for example Vocal Session)'); if (!name) return;
  const data = { tracks: project.tracks.map(t => Object.assign({ name: t.name, out: t.out || null, sends: t.sends || {} }, channelState(t))), buses: JSON.parse(JSON.stringify(project.buses || [])), master: Object.assign({}, project.master), masterFx: Object.assign({}, project.masterFx) };
  if (await saveUserPreset('mixer-full', name.trim().slice(0, 40), data, false)) showToast('Mixer preset saved');
}
function applyChannelState(tr, st) {
  Object.assign(tr, { vol: st.vol, pan: st.pan, sendRev: st.sendRev, sendDel: st.sendDel, fx: st.fx, chain: JSON.parse(JSON.stringify(st.chain || [])).map(i => Object.assign(i, { uid: uid('f') })) });
}
async function openMixerPresets(anchor) {
  const [ch, full] = await Promise.all([fetchUserPresets('mixer-channel'), fetchUserPresets('mixer-full')]);
  const sel = mixer.sel && trackById(mixer.sel);
  const items = [
    { label: 'Save ' + (sel ? sel.name : 'channel') + ' as a channel preset', run: () => sel ? saveChannelPreset(sel) : showToast('Click a channel strip first') },
    { label: 'Save the whole mixer', run: saveMixerPreset }
  ];
  if ((ch || []).length) { items.push({ sep: true }); ch.forEach(p => items.push({ label: 'Channel: ' + p.name, run: () => { if (!sel) { showToast('Click the channel to apply it to first'); return; } commit(); applyChannelState(sel, p.params); refreshStrip(sel); renderAll(); showToast(p.name + ' on ' + sel.name); } })); }
  if ((full || []).length) { items.push({ sep: true }); full.forEach(p => items.push({ label: 'Mixer: ' + p.name, run: () => {
    commit(); const d = p.params;
    project.buses = JSON.parse(JSON.stringify(d.buses || []));
    d.tracks.forEach((st, i) => { const t = project.tracks.find(x => x.name === st.name) || project.tracks[i]; if (!t) return; applyChannelState(t, st); t.out = st.out; t.sends = st.sends || {}; });
    Object.assign(project.master, d.master || {}); project.masterFx = Object.assign({}, d.masterFx || {});
    rebuildAllStrips(); renderAll(); syncHeaderFromProject(); showToast('Mixer: ' + p.name);
  } })); }
  const r = anchor.getBoundingClientRect();
  openCtxMenu(r.left, r.bottom + 4, items).classList.add('scroll');
}

function wireRouting() {
  const head = document.querySelector('#mixerPanel .fp-head .ctl');
  head.insertAdjacentHTML('afterbegin', '<button class="action-btn" id="mxAddBus" title="A bus groups channels so they share one set of effects">+ Bus</button>' +
    '<button class="action-btn send" id="mxAddSend" title="A send channel is a shared effect, like one reverb for all your vocals">+ Send</button>' +
    '<button class="action-btn" id="mxPresets" title="Save or load a channel or the whole mixer">Presets &#9662;</button>');
  $('mxAddBus').onclick = () => addBus('bus');
  $('mxAddSend').onclick = () => addBus('send');
  $('mxPresets').onclick = ev => openMixerPresets(ev.currentTarget);
}

/* Every control says what it is on hover. Controls without their own text get one from their label. */
function wireTooltips() {
  const fill = root => root.querySelectorAll && root.querySelectorAll('button:not([title]), select:not([title]), input:not([title]), [role="button"]:not([title])').forEach(el => {
    const t = el.getAttribute('aria-label') || (el.placeholder) || (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (t && t.length < 80) el.title = t;
  });
  fill(document);
  let pending = false;
  new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; fill(document); }); }).observe(document.body, { childList: true, subtree: true });
}
