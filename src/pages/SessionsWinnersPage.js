// src/pages/SessionsWinnersPage.js
// /sessions/winners: the season's results. The winner, the runner-up and the second runner-up as the judges placed
// them at the live final (school_sessions_entries.final_place, set from the host controls), with their
// performances, what each of them wins, and the way to everyone else's entries.

import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, Medal, Loader, Play, Trophy, Music2, Gift } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { screen as track } from '../utils/track';
import TikTokEmbed from '../components/TikTokEmbed';
import useSchoolSessions from '../hooks/useSchoolSessions';

const PLACES = {
  1: { word: 'Winner', tone: 'from-yellow-300/25 via-lime-400/10 to-transparent', ring: 'border-yellow-300/60', ink: 'text-yellow-300', icon: Crown,
    prizes: ['R10,000: R5,000 in cash and R5,000 in studio equipment', 'A song recorded in Steve C-SA\'s studio, released on Feelz Machine', '6 months of Feelz Machine Premium'] },
  2: { word: 'Runner-up', tone: 'from-white/15 to-transparent', ring: 'border-white/30', ink: 'text-white', icon: Medal, prizes: ['6 months of Feelz Machine Premium'] },
  3: { word: 'Second runner-up', tone: 'from-orange-400/15 to-transparent', ring: 'border-orange-300/40', ink: 'text-orange-300', icon: Medal, prizes: ['3 months of Feelz Machine Premium'] },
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
  const comp = gate.config?.competition, season = gate.config?.season || 1;
  const [rows, setRows] = useState(null);

  useEffect(() => {
    if (!comp?.id) return;
    supabase.from('school_sessions_entries')
      .select('id, entrant_full_name, is_group, final_place, tiktok_video_url, tiktok_video_id, song:school_sessions_shortlist_songs(title), track:tracks(title, slug, cover_artwork_url), members:school_sessions_entry_members(member_name)')
      .eq('competition_id', comp.id).not('final_place', 'is', null).order('final_place')
      .then(({ data }) => setRows(data || []));
  }, [comp?.id]);

  if (gate.loading || (comp && rows === null)) return <div className="min-h-screen bg-black flex items-center justify-center"><Loader className="w-5 h-5 text-white/30 animate-spin" /></div>;
  const winner = (rows || []).find(r => r.final_place === 1), others = (rows || []).filter(r => r.final_place > 1);

  return (
    <div className="min-h-screen bg-black text-white px-4 pb-32 fm-winners">
      <style>{`.fm-winners { padding-top: calc(max(env(safe-area-inset-top, 0px), 12px) + 64px); } @media (min-width: 768px) { .fm-winners { padding-top: 2rem; } }`}</style>
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <p className="text-[11px] tracking-[0.3em] text-lime-400 font-bold">FEELZ MACHINE SESSIONS</p>
          <h1 className="text-3xl md:text-5xl font-black leading-tight">Season {season} winners</h1>
          <p className="text-sm text-white/55 mt-1">Chosen by the judges at the live final, from the top 10 the judges and the audience voted through.</p>
        </div>

        {!winner && <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-sm text-white/60">The winners are announced at the live final. <Link to="/sessions" className="text-lime-400 font-semibold">Back to Sessions</Link></div>}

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

        {others.length > 0 && <div className="grid md:grid-cols-2 gap-4">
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

        <div className="grid sm:grid-cols-2 gap-3">
          <Link to="/sessions/vote" className="flex items-center justify-center gap-2 rounded-xl bg-white/[0.06] border border-white/10 py-3.5 text-sm font-bold"><Music2 className="w-4 h-4 text-lime-400" />Every entry this season</Link>
          <Link to="/sessions/about" className="flex items-center justify-center gap-2 rounded-xl bg-white/[0.06] border border-white/10 py-3.5 text-sm font-bold"><Trophy className="w-4 h-4 text-lime-400" />About Sessions</Link>
        </div>
      </div>
    </div>
  );
}
