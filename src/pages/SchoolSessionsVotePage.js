// src/pages/SchoolSessionsVotePage.js
// /sessions/vote (and the /schoolsessions/vote alias): the People's Choice vote.
// Every entry is on the page with its performance and one big Vote button, so the vote is the obvious
// thing to do. Everyone has 1 vote, judges and admins have 3, and a vote can be taken back while voting
// is open (sessions_cast_vote / sessions_take_back_vote in supabase/sessions_voting_v2.sql).
// The top 20 by votes go through to the judges; the line is drawn where 20 ends.

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { GraduationCap, Loader, Play, Check, ThumbsUp, Trophy, Search, Share2, Radio, Undo2, Clock, Flame } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { screen } from '../utils/track';
import TikTokEmbed from '../components/TikTokEmbed';
import { useAuth } from '../contexts/AuthContext';
import useSchoolSessions from '../hooks/useSchoolSessions';
import SessionsWinnersBanner from '../components/SessionsWinnersBanner';

const SHORTLIST_SIZE = 20;   // mirrors school_sessions_config.shortlist_size; this only draws the line

// How hot an entry is right now: how close it is to the leader, lifted by the votes it picked up while this page
// has been open. Drawn as a thermometer beside each entry.
function heatOf(votes, top, gained) {
  const share = top > 0 ? votes / top : 0;
  return Math.max(0.04, Math.min(1, share * 0.8 + Math.min(1, gained / 5) * 0.35));
}
const HEAT_WORD = h => h > 0.85 ? 'ON FIRE' : h > 0.6 ? 'HOT' : h > 0.35 ? 'WARM' : h > 0.15 ? 'RISING' : 'COLD';
function HeatMeter({ heat, gained, vertical = true }) {
  const pct = Math.round(heat * 100);
  const grad = 'linear-gradient(0deg, #38bdf8 0%, #a3e635 35%, #facc15 60%, #fb923c 78%, #ef4444 100%)';
  if (!vertical) return (
    <div className="flex items-center gap-2">
      <Flame className={`w-4 h-4 flex-shrink-0 ${heat > 0.6 ? 'text-orange-400' : 'text-white/30'}`} />
      <div className="flex-1 h-2.5 rounded-full bg-white/[0.06] overflow-hidden"><div className="h-full rounded-full transition-all duration-1000" style={{ width: `${pct}%`, background: grad.replace('0deg', '90deg') }} /></div>
      <span className="text-[10px] font-black tracking-wider text-white/60 w-14 text-right">{HEAT_WORD(heat)}</span>
    </div>
  );
  return (
    <div className="h-full flex flex-col items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] py-4">
      <Flame className={`w-6 h-6 ${heat > 0.6 ? 'text-orange-400 animate-pulse' : 'text-white/30'}`} />
      <div className="relative flex-1 w-5 min-h-[160px] rounded-full bg-white/[0.06] overflow-hidden">
        <div className="absolute inset-x-0 bottom-0 rounded-full transition-all duration-1000 ease-out" style={{ height: `${pct}%`, background: grad, backgroundSize: '100% 260px', backgroundPosition: 'bottom' }} />
        {[25, 50, 75].map(t => <span key={t} className="absolute inset-x-0 h-px bg-black/40" style={{ bottom: `${t}%` }} />)}
      </div>
      <span className="text-[11px] font-black tracking-wider">{HEAT_WORD(heat)}</span>
      {gained > 0 && <span className="text-[10px] font-bold text-lime-400">+{gained} just now</span>}
    </div>
  );
}

function phaseFromDates(comp) {
  if (!comp) return 'unknown';
  const now = Date.now();
  const open = comp.voting_open_at ? new Date(comp.voting_open_at).getTime() : null;
  const close = comp.voting_close_at ? new Date(comp.voting_close_at).getTime() : null;
  if (close && now > close) return 'closed';
  if (open && now < open) return 'not_open';
  return 'open';
}

function timeLeft(iso) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), m = Math.floor((ms % 3600000) / 60000);
  if (d > 0) return `${d} day${d === 1 ? '' : 's'} ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m} min left`;
}

