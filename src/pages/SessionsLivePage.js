// src/pages/SessionsLivePage.js
// /sessions/live: the Sessions final.
//   Everyone sees the show: the act on stage, the judges' leaderboard, a pop for every vote, and the moments.
//   Everyone watching gets 3 votes a round (the audience is half the score), a judge also gets their voting pad,
//   the host also gets the show controls.
// /sessions/live/screen: the same show full size with sound and nothing else around it, for OBS.
// The pieces live in src/components/SessionsShow.js.

import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Loader } from 'lucide-react';
import { screen as track } from '../utils/track';
import { useAuth } from '../contexts/AuthContext';
import useSchoolSessions from '../hooks/useSchoolSessions';
import { ShowScreen, ShowControls, JudgePad, CrowdPad, SoundToggle, useShowLive } from '../components/SessionsShow';

export default function SessionsLivePage() {
  React.useEffect(() => track('sessions_live'), []);
  const location = useLocation();
  const bigScreen = location.pathname.endsWith('/screen') || new URLSearchParams(location.search).get('screen') === '1';
  const { user } = useAuth();
  const gate = useSchoolSessions();
  const comp = gate.config?.competition;
  const live = useShowLive(comp?.id);
  const [sound, setSound] = useState(bigScreen);

  if (gate.loading || (comp && !live.state)) return <div className="min-h-screen bg-black flex items-center justify-center"><Loader className="w-5 h-5 text-white/30 animate-spin" /></div>;
  if (!gate.enabled || !comp) {
    return <div className="min-h-screen bg-black flex items-center justify-center text-white/50 text-sm"><Link to="/sessions" className="text-lime-400">Back to Sessions</Link></div>;
  }

  if (bigScreen) return <ShowScreen live={live} big sound={sound} />;

  return (
    <div className="min-h-screen bg-black text-white px-4 pb-32 md:px-0 fm-live-final">
      {/* Below the app's floating header on a phone, so Sound on is never under the bell and profile picture */}
      <style>{`.fm-live-final { padding-top: calc(max(env(safe-area-inset-top, 0px), 12px) + 56px); } @media (min-width: 768px) { .fm-live-final { padding-top: 1.5rem; } }`}</style>
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] tracking-widest text-white/40 font-bold">FEELZ MACHINE SESSIONS</p>
            <h1 className="text-2xl font-extrabold">The live final</h1>
          </div>
          <SoundToggle on={sound} set={setSound} />
        </div>
        <ShowControls live={live} compId={comp.id} />
        <JudgePad live={live} />
        <CrowdPad live={live} />
        <ShowScreen live={live} sound={sound} />
        {!user && <p className="text-xs text-white/35"><Link to={`/login?redirect=${encodeURIComponent('/sessions/live')}`} className="text-lime-400">Sign in</Link> to vote.</p>}
      </div>
    </div>
  );
}
