// src/pages/SessionsLivePage.js
// /sessions/live: the judges' live vote on the day of the final.
// Each judge opens this page on their own phone and taps their picks (3 each by default); every screen
// showing this page updates within a couple of seconds, so the stream, the judges and the audience see
// the same tally move. Admins open and close the round (and can wipe it for a fresh round) from here.
// The ballot is the finalists once they are marked, or the top 20 of the People's Choice before that.
// /sessions/live/screen is the clean big-screen view to capture in OBS (no buttons, no app around it).
// Database side: sessions_live_state / sessions_live_vote / admin_sessions_live in supabase/sessions_voting_v2.sql.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Loader, Radio, Check, Lock, RotateCcw, Trophy } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { screen as track } from '../utils/track';
import { useAuth } from '../contexts/AuthContext';
import useSchoolSessions from '../hooks/useSchoolSessions';

const POLL_MS = 2500;
const SHORTLIST_SIZE = 20;

export default function SessionsLivePage() {
  React.useEffect(() => track('sessions_live'), []);
  const location = useLocation();
  const bigScreen = location.pathname.endsWith('/screen') || new URLSearchParams(location.search).get('screen') === '1';
  const { user } = useAuth();
  const gate = useSchoolSessions();
  const comp = gate.config?.competition;
  const [entries, setEntries] = useState([]);
  const [publicVotes, setPublicVotes] = useState({});
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');

  const loadEntries = useCallback(async () => {
    if (!comp?.id) return;
    const { data } = await supabase
      .from('school_sessions_entries')
      .select('id, entrant_full_name, is_finalist, is_winner, is_group, song:school_sessions_shortlist_songs(title), track:tracks(title, cover_artwork_url), members:school_sessions_entry_members(member_name)')
      .eq('competition_id', comp.id);
    setEntries(data || []);
    const { data: counts } = await supabase.rpc('get_school_sessions_vote_counts', { p_competition_id: comp.id });
    const m = {}; (counts || []).forEach(c => { m[c.entry_id] = Number(c.votes); }); setPublicVotes(m);
  }, [comp?.id]);

  const poll = useCallback(async () => {
    if (!comp?.id) return;
    const { data, error } = await supabase.rpc('sessions_live_state', { p_competition_id: comp.id });
    if (!error && data) setState(data);
  }, [comp?.id]);

  useEffect(() => { loadEntries(); }, [loadEntries]);
  useEffect(() => {
    poll();
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') poll(); }, POLL_MS);
    const back = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [poll]);
  // finalists get marked during the show; pick them up without a reload
  useEffect(() => { const t = setInterval(loadEntries, 30000); return () => clearInterval(t); }, [loadEntries]);

  const ballot = useMemo(() => {
    const finalists = entries.filter(e => e.is_finalist);
    if (finalists.length) return finalists;
    return [...entries].sort((a, b) => (publicVotes[b.id] || 0) - (publicVotes[a.id] || 0)).slice(0, SHORTLIST_SIZE);
  }, [entries, publicVotes]);

  const tally = useMemo(() => { const m = {}; (state?.tally || []).forEach(t => { m[t.entry_id] = Number(t.votes); }); return m; }, [state]);
  const ranked = useMemo(() => [...ballot].sort((a, b) => (tally[b.id] || 0) - (tally[a.id] || 0) || (a.entrant_full_name || '').localeCompare(b.entrant_full_name || '')), [ballot, tally]);
  const top = ranked.length ? (tally[ranked[0].id] || 0) : 0;
  const mine = new Set(state?.mine || []);
  const perJudge = state?.per_judge || 3;
  const left = perJudge - mine.size;

  const toggle = async (entry) => {
    setErr(''); setBusy(entry.id);
    const { data, error } = await supabase.rpc('sessions_live_vote', { p_entry_id: entry.id, p_on: !mine.has(entry.id) });
    if (error) setErr(error.message); else setState(data);
    setBusy(null);
  };
  const admin = async (open, reset = false) => {
    if (reset && !window.confirm('Clear every live vote and start the round again?')) return;
    setErr(''); setBusy('admin');
    const { data, error } = await supabase.rpc('admin_sessions_live', { p_competition_id: comp.id, p_open: open, p_reset: reset });
    if (error) setErr(error.message); else setState(data);
    setBusy(null);
  };

  if (gate.loading || !state) return <div className="min-h-screen bg-black flex items-center justify-center"><Loader className="w-5 h-5 text-white/30 animate-spin" /></div>;
  if (!gate.enabled || !gate.allowed) {
    return <div className="min-h-screen bg-black flex items-center justify-center text-white/50 text-sm"><Link to="/sessions" className="text-lime-400">Back to Sessions</Link></div>;
  }

  const canVote = state.judge && state.open && !bigScreen;

  return (
    <div className={`min-h-screen bg-black text-white ${bigScreen ? 'p-10' : 'px-4 pt-6 pb-32 md:px-0'}`}>
      <div className={`${bigScreen ? 'max-w-5xl' : 'max-w-2xl'} mx-auto space-y-5`}>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] tracking-widest text-white/40 font-bold">FEELZ MACHINE SESSIONS</p>
            <h1 className={`${bigScreen ? 'text-5xl' : 'text-2xl'} font-extrabold`}>The Final: judges' vote</h1>
          </div>
          {state.open
            ? <span className="flex items-center gap-1.5 text-xs font-bold text-red-300 bg-red-500/15 px-3 py-1.5 rounded-full"><Radio className="w-3.5 h-3.5 animate-pulse" />LIVE</span>
            : <span className="flex items-center gap-1.5 text-xs font-bold text-white/50 bg-white/5 px-3 py-1.5 rounded-full"><Lock className="w-3.5 h-3.5" />{(state.tally || []).length ? 'ROUND CLOSED' : 'NOT STARTED'}</span>}
        </div>

        <p className={`${bigScreen ? 'text-xl' : 'text-sm'} text-white/50`}>
          {state.judges_voted} judge{state.judges_voted === 1 ? '' : 's'} voted · each judge has {perJudge} votes
          {!entries.some(e => e.is_finalist) && ` · ballot: People's Choice top ${SHORTLIST_SIZE}`}
        </p>

        {/* admin controls */}
        {state.admin && !bigScreen && (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-white/50 flex-1 min-w-[140px]">Admin: run the round</span>
            {state.open
              ? <button onClick={() => admin(false)} disabled={busy === 'admin'} className="px-4 py-2 rounded-lg bg-white text-black text-xs font-bold">Close round</button>
              : <button onClick={() => admin(true)} disabled={busy === 'admin'} className="px-4 py-2 rounded-lg bg-red-500 text-white text-xs font-bold">Open live round</button>}
            <button onClick={() => admin(false, true)} disabled={busy === 'admin'} className="px-3 py-2 rounded-lg border border-white/15 text-xs font-semibold text-white/70 flex items-center gap-1.5"><RotateCcw className="w-3.5 h-3.5" />Reset</button>
            <Link to="/sessions/live/screen" target="_blank" className="px-3 py-2 rounded-lg border border-white/15 text-xs font-semibold text-white/70">Big screen</Link>
          </div>
        )}

        {state.judge && !bigScreen && (
          <div className={`rounded-2xl p-3 text-sm font-semibold ${state.open ? 'bg-lime-400/10 text-lime-300' : 'bg-white/[0.04] text-white/50'}`}>
            {state.open ? (left > 0 ? `Your picks: ${mine.size} of ${perJudge}. Tap an act to vote, tap again to take it back.` : `All ${perJudge} picks in. Tap one to take it back.`) : 'You are a judge. The buttons light up when the round opens.'}
          </div>
        )}
        {err && <p className="text-sm text-red-400">{err}</p>}

        <div className="space-y-2.5">
          {ranked.map((e, i) => {
            const v = tally[e.id] || 0, pct = top ? Math.round((v / top) * 100) : 0, picked = mine.has(e.id), leading = v > 0 && v === top;
            return (
              <div key={e.id} className={`relative overflow-hidden rounded-2xl border ${picked ? 'border-lime-400' : leading ? 'border-lime-400/50' : 'border-white/[0.08]'} bg-white/[0.03]`}>
                <div className="absolute inset-y-0 left-0 bg-lime-400/[0.16] transition-all duration-700 ease-out" style={{ width: `${pct}%` }} />
                <div className={`relative flex items-center gap-3 ${bigScreen ? 'p-5' : 'p-3'}`}>
                  <span className={`w-7 text-center font-extrabold tabular-nums ${bigScreen ? 'text-3xl w-12' : 'text-base'} ${leading ? 'text-lime-400' : 'text-white/40'}`}>{i + 1}</span>
                  {e.track?.cover_artwork_url && <img src={e.track.cover_artwork_url} alt="" className={`${bigScreen ? 'w-16 h-16' : 'w-10 h-10'} rounded-lg object-cover`} />}
                  <div className="flex-1 min-w-0">
                    <p className={`font-bold truncate ${bigScreen ? 'text-3xl' : 'text-sm'}`}>
                      {leading && <Trophy className={`inline mr-1.5 text-lime-400 ${bigScreen ? 'w-7 h-7' : 'w-4 h-4'}`} />}
                      {e.entrant_full_name}{e.is_group && e.members?.length ? ` + ${e.members.length}` : ''}
                    </p>
                    <p className={`text-white/45 truncate ${bigScreen ? 'text-lg' : 'text-xs'}`}>{e.song?.title || e.track?.title || ''}</p>
                  </div>
                  <span className={`font-extrabold tabular-nums ${bigScreen ? 'text-5xl' : 'text-2xl'}`}>{v}</span>
                  {canVote && (
                    <button onClick={() => toggle(e)} disabled={busy === e.id || (!picked && left <= 0)}
                      className={`ml-1 w-12 h-12 rounded-xl flex items-center justify-center font-bold text-xs ${picked ? 'bg-lime-400 text-black' : 'border border-white/20 text-white/80 disabled:opacity-30'}`}>
                      {busy === e.id ? <Loader className="w-4 h-4 animate-spin" /> : picked ? <Check className="w-5 h-5" /> : 'Vote'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {!ranked.length && <p className="text-sm text-white/40">No acts on the ballot yet.</p>}
        {!user && !bigScreen && <p className="text-xs text-white/35">Judges: <Link to={`/login?redirect=${encodeURIComponent('/sessions/live')}`} className="text-lime-400">sign in</Link> to vote.</p>}
      </div>
    </div>
  );
}
