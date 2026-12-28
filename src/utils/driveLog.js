// src/utils/driveLog.js
//
// The drive log: a record of everything that happens to playback while the
// driving screen is open, so a drive that went wrong can be read back
// afterwards and fixed. Admins read them at /admin/drive-logs.
//
// What it writes down, each with the time into the drive:
//   the screen going off and coming back, the page being frozen or resumed,
//   the network dropping and returning (and what kind of connection it is),
//   every play, pause, wait, stall, error and end on the audio, what the audio
//   was playing from (saved copy or stream), and the driver's taps.
// Every 5 seconds it checks the music is really moving. When it should be
// playing but the clock has stood still for 10 seconds it writes "silent",
// tests the connection for real (navigator.onLine can be wrong), and writes
// "sound back" with how long it was quiet once it moves again.
//
// It keeps the drive on the phone first (localStorage), so a drive with no
// signal is not lost, and sends it to the drive_logs table whenever there is
// a connection. A drive the phone killed mid-way is sent the next time.
import { supabase } from '../supabaseClient';

const KEY = 'fm-drive-log';
const MAX = 3000;          // events kept per drive
const BEAT = 5000;         // how often it checks the music is moving
const QUIET = 10000;       // standing still this long while it should play is "silent"
const SEND = 30000;        // how often it sends while driving

let cur = null;            // { id, start, ended, device, events, summary, dirty }
let wanted = false;        // the player wants to be playing
let installed = false;
let beatT = 0, sendT = 0;
let lastEl = null, lastClock = null, lastMove = 0, silentSince = 0, n = 0;
const wired = new WeakSet();

const now = () => Date.now();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }));

function save() { if (!cur) return; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) { /* storage full: it still sends */ } }

function tally(k) {
  const s = cur.summary;
  s[k] = (s[k] || 0) + 1;
}

export function driveNote(k, d = {}) {
  if (!cur) return;
  cur.events.push({ t: now() - cur.start, k, ...d });
  if (cur.events.length > MAX) cur.events.splice(0, cur.events.length - MAX);
  tally(k); cur.dirty = true;
  if (cur.events.length % 10 === 0) save();
}

// What an audio element is doing, in a few numbers
function look(el) {
  if (!el) return {};
  const src = el.currentSrc || el.src || '';
  let ahead = 0;
  try { const b = el.buffered; for (let i = 0; i < b.length; i++) if (b.start(i) <= el.currentTime + 0.5 && b.end(i) > el.currentTime) ahead = b.end(i) - el.currentTime; } catch (e) { /* no buffer yet */ }
  return {
    el: el.__fmTag, at: +(el.currentTime || 0).toFixed(1), rs: el.readyState, ns: el.networkState,
    ahead: +ahead.toFixed(1), from: !src ? 'none' : src.startsWith('blob:') ? 'blob' : src.includes('/offline-audio/') ? 'saved' : 'stream',
  };
}

function wire(el) {
  if (wired.has(el)) return;
  wired.add(el); el.__fmTag = 'A' + (++n);
  const on = (ev, k, extra) => el.addEventListener(ev, () => { if (ev === 'playing') lastEl = el; if (cur) driveNote(k, { ...look(el), ...(extra ? extra(el) : {}) }); });
  on('playing', 'playing'); on('pause', 'pause'); on('waiting', 'waiting'); on('stalled', 'stalled'); on('ended', 'ended');
  on('emptied', 'emptied'); on('abort', 'abort');
  on('error', 'error', e => ({ code: e.error ? e.error.code : null, msg: e.error ? String(e.error.message || '').slice(0, 120) : '' }));
  on('loadstart', 'load');
}

function install() {
  if (installed) return; installed = true;
  // Every audio element the app plays through gets watched from its first play
  const orig = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    wire(this);
    const p = orig.apply(this, arguments);
    if (cur && p && p.catch) p.catch(err => driveNote('play_refused', { ...look(this), err: String((err && err.name) || err).slice(0, 60) }));
    return p;
  };
  const conn = () => { const c = navigator.connection; return c ? { net: c.effectiveType, down: c.downlink, type: c.type } : {}; };
  window.addEventListener('online', () => { driveNote('online', conn()); send(); });
  window.addEventListener('offline', () => driveNote('offline', conn()));
  document.addEventListener('visibilitychange', () => { driveNote(document.hidden ? 'screen_off' : 'screen_on', look(lastEl)); if (document.hidden) { save(); send(); } });
  document.addEventListener('freeze', () => { driveNote('frozen'); save(); });
  document.addEventListener('resume', () => driveNote('unfrozen'));
  window.addEventListener('pagehide', () => { driveNote('page_hidden'); save(); });
  if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', () => driveNote('network_change', conn()));
}

