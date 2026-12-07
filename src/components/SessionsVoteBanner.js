// src/components/SessionsVoteBanner.js
// A strip across the top of every page while Sessions voting is open, so nobody has to go looking for it.
// Shows "the live final is on now" instead while the judges' live round is open.
// Hidden on the Sessions pages themselves (they already are the vote), and for the rest of the day once
// someone closes it with the X.

import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ThumbsUp, X, Radio } from 'lucide-react';
import { supabase } from '../supabaseClient';
import useSchoolSessions from '../hooks/useSchoolSessions';

const HIDE_KEY = 'fm_sessions_banner_hidden';
const today = () => new Date().toISOString().slice(0, 10);

function hiddenToday() {
  try { return localStorage.getItem(HIDE_KEY) === today(); } catch { return false; }
}

export default function SessionsVoteBanner() {
  const location = useLocation();
  const gate = useSchoolSessions();
  const [hidden, setHidden] = useState(hiddenToday);
  const [live, setLive] = useState(false);
  const comp = gate.config?.competition;

  const now = Date.now();
  const opens = comp?.voting_open_at ? new Date(comp.voting_open_at).getTime() : null;
  const closes = comp?.voting_close_at ? new Date(comp.voting_close_at).getTime() : null;
  const votingOpen = !!comp && (!opens || now >= opens) && (!closes || now <= closes);

  // the live round is checked once a minute; it only matters on the day
  useEffect(() => {
    if (!comp?.id) return undefined;
    let stop = false;
    const look = async () => {
      const { data } = await supabase.rpc('sessions_live_state', { p_competition_id: comp.id });
      if (!stop) setLive(!!data?.open);
    };
    look();
    const t = setInterval(look, 60000);
    return () => { stop = true; clearInterval(t); };
  }, [comp?.id]);

  const onSessions = /^\/(school)?sessions/.test(location.pathname);
  if (gate.loading || !gate.enabled || onSessions) return null;   // voting is open to everyone, wherever they are
  if (!live && (!votingOpen || hidden)) return null;

  const closeDay = closes ? new Date(closes).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' }) : null;
  const hide = () => { try { localStorage.setItem(HIDE_KEY, today()); } catch { /* private window */ } setHidden(true); };

  return (
    // On a phone the app's floating header (live, bell, profile) sits over the top of every page, so the
    // banner starts below it; on a desktop there is no floating header.
    <div className="px-3 md:px-8 fm-sessions-banner">
      <style>{`.fm-sessions-banner { padding-top: calc(max(env(safe-area-inset-top, 0px), 12px) + 52px); } @media (min-width: 768px) { .fm-sessions-banner { padding-top: 1.5rem; } }`}</style>
      <div className="relative overflow-hidden rounded-2xl border border-lime-400/40 bg-gradient-to-r from-lime-400/[0.16] via-lime-400/[0.07] to-transparent">
        <Link to={live ? '/sessions/live' : '/sessions/vote'} className="flex items-center gap-3 p-3 pr-11">
          <span className="w-10 h-10 rounded-xl bg-lime-400 text-black flex items-center justify-center flex-shrink-0">
            {live ? <Radio className="w-5 h-5" /> : <ThumbsUp className="w-5 h-5" />}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold text-white leading-tight">
              {live ? 'The Sessions final is live now' : 'Sessions voting is open'}
            </span>
            <span className="block text-xs text-white/60 leading-snug mt-0.5">
              {live
                ? 'Watch the judges vote as it happens.'
                : `Watch the covers and vote for your favourite${closeDay ? `. Closes ${closeDay}` : ''}.`}
            </span>
          </span>
          <span className="hidden sm:inline-flex px-3 py-2 rounded-lg bg-lime-400 text-black text-xs font-bold flex-shrink-0">
            {live ? 'Watch' : 'Vote now'}
          </span>
        </Link>
        {!live && (
          <button onClick={hide} aria-label="Hide for today"
            className="absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center text-white/40 hover:text-white hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
