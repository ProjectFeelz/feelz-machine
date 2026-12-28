// src/pages/AdminDriveLogs.js
//
// Drive logs, admin: every drive taken with the driving screen open, and what
// happened to the music on it, as a timeline. Written by src/utils/driveLog.js.
// Red is where it went wrong, green is where it came back, blue is the screen,
// purple is the driver's taps.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Car, RefreshCw, VolumeX, Volume2, WifiOff, Wifi, Smartphone, MonitorOff, Monitor, AlertTriangle, Hand, Music, Pause, Play, Loader, Snowflake, Activity, Radio } from 'lucide-react';
import { supabase } from '../supabaseClient';

const KIND = {
  silent:       { label: 'Music went quiet',       icon: VolumeX,       tone: 'bad' },
  sound_back:   { label: 'Music came back',        icon: Volume2,       tone: 'good' },
  error:        { label: 'Audio error',            icon: AlertTriangle, tone: 'bad' },
  play_refused: { label: 'Phone refused to play',  icon: AlertTriangle, tone: 'bad' },
  stalled:      { label: 'Stream stalled',         icon: Loader,        tone: 'warn' },
  waiting:      { label: 'Buffering',              icon: Loader,        tone: 'warn' },
  offline:      { label: 'Signal lost',            icon: WifiOff,       tone: 'bad' },
  online:       { label: 'Signal back',            icon: Wifi,          tone: 'good' },
  network_change: { label: 'Network changed',      icon: Radio,         tone: 'info' },
  net_probe:    { label: 'Connection test',        icon: Activity,      tone: 'info' },
  screen_off:   { label: 'Screen off',             icon: MonitorOff,    tone: 'screen' },
  screen_on:    { label: 'Screen on',              icon: Monitor,       tone: 'screen' },
  frozen:       { label: 'Phone froze the app',    icon: Snowflake,     tone: 'bad' },
  unfrozen:     { label: 'App woke up',            icon: Snowflake,     tone: 'good' },
  page_hidden:  { label: 'App left',               icon: Smartphone,    tone: 'screen' },
  playing:      { label: 'Playing',                icon: Play,          tone: 'good' },
  pause:        { label: 'Paused',                 icon: Pause,         tone: 'info' },
  ended:        { label: 'Song ended',             icon: Music,         tone: 'info' },
  track:        { label: 'Song',                   icon: Music,         tone: 'plain' },
  tap:          { label: 'Tapped',                 icon: Hand,          tone: 'tap' },
  wants_play:   { label: 'Player wants to play',   icon: Play,          tone: 'plain' },
  wants_pause:  { label: 'Player wants to pause',  icon: Pause,         tone: 'plain' },
  start:        { label: 'Drive started',          icon: Car,           tone: 'plain' },
  stop:         { label: 'Drive ended',            icon: Car,           tone: 'plain' },
};
const TONE = {
  bad: 'text-red-400 bg-red-500/10 border-red-500/30', good: 'text-lime-400 bg-lime-500/10 border-lime-500/30',
  warn: 'text-amber-300 bg-amber-500/10 border-amber-500/30', screen: 'text-sky-300 bg-sky-500/10 border-sky-500/30',
  tap: 'text-violet-300 bg-violet-500/10 border-violet-500/30', info: 'text-white/60 bg-white/[0.04] border-white/10', plain: 'text-white bg-white/[0.04] border-white/10',
};
const QUIET = new Set(['load', 'emptied', 'abort', 'beat']);   // shown only with "Everything" on

const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const when = d => new Date(d).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const phone = ua => { const s = String(ua || ''); const m = s.match(/\(([^)]+)\)/); return m ? m[1].split(';').slice(0, 3).join(';').trim() : s.slice(0, 60); };

function detail(e) {
  const bits = [];
  if (e.title) bits.push(e.title);
  if (e.b) bits.push(e.b);
  if (e.quietFor != null) bits.push(`quiet for ${e.quietFor}s`);
  if (e.net) bits.push(e.net + (e.down != null ? ` ${e.down}Mb/s` : ''));
  if (e.ok != null) bits.push(e.ok ? `line works (${e.ms}ms)` : 'no line');
  if (e.onLine === false) bits.push('phone says offline');
  if (e.from) bits.push(`from ${e.from}`);
  if (e.at != null) bits.push(`at ${e.at}s`);
  if (e.ahead != null && e.from === 'stream') bits.push(`${e.ahead}s buffered`);
  if (e.code != null) bits.push(`code ${e.code}${e.msg ? ': ' + e.msg : ''}`);
  if (e.err) bits.push(e.err);
  return bits.join(' · ');
}