async function probe() {
  const t0 = now();
  try { const r = await fetch('/favicon.ico?drive=' + t0, { cache: 'no-store' }); driveNote('net_probe', { ok: r.ok, ms: now() - t0, onLine: navigator.onLine }); }
  catch (e) { driveNote('net_probe', { ok: false, ms: now() - t0, onLine: navigator.onLine }); }
}

function beat() {
  if (!cur) return;
  const el = lastEl;
  const clock = el ? el.currentTime : null;
  if (clock != null && clock !== lastClock) { lastClock = clock; lastMove = now(); if (silentSince) { driveNote('sound_back', { quietFor: Math.round((now() - silentSince) / 1000), ...look(el) }); silentSince = 0; } }
  else if (wanted && !silentSince && now() - lastMove > QUIET) { silentSince = lastMove || now(); driveNote('silent', { visible: !document.hidden, onLine: navigator.onLine, paused: el ? el.paused : null, ...look(el) }); probe(); }
  else if (silentSince && (now() - silentSince) % 30000 < BEAT) probe();   // still quiet: test the line every 30 seconds
  if ((now() - cur.start) % 60000 < BEAT) driveNote('beat', { visible: !document.hidden, onLine: navigator.onLine, wanted, ...look(el) });
  cur.summary.longestQuiet = Math.max(cur.summary.longestQuiet || 0, silentSince ? Math.round((now() - silentSince) / 1000) : 0);
}

async function send(final) {
  if (!cur || (!cur.dirty && !final) || !navigator.onLine) return;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const row = {
      id: cur.id, started_at: new Date(cur.start).toISOString(), ended_at: cur.ended ? new Date(cur.ended).toISOString() : null,
      updated_at: new Date().toISOString(), device: cur.device, app_version: cur.version, summary: cur.summary, events: cur.events,
    };
    const { error } = await supabase.from('drive_logs').upsert(row);
    if (error) return;
    cur.dirty = false; save();
  } catch (e) { /* no signal: it goes next time */ }
}

// A drive left over from last time (the phone closed the app mid-drive): close it and send it
async function sendLeftover() {
  let old = null;
  try { old = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* unreadable */ }
  if (!old || !old.id) return;
  const keep = cur; cur = old;
  if (!cur.ended) { const last = cur.events.length ? cur.events[cur.events.length - 1].t : 0; cur.ended = cur.start + last; cur.summary.cutShort = 1; }
  cur.dirty = true; await send(true);
  const sent = !cur.dirty; cur = keep;
  if (sent) try { localStorage.removeItem(KEY); } catch (e) { /* fine */ }
}

export async function driveStart(info = {}) {
  install();
  if (cur) return;
  await sendLeftover();
  cur = {
    id: uuid(), start: now(), ended: null, events: [], summary: {}, dirty: true,
    device: `${navigator.userAgent.slice(0, 180)} | ${window.screen.width}x${window.screen.height}`, version: info.version || (process.env.REACT_APP_VERSION || ''),
  };
  lastMove = now(); lastClock = lastEl ? lastEl.currentTime : null; silentSince = 0;
  driveNote('start', { onLine: navigator.onLine, ...look(lastEl), ...(navigator.connection ? { net: navigator.connection.effectiveType } : {}) });
  save();
  beatT = setInterval(beat, BEAT);
  sendT = setInterval(() => send(), SEND);
}

export async function driveStop() {
  if (!cur) return;
  clearInterval(beatT); clearInterval(sendT);
  driveNote('stop', look(lastEl));
  cur.ended = now(); save();
  await send(true);
  if (!cur.dirty) try { localStorage.removeItem(KEY); } catch (e) { /* fine */ }
  cur = null;
}

// The player's intent, so "silent" means silent when it should be playing
export function driveWanted(on) {
  if (wanted === on) return;
  wanted = on; lastMove = now();
  if (!on) silentSince = 0;
  driveNote(on ? 'wants_play' : 'wants_pause');
}
