// src/components/SessionsSeasonResults.js
// A finished season's results on the Sessions page: the winner, the runner-up and the second runner-up as the
// judges placed them at the live final (school_sessions_entries.final_place), with what each of them won.
//
// SessionsSeasonResults shows one season. SessionsPastSeasons lists every earlier season under the current one,
// newest first, so Season 1 stays on the page once Season 2 is running.

import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, Medal, Trophy, ChevronRight, Play } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { PLACE_PRIZES, PLACE_WORD } from '../utils/sessionsPrizes';

const INK = { 1: 'text-yellow-300', 2: 'text-white', 3: 'text-orange-300' };
const RING = { 1: 'border-yellow-300/60', 2: 'border-white/25', 3: 'border-orange-300/40' };
const TONE = { 1: 'from-yellow-300/20 via-lime-400/10 to-transparent', 2: 'from-white/10 to-transparent', 3: 'from-orange-400/10 to-transparent' };
const who = e => (e.entrant_full_name || '') + (e.is_group && e.members?.length ? ` + ${e.members.length}` : '');

function Cover({ e, size }) {
  const url = e?.track?.cover_artwork_url;
  return url ? <img src={url} alt="" className="rounded-xl object-cover flex-shrink-0" style={{ width: size, height: size }} />
    : <div className="rounded-xl bg-white/[0.07] flex items-center justify-center text-white/30 font-black flex-shrink-0" style={{ width: size, height: size, fontSize: size / 4 }}>FM</div>;
}

export default function SessionsSeasonResults({ compId, season, title = true }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!compId) return;
    supabase.from('school_sessions_entries')
      .select('id, entrant_full_name, is_group, final_place, song:school_sessions_shortlist_songs(title), track:tracks(title, cover_artwork_url), members:school_sessions_entry_members(member_name)')
      .eq('competition_id', compId).not('final_place', 'is', null).order('final_place')
      .then(({ data }) => setRows(data || []), () => setRows([]));
  }, [compId]);

  if (!rows || rows.length === 0) return null;
  const winner = rows.find(r => r.final_place === 1), others = rows.filter(r => r.final_place > 1);

  return (
    <div className="space-y-4">
      {title && (
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-widest uppercase">Season {season} results</p>
            <p className="text-xs text-white/45 mt-0.5">Placed by the judges at the live final.</p>
          </div>
          <Link to={`/sessions/winners?season=${season}`} className="flex items-center gap-1 text-xs font-bold text-lime-400 whitespace-nowrap">Winners page<ChevronRight className="w-4 h-4" /></Link>
        </div>
      )}

      {winner && (
        <Link to={`/sessions/winners?season=${season}`} className={`block rounded-2xl border ${RING[1]} bg-gradient-to-br ${TONE[1]} p-4 lg:p-5 space-y-3`}>
          <div className="flex items-center gap-4">
            <Cover e={winner} size={84} />
            <div className="min-w-0">
              <p className={`flex items-center gap-1.5 text-[11px] font-black tracking-[0.25em] ${INK[1]}`}><Crown className="w-4 h-4" />WINNER</p>
              <p className="text-2xl lg:text-3xl font-black leading-tight break-words">{who(winner)}</p>
              <p className="text-xs text-white/55 truncate">{winner.song?.title || winner.track?.title || ''}</p>
            </div>
          </div>
          <ul className="space-y-1">
            {PLACE_PRIZES[1].map(t => <li key={t} className="text-sm text-white/85 flex gap-2"><Trophy className={`w-4 h-4 flex-shrink-0 mt-0.5 ${INK[1]}`} />{t}</li>)}
          </ul>
          <p className="flex items-center gap-1.5 text-xs font-extrabold text-lime-300"><Play className="w-3.5 h-3.5" />Watch the winning performance</p>
        </Link>
      )}

      {others.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-3">
          {others.map(e => (
            <Link key={e.id} to={`/sessions/entry/${e.id}`} className={`block rounded-2xl border ${RING[e.final_place] || RING[3]} bg-gradient-to-br ${TONE[e.final_place] || TONE[3]} p-4 space-y-2.5`}>
              <div className="flex items-center gap-3">
                <Cover e={e} size={56} />
                <div className="min-w-0">
                  <p className={`flex items-center gap-1 text-[10px] font-black tracking-[0.2em] ${INK[e.final_place] || INK[3]}`}><Medal className="w-3.5 h-3.5" />{(PLACE_WORD[e.final_place] || `Place ${e.final_place}`).toUpperCase()}</p>
                  <p className="text-base font-black leading-tight break-words">{who(e)}</p>
                  <p className="text-[11px] text-white/50 truncate">{e.song?.title || e.track?.title || ''}</p>
                </div>
              </div>
              <ul className="space-y-1">
                {(PLACE_PRIZES[e.final_place] || []).map(t => <li key={t} className="text-xs text-white/75 flex gap-1.5"><Trophy className={`w-3.5 h-3.5 flex-shrink-0 mt-0.5 ${INK[e.final_place] || INK[3]}`} />{t}</li>)}
              </ul>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// Every earlier season, newest first. Seasons are the Sessions competitions with a season number set
// (competitions.sessions_season); the one running now is left out because the page above is already about it.
export function SessionsPastSeasons({ currentCompId }) {
  const [seasons, setSeasons] = useState([]);
  useEffect(() => {
    let q = supabase.from('competitions').select('id, sessions_season')
      .eq('is_school_sessions', true).not('sessions_season', 'is', null)
      .order('sessions_season', { ascending: false });
    if (currentCompId) q = q.neq('id', currentCompId);
    q.then(({ data }) => setSeasons(data || []), () => setSeasons([]));
  }, [currentCompId]);
  if (seasons.length === 0) return null;
  return (
    <div className="space-y-8">
      {seasons.map(s => <SessionsSeasonResults key={s.id} compId={s.id} season={s.sessions_season} />)}
    </div>
  );
}
