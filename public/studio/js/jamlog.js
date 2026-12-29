/* FM Studio Jam: the black box. While you are in a jam, this keeps a health record of it and sends it to
   Feelz Machine (fm_studio_jam_log) every 20 seconds, and straight away when something goes wrong, so a drop
   or a glitch in a test jam can be looked up afterwards, producer by producer:
   - joining and leaving, who came and went, and the connection to the jam (any drop, and the reconnect)
   - project sync: changes sent and received, how big, how long they took to arrive and to apply, any missed
   - transport (play and stop from the host), audio takes shared and fetched, and any that failed
   - voice: each producer-to-producer line, whether it is direct or through the relay, and any line that fails
   - the browser: device, network type, slow moments that block the page, and any errors while in the jam
   No audio, no project content and no voice is recorded: only counts, timings and errors.
   Wraps coop.js from the outside (startJam, leaveJam, applyRemoteProject, jamGotAudio, peerFor). */
'use strict';

const JL = { q: [], code: null, timer: null, poll: null, chState: null, members: new Set(), win: null, longT: 0, longN: 0, sent: 0 };
function jlWin() { return { sent: 0, sentBytes: 0, recv: 0, recvBytes: 0, lagMax: 0, lagSum: 0, applyMax: 0, gaps: 0, transport: 0, audioOk: 0, audioFail: 0, longN: 0, longMs: 0 }; }
function jlDevice() {
  const w = innerWidth, touch = matchMedia('(pointer:coarse)').matches, c = navigator.connection || {};
  return { device: w <= 600 ? 'phone' : (w <= 1100 && touch) ? 'tablet' : 'desktop', w, h: innerHeight, net: c.effectiveType || null, downlink: c.downlink || null, rtt: c.rtt || null,
    mem: navigator.deviceMemory || null, cores: navigator.hardwareConcurrency || null, ua: navigator.userAgent.slice(0, 160),
    audio: (typeof runtime !== 'undefined' && runtime.ctx) ? { rate: runtime.ctx.sampleRate, base: +(runtime.ctx.baseLatency || 0).toFixed(4), out: +(runtime.ctx.outputLatency || 0).toFixed(4) } : null };
}
function jl(kind, data, now) {
  if (!JL.code) return;
  JL.q.push({ k: kind, d: Object.assign({ t: Date.now() }, data || {}) });
  if (now || JL.q.length >= 30) jlFlush();
}
function jlFlush(leaving) {
  if (!JL.code || !JL.q.length || typeof fmDb === 'undefined' || !fmDb) return;
  const lines = JL.q.splice(0, 40);
  const args = { p_code: JL.code, p_name: (typeof JAM !== 'undefined' && JAM.name) || '', p_host: !!(typeof JAM !== 'undefined' && JAM.host), p_lines: lines };
  if (leaving && typeof session !== 'undefined' && session && FM_CONFIG && FM_CONFIG.supabase) {
    // the page may be closing: a request that outlives it
    try { fetch(FM_CONFIG.supabase.url + '/rest/v1/rpc/fm_studio_jam_log_write', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', apikey: FM_CONFIG.supabase.anonKey, Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify(args) }); } catch (e) {}
    return;
  }
  fmDb.rpc('fm_studio_jam_log_write', args).then(r => { if (r && r.error) JL.q.unshift(...lines.slice(0, 20)); }, () => JL.q.unshift(...lines.slice(0, 20)));
}
// every 20 seconds: the numbers for that stretch of the jam
function jlSummary() {
  if (!JL.code) return;
  const w = JL.win; JL.win = jlWin();
  const voice = {};
  if (typeof JAM !== 'undefined') Object.keys(JAM.peers || {}).forEach(id => { const p = JAM.peers[id]; voice[id.slice(0, 8)] = { state: p.pc.connectionState, route: p.route || null }; });
  jl('summary', { members: (typeof JAM !== 'undefined' && JAM.members.length) || 0, channel: JL.chState, sent: w.sent, sentKB: Math.round(w.sentBytes / 1024), recv: w.recv, recvKB: Math.round(w.recvBytes / 1024),
    lagAvg: w.recv ? Math.round(w.lagSum / w.recv) : null, lagMax: Math.round(w.lagMax), applyMax: Math.round(w.applyMax), gaps: w.gaps, transport: w.transport, audioOk: w.audioOk, audioFail: w.audioFail,
    longTasks: w.longN, longMs: Math.round(w.longMs), voice, hidden: document.hidden, playing: typeof state !== 'undefined' ? !!state.playing : null });
  jlFlush();
}
function jlStart(code) {
  if (JL.code === code) return;
  JL.code = code; JL.win = jlWin(); JL.chState = null; JL.members = new Set(); JL.lastRev = {}; JL.everJoined = false;
  jl('join', Object.assign({ host: !!JAM.host, pro: !!(state.access && state.access.pro), early: !!(state.access && state.access.early) }, jlDevice()), true);
  clearInterval(JL.timer); JL.timer = setInterval(jlSummary, 20000);
  clearInterval(JL.poll); JL.poll = setInterval(jlWatch, 1000);
}
function jlStop(reason) {
  if (!JL.code) return;
  jlSummary(); jl('leave', { reason }); jlFlush(reason === 'page closed');
  clearInterval(JL.timer); clearInterval(JL.poll); JL.code = null;
}
// The connection to the jam, and who is in it, checked every second
function jlWatch() {
  if (!JL.code || typeof JAM === 'undefined') return;
  const st = JAM.ch ? JAM.ch.state : 'gone';
  if (st !== JL.chState) {
    const was = JL.chState; JL.chState = st;
    if (was) jl(st === 'joined' ? (JL.everJoined ? 'reconnected' : 'connected') : 'channel', { from: was, to: st, online: navigator.onLine }, st !== 'joined' && st !== 'joining');
    if (st === 'joined') JL.everJoined = true;
  }
  const now = new Set(JAM.members.map(p => p.id));
  now.forEach(id => { if (!JL.members.has(id)) { const p = JAM.members.find(x => x.id === id) || {}; if (id !== JAM.me) jl('member_in', { who: id.slice(0, 8), name: p.name || '', host: !!p.host, count: now.size }); } });
  JL.members.forEach(id => { if (!now.has(id)) jl('member_out', { who: id.slice(0, 8), count: now.size }, true); });
  JL.members = now;
}

function wireJamLog() {
  if (typeof startJam !== 'function' || window.__jamlog) return; window.__jamlog = true;

  const _start = window.startJam;
  window.startJam = async function (code) {
    const r = await _start.apply(this, arguments);
    if (JAM.ch && JAM.code) {
      jlStart(JAM.code);
      const ch = JAM.ch, send = ch.send.bind(ch);
      ch.send = function (msg) {
        try {
          if (msg && msg.event === 'project') { JL.win.sent++; const pl = msg.payload || {}; JL.win.sentBytes += pl.data ? pl.data.length : JSON.stringify(pl.parts || {}).length; }
          if (msg && msg.event === 'audio') jl('audio_share', { id: msg.payload && msg.payload.id });
        } catch (e) {}
        const p = send(msg);
        if (p && p.then) p.then(res => { if (res && res !== 'ok') jl('send_fail', { event: msg && msg.event, result: String(res) }, true); }, err => jl('send_fail', { event: msg && msg.event, error: String(err && err.message || err) }, true));
        return p;
      };
    }
    return r;
  };

  const _leave = window.leaveJam;
  window.leaveJam = function () { jlStop('left'); return _leave.apply(this, arguments); };

  const _apply = window.applyRemoteProject;
  window.applyRemoteProject = function (msg) {
    if (!msg || !msg.data || msg.from === JAM.me) return _apply.apply(this, arguments);
    const t0 = performance.now();
    const r = _apply.apply(this, arguments);
    try {
      const ms = performance.now() - t0, lag = msg.at ? Date.now() - msg.at : 0;
      JL.win.recv++; JL.win.recvBytes += msg.data.length; JL.win.lagSum += Math.max(0, lag); JL.win.lagMax = Math.max(JL.win.lagMax, lag); JL.win.applyMax = Math.max(JL.win.applyMax, ms);
      const last = JL.lastRev[msg.from];
      if (last && msg.rev > last + 1) { JL.win.gaps += msg.rev - last - 1; jl('missed', { from: String(msg.from).slice(0, 8), after: last, got: msg.rev }); }
      JL.lastRev[msg.from] = msg.rev;
      if (lag > 3000) jl('slow_sync', { from: String(msg.from).slice(0, 8), lagMs: lag, kb: Math.round(msg.data.length / 1024) });
      if (ms > 250) jl('slow_apply', { ms: Math.round(ms), kb: Math.round(msg.data.length / 1024) });
    } catch (e) {}
    return r;
  };

  const _tr = window.applyRemoteTransport;
  window.applyRemoteTransport = function (t) { if (JL.win) JL.win.transport++; return _tr.apply(this, arguments); };

  const _got = window.jamGotAudio;
  window.jamGotAudio = async function (msg) {
    const t0 = performance.now();
    await _got.apply(this, arguments);
    try {
      if (!msg || !msg.id || msg.from === JAM.me) return;
      const ok = JAM.got && JAM.got[msg.id] === true && runtime.buffers[msg.id];
      if (ok) JL.win.audioOk++; else { JL.win.audioFail++; jl('audio_fail', { id: msg.id, ms: Math.round(performance.now() - t0) }, true); }
    } catch (e) {}
  };

  const _peer = window.peerFor;
  window.peerFor = function (id) {
    const fresh = !JAM.peers[id];
    const p = _peer.apply(this, arguments);
    if (fresh && p && p.pc) {
      const short = String(id).slice(0, 8), t0 = Date.now();
      p.pc.addEventListener('connectionstatechange', async () => {
        const s = p.pc.connectionState;
        if (s === 'connected') {
          try {
            const stats = await p.pc.getStats(); let pair = null, local = null;
            stats.forEach(r => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated) pair = r; });
            if (pair) stats.forEach(r => { if (r.id === pair.localCandidateId) local = r; });
            p.route = local ? (local.candidateType === 'relay' ? 'relay' : 'direct') : null;
            jl('voice_up', { with: short, route: p.route, ms: Date.now() - t0, rtt: pair && pair.currentRoundTripTime ? Math.round(pair.currentRoundTripTime * 1000) : null });
          } catch (e) { jl('voice_up', { with: short }); }
        } else if (s === 'failed' || s === 'disconnected') jl('voice_' + s, { with: short, after: Date.now() - t0 }, true);
      });
    }
    return p;
  };

  // the page stalling (a long task blocks sound and sync alike), and any error while in a jam
  try { new PerformanceObserver(list => { if (!JL.code || !JL.win) return; list.getEntries().forEach(e => { if (e.duration > 120) { JL.win.longN++; JL.win.longMs += e.duration; } if (e.duration > 800) jl('stall', { ms: Math.round(e.duration) }); }); }).observe({ entryTypes: ['longtask'] }); } catch (e) {}
  addEventListener('error', e => { if (JL.code) jl('error', { msg: String(e.message || '').slice(0, 200), at: (e.filename || '').split('/').pop() + ':' + e.lineno }, true); });
  addEventListener('unhandledrejection', e => { if (JL.code) jl('error', { msg: String(e.reason && e.reason.message || e.reason || '').slice(0, 200), promise: true }, true); });
  const _warn = console.warn.bind(console);
  console.warn = function (a, b) { try { if (JL.code && typeof a === 'string' && a.indexOf('[jam]') === 0) jl('warn', { what: a.slice(6, 60), msg: String(b && b.message || b || '').slice(0, 200) }, true); } catch (e) {} return _warn.apply(console, arguments); };
  addEventListener('offline', () => jl('offline', {}, true));
  addEventListener('online', () => jl('online', {}, true));
  document.addEventListener('visibilitychange', () => { if (JL.code) jl(document.hidden ? 'hidden' : 'visible', {}, document.hidden); });
  addEventListener('pagehide', () => jlStop('page closed'));
}
