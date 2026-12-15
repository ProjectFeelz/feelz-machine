// src/pages/SessionsWinnersPage.js
// /sessions/winners: the season's results. The winner, the runner-up and the second runner-up as the judges placed
// them at the live final (school_sessions_entries.final_place, set from the host controls), with their
// performances, what each of them wins, and the way to everyone else's entries.

import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Crown, Medal, Loader, Play, Trophy, Music2, Gift } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { screen as track } from '../utils/track';
import TikTokEmbed from '../components/TikTokEmbed';
import useSchoolSessions from '../hooks/useSchoolSessions';
import { PLACE_PRIZES } from '../utils/sessionsPrizes';

const PLACES = {
  1: { word: 'Winner', tone: 'from-yellow-300/25 via-lime-400/10 to-transparent', ring: 'border-yellow-300/60', ink: 'text-yellow-300', icon: Crown,
    prizes: PLACE_PRIZES[1] },
  2: { word: 'Runner-up', tone: 'from-white/15 to-transparent', ring: 'border-white/30', ink: 'text-white', icon: Medal, prizes: PLACE_PRIZES[2] },
  3: { word: 'Second runner-up', tone: 'from-orange-400/15 to-transparent', ring: 'border-orange-300/40', ink: 'text-orange-300', icon: Medal, prizes: PLACE_PRIZES[3] },
};
const who = e => (e.entrant_full_name || '') + (e.is_group && e.members?.length ? ` + ${e.members.length}` : '');

function Cover({ e, size }) {
  const url = e?.track?.cover_artwork_url;
  return url ? <img src={url} alt="" className="rounded-2xl object-cover flex-shrink-0" style={{ width: size, height: size }} />
    : <div className="rounded-2xl bg-white/[0.07] flex items-center justify-center text-white/30 font-black flex-shrink-0" style={{ width: size, height: size, fontSize: size / 4 }}>FM</div>;
}

