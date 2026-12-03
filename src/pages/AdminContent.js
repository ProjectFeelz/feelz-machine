/**
 * AdminContent.js
 * Merges: AdminBoost + AdminCompetitions + AdminModeration
 * Route: /admin/content
 */
import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import AdminBoost from './AdminBoost';
import AdminCompetitions from './AdminCompetitions';
import AdminModeration from './AdminModeration';
import AdminSchoolSessions from './AdminSchoolSessions';
import AdminGameWatch from './AdminGameWatch';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, Layers } from 'lucide-react';

function Tab({ active, onClick, children }) {
  return (
    <button onClick={onClick}
      className={`px-4 py-2 text-xs font-semibold rounded-lg transition whitespace-nowrap ${
        active ? 'bg-white text-black' : 'text-white/40 hover:text-white/60'
      }`}>
      {children}
    </button>
  );
}

export default function AdminContent() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  // Honour ?tab= so links from elsewhere (the retail player's admin bar)
  // land on the right tab instead of always defaulting to Boost.
  const [searchParams] = useSearchParams();
  // Checked against the tabs that exist rather than trusted. It comes from the
  // URL, so an unrecognised value would set `tab` to a string no panel matches
  // and render a header above nothing at all.
  const TABS = ['boost', 'competitions', 'schoolsessions', 'moderation', 'gamewatch'];
  const asked = searchParams.get('tab');
  const initialTab = TABS.includes(asked) ? asked : 'boost';
  const [tab, setTab] = useState(initialTab);
  const [mounted, setMounted] = useState({ [initialTab]: true });

  const switchTab = (t) => {
    setTab(t);
    setMounted(prev => ({ ...prev, [t]: true }));
  };

  useEffect(() => { if (!isAdmin) navigate('/hub'); }, [isAdmin, navigate]);
  if (!isAdmin) return null;

  return (
    <div className="min-h-screen pb-24">
      <div className="sticky top-0 z-20 bg-black/95 backdrop-blur-xl px-4 pt-14 md:pt-4 pb-3 border-b border-white/[0.04]">
        <div className="flex items-center space-x-3 mb-3">
          <button onClick={() => navigate('/admin')} className="w-8 h-8 flex items-center justify-center rounded-full bg-white/[0.06]">
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>
          <Layers className="w-5 h-5 text-amber-400" />
          <h1 className="text-base font-bold text-white">Content</h1>
        </div>
        {/* Scrolls rather than wraps. These are TABS: a wrapped second row of
            tabs reads as a second, unrelated control. The Tab component sets
            whitespace-nowrap, so the strip needs somewhere to scroll — and
            the four labels come to about 428px against a 360px phone. */}
        <div className="flex space-x-1 p-1 bg-white/[0.03] rounded-xl border border-white/[0.06] overflow-x-auto scrollbar-hide">
          <Tab active={tab === 'boost'}        onClick={() => switchTab('boost')}>Boost</Tab>
          <Tab active={tab === 'competitions'} onClick={() => switchTab('competitions')}>Competitions</Tab>
          <Tab active={tab === 'schoolsessions'} onClick={() => switchTab('schoolsessions')}>Sessions</Tab>
          <Tab active={tab === 'moderation'}   onClick={() => switchTab('moderation')}>Moderation</Tab>
          <Tab active={tab === 'gamewatch'}    onClick={() => switchTab('gamewatch')}>Game watch</Tab>
        </div>
      </div>

      <div className={tab === 'boost'        ? '' : 'hidden'}>{mounted.boost        && <AdminBoost        embedded />}</div>
      <div className={tab === 'competitions' ? '' : 'hidden'}>{mounted.competitions && <AdminCompetitions embedded />}</div>
      <div className={tab === 'schoolsessions' ? '' : 'hidden'}>{mounted.schoolsessions && <AdminSchoolSessions embedded />}</div>
      <div className={tab === 'moderation'   ? '' : 'hidden'}>{mounted.moderation   && <AdminModeration   embedded />}</div>
      <div className={tab === 'gamewatch'    ? '' : 'hidden'}>{mounted.gamewatch    && <AdminGameWatch />}</div>
    </div>
  );
}