/* FM Studio Jam: everyone sees what the host sees.
   - When the host opens the Mixer, the Piano Roll, Pads or any panel at the bottom, or makes it
     taller or shorter, or resizes the deck or the Track Explorer, the same happens for everyone
     in the jam. Sizes travel as a share of the screen, so a laptop and a big monitor match.
   - Anyone can switch "Follow the host's screen" off in the Jam window and move around freely.
   - Joining a jam: nothing you had open is sent until the host's project has arrived, so the
     jam always starts on the host's project.
   Wraps coop.js and daw3.js from the outside (fmDb.channel, sendProject, applyRemoteProject, openJam). */
'use strict';

const JV = { synced: false, follow: true, last: '', t: 0, poll: 0, applying: false, holdT: [] };
try { JV.follow = localStorage.getItem('fm-jam-follow') !== 'no'; } catch (e) {}

function jvRootPx(name) { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)); return isFinite(v) ? v : 0; }
function jvView() {
  const cur = typeof currentDock === 'function' ? currentDock() : null, H = window.innerHeight || 1, W = window.innerWidth || 1;
  const dockEl = cur && $(cur.el), deck = document.querySelector('.bottom-deck'), side = document.querySelector('.sidebar');
  return {
    dock: cur ? cur.id : null,
    roll: cur && cur.id === 'roll' ? (state.pianoTrack || null) : null,
    dockH: dockEl ? +(dockEl.getBoundingClientRect().height / H).toFixed(3) : null,
    deckH: deck ? +(deck.getBoundingClientRect().height / H).toFixed(3) : null,
    sideW: side ? +(side.getBoundingClientRect().width / W).toFixed(3) : null
  };
}
function jvSend(force) {
  if (!JAM.ch || !JAM.host || document.body.classList.contains('resizing') && !force) return;
  const v = jvView(), sig = JSON.stringify(v);
  if (!force && sig === JV.last) return;
  JV.last = sig;
  JAM.ch.send({ type: 'broadcast', event: 'view', payload: Object.assign({ from: JAM.me }, v) });
}
function jvApply(v) {
  if (!v || JAM.host || !JV.follow || v.from === JAM.me) return;
  if (document.body.classList.contains('resizing') || isMobile()) return;
  JV.applying = true;
  try {
    const H = window.innerHeight, W = window.innerWidth;
    if (v.deckH) setLayoutVar('--deck-h', clamp(Math.round(v.deckH * H), 120, Math.round(H * 0.6)));
    if (v.sideW) setLayoutVar('--side-w', clamp(Math.round(v.sideW * W), 180, 520));
    if (v.dockH) setLayoutVar('--dock-h', clamp(Math.round(v.dockH * H), 180, H - 140));
    const cur = currentDock(), want = v.dock;
    // the Piano Roll needs an instrument: never make one here just to follow
    if (want === 'roll' && !((v.roll && trackById(v.roll)) || synthTracks().length)) return;
    if (!want) { if (cur) closeDock(); }
    else if (!cur || cur.id !== want || (want === 'roll' && v.roll && state.pianoTrack !== v.roll)) showDock(want, want === 'roll' ? v.roll : undefined);
    else if (want === 'roll' && isPanelOpen('rollPanel')) renderPianoRoll();
    if (typeof drawWaves === 'function') drawWaves();
  } catch (e) { console.warn('[jam] view', e); }
  finally { JV.applying = false; }
}

function wireJamView() {
  if (typeof JAM === 'undefined' || window.__jamview) return; window.__jamview = true;

  // The jam channel also carries the host's screen
  const _channel = fmDb && fmDb.channel ? fmDb.channel.bind(fmDb) : null;
  if (_channel) fmDb.channel = function (name) {
    const ch = _channel.apply(this, arguments);
    if (String(name).startsWith('fm-jam-')) {
      JV.synced = false; JV.last = '';
      ch.on('broadcast', { event: 'view' }, ({ payload }) => jvApply(payload));
      ch.on('broadcast', { event: 'hello' }, () => { if (JAM.host) setTimeout(() => jvSend(true), 300); });
      ch.on('broadcast', { event: 'viewreq' }, () => { if (JAM.host) jvSend(true); });
    }
    return ch;
  };

  // The host's screen is checked a few times a second and sent when it changes
  JV.poll = setInterval(() => { if (JAM.ch && JAM.host) jvSend(false); }, 300);

  // Joining: hold back until the host's project arrives, ask again if it is slow, then carry on
  const _start = window.startJam;
  window.startJam = async function (code) {
    JV.holdT.forEach(clearTimeout); JV.holdT = [];
    const r = await _start.apply(this, arguments);
    if (JAM.ch && !JAM.host) {
      JV.synced = false;
      const hello = () => { if (JAM.ch && !JV.synced) JAM.ch.send({ type: 'broadcast', event: 'hello', payload: {} }); };
      JV.holdT = [setTimeout(hello, 4000), setTimeout(hello, 8000), setTimeout(() => {
        if (JAM.ch && !JV.synced) { JV.synced = true; if (typeof jl === 'function') jl('host_project_missing', {}, true); }
      }, 12000)];
    } else JV.synced = true;
    return r;
  };
  const _send = window.sendProject;
  window.sendProject = function (now) {
    if (JAM.ch && !JAM.host && !JV.synced) return;
    return _send.apply(this, arguments);
  };
  const _apply = window.applyRemoteProject;
  window.applyRemoteProject = function (msg) {
    const r = _apply.apply(this, arguments);
    try {
      if (msg && msg.from !== JAM.me && msg.v === 2) {
        const host = JAM.members.find(p => p.host);
        if (msg.full && !JV.synced && (!host || host.id === msg.from)) {
          JV.synced = true;
          if (typeof jl === 'function') jl('host_project', { tracks: Object.keys(msg.parts || {}).filter(k => k.startsWith('t:')).length }, true);
        }
        // the black box counts what arrives
        if (typeof JL !== 'undefined' && JL.win) { JL.win.recv++; JL.win.recvBytes += JSON.stringify(msg.parts || {}).length; }
      }
    } catch (e) {}
    return r;
  };

  // The switch in the Jam window
  const _open = window.openJam;
  window.openJam = function () {
    const r = _open.apply(this, arguments);
    try {
      const box = document.querySelector('#jamModal .modal');
      if (box && JAM.ch && !JAM.host && !box.querySelector('#jamFollow')) {
        const lab = document.createElement('label'); lab.className = 'jam-18';
        lab.innerHTML = '<input type="checkbox" id="jamFollow"' + (JV.follow ? ' checked' : '') + '> Follow the host\'s screen (panels and sizes)';
        const acts = box.querySelector('.jam-acts'); if (acts) acts.parentNode.insertBefore(lab, acts); else box.appendChild(lab);
        lab.querySelector('input').onchange = ev => { JV.follow = ev.target.checked; try { localStorage.setItem('fm-jam-follow', JV.follow ? 'yes' : 'no'); } catch (e) {} if (JV.follow && JAM.ch) JAM.ch.send({ type: 'broadcast', event: 'viewreq', payload: {} }); };
      }
    } catch (e) {}
    return r;
  };
}