export default function SessionsWinnersPage() {
  useEffect(() => track('sessions_winners'), []);
  const gate = useSchoolSessions();
  const comp = gate.config?.competition;
  const [params] = useSearchParams();
  const asked = parseInt(params.get('season'), 10) || null;
  const [rows, setRows] = useState(null);
  const [season, setSeason] = useState(null);
  const [shownComp, setShownComp] = useState(null);

  // Which season: the one in ?season= when given. Otherwise the season running now once it has results, and
  // while a new season is still under way, the most recent season that has them.
  useEffect(() => {
    if (gate.loading) return undefined;
    let dead = false;
    (async () => {
      const { data: list } = await supabase.from('competitions').select('id, sessions_season')
        .eq('is_school_sessions', true).not('sessions_season', 'is', null).order('sessions_season', { ascending: false });
      const all = list || [];
      let order;
      if (asked) order = all.filter(c => c.sessions_season === asked);
      else {
        const cur = comp?.id ? [{ id: comp.id, sessions_season: all.find(c => c.id === comp.id)?.sessions_season || gate.config?.season || 1 }] : [];
        order = [...cur, ...all.filter(c => c.id !== comp?.id)];
      }
      for (const c of order) {
        const { data } = await supabase.from('school_sessions_entries')
          .select('id, entrant_full_name, is_group, final_place, tiktok_video_url, tiktok_video_id, song:school_sessions_shortlist_songs(title), track:tracks(title, slug, cover_artwork_url), members:school_sessions_entry_members(member_name)')
          .eq('competition_id', c.id).not('final_place', 'is', null).order('final_place');
        if (dead) return;
        if ((data || []).length || asked) { setRows(data || []); setSeason(c.sessions_season); setShownComp(c.id); return; }
      }
      if (!dead) { setRows([]); setSeason(asked || gate.config?.season || 1); setShownComp(null); }
    })();
    return () => { dead = true; };
  }, [gate.loading, comp?.id, asked, gate.config?.season]);

  if (gate.loading || rows === null) return <div className="min-h-screen bg-black flex items-center justify-center"><Loader className="w-5 h-5 text-white/30 animate-spin" /></div>;
  const winner = (rows || []).find(r => r.final_place === 1), others = (rows || []).filter(r => r.final_place > 1);

  return (
    <div className="min-h-screen bg-black text-white px-4 pb-32 fm-winners">
      <style>{`.fm-winners { padding-top: calc(max(env(safe-area-inset-top, 0px), 12px) + 64px); } @media (min-width: 768px) { .fm-winners { padding-top: 2rem; } }`}</style>
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <p className="text-[11px] tracking-[0.3em] text-lime-400 font-bold">FEELZ MACHINE SESSIONS</p>
          <h1 className="text-3xl md:text-5xl font-black leading-tight">Season {season} winners</h1>
          <p className="text-sm text-white/55 mt-1">Chosen by the judges at the live final, from the top 10 the judges and the audience voted through.</p>
        </div>

        {!winner && <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-sm text-white/60">The winners are announced at the live final. <Link to="/sessions" className="text-lime-400 font-semibold">Back to Sessions</Link></div>}

        {/* On a wide screen the winner takes the main column and the runner-ups stand beside it; on a phone they stack. */}
        <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-5 lg:items-start">
        {winner && (() => { const P = PLACES[1], I = P.icon; return (
          <section className={`relative overflow-hidden rounded-3xl border ${P.ring} bg-gradient-to-br ${P.tone} p-5 md:p-8 space-y-5`}>
            <div className="flex items-center gap-4 md:gap-6">
              <Cover e={winner} size={window.innerWidth < 640 ? 96 : 150} />
              <div className="min-w-0">
                <p className={`flex items-center gap-2 text-xs md:text-sm font-black tracking-[0.25em] ${P.ink}`}><I className="w-5 h-5" />{P.word.toUpperCase()}</p>
                <h2 className="text-3xl md:text-5xl font-black leading-tight break-words">{who(winner)}</h2>
                <p className="text-sm md:text-lg text-white/60 truncate">{winner.song?.title || winner.track?.title || ''}</p>
              </div>
            </div>
            {winner.tiktok_video_url && <div className="rounded-2xl overflow-hidden"><TikTokEmbed url={winner.tiktok_video_url} videoId={winner.tiktok_video_id} title={`${winner.entrant_full_name} on TikTok`} /></div>}
            <div className="rounded-2xl bg-black/40 border border-white/10 p-4">
              <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-white/50 mb-2"><Gift className="w-4 h-4" />WINS</p>
              <ul className="space-y-1.5">{P.prizes.map(t => <li key={t} className="text-sm font-semibold flex gap-2"><Trophy className={`w-4 h-4 flex-shrink-0 mt-0.5 ${P.ink}`} />{t}</li>)}</ul>
            </div>
            <Link to={`/sessions/entry/${winner.id}`} className="flex items-center justify-center gap-2 rounded-xl bg-lime-400 text-black font-extrabold py-3.5"><Play className="w-4 h-4" />Watch and listen</Link>
          </section>); })()}

        {others.length > 0 && <div className="grid md:grid-cols-2 lg:grid-cols-1 gap-4">
          {others.map(e => { const P = PLACES[e.final_place] || PLACES[3], I = P.icon; return (
            <section key={e.id} className={`rounded-3xl border ${P.ring} bg-gradient-to-br ${P.tone} p-5 space-y-4`}>
              <div className="flex items-center gap-4">
                <Cover e={e} size={80} />
                <div className="min-w-0">
                  <p className={`flex items-center gap-1.5 text-[11px] font-black tracking-[0.2em] ${P.ink}`}><I className="w-4 h-4" />{P.word.toUpperCase()}</p>
                  <h3 className="text-xl font-black leading-tight break-words">{who(e)}</h3>
                  <p className="text-xs text-white/55 truncate">{e.song?.title || e.track?.title || ''}</p>
                </div>
              </div>
              <ul className="space-y-1">{P.prizes.map(t => <li key={t} className="text-sm text-white/80 flex gap-2"><Trophy className={`w-4 h-4 flex-shrink-0 mt-0.5 ${P.ink}`} />{t}</li>)}</ul>
              <Link to={`/sessions/entry/${e.id}`} className="flex items-center justify-center gap-2 rounded-xl border border-white/20 text-white font-bold py-3"><Play className="w-4 h-4" />Watch and listen</Link>
            </section>); })}
        </div>}
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Link to={shownComp && shownComp === comp?.id ? '/sessions/vote' : '/sessions'} className="flex items-center justify-center gap-2 rounded-xl bg-white/[0.06] border border-white/10 py-3.5 text-sm font-bold"><Music2 className="w-4 h-4 text-lime-400" />{shownComp && shownComp === comp?.id ? 'Every entry this season' : 'Back to Sessions'}</Link>
          <Link to="/sessions/about" className="flex items-center justify-center gap-2 rounded-xl bg-white/[0.06] border border-white/10 py-3.5 text-sm font-bold"><Trophy className="w-4 h-4 text-lime-400" />About Sessions</Link>
        </div>
      </div>
    </div>
  );
}