export default function AdminDriveLogs() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [names, setNames] = useState({});
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    const { data, error } = await supabase.from('drive_logs').select('id, user_id, started_at, ended_at, updated_at, device, summary').order('started_at', { ascending: false }).limit(100);
    if (error) { setErr(error.message); return; }
    setRows(data || []);
    const ids = [...new Set((data || []).map(r => r.user_id))];
    if (ids.length) {
      const { data: p } = await supabase.from('profiles').select('id, name, email').in('id', ids);
      setNames(Object.fromEntries((p || []).map(x => [x.id, x.name || (x.email || '').split('@')[0]])));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openDrive = async id => {
    if (open && open.id === id) { setOpen(null); return; }
    const { data, error } = await supabase.from('drive_logs').select('*').eq('id', id).maybeSingle();
    if (error) { setErr(error.message); return; }
    setOpen(data);
  };

  const events = useMemo(() => (open ? (open.events || []).filter(e => all || !QUIET.has(e.k)) : []), [open, all]);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white pb-32">
      <Helmet><title>Drive logs | Admin</title></Helmet>
      <div className="max-w-4xl mx-auto px-4 pt-6">
        <button onClick={() => navigate('/admin')} className="inline-flex items-center gap-1 text-sm text-white/50 hover:text-white"><ArrowLeft className="w-4 h-4" />Admin</button>
        <div className="mt-3 flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl md:text-3xl font-black flex items-center gap-2"><Car className="w-7 h-7 text-lime-400" />Drive logs</h1>
          <button onClick={load} className="ml-auto inline-flex items-center gap-1.5 text-sm px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10"><RefreshCw className="w-4 h-4" />Refresh</button>
        </div>
        <p className="text-sm text-white/50 mt-1">Every drive with the driving screen open: when the music went quiet, the signal dropped or the screen went off, and how it came back.</p>

        <div className="flex flex-wrap gap-2 mt-4 text-xs">
          {[['bad', 'Went wrong'], ['good', 'Came back'], ['warn', 'Buffering'], ['screen', 'Screen'], ['tap', 'Taps']].map(([t, l]) => <span key={t} className={`px-2.5 py-1 rounded-full border ${TONE[t]}`}>{l}</span>)}
        </div>

        {err && <p className="mt-4 text-sm text-red-300">{err}</p>}
        {!rows && !err && <p className="mt-6 text-white/50 text-sm">Loading…</p>}
        {rows && rows.length === 0 && <p className="mt-6 text-white/50 text-sm">No drives yet. Open the driving screen on a phone and they show up here.</p>}

        <div className="mt-5 grid gap-3">
          {(rows || []).map(r => {
            const s = r.summary || {}, mins = r.ended_at ? (new Date(r.ended_at) - new Date(r.started_at)) : (new Date(r.updated_at) - new Date(r.started_at));
            const problems = (s.silent || 0) + (s.error || 0) + (s.play_refused || 0);
            const isOpen = open && open.id === r.id;
            return (
              <div key={r.id} className={`rounded-2xl border ${problems ? 'border-red-500/30' : 'border-white/10'} bg-white/[0.03]`}>
                <button onClick={() => openDrive(r.id)} className="w-full text-left p-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{names[r.user_id] || r.user_id.slice(0, 8)} · {when(r.started_at)}</p>
                    <p className="text-xs text-white/45 truncate">{phone(r.device)} · {clock(mins)}{!r.ended_at ? (s.cutShort ? ' · the phone closed the app' : ' · still going or not sent yet') : ''}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <span className={`px-2 py-1 rounded-full border ${s.silent ? TONE.bad : TONE.info}`}>{s.silent || 0} quiet{s.longestQuiet ? `, longest ${s.longestQuiet}s` : ''}</span>
                    <span className={`px-2 py-1 rounded-full border ${s.offline ? TONE.bad : TONE.info}`}>{s.offline || 0} signal lost</span>
                    <span className={`px-2 py-1 rounded-full border ${s.error ? TONE.bad : TONE.info}`}>{(s.error || 0) + (s.play_refused || 0)} errors</span>
                    <span className={`px-2 py-1 rounded-full border ${TONE.screen}`}>{s.screen_off || 0} screen off</span>
                  </div>
                </button>
                {isOpen && (
                  <div className="border-t border-white/10 p-4">
                    <label className="inline-flex items-center gap-2 text-xs text-white/60 mb-3"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />Everything (also loads and the minute checks)</label>
                    <ol className="grid gap-1.5">
                      {events.map((e, i) => {
                        const K = KIND[e.k] || { label: e.k, icon: Activity, tone: 'info' };
                        const I = K.icon;
                        return (
                          <li key={i} className={`flex items-start gap-3 rounded-xl border px-3 py-2 ${TONE[K.tone]}`}>
                            <span className="text-[11px] font-mono text-white/50 w-14 shrink-0 pt-0.5">{clock(e.t)}</span>
                            <I className="w-4 h-4 shrink-0 mt-0.5" />
                            <div className="min-w-0"><p className="text-sm font-semibold">{K.label}</p>{detail(e) && <p className="text-xs text-white/55 break-words">{detail(e)}</p>}</div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