export default function SchoolSessionsVotePage() {
  React.useEffect(() => screen('sessions_vote'), []);

  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const gate = useSchoolSessions();
  const [entries, setEntries] = useState([]);
  const [voteCounts, setVoteCounts] = useState({});
  const firstCounts = React.useRef(null);   // the counts when this page opened: what came in since is the heat
  const [mine, setMine] = useState({ allowance: 1, judge: false, entries: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);   // { kind: 'ok' | 'err', text }
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState('top');
  const [live, setLive] = useState(false);
  const [, tick] = useState(0);

  const comp = gate.config?.competition;
  const phase = phaseFromDates(comp);

  const loadCounts = useCallback(async () => {
    if (!comp?.id) return;
    const { data: counts } = await supabase.rpc('get_school_sessions_vote_counts', { p_competition_id: comp.id });
    const map = {};
    (counts || []).forEach(c => { map[c.entry_id] = Number(c.votes); });
    if (!firstCounts.current) firstCounts.current = map;
    setVoteCounts(map);
  }, [comp?.id]);

  const load = useCallback(async () => {
    if (!comp?.id) return;
    setLoading(true);
    const { data } = await supabase
      .from('school_sessions_entries')
      .select('id, entrant_full_name, is_winner, is_finalist, is_group, entrant_tiktok_handle, tiktok_video_url, tiktok_video_id, song:school_sessions_shortlist_songs(title), track:tracks(title, slug, cover_artwork_url), school:school_sessions_schools(name), school_name_freetext, members:school_sessions_entry_members(member_name)')
      .eq('competition_id', comp.id);
    setEntries(data || []);
    await loadCounts();
    if (user) {
      const { data: me } = await supabase.rpc('sessions_my_votes', { p_competition_id: comp.id });
      if (me) setMine(me);
    }
    const { data: ls } = await supabase.rpc('sessions_live_state', { p_competition_id: comp.id });
    setLive(!!ls?.open);
    setLoading(false);
  }, [comp?.id, user, loadCounts]);

  useEffect(() => { load(); }, [load]);
  // the counts keep moving while people vote; refresh them every 20 seconds, and the clock every minute
  useEffect(() => {
    const a = setInterval(loadCounts, 20000), b = setInterval(() => tick(n => n + 1), 60000);
    return () => { clearInterval(a); clearInterval(b); };
  }, [loadCounts]);

  const say = (kind, text) => { setMessage({ kind, text }); setTimeout(() => setMessage(m => (m && m.text === text ? null : m)), 4000); };

  const vote = async (entry) => {
    if (!user) { navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`); return; }
    setBusy(entry.id);
    const { data, error } = await supabase.rpc('sessions_cast_vote', { p_entry_id: entry.id });
    if (error) say('err', error.message || 'Could not cast your vote, please try again.');
    else {
      setMine(data);
      setVoteCounts(prev => ({ ...prev, [entry.id]: (prev[entry.id] || 0) + 1 }));
      say('ok', `You voted for ${entry.entrant_full_name}. Share it so they get more.`);
    }
    setBusy(null);
  };

  const takeBack = async (entry) => {
    setBusy(entry.id);
    const { data, error } = await supabase.rpc('sessions_take_back_vote', { p_entry_id: entry.id });
    if (error) say('err', error.message || 'Could not take that vote back.');
    else {
      setMine(data);
      setVoteCounts(prev => ({ ...prev, [entry.id]: Math.max(0, (prev[entry.id] || 0) - 1) }));
      say('ok', 'Vote taken back. You can vote again.');
    }
    setBusy(null);
  };

  const share = async (entry) => {
    const url = `${window.location.origin}/sessions/entry/${entry.id}`;
    const text = `Vote for ${entry.entrant_full_name} in Feelz Machine Sessions`;
    try {
      if (navigator.share) { await navigator.share({ title: text, text, url }); return; }
      await navigator.clipboard.writeText(url);
      say('ok', 'Link copied.');
    } catch { /* closed the share sheet */ }
  };

  const ranked = useMemo(() => [...entries].sort((a, b) => (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0)), [entries, voteCounts]);
  const rankOf = useMemo(() => { const m = {}; ranked.forEach((e, i) => { m[e.id] = i; }); return m; }, [ranked]);
  // the votes it takes to be in: whatever number 20 has. Anyone level with number 20 goes through too
  const cutVotes = ranked.length > SHORTLIST_SIZE ? (voteCounts[ranked[SHORTLIST_SIZE - 1].id] || 0) : 0;
  const goesThrough = id => ranked.length <= SHORTLIST_SIZE || (cutVotes > 0 ? (voteCounts[id] || 0) >= cutVotes : rankOf[id] < SHORTLIST_SIZE);
  const cutAt = ranked.findIndex(e => !goesThrough(e.id)), cutIdx = cutAt < 0 ? ranked.length : cutAt;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = order === 'top' ? ranked : [...entries].sort((a, b) => (a.entrant_full_name || '').localeCompare(b.entrant_full_name || ''));
    if (!q) return list;
    return list.filter(e => [e.entrant_full_name, e.entrant_tiktok_handle, e.song?.title, e.track?.title, e.school?.name, e.school_name_freetext]
      .some(v => (v || '').toLowerCase().includes(q)));
  }, [ranked, entries, order, query]);

  if (gate.loading || (gate.enabled && loading)) {
    return <div className="min-h-screen bg-black flex items-center justify-center"><Loader className="w-5 h-5 text-white/30 animate-spin" /></div>;
  }

  if (!gate.enabled || !comp) {   // anyone anywhere can vote; only entering is limited by country
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center px-6 text-center space-y-3">
        <GraduationCap className="w-8 h-8 text-white/20" />
        <h1 className="text-lg font-bold text-white">Voting isn't open here</h1>
        <p className="text-sm text-white/40 max-w-xs"><Link to="/sessions/about" className="text-lime-400">Back to Sessions</Link></p>
      </div>
    );
  }

  const totalVotes = Object.values(voteCounts).reduce((a, b) => a + b, 0);
  const used = mine.entries?.length || 0;
  const left = Math.max(0, (mine.allowance || 1) - used);
  const votedFor = new Set(mine.entries || []);
  const clock = phase === 'open' ? timeLeft(comp?.voting_close_at) : null;
  const searching = !!query.trim();

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="px-4 md:px-6 pt-6 pb-36 max-w-5xl xl:max-w-7xl mx-auto space-y-5">

        {/* header: on a phone the voting badge sits under the name, clear of the app's floating buttons (live, bell, profile) */}
        <div className="flex flex-col items-start gap-2 md:flex-row md:items-center md:justify-between">
          <Link to="/sessions/about" className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg border border-lime-400 flex items-center justify-center text-lime-400 font-bold text-xs">FM</div>
            <div>
              <p className="font-bold text-sm leading-none">FEELZ MACHINE</p>
              <p className="text-[10px] text-white/30 tracking-wider mt-0.5">SESSIONS</p>
            </div>
          </Link>
          {phase === 'open' && (
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-lime-400 bg-lime-400/10 px-2.5 py-1 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400 animate-pulse" />VOTING OPEN
            </span>
          )}
          {phase === 'closed' && <span className="text-[11px] font-bold text-white/40 bg-white/5 px-2.5 py-1 rounded-full">VOTING CLOSED</span>}
          <Link to="/sessions/about" className="text-[11px] font-semibold text-white/70 border border-white/15 px-2.5 py-1 rounded-full hover:text-white">Prizes, rules and how to enter</Link>
        </div>

        <SessionsWinnersBanner compId={comp?.id} />

        {live && (
          <Link to="/sessions/live" className="flex items-center gap-3 rounded-2xl bg-red-500/15 border border-red-500/40 p-3">
            <Radio className="w-5 h-5 text-red-400 flex-shrink-0" />
            <span className="flex-1 text-sm font-semibold">The final is live now. Watch the judges vote.</span>
            <span className="text-xs font-bold text-red-300">Open</span>
          </Link>
        )}

        {/* title and how it works */}
        <div className="rounded-3xl border border-white/[0.08] bg-gradient-to-br from-lime-400/[0.14] via-lime-400/[0.04] to-transparent p-5 md:p-8 space-y-5">
          <div>
            <p className="text-[11px] font-bold tracking-[0.25em] text-lime-400">COVER COMPETITION · SEASON 1</p>
            <h1 className="text-3xl md:text-5xl font-extrabold leading-tight mt-1">People's Choice</h1>
            <p className="text-sm md:text-base text-white/60 mt-2 max-w-2xl">
              Your vote decides who goes through. The top {SHORTLIST_SIZE} go to the live final, where the judges and everyone watching cut them to 10, and the judges pick the winner.
            </p>
          </div>
          <ol className="grid grid-cols-3 gap-2 md:gap-4 text-center">
            {[['1', 'Watch', 'Tap play on a cover'], ['2', 'Vote', 'Tap the green Vote button'], ['3', 'Share', 'Send it to your people']].map(([n, t, s]) => (
              <li key={n} className="rounded-2xl bg-black/40 border border-white/[0.06] px-2 py-3 md:py-5">
                <span className="mx-auto w-7 h-7 md:w-9 md:h-9 rounded-full bg-lime-400 text-black text-sm md:text-base font-extrabold flex items-center justify-center">{n}</span>
                <p className="text-xs md:text-base font-bold mt-2">{t}</p>
                <p className="text-[10px] md:text-xs text-white/45 leading-snug mt-0.5">{s}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/50">
            <span>{entries.length} entr{entries.length === 1 ? 'y' : 'ies'}</span>
            {totalVotes > 0 && <span>{totalVotes} vote{totalVotes === 1 ? '' : 's'} so far</span>}
            {clock && <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{clock}</span>}
          </div>
        </div>

        {phase === 'not_open' && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-white/60">
            Voting opens {comp?.voting_open_at ? new Date(comp.voting_open_at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' }) : 'soon'}. Watch the covers now and come back to vote.
          </div>
        )}

        {/* search and order */}
        {entries.length > 3 && (
          <div className="flex gap-2">
            <label className="flex-1 min-w-0 flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 overflow-hidden">
              <Search className="w-4 h-4 text-white/35 flex-shrink-0" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find an entrant, song or school"
                className="flex-1 min-w-0 w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-white/30 text-ellipsis" />
            </label>
            <div className="flex flex-shrink-0 rounded-xl bg-white/[0.05] border border-white/[0.08] p-1 text-xs font-semibold">
              {[['top', 'Top'], ['az', 'A to Z']].map(([k, l]) => (
                <button key={k} onClick={() => setOrder(k)} className={`px-3 rounded-lg whitespace-nowrap ${order === k ? 'bg-white text-black' : 'text-white/50'}`}>{l}</button>
              ))}
            </div>
          </div>
        )}

        {entries.length === 0 && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-white/50">
            No entries yet. <Link to="/sessions" className="text-lime-400">Be the first</Link>.
          </div>
        )}
        {entries.length > 0 && shown.length === 0 && <p className="text-sm text-white/40 text-center py-6">Nobody matches that.</p>}

        {/* Two columns of performances on a wide screen, one on a phone or a narrow window. In two columns the
            heat meter moves inside each card, under the buttons, so the cards keep their width. */}
        <div className="space-y-4 xl:space-y-0 xl:grid xl:grid-cols-2 xl:gap-5 xl:items-start">
          {shown.map((f, idx) => {
            const rank = rankOf[f.id];
            const votes = voteCounts[f.id] || 0;
            const mineHere = votedFor.has(f.id);
            const inShortlist = goesThrough(f.id);
            const cutHere = order === 'top' && !searching && idx === cutIdx && shown.length > cutIdx;
            const cover = f.track?.cover_artwork_url;
            const topVotes = ranked.length ? (voteCounts[ranked[0].id] || 0) : 0;
            const gained = Math.max(0, votes - ((firstCounts.current || {})[f.id] || 0));
            const heat = heatOf(votes, topVotes, gained);
            return (
              <React.Fragment key={f.id}>
                {cutHere && (
                  <div className="flex items-center gap-3 py-1 xl:col-span-2">
                    <span className="h-px flex-1 bg-white/[0.15]" />
                    <span className="text-[10px] font-bold uppercase tracking-widest text-white/40">Top {SHORTLIST_SIZE} go through. Below needs votes</span>
                    <span className="h-px flex-1 bg-white/[0.15]" />
                  </div>
                )}
                <div className="md:grid md:grid-cols-[minmax(0,1fr)_120px] md:gap-4 xl:block">
                <article className={`md:max-w-[640px] xl:max-w-none rounded-2xl border overflow-hidden ${mineHere ? 'border-lime-400 bg-lime-400/[0.06]' : f.is_winner ? 'border-lime-400/60 bg-white/[0.03]' : 'border-white/[0.08] bg-white/[0.03]'}`}>
                  <div className="flex items-center gap-3 p-4">
                    <span className={`w-8 text-center text-lg font-extrabold tabular-nums ${inShortlist ? 'text-lime-400' : 'text-white/25'}`}>{rank + 1}</span>
                    <div className="w-14 h-14 md:w-20 md:h-20 rounded-xl bg-white/[0.06] overflow-hidden flex-shrink-0">
                      {cover ? <img src={cover} alt="" className="w-full h-full object-cover" loading="lazy" /> : <div className="w-full h-full flex items-center justify-center text-white/20 text-xs font-bold">FM</div>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {f.is_winner && <span className="flex items-center gap-1 text-[10px] font-bold text-lime-400 bg-lime-400/10 px-1.5 py-0.5 rounded"><Trophy className="w-3 h-3" />WINNER</span>}
                        {f.is_finalist && !f.is_winner && <span className="text-[10px] font-bold text-amber-300 bg-amber-400/10 px-1.5 py-0.5 rounded">FINALIST</span>}
                        {rank === 0 && votes > 0 && <span className="text-[10px] font-bold text-pink-300 bg-pink-400/10 px-1.5 py-0.5 rounded">PEOPLE'S CHOICE</span>}
                      </div>
                      <p className="font-bold text-base text-white truncate">{f.entrant_full_name}{f.is_group && f.members?.length > 0 ? ` + ${f.members.length}` : ''}</p>
                      <p className="text-xs text-white/45 truncate">
                        {f.song?.title || f.track?.title || 'Untitled cover'}
                        {(f.school?.name || f.school_name_freetext) ? ` · ${f.school?.name || f.school_name_freetext}` : ''}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-lg font-extrabold tabular-nums leading-none">{votes}</p>
                      <p className="text-[10px] text-white/40 mt-0.5">vote{votes === 1 ? '' : 's'}</p>
                    </div>
                  </div>

                  {f.tiktok_video_url ? (
                    <div className="px-4">
                      <TikTokEmbed url={f.tiktok_video_url} videoId={f.tiktok_video_id} title={`${f.entrant_full_name} on TikTok`} />
                    </div>
                  ) : (
                    <Link to={`/sessions/entry/${f.id}`} state={{ from: 'vote' }} className="mx-4 flex items-center justify-center gap-2 rounded-xl bg-white/[0.05] py-3 text-sm text-white/70">
                      <Play className="w-4 h-4" />Watch the performance
                    </Link>
                  )}

                  <div className="p-4 flex items-center gap-2">
                    {phase === 'open' && (mineHere ? (
                      <>
                        <span className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-lime-400/15 text-lime-400 py-3 text-sm font-bold">
                          <Check className="w-4 h-4" />Your vote
                        </span>
                        <button onClick={() => takeBack(f)} disabled={busy === f.id}
                          className="flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-3 text-xs font-semibold text-white/70 disabled:opacity-50">
                          {busy === f.id ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}Take back
                        </button>
                      </>
                    ) : (
                      <button onClick={() => vote(f)} disabled={busy === f.id || (user && left === 0)}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-lime-400 text-black py-3 text-sm font-extrabold disabled:bg-white/10 disabled:text-white/35">
                        {busy === f.id ? <Loader className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />}
                        {!user ? 'Sign in to vote' : left === 0 ? 'No votes left' : `Vote for ${(f.entrant_full_name || '').split(' ')[0]}`}
                      </button>
                    ))}
                    {phase !== 'open' && <span className="flex-1 text-xs text-white/35">{phase === 'closed' ? 'Voting has closed.' : 'Voting opens soon.'}</span>}
                    <button onClick={() => share(f)} aria-label={`Share ${f.entrant_full_name}'s entry`}
                      className="w-11 h-11 rounded-xl border border-white/15 flex items-center justify-center text-white/70 flex-shrink-0">
                      <Share2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="px-4 pb-4 md:hidden xl:block"><HeatMeter heat={heat} gained={gained} vertical={false} /></div>
                </article>
                <div className="hidden md:block xl:hidden"><HeatMeter heat={heat} gained={gained} /></div>
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* what you have left, always in view */}
      {phase === 'open' && entries.length > 0 && (
        <div className="fixed inset-x-0 z-40 px-4 md:pl-72 pointer-events-none" style={{ bottom: 'calc(80px + var(--safe-area-bottom, 0px))' }}>
          <div className="max-w-5xl xl:max-w-7xl mx-auto pointer-events-auto md:pr-[136px] xl:pr-0">
            {message && (
              <div className={`mb-2 rounded-xl px-4 py-2.5 text-sm font-semibold ${message.kind === 'err' ? 'bg-red-500 text-white' : 'bg-white text-black'}`}>{message.text}</div>
            )}
            {/* the votes bar stands out from the cards behind it: lime while there are votes to give, white once they're in */}
            <div className={`rounded-2xl px-4 py-3.5 flex items-center gap-3 shadow-[0_10px_40px_rgba(0,0,0,0.7)] ring-2 ${!user || left > 0 ? 'bg-lime-400 text-black ring-lime-200/60' : 'bg-white text-black ring-white/60'}`}>
              <span className="flex gap-1.5">
                {Array.from({ length: mine.allowance || 1 }).map((_, i) => (
                  <span key={i} className={`w-3.5 h-3.5 rounded-full ${i < used ? 'bg-black' : 'border-2 border-black/50'}`} />
                ))}
              </span>
              <span className="flex-1 text-sm font-extrabold">
                {!user ? 'Sign in to vote. Everyone gets one vote.'
                  : left > 0 ? `You have ${left} vote${left === 1 ? '' : 's'} left${mine.judge ? ' (judges get 3)' : ''}.`
                    : 'All your votes are in. Take one back to change it.'}
              </span>
              {!user && <Link to={`/login?redirect=${encodeURIComponent(location.pathname)}`} className="text-xs font-extrabold bg-black text-lime-400 rounded-lg px-3 py-1.5">Sign in</Link>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
