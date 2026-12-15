// src/components/SessionsWinnersBanner.js
// Once the season's winners are placed at the live final, a banner that names the winner and opens /sessions/winners.
// Shows nothing before then.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, ChevronRight } from 'lucide-react';
import { supabase } from '../supabaseClient';

export default function SessionsWinnersBanner({ compId, className = '' }) {
  const [win, setWin] = useState(null);
  useEffect(() => {
    if (!compId) return;
    supabase.from('school_sessions_entries').select('id, entrant_full_name, track:tracks(cover_artwork_url)')
      .eq('competition_id', compId).eq('final_place', 1).maybeSingle()
      .then(({ data }) => setWin(data || null), () => setWin(null));
  }, [compId]);
  if (!win) return null;
  const cover = win.track?.cover_artwork_url;
  return (
    <Link to="/sessions/winners" className={`flex items-center gap-3 rounded-2xl bg-gradient-to-r from-yellow-300 to-lime-400 text-black p-3 pr-4 shadow-[0_10px_40px_rgba(163,230,53,0.25)] ${className}`}>
      {cover ? <img src={cover} alt="" className="w-12 h-12 rounded-xl object-cover flex-shrink-0" /> : <span className="w-12 h-12 rounded-xl bg-black/15 flex items-center justify-center flex-shrink-0"><Crown className="w-6 h-6" /></span>}
      <span className="flex-1 min-w-0">
        <span className="block text-[10px] font-black tracking-[0.25em]">THE WINNERS ARE IN</span>
        <span className="block text-base font-black truncate">{win.entrant_full_name} wins Sessions</span>
      </span>
      <span className="flex items-center gap-1 text-xs font-extrabold whitespace-nowrap">See the winners<ChevronRight className="w-4 h-4" /></span>
    </Link>
  );
}
